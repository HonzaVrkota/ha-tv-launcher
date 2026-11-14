// Read-mostly TV panel for the household heat-recovery ventilation (Ventbox 400).
// Reads a fixed set of configured entities and allows exactly one action:
// starting or stopping the manual boost through the household's own HA scripts.
// No arbitrary entity, service, domain or value from the client reaches Home Assistant.

const ID = /^(sensor|binary_sensor|input_boolean|input_select|timer|script|number)\.[a-z0-9_]+$/;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const error = (status, message) => Object.assign(Error(message), { status });
const text = (value, max = 120) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

export const HRV_DEFAULTS = Object.freeze({
  power: 'sensor.ventbox_vykon',
  target: 'sensor.hrv_pozadovany_vykon',
  co2: 'sensor.hrv_co2_max',
  humidity: 'sensor.timmerflotte_temp_hmd_sensor_vlhkost_vzduchu',
  humidityMin: 'sensor.hrv_koupelna_vlhkost_min_24h',
  hoodPower: 'sensor.kuchyn_2np_digestor_vykon',
  hoodRunning: 'binary_sensor.hrv_digestor_bezi',
  waterTemperature: 'sensor.altherma_climatecontrol_leaving_water_temperature',
  outdoorTemperature: 'sensor.altherma_climatecontrol_outdoor_temperature',
  auto: 'input_boolean.hrv_auto',
  haControl: 'input_boolean.ventbox_ridit_z_ha',
  shower: 'input_boolean.hrv_sprcha',
  boostTimer: 'timer.hrv_boost',
  boostPower: 'input_select.hrv_boost_vykon',
  boostLength: 'input_select.hrv_boost_delka',
  boostStart: 'script.hrv_boost_start',
  boostStop: 'script.hrv_boost_stop',
});

const REQUESTS = [
  ['pozadavek_co2', 'CO₂'], ['pozadavek_wc1', 'WC 1'], ['pozadavek_wc2', 'WC 2'],
  ['pozadavek_vlhkost', 'Vlhkost'], ['pozadavek_digestor', 'Digestoř'], ['pozadavek_boost', 'Ruční boost'],
];

/**
 * Enabled by default in this household fork (missing key, `true` or `{}`);
 * `false` or `{ enabled: false }` turns it off. `{ entities: { key: entity_id } }` overrides IDs.
 */
export function normalizeHrvConfig(input) {
  if (input === undefined || input === true) input = {};
  if (!plain(input)) return null;
  if (plain(input) && input.enabled === false) return null;
  const overrides = plain(input?.entities) ? input.entities : {};
  const entities = {};
  for (const [key, fallback] of Object.entries(HRV_DEFAULTS)) {
    const candidate = overrides[key];
    const id = typeof candidate === 'string' && ID.test(candidate) && candidate.split('.')[0] === fallback.split('.')[0] ? candidate : fallback;
    entities[key] = id;
  }
  return { name: text(plain(input) && input.name ? input.name : 'Rekuperace', 60), entities };
}

const usable = state => plain(state) && typeof state.state === 'string' && !['unknown', 'unavailable', ''].includes(state.state);
const numeric = state => {
  if (!usable(state)) return null;
  const value = Number.parseFloat(state.state);
  return Number.isFinite(value) ? value : null;
};
const flag = state => usable(state) ? state.state === 'on' : null;
const percent = value => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 0;
const options = state => Array.isArray(state?.attributes?.options) ? state.attributes.options.map(item => text(item, 20)).filter(Boolean).slice(0, 12) : [];

