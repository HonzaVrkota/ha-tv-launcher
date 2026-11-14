import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTvOverview, readTvOverview } from '../lib/tv-overview.mjs';

const states = entries => new Map(Object.entries(entries).map(([id, value]) => [id, typeof value === 'string' ? { entity_id: id, state: value, attributes: {} } : { entity_id: id, ...value }]));

test('overview is off unless configured and rejects foreign domains', () => {
  assert.equal(normalizeTvOverview(undefined), null);
  assert.equal(normalizeTvOverview({ enabled: false }), null);
  const config = normalizeTvOverview({ powerEntityId: 'switch.oops', co2: [{ name: 'A', entityId: 'sensor.a' }, { name: 'B', entityId: 'light.b' }],
    lock: { entityId: 'switch.door' }, windows: [{ name: 'W', entityId: 'sensor.window' }] });
  assert.equal(config.powerEntityId, null);
  assert.deepEqual(config.co2.map(item => item.entityId), ['sensor.a']);
  assert.equal(config.lock.entityId, null);
  assert.deepEqual(config.windows, []);
});

test('tiles format power with hourly cost, CO₂ levels and washer state', () => {
  const config = normalizeTvOverview({ powerEntityId: 'sensor.power', priceEntityId: 'sensor.price',
    co2: [{ name: 'CO₂ ložnice', entityId: 'sensor.co2_a' }, { name: 'CO₂ pes', entityId: 'sensor.co2_b' }, { name: 'CO₂ x', entityId: 'sensor.co2_c' }],
    washer: { runningEntityId: 'binary_sensor.washer', remainingEntityId: 'sensor.left', progressEntityId: 'sensor.progress' } });
  const view = readTvOverview(config, { byId: states({
    'sensor.power': { state: '1.5', attributes: { unit_of_measurement: 'kW' } }, 'sensor.price': '4',
    'sensor.co2_a': '820', 'sensor.co2_b': '1250', 'sensor.co2_c': 'unavailable',
    'binary_sensor.washer': 'on', 'sensor.left': '42', 'sensor.progress': '55' }) });
  assert.deepEqual(view.tiles.map(tile => [tile.label, tile.value]), [
    ['Dům právě teď', '1,50 kW'], ['CO₂ ložnice', '820 ppm'], ['CO₂ pes', '1 250 ppm'], ['CO₂ x', '—'], ['Pračka', 'Pere']]);
  assert.equal(view.tiles[0].detail, '6,00 Kč/h');
  assert.deepEqual(view.tiles.slice(1, 4).map(tile => tile.tone), ['ok', 'warn', 'muted']);
  assert.equal(view.tiles[4].detail, 'zbývá 42 min · 55 %');
});

test('lock, windows, leaks and problems summarise on/unknown states', () => {
  const config = normalizeTvOverview({ lock: { name: 'Dveře', entityId: 'lock.front' },
    windows: [{ name: 'Kuchyň', entityId: 'binary_sensor.w1' }, { name: 'Hosté', entityId: 'binary_sensor.w2' }, { name: 'Koupelna', entityId: 'binary_sensor.w3' }],
    leaks: [{ name: 'Pračka', entityId: 'binary_sensor.l1' }], problems: [{ name: 'TČ', entityId: 'binary_sensor.p1' }] });
  const view = readTvOverview(config, { byId: states({ 'lock.front': 'unlocked', 'binary_sensor.w1': 'on', 'binary_sensor.w2': 'off',
    'binary_sensor.w3': 'unavailable', 'binary_sensor.l1': 'on', 'binary_sensor.p1': 'off' }) });
  assert.deepEqual(view.lock, { name: 'Dveře', state: 'unlocked' });
  assert.deepEqual(view.windows, { total: 3, active: ['Kuchyň'], unknown: ['Koupelna'] });
  assert.equal(view.checks[0].tone, 'alert');
  assert.match(view.checks[0].value, /ALARM · Pračka/);
  assert.equal(view.checks[1].value, 'bez hlášených poruch');
});
