// Membuat ikon aplikasi dari assets/logo.svg: assets/icon.png (512), public/logo.png (128), admin/logo.png (192), admin/icon-512.png (512, PWA).
// Jalankan: npm run icon   (memakai Electron untuk merender SVG)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(ROOT, 'assets', 'logo.svg'), 'utf8');
const OUT = [
  [path.join(ROOT, 'assets', 'icon.png'), 512],
  [path.join(ROOT, 'public', 'logo.png'), 128],
  [path.join(ROOT, 'admin', 'logo.png'), 192],
  [path.join(ROOT, 'admin', 'icon-512.png'), 512],
];

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const size = 512;
  const win = new BrowserWindow({
    show: false, width: size, height: size, frame: false, transparent: true, useContentSize: true,
    webPreferences: { offscreen: true },
  });
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden">
    <img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 500));
  const img = await win.webContents.capturePage();
  for (const [file, px] of OUT) {
    fs.writeFileSync(file, img.resize({ width: px, height: px, quality: 'best' }).toPNG());
    console.log('ditulis', path.relative(ROOT, file), px + 'px');
  }
  win.destroy();
  app.quit();
});
