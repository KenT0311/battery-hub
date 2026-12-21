'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { find } = require('../src/main/hid/drivers/table');
const { detectDriver } = require('../src/main/hid/drivers');

test('G-Wolves HTX Mini 33e4:2717 (#578): old protocol like the VUK, 00 02 8F 01 / cable 2708 00 02 8F 00', () => {
  // the reporter's channels
  const dev = { vendorId: 0x33e4, productId: 0x2717, channels: [
    { path: 'a', usagePage: 0xffff, usage: 0 }, { path: 'b', usagePage: 0x01, usage: 2 }, { path: 'c', usagePage: 0x01, usage: 6 },
    { path: 'd', usagePage: 0x0c, usage: 1 }, { path: 'e', usagePage: 0x01, usage: 0x80 }, { path: 'f', usagePage: 0xffa0, usage: 1 },
    { path: 'g', usagePage: 0xffff, usage: 1 }] };
  const e = find(dev);
  assert.equal(e.name, 'G-Wolves HTX Mini');
  assert.equal(e.family, 'G-Wolves HTX Mini');
  assert.equal(detectDriver(dev).id, 'tabled');
  const s = e.steps[0];
  assert.equal(s.request.length, 65);
  assert.deepEqual(s.request.slice(0, 5), [0x00, 0x00, 0x02, 0x8f, 0x01]);
  assert.deepEqual(s.parse([0x00, 0xa1, 0x02, 0x8f, 0x00, 0x00, 90, ...new Array(58).fill(0)]), { capacity: 90, charging: false });
  const cable = find({ ...dev, productId: 0x2708 });
  assert.equal(cable.name, 'G-Wolves HTX Mini (cable)');
  assert.equal(cable.wired, true);
  assert.equal(cable.steps[0].request[4], 0x00);
  assert.equal(find({ ...dev, productId: 0x3917 }).name, 'G-Wolves VUK', 'VUK untouched');
  assert.equal(find({ ...dev, productId: 0x3908 }).name, 'G-Wolves VUK (cable)');
});
