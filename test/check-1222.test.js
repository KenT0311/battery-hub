// Check of 2026-12-22 (round 12).
const test = require('node:test');
const assert = require('node:assert');
const { detectDriver } = require('../src/main/hid/drivers');
const session = require('../src/main/hid/session');
const { IDS } = require('../src/main/hid/unconfirmed');

const hex = (s) => s.match(/../g).map((x) => parseInt(x, 16));

test('Rapoo VT9 PRO 4K 24ae:1205 is heard for longer than 4 s, and waits while the mouse lies still (#466)', async () => {
  const device = { vendorId: 0x24ae, productId: 0x1205, channels: [{ usagePage: 0xff00, usage: 0x0e, path: 'c' }, { usagePage: 0xff00, usage: 0x02, path: 's' }] };
  const rapoo = detectDriver(device);
  const saved = { ...session };
  const realNow = Date.now;
  let now = 1_000_000;
  let frameAt = now + 7000;
  Date.now = () => now;
  Object.assign(session, {
    acquire: async (path) => ({ path }),
    readQueued: async () => [],
    write: async () => { throw new Error('nothing is written to this receiver'); },
    read: async (path, dev, ms) => { now += ms; return now >= frameAt ? hex('bbb05100190163') : []; },
  });
  try {
    assert.deepEqual(await rapoo.readBattery(device), { capacity: 99 }); // the frame came after 7 s
    frameAt = Infinity;
    await assert.rejects(rapoo.readBattery(device), /waiting for the mouse to send its level/);
  } finally {
    Date.now = realNow;
    Object.assign(session, saved);
  }
});
