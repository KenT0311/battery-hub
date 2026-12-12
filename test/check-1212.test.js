const test = require('node:test');
const assert = require('node:assert');
const { planSerialMoves } = require('../src/main/identity');

// ROG OMNI RECEIVER 0b05:1ace in decimal: 2821:6862.
const omni = (serial) => ({ id: `2821:6862:${serial}`, vendorId: 2821, productId: 6862, serialNumber: serial, channels: [] });

test('a card whose device came back under another serial moves to it (#424)', () => {
  const card = { id: '2821:6862:AAA', driverId: 'rog-omni' };
  const moves = planSerialMoves({ [card.id]: card }, [omni('BBB')]);
  assert.strictEqual(moves.length, 1);
  assert.strictEqual(moves[0].to.id, '2821:6862:BBB');
  // and an empty serial (Windows failed to read it) the same way
  assert.strictEqual(planSerialMoves({ [card.id]: card }, [omni('')]).length, 1);
});

test('no serial move when the card is connected, the device has a card, or it is ambiguous', () => {
  const card = { id: '2821:6862:AAA', driverId: 'rog-omni' };
  assert.deepStrictEqual(planSerialMoves({ [card.id]: card }, [omni('AAA')]), []);
  const other = { id: '2821:6862:BBB', driverId: 'rog-omni' };
  assert.deepStrictEqual(planSerialMoves({ [card.id]: card, [other.id]: other }, [omni('BBB')]), []);
  assert.deepStrictEqual(planSerialMoves({ [card.id]: card }, [omni('BBB'), omni('CCC')]), []);
  const missing2 = { id: '2821:6862:CCC', driverId: 'rog-omni' };
  assert.deepStrictEqual(planSerialMoves({ [card.id]: card, [missing2.id]: missing2 }, [omni('BBB')]), []);
  assert.deepStrictEqual(planSerialMoves({ [card.id]: { ...card, hidden: true } }, [omni('BBB')]), []);
});

test('devices told apart by a Bluetooth address or a receiver slot never move by serial', () => {
  const pad = { id: '1356:2508:aabbccddeeff', driverId: 'playstation' };
  const live = { id: '1356:2508:112233445566', vendorId: 1356, productId: 2508, serialNumber: '112233445566', channels: [] };
  assert.deepStrictEqual(planSerialMoves({ [pad.id]: pad }, [live]), []);
  const child = { id: '1133:50475:XYZ:4099', driverId: 'hidpp' };
  assert.deepStrictEqual(planSerialMoves({ [child.id]: child }, [{ id: '1133:50475:QQQ:4099', vendorId: 1133, productId: 50475, receiver: { slot: 1 }, channels: [] }]), []);
});

test('Rapoo VT9 PRO 4K receiver 24ae:1205 is read from its BB B0 frame, listening only (#466)', () => {
  const rapoo = require('../src/main/hid/drivers/rapoo');
  const { detectDriver } = require('../src/main/hid/drivers');
  const d = { vendorId: 0x24ae, productId: 0x1205, product: 'Rapoo Gaming Device', channels: [{ usagePage: 0xff00, usage: 0x0e, path: 'a' }, { usagePage: 0xff00, usage: 0x02, path: 'b' }] };
  assert.strictEqual(detectDriver(d).id, 'rapoo');
  assert.deepStrictEqual(rapoo.parseStatus([0xbb, 0xb0, 0x51, 0x00, 0x19, 0x01, 0x63]), { capacity: 99 });
  assert.strictEqual(rapoo.parseStatus([0xbc, 0x51, 0x06, 0x00, 0x19, 0x00, 0x7f, 0x00, 0x84, 0x01]), null);
  assert.ok(require('../src/main/hid/unconfirmed').IDS.has ? require('../src/main/hid/unconfirmed').IDS.has('24ae:1205') : require('../src/main/hid/unconfirmed').IDS.includes('24ae:1205'));
});
