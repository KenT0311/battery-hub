// The check of 2026-12-23, brand drivers: charging, off and "no level" answers (see states-1223.test.js).
const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

class FakeDevice {
  constructor(frames) { this.frames = frames; }
  async read(ms) { const f = this.frames[0]; if (!f || !ms) { await new Promise((r) => setTimeout(r, ms || 0)); return Buffer.from([]); } return Buffer.from(f); }
  async write(bytes) { return bytes.length; }
  async close() {}
}
const devices = new Map();
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'node-hid') return { HIDAsync: { open: async (path) => devices.get(path) } };
  return load.call(this, request, ...rest);
};
const controllers = require('../src/main/hid/drivers/controllers');
const playstation = require('../src/main/hid/drivers/playstation');
const audeze = require('../src/main/hid/drivers/audeze');
const table = require('../src/main/hid/drivers/table');
const razerDevices = require('../src/main/hid/drivers/razer-devices');
const { familyOf } = require('../src/main/hid/cable');
const { pad } = require('../src/main/hid/drivers/exchange');
Module._load = load;

test('receiver and cable pairs: BlackShark V3 X HyperSpeed, Audeze Maxwell Xbox', () => {
  for (const [vendorId, dongle, cable, driver] of [[0x1532, 0x057d, 0x057c, 'tabled'], [0x3329, 0x4b18, 0x4b1e, 'audeze']]) {
    const a = familyOf({ vendorId, productId: dongle }, driver), b = familyOf({ vendorId, productId: cable }, driver);
    assert.equal(a.key, b.key);
    assert.equal(a.cable, false);
    assert.equal(b.cable, true);
  }
});

test('Razer Nari: byte 9 says charging (05) and full (06); the BlackShark V2 Pro keeps byte 11', () => {
  const reply = (nine, eleven) => pad([0xff, 0x0f, 0x05, 0xfe, 0x12, 0x04, 0x1f, 0x08, 0x05, nine, 0x00, eleven, 0x0f, 0x3c, 0x50], 64);
  const parse = (pid, f) => table.find({ vendorId: 0x1532, productId: pid }).steps[0].parse(f, pid);
  for (const pid of [0x051c, 0x051e]) {
    assert.equal(parse(pid, reply(0x05, 0x01)).charging, true);
    assert.equal(parse(pid, reply(0x03, 0x01)).charging, false);
    assert.equal(parse(pid, reply(0x06, 0x01)).capacity, 100);
  }
  assert.equal(parse(0x0528, reply(0x05, 0x01)).charging, false);
  assert.equal(parse(0x0528, reply(0x05, 0x09)).charging, true);
});

test('a copy of a DualShock 4 on USB with an empty status byte gives no level, not 5 %', () => {
  const frame = (status) => { const f = new Array(64).fill(0); f[0] = 0x01; f[30] = status; return f; };
  assert.deepEqual(playstation.parseDualShock4(frame(0x00), false, false), { noLevel: true });
  assert.equal(playstation.parseDualShock4(frame(0x15), false, false).charging, true);
  assert.equal(playstation.parseDualShock4(frame(0x05), false, false).capacity, 55);
  assert.equal(playstation.parseDualShock4(frame(0x00), false, true).noLevel, undefined, "Sony's own adapter");
});

test('Steam Controller 2026 puck: found on whichever of its four slots the controller is', async () => {
  for (const order of [[4, 3, 5, 2], [2, 3, 4, 5], [3, 2, 4, 5]]) {
    const channels = [{ path: 'contacts', usagePage: 0xff00, usage: 0x02, interface: 6 }];
    devices.set('contacts', new FakeDevice([]));
    for (const slot of order) {
      const path = `puck-${order.join('')}-${slot}`;
      devices.set(path, new FakeDevice(slot === 3 ? [[0x43, 0x01, 0x5f]] : []));
      channels.push({ path, usagePage: 0xff00, usage: 0x01, interface: slot });
    }
    assert.deepEqual(await controllers.readBattery({ vendorId: 0x28de, productId: 0x1304, channels }), { capacity: 95, charging: false });
  }
});

