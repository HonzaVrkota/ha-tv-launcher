// Household-specific overview for the TV home screen (fork addition).
// Reads explicitly configured entities from the already fetched HA state list and
// returns display-ready Czech strings. It never calls HA services.

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max = 60) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const id = (value, domains) => typeof value === 'string' && new RegExp(`^(${domains})\\.[a-z0-9_]+$`).test(value) ? value : null;
const named = (value, domains, max) => (Array.isArray(value) ? value : [])
  .map(item => ({ name: text(item?.name || item?.label || '', 40), entityId: id(item?.entityId, domains) }))
  .filter(item => item.entityId && item.name).slice(0, max);

/** Returns null (feature off) unless `tvOverview` is an object. */
export function normalizeTvOverview(input) {
  if (!plain(input) || input.enabled === false) return null;
  const washer = plain(input.washer) ? input.washer : {};
  return {
    powerEntityId: id(input.powerEntityId, 'sensor'),
    priceEntityId: id(input.priceEntityId, 'sensor'),
    co2: named(input.co2, 'sensor', 3),
    washer: {
      runningEntityId: id(washer.runningEntityId, 'binary_sensor|sensor'),
      remainingEntityId: id(washer.remainingEntityId, 'sensor'),
      progressEntityId: id(washer.progressEntityId, 'sensor'),
    },
    lock: plain(input.lock) ? { name: text(input.lock.name || 'Hlavní dveře', 40), entityId: id(input.lock.entityId, 'lock') } : null,
    windows: named(input.windows, 'binary_sensor', 40),
    leaks: named(input.leaks, 'binary_sensor', 20),
    problems: named(input.problems, 'binary_sensor', 20),
    info: named(input.info, 'sensor', 4).map((item, index) => ({ ...item, digits: Number.isInteger(input.info[index]?.digits) ? Math.max(0, Math.min(2, input.info[index].digits)) : 0 })),
  };
}

const usable = state => plain(state) && typeof state.state === 'string' && !['unknown', 'unavailable', ''].includes(state.state);
const number = state => { if (!usable(state)) return null; const value = Number.parseFloat(state.state); return Number.isFinite(value) ? value : null; };
const czech = (value, digits = 0) => value === null ? '—' : value.toLocaleString('cs-CZ', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const unit = state => text(state?.attributes?.unit_of_measurement, 12);
const watts = state => {
  const value = number(state);
  if (value === null) return null;
  return unit(state) === 'kW' ? value * 1000 : value;
};
const powerText = value => value === null ? '—' : Math.abs(value) >= 1000 ? `${czech(value / 1000, 2)} kW` : `${czech(value)} W`;

/** Summary of binary sensors: which are "on" (open/leak/problem) and how many are unknown. */
function binaries(list, byId) {
  const active = [], unknown = [];
  for (const item of list) {
    const state = byId.get(item.entityId);
    if (!usable(state)) unknown.push(item.name);
    else if (state.state === 'on') active.push(item.name);
  }
  return { total: list.length, active, unknown };
}

function hrvSummary(hrv, byId) {
  if (!hrv) return null;
  const e = hrv.entities, target = byId.get(e.target), power = number(byId.get(e.power));
  return {
    available: power !== null,
    power, target: number(target), co2: number(byId.get(e.co2)),
    source: text(target?.attributes?.zdroj, 30) || null,
    limit: text(target?.attributes?.omezeni, 30) || null,
    boost: usable(byId.get(e.boostTimer)) && byId.get(e.boostTimer).state === 'active',
  };
}

export function readTvOverview(config, { byId, hrv = null }) {
  if (!config) return null;
  const tiles = [];
  const power = config.powerEntityId ? watts(byId.get(config.powerEntityId)) : null;
  const price = config.priceEntityId ? number(byId.get(config.priceEntityId)) : null;
  if (config.powerEntityId) {
    const hourly = power !== null && price !== null ? ` · ${czech(power / 1000 * price, 2)} Kč/h` : '';
    tiles.push({ id: 'power', icon: 'energy', label: 'Dům právě teď', value: powerText(power), detail: power !== null ? hourly.replace(/^ · /, '') : '', action: 'household:overview' });
  }
  for (const item of config.co2) {
    const ppm = number(byId.get(item.entityId));
    const level = ppm === null ? '' : ppm < 1000 ? 'dobrý vzduch' : ppm < 1400 ? 'vyvětrat' : 'špatný vzduch';
    tiles.push({ id: `co2-${item.entityId}`, icon: 'wind', label: item.name, value: ppm === null ? '—' : `${czech(ppm)} ppm`, detail: level,
      tone: ppm === null ? 'muted' : ppm < 1000 ? 'ok' : ppm < 1400 ? 'warn' : 'alert', action: 'household:rooms' });
  }
  const w = config.washer;
  if (w.runningEntityId || w.remainingEntityId) {
    const running = w.runningEntityId ? byId.get(w.runningEntityId) : null;
    const isRunning = usable(running) ? ['on', 'run', 'running'].includes(running.state.toLowerCase()) : null;
    const remaining = w.remainingEntityId ? number(byId.get(w.remainingEntityId)) : null;
    const progress = w.progressEntityId ? number(byId.get(w.progressEntityId)) : null;
    const detail = isRunning && remaining !== null ? `zbývá ${Math.round(remaining)} min${progress !== null ? ` · ${Math.round(progress)} %` : ''}` : '';
    tiles.push({ id: 'washer', icon: 'spark', label: 'Pračka', value: isRunning === null ? 'Stav neznámý' : isRunning ? 'Pere' : 'Neběží', detail, tone: isRunning ? 'ok' : 'muted', action: 'household:cleaning' });
  }

  const lockState = config.lock?.entityId ? byId.get(config.lock.entityId) : null;
  const lock = config.lock ? { name: config.lock.name, state: usable(lockState) ? lockState.state : 'unknown' } : null;
  const windows = binaries(config.windows, byId);
  const leaks = binaries(config.leaks, byId);
  const problems = binaries(config.problems, byId);
  const checks = [];
  if (config.leaks.length) checks.push({ icon: 'drop', label: 'Úniky vody', tone: leaks.active.length ? 'alert' : 'ok',
    value: leaks.active.length ? `ALARM · ${leaks.active.join(', ')}` : `vše v pořádku${leaks.unknown.length ? ` · ${leaks.unknown.length} bez spojení` : ''}` });
  if (config.problems.length) checks.push({ icon: 'shield', label: 'Poruchy zařízení', tone: problems.active.length ? 'alert' : 'ok',
    value: problems.active.length ? problems.active.join(', ') : 'bez hlášených poruch' });
  for (const item of config.info) {
    const state = byId.get(item.entityId), value = number(state), u = unit(state);
    checks.push({ icon: 'gauge', label: item.name, tone: 'muted', value: value === null ? '—' : `${czech(value, item.digits)}${u ? ` ${u}` : ''}` });
  }
  if (price !== null) checks.push({ icon: 'energy', label: 'Cena elektřiny', tone: 'muted', value: `${czech(price, 2)} Kč/kWh` });
  return { tiles: tiles.slice(0, 5), lock, windows, checks: checks.slice(0, 5), hrv: hrvSummary(hrv, byId) };
}
