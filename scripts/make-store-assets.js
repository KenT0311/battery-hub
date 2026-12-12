// Draws the Start menu, taskbar and Store tile images of the Microsoft Store package into
// packaging/store/appx (electron-builder packs them; see packaging/store/store.config.js).
// The art is the teal tile (assets/brand/watcher-tile.png): the 3D watcher on its rounded teal
// square, so the Store page, Start and the taskbar all show the same coloured icon. Run with Electron:
//
//   npx electron scripts/make-store-assets.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'packaging', 'store', 'appx');
const TILE = path.join(__dirname, '..', 'assets', 'brand', 'watcher-tile.png');
// The tile file has a transparent border around the rounded square; it is cropped to this box
// (x, y, width, height in the 1024 px file) so the square fills the space it is given.
const TILE_BOX = [39, 39, 946, 946];
const toDataUrl = (type, data) => `data:${type};base64,${Buffer.from(data).toString('base64')}`;

// Each image: its file name, canvas size, and how tall the tile is in it (a share of the height).
// Start tiles leave room around it, as Windows' own tiles do; the small icons nearly fill their square.
const IMAGES = [];
const add = (name, w, h, share) => IMAGES.push({ name, w, h, share });
for (const [scale, k] of [[100, 1], [200, 2], [400, 4]]) {
  add(`StoreLogo.scale-${scale}.png`, 50 * k, 50 * k, 0.94);
  add(`Square44x44Logo.scale-${scale}.png`, 44 * k, 44 * k, 0.94);
  add(`Square150x150Logo.scale-${scale}.png`, 150 * k, 150 * k, 0.66);
  add(`Wide310x150Logo.scale-${scale}.png`, 310 * k, 150 * k, 0.66);
  add(`SmallTile.scale-${scale}.png`, 71 * k, 71 * k, 0.8);
  add(`LargeTile.scale-${scale}.png`, 310 * k, 310 * k, 0.6);
}
// The taskbar, Alt+Tab and the Start list ask for exact pixel sizes. "unplated" is the icon
// without a coloured plate behind it, which is what Windows 10 and 11 show on the taskbar.
for (const size of [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256]) {
  add(`Square44x44Logo.targetsize-${size}.png`, size, size, 0.94);
  add(`Square44x44Logo.targetsize-${size}_altform-unplated.png`, size, size, 0.94);
  add(`Square44x44Logo.targetsize-${size}_altform-lightunplated.png`, size, size, 0.94);
}

const drawScript = (src, w, h, mark) => `
(async () => {
  const im = new Image();
  im.src = ${JSON.stringify(src)};
  await im.decode();
  const [bx, by, bw, bh] = ${JSON.stringify(TILE_BOX)};
  const crop = document.createElement('canvas'); crop.width = bw; crop.height = bh;
  crop.getContext('2d').drawImage(im, bx, by, bw, bh, 0, 0, bw, bh);
  // Halve step by step down to the target: one big jump down blurs the render.
  let from = crop, side = bw;
  while (side > ${mark} * 2) {
    side = Math.ceil(side / 2);
    const step = document.createElement('canvas'); step.width = step.height = side;
    const sx = step.getContext('2d'); sx.imageSmoothingQuality = 'high';
    sx.drawImage(from, 0, 0, side, side);
    from = step;
  }
  const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h};
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(from, Math.round((${w} - ${mark}) / 2), Math.round((${h} - ${mark}) / 2), ${mark}, ${mark});
  return c.toDataURL('image/png');
})()
`;

app.whenReady().then(main).catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => app.quit());

async function main() {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const tile = toDataUrl('image/png', fs.readFileSync(TILE));
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  for (const { name, w, h, share } of IMAGES) {
    const mark = Math.round(Math.min(w, h) * share);
    const url = await win.webContents.executeJavaScript(drawScript(tile, w, h, mark));
    fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(',')[1], 'base64'));
  }
  console.log(`Wrote ${IMAGES.length} images to ${path.relative(process.cwd(), OUT)}`);
}
