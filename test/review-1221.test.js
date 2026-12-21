'use strict';
// The 2026-12-21 review's group 2: false charging, alerts from old readings, "Fully charged", shared
// placeholder serials, old Windows scans.
const test = require('node:test');
const assert = require('node:assert');
const { identityOf, planMerges } = require('../src/main/identity');

const ZERO = '000000000000';
const card = (id, more = {}) => ({ id, driverId: 'x', ...more });

test('R17: a placeholder serial never makes two devices one', () => {
  for (const serial of [ZERO, 'ffffffffffff', '111111111111']) {
    assert.equal(identityOf({ id: `1133:1:${serial}` }), null, serial);
    assert.equal(identityOf({ id: '1133:1:x', serialNumber: serial }), null, serial);
  }
  const a = card(`1133:1:${ZERO}`, { identity: `mac:${ZERO}` }); // saved by an older version
  const b = card(`5426:2:${ZERO}`, { identity: `mac:${ZERO}` });
  assert.deepEqual(planMerges({ a, b }), []);
  assert.equal(identityOf({ id: '1356:3302:d228599c0140' }), 'mac:d228599c0140', 'a real address still counts');
});

test('R17: one address on two makers\' devices joins neither, one maker\'s cards still join', () => {
  const real = 'd228599c0140';
  const one = card(`1133:1:${real}`);
  const two = card(`5426:2:${real}`);
  const bt = card(`bt:BTHLE\\Dev_${real}\\8&1`);
  assert.deepEqual(planMerges({ one, two, bt }), []);
  assert.equal(planMerges({ one, bt }).length, 1, 'USB and Bluetooth of one device');
  assert.equal(planMerges({ one, twin: card(`1133:9:${real}`) }).length, 1);
});

test('R18: an old Windows scan is not passed on as a reading', (t) => {
  const system = require('../src/main/system-batteries');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  system._remember([{ id: 'bt:x', name: 'Mouse', capacity: 80, connected: true }]);
  assert.equal(system.get('bt:x').capacity, 80);
  assert.equal(system.hasScanned(), true);
  t.mock.timers.tick(system.SCAN_STALE_MS + 1000);
  assert.equal(system.get('bt:x'), null);
  assert.deepEqual(system.list(), []);
  assert.equal(system.hasScanned(), false, 'the card waits and keeps its last level');
  system._remember([{ id: 'bt:x', name: 'Mouse', capacity: 79, connected: true }]);
  assert.equal(system.get('bt:x').capacity, 79);
});
