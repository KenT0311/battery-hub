const HID = require('node-hid');
const RAZER_DEVICES = require('./drivers/razer-devices');

// Some devices give Windows no product name (Razer's Mouse Dock Pro and DeathAdder V3 Pro dongle, #336
// #259). For Razer ids the name comes from the list the Razer driver reads them by.
function fallbackName(info) {
  const razer = info.vendorId === 0x1532 && RAZER_DEVICES.find(([pid]) => pid === info.productId);
  if (!razer) return 'Unknown device';
  return `Razer ${razer[2].replace(/\b\w/g, (c) => c.toUpperCase())}`;
}

// Windows gives every physical device a container id, shared by all its HID collections. Many
// dongles report no serial number, so two of the same model (two identical mice, each on its own
// dongle) would otherwise be grouped into one device and only one of them would ever be read. The
// container id tells them apart. It is in the registry under the collection's instance id:
//   path      \\?\hid#vid_1234&pid_5678&mi_02&col01#8&2a3b4c5d&0&0000#{4d1e55b2-...}
//   instance  HID\VID_1234&PID_5678&MI_02&COL01\8&2A3B4C5D&0&0000
const ENUM_HID = 'HKLM\\SYSTEM\\CurrentControlSet\\Enum\\HID';
const containers = new Map(); // device path -> container id, or null when Windows has none

function instanceOfPath(path) {
  const parts = String(path || '').split('#');
  if (parts.length < 3 || !/hid$/i.test(parts[0])) return null;
  return `HID\\${parts[1]}\\${parts[2]}`.toUpperCase();
}

// reg query ... /s /v ContainerID: a key line, then "    ContainerID    REG_SZ    {guid}"
function parseContainers(text) {
  const byInstance = new Map();
  let instance = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const key = /\\Enum\\(HID\\.+)$/i.exec(line.trim());
    if (key) { instance = key[1].toUpperCase(); continue; }
    const value = /^\s+ContainerID\s+REG_SZ\s+\{?([0-9a-f-]+)\}?\s*$/i.exec(line);
    if (value && instance) byInstance.set(instance, value[1].toLowerCase());
  }
  return byInstance;
}

function queryContainers() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(new Map());
    require('child_process').execFile('reg', ['query', ENUM_HID, '/s', '/v', 'ContainerID'],
      { windowsHide: true, timeout: 5000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => resolve(parseContainers(stdout))); // reg exits 1 on "none found": parse what came
  });
}

// Looks up only paths not seen before, so a scan with nothing new plugged in starts no process.
async function containersOf(paths) {
  if (paths.some((p) => !containers.has(p))) {
    const byInstance = await queryContainers();
    for (const p of paths) {
      if (!containers.has(p)) containers.set(p, byInstance.get(instanceOfPath(p)) || null);
    }
  }
  return containers;
}

// A device with a serial is "vendor:product:serial". One without is "vendor:product:~<container>",
// so each physical device keeps its own id; without a container id it stays "vendor:product:".
function keyOf(info, containerOf) {
  const base = `${info.vendorId}:${info.productId}:`;
  if (info.serialNumber) return base + info.serialNumber;
  const container = containerOf(info.path);
  return container ? `${base}~${container.replace(/-/g, '').slice(0, 12)}` : base;
}

// A single physical product shows up as several HID "collections" (interfaces).
// Group them by vendor+product+serial (or container, see keyOf) so the rest of the app deals with
// one logical device that has several usage-page "channels" underneath it.
async function listLogicalDevices() {
  const raw = await HID.devicesAsync();
  const known = await containersOf(raw.filter((info) => !info.serialNumber).map((info) => info.path));
  return groupDevices(raw, (path) => known.get(path) || null);
}

function groupDevices(raw, containerOf) {
  const groups = new Map();

  for (const info of raw) {
    const key = keyOf(info, containerOf);
    if (!groups.has(key)) {
      groups.set(key, {
        id: key,
        vendorId: info.vendorId,
        productId: info.productId,
        product: ((info.product || '').trim() || fallbackName(info)).replace(/_/g, ' '),
        manufacturer: info.manufacturer || '',
        serialNumber: info.serialNumber || '',
        channels: [],
      });
    }
    groups.get(key).channels.push({
      path: info.path,
      usagePage: info.usagePage,
      usage: info.usage,
      interface: info.interface,
    });
  }

  return Array.from(groups.values());
}

// Several collections can share a usage page (a mouse has keyboard, mouse and system-control
// collections on page 0x01), so match on usage as well when it's known. Profiles saved before
// usage was recorded fall back to the first collection on the page.
function findChannel(logicalDevice, usagePage, usage) {
  const onPage = logicalDevice.channels.filter((c) => c.usagePage === usagePage);
  return onPage.find((c) => c.usage === usage) || onPage[0];
}

module.exports = { fallbackName, listLogicalDevices, groupDevices, parseContainers, instanceOfPath, findChannel };