test('NVIDIA SHIELD: the percentage at byte 14, charging from command 3A', () => {
  const f = pad([0x03, 0x07, 0x01, 0xb8, 0x0b, 0x00], 33); f[14] = 12;
  assert.deepEqual(controllers.parseShield(f, 0x7214), { capacity: 12 });
  assert.deepEqual(controllers.parseShield([0x03, 0x07, 0x01, 0, 0, 3], 0x7210), { capacity: 60 });
  assert.deepEqual(controllers.parseShieldCharger([0x03, 0x3a, 0x01, 0x01, 0x02, 0x02]), { charging: true });
  assert.deepEqual(controllers.parseShieldCharger([0x03, 0x3a, 0x01, 0x00, 0x00, 0x01]), { charging: false });
  assert.equal(controllers.parseShieldCharger(f), null);
});

test('Audeze Maxwell: 0 % just after power-on is not measured yet', () => {
  const answer = (level) => audeze.parseReports([[0x07, 0x0b, 0x00, 0x05, 0x5d, 0x05, 0x00, 0xd6, 0x0c, 0x00, 0x00, level, 0, 0]]);
  assert.deepEqual(answer(0x44), { capacity: 68, charging: null });
  assert.deepEqual(answer(0x64), { capacity: 100, charging: null });
  assert.deepEqual(answer(0x00), { off: true });
  assert.deepEqual(answer(0xff), { off: true });
});

test('Logitech 0x1000: 0 while charging keeps the last level', async () => {
  const exchange = require('../src/main/hid/drivers/exchange');
  const original = exchange.exchange;
  const key = require.resolve('../src/main/hid/drivers/hidpp');
  delete require.cache[key];
  let status = [90, 50, 0];
  exchange.exchange = async (channel, request, accept) => {
    const [, device, index, fn, hi, lo] = request;
    if (device !== 1) throw new Error('timeout waiting for battery response');
    const params = index === 0 ? [hi === 0x10 && lo === 0x00 ? 8 : 0, 0, 0] : status;
    return accept(pad([0x11, device, index, fn, ...params], 20));
  };
  try {
    const hidpp = require('../src/main/hid/drivers/hidpp');
    const device = { product: 'USB Receiver', vendorId: 0x046d, productId: 0xc52b, channels: [{ path: 'l', usagePage: 0xff00, usage: 0x02 }] };
    assert.deepEqual(await hidpp.readBattery(device), { capacity: 90, charging: false });
    status = [0, 0, 1];
    assert.deepEqual(await hidpp.readBattery(device), { capacity: 90, charging: true });
    status = [0, 0, 0];
    await assert.rejects(hidpp.readBattery(device), /waiting for device/);
    // HID++ 1.0 register 07, as Linux maps it
    assert.deepEqual(hidpp.parseLevel([6, 0, 0]), { capacity: 50, charging: false });
    assert.deepEqual(hidpp.parseLevel([4, 0, 0]), { capacity: 20, charging: false });
    assert.deepEqual(hidpp.parseLevel([2, 0, 0]), { capacity: 5, charging: false });
    assert.deepEqual(hidpp.parseLevel([5, 0x24, 0]), { capacity: 50, charging: true });
    assert.deepEqual(hidpp.parseLevel([5, 0x23, 0]), { capacity: 50, charging: false });
    assert.deepEqual(hidpp.parseLevel([5, 0x26, 0]), { capacity: 100, charging: true });
  } finally {
    exchange.exchange = original;
    delete require.cache[key];
  }
});

test('Razer Lancehead Wireless receiver and cable use transaction id 1f, as in OpenRazer', () => {
  for (const id of [0x006f, 0x0070]) assert.equal(razerDevices.find(([pid]) => pid === id)[1], 0x1f);
});