export function createHrvPanel({ ha, config, enabled = true } = {}) {
  const settings = enabled ? config : null;
  let busy = false;

  async function read(ids) {
    const entries = await Promise.allSettled(ids.map(id => ha.request(`api/states/${id}`)));
    return Object.fromEntries(ids.map((id, index) => [id, entries[index].status === 'fulfilled' ? entries[index].value : null]));
  }

  return {
    available() { return Boolean(settings && ha); },
    app() { return settings ? { id: 'rekuperace', name: settings.name, url: '/apps/rekuperace/', icon: 'fan', description: 'Aktuální stav a boost rekuperace' } : null; },

    async status() {
      if (!settings || !ha) throw error(503, 'Panel rekuperace není zapnutý.');
      const e = settings.entities;
      const s = await read([...new Set(Object.values(e).filter(id => !id.startsWith('script.')))]);
      const target = s[e.target];
      const attrs = plain(target?.attributes) ? target.attributes : {};
      const timer = s[e.boostTimer];
      const boostActive = usable(timer) && timer.state === 'active';
      const finishesAt = boostActive && typeof timer.attributes?.finishes_at === 'string' && !Number.isNaN(Date.parse(timer.attributes.finishes_at))
        ? new Date(timer.attributes.finishes_at).toISOString() : null;
      return {
        available: usable(s[e.power]) || usable(target),
        name: settings.name,
        power: numeric(s[e.power]),
        target: numeric(target),
        source: text(attrs.zdroj, 40) || null,
        limit: text(attrs.omezeni, 40) || null,
        reason: text(attrs.duvod, 160) || null,
        auto: flag(s[e.auto]),
        haControl: flag(s[e.haControl]),
        shower: flag(s[e.shower]),
        co2: numeric(s[e.co2]),
        humidity: numeric(s[e.humidity]),
        humidityMin: numeric(s[e.humidityMin]),
        hood: { power: numeric(s[e.hoodPower]), running: flag(s[e.hoodRunning]) },
        waterTemperature: numeric(s[e.waterTemperature]),
        outdoorTemperature: numeric(s[e.outdoorTemperature]),
        requests: REQUESTS.map(([key, label]) => ({ label, percent: percent(Number(attrs[key])) })).filter(item => item.percent > 0),
        boost: {
          active: boostActive, finishesAt,
          power: usable(s[e.boostPower]) ? text(s[e.boostPower].state, 20) : null,
          length: usable(s[e.boostLength]) ? text(s[e.boostLength].state, 20) : null,
          powerOptions: options(s[e.boostPower]),
          lengthOptions: options(s[e.boostLength]),
        },
        updatedAt: new Date().toISOString(),
      };
    },

    async boost(body) {
      if (!settings || !ha) throw error(503, 'Panel rekuperace není zapnutý.');
      if (!plain(body)) throw error(400, 'Neplatný povel rekuperace.');
      const keys = Object.keys(body).sort().join(',');
      const start = body.action === 'start' && keys === 'action,length,power' && typeof body.power === 'string' && typeof body.length === 'string';
      const stop = body.action === 'stop' && keys === 'action';
      if (!start && !stop) throw error(400, 'Tento povel rekuperace není povolený.');
      if (busy) throw error(409, 'Předchozí povel rekuperace ještě probíhá.');
      busy = true;
      try {
        const e = settings.entities;
        if (stop) {
          await ha.request('api/services/script/turn_on', { method: 'POST', body: { entity_id: e.boostStop } });
          return { accepted: true, action: 'stop' };
        }
        const current = await read([e.boostPower, e.boostLength]);
        // Only values the household already offers in its own input_select are accepted.
        for (const [key, value] of [['boostPower', body.power], ['boostLength', body.length]]) {
          const state = current[e[key]];
          if (!options(state).includes(value)) throw error(409, 'Zvolená hodnota boostu není v Home Assistantu povolená.');
          if (state.state !== value) await ha.request('api/services/input_select/select_option', { method: 'POST', body: { entity_id: e[key], option: value } });
        }
        await ha.request('api/services/script/turn_on', { method: 'POST', body: { entity_id: e.boostStart } });
        return { accepted: true, action: 'start', power: body.power, length: body.length };
      } finally { busy = false; }
    },
  };
}
