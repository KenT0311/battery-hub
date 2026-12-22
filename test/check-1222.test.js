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

test('MCHOSE G87 V2 1K receiver 3837:201b: 13 4A 01 and the 0A push on ff02:0002, as M HUB reads it (#591)', () => {
  const compx = require('../src/main/hid/drivers/compx');
  const channels = [[1, 2], [1, 6], [0xff02, 1], [0xff00, 1], [0xff02, 2], [1, 0x80], [0xff01, 1], [0x0c, 1], [1, 0x0e]]
    .map(([usagePage, usage], i) => ({ usagePage, usage, path: `p${i}` }));
  assert.equal(detectDriver({ vendorId: 0x3837, productId: 0x201b, product: 'MCHOSE 2.4G Wireless', channels }).id, 'compx');
  // the owner's scan, then the answer to the question
  assert.equal(compx.parseFrame(hex('130a010004020100000000000000000000000025')), null); // awake, no level
  assert.deepEqual(compx.parseFrame(hex('130a010004055e00000000000000000000000085')), { capacity: 94, charging: false });
  assert.deepEqual(compx.parseFrame(hex('130a010004055f00000000000000000000000086')), { capacity: 95, charging: false });
  const query = compx.frame(0x4a, 0x01);
  assert.equal(query[19], 0x5e);
  const answer = [0x13, 0x4a, 0x01, 0x00, 0x02, 0x5f, 0x10, ...new Array(12).fill(0)];
  answer.push(answer.reduce((a, b) => a + b, 0) & 0xff);
  assert.deepEqual(compx.parseFrame(answer), { capacity: 95, charging: true });
  assert.ok(IDS.has('3837:201b'));
});

test('the 1ea7:0067 receiver is read as an HS6209 one, by its FFB5 collection (#588)', () => {
  const device = (list) => ({ vendorId: 0x1ea7, productId: 0x0067, product: '2.4G Wireless', channels: list.map(([usagePage, usage], i) => ({ usagePage, usage, path: `p${i}` })) });
  assert.equal(detectDriver(device([[1, 6], [1, 2], [0xffb5, 1], [0x0c, 1], [1, 0x80]])).id, 'hs6209');
  // the same id on an unrelated nRF52 product, without that collection
  assert.notEqual((detectDriver(device([[1, 2], [0xff00, 0x50]])) || {}).id, 'hs6209');
  assert.ok(IDS.has('1ea7:0067'));
});
