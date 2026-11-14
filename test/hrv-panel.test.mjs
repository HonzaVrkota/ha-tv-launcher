import test from 'node:test';
import assert from 'node:assert/strict';
import { createHrvPanel, normalizeHrvConfig, HRV_DEFAULTS } from '../lib/hrv-panel.mjs';

function fakeHa(overrides = {}) {
  const states = {
    [HRV_DEFAULTS.power]: { state: '42' },
    [HRV_DEFAULTS.target]: { state: '50', attributes: { zdroj: 'CO₂', omezeni: 'TUV', duvod: 'CO₂ 1100 ppm', pozadavek_co2: 50, pozadavek_wc1: 0, pozadavek_boost: 70 } },
    [HRV_DEFAULTS.co2]: { state: '1100' },
    [HRV_DEFAULTS.humidity]: { state: '61.4' },
    [HRV_DEFAULTS.auto]: { state: 'on' },
    [HRV_DEFAULTS.haControl]: { state: 'off' },
    [HRV_DEFAULTS.boostTimer]: { state: 'active', attributes: { finishes_at: '2026-11-14T15:00:00+00:00' } },
    [HRV_DEFAULTS.boostPower]: { state: '60', attributes: { options: ['40', '60', '80', '100'] } },
    [HRV_DEFAULTS.boostLength]: { state: '15', attributes: { options: ['15', '30', '60'] } },
    [HRV_DEFAULTS.hoodPower]: { state: 'unavailable' },
    ...overrides,
  };
  const calls = [];
  return {
    calls,
    async request(path, options = {}) {
      calls.push({ path, ...options });
      if (path.startsWith('api/states/')) {
        const id = path.slice('api/states/'.length);
        if (!states[id]) throw new Error('404');
        return { entity_id: id, ...states[id] };
      }
      return [];
    },
  };
}

test('config: enabled by default, explicit false disables; overrides must keep the same domain', () => {
  assert.deepEqual(normalizeHrvConfig(undefined).entities, { ...HRV_DEFAULTS });
  assert.equal(normalizeHrvConfig(false), null);
  assert.equal(normalizeHrvConfig({ enabled: false }), null);
  assert.deepEqual(normalizeHrvConfig({}).entities, { ...HRV_DEFAULTS });
  const custom = normalizeHrvConfig({ entities: { power: 'sensor.other_power', boostStart: 'light.kitchen', co2: 'sensor.bad id' } });
  assert.equal(custom.entities.power, 'sensor.other_power');
  assert.equal(custom.entities.boostStart, HRV_DEFAULTS.boostStart, 'a script slot cannot be pointed at another domain');
  assert.equal(custom.entities.co2, HRV_DEFAULTS.co2);
});

test('status reports sanitized values, active requests and boost timer', async () => {
  const panel = createHrvPanel({ ha: fakeHa(), config: normalizeHrvConfig({}) });
  const status = await panel.status();
  assert.equal(status.power, 42);
  assert.equal(status.target, 50);
  assert.equal(status.source, 'CO₂');
  assert.equal(status.auto, true);
  assert.equal(status.haControl, false);
  assert.equal(status.hood.power, null, 'unavailable is not a number');
  assert.deepEqual(status.requests, [{ label: 'CO₂', percent: 50 }, { label: 'Ruční boost', percent: 70 }]);
  assert.equal(status.boost.active, true);
  assert.equal(status.boost.finishesAt, '2026-11-14T15:00:00.000Z');
  assert.deepEqual(status.boost.powerOptions, ['40', '60', '80', '100']);
});

test('status never asks HA for scripts and tolerates missing entities', async () => {
  const ha = fakeHa();
  await createHrvPanel({ ha, config: normalizeHrvConfig({}) }).status();
  assert(ha.calls.every(call => !call.path.includes('script.')));
  assert(ha.calls.every(call => !call.method || call.method === 'GET'));
});

test('boost start selects only offered values and runs the configured script', async () => {
  const ha = fakeHa();
  const result = await createHrvPanel({ ha, config: normalizeHrvConfig({}) }).boost({ action: 'start', power: '80', length: '15' });
  assert.equal(result.accepted, true);
  const posts = ha.calls.filter(call => call.method === 'POST');
  assert.deepEqual(posts.map(call => [call.path, call.body]), [
    ['api/services/input_select/select_option', { entity_id: HRV_DEFAULTS.boostPower, option: '80' }],
    ['api/services/script/turn_on', { entity_id: HRV_DEFAULTS.boostStart }],
  ]);
});

test('boost stop runs only the stop script', async () => {
  const ha = fakeHa();
  await createHrvPanel({ ha, config: normalizeHrvConfig({}) }).boost({ action: 'stop' });
  assert.deepEqual(ha.calls.map(call => [call.path, call.body]), [['api/services/script/turn_on', { entity_id: HRV_DEFAULTS.boostStop }]]);
});

test('boost rejects unknown actions, extra fields and values not offered by HA', async () => {
  const ha = fakeHa();
  const panel = createHrvPanel({ ha, config: normalizeHrvConfig({}) });
  for (const body of [null, [], { action: 'reboot' }, { action: 'stop', entity_id: 'lock.front' },
    { action: 'start', power: '60' }, { action: 'start', power: 60, length: '15' }, { action: 'start', power: '60', length: '15', service: 'x' }]) {
    await assert.rejects(panel.boost(body), error => error.status === 400);
  }
  await assert.rejects(panel.boost({ action: 'start', power: '999', length: '15' }), error => error.status === 409);
  assert(ha.calls.every(call => call.method !== 'POST'), 'nothing was sent to HA');
});

test('disabled panel exposes no app and refuses requests', async () => {
  const panel = createHrvPanel({ ha: fakeHa(), config: null });
  assert.equal(panel.available(), false);
  assert.equal(panel.app(), null);
  await assert.rejects(panel.status(), error => error.status === 503);
  await assert.rejects(panel.boost({ action: 'stop' }), error => error.status === 503);
});
