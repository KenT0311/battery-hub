'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { find } = require('../src/main/hid/drivers/table');
const { detectDriver } = require('../src/main/hid/drivers');

test('G-Wolves Fenrir Pro 33e4:3617 (#546): getBatPer feature 0, 00 00 02 02 00 83, reply A1 .. .. 02 .. 83 chg level', () => {
  const dev = { vendorId: 0x33e4, productId: 0x3617, channels: [
    { path: 'a', usagePage: 0xffff, usage: 1 }, { path: 'b', usagePage: 0xffa0, usage: 1 }] };
  const e = find(dev);
  assert.equal(e.name, 'G-Wolves Fenrir Pro');
  assert.equal(detectDriver(dev).id, 'tabled');
  const s = e.steps[0];
  assert.equal(s.request.length, 65);
  assert.deepEqual(s.request.slice(0, 7), [0x00, 0x00, 0x00, 0x02, 0x02, 0x00, 0x83]);
  assert.equal(s.wait, 100);
  // node-hid on Windows: report id byte first
  assert.deepEqual(s.parse([0x00, 0xa1, 0x00, 0x02, 0x02, 0x00, 0x83, 0x00, 67, ...new Array(56).fill(0)]), { capacity: 67, charging: false });
  assert.deepEqual(s.parse([0xa1, 0x00, 0x02, 0x02, 0x00, 0x83, 0x01, 40]), { capacity: 40, charging: true });
  assert.equal(s.parse([0x00, 0x00, 0x00, 0x02, 0x02, 0x00, 0x83, 0, 0]), null, 'our own request echoed back');
  assert.equal(s.parse([0x00, 0xa1, 0x00, 0x02, 0x02, 0x00, 0x83, 0x00, 0]), null, 'level 0');
  for (const [pid, wired] of [[0x3608, true], [0x6817, false], [0x6808, true], [0x5617, false], [0x5608, true], [0x3817, false], [0x3808, true]]) {
    const x = find({ ...dev, productId: pid });
    assert.ok(x && /G-Wolves/.test(x.name), pid.toString(16));
    assert.equal(!!x.wired, wired, pid.toString(16));
    assert.deepEqual(x.steps[0].request.slice(0, 7), s.request.slice(0, 7));
  }
  assert.equal(find({ ...dev, productId: 0x3917 }).name, 'G-Wolves VUK', 'old protocol untouched');
});
