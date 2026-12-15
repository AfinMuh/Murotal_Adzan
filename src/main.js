// Proses utama Electron: jendela pengaturan, tray, server publik, penjadwal, tunnel.
const { app, BrowserWindow, ipcMain, dialog, Tray, Menu, nativeImage, shell, powerSaveBlocker, powerMonitor, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Store } = require('./store');
const { Scheduler } = require('./scheduler');
const { createPublicServer, lanAddresses, lanInfo } = require('./server');
const { parseHosts, parseNets } = require('./netaddr');
const { Tunnel } = require('./tunnel');
const { Updater } = require('./updater');
const { AdminServer, hashPin } = require('./admin');
const QRCode = require('qrcode');
const { EventLog } = require('./eventlog');
const { Health } = require('./health');
const I18N = require('./i18n');
const T = (k, v) => I18N.t(k, v);
const { windowsFor } = require('./iqamah');
const { timesFor, METHODS, ymd, methodAdjustments } = require('./prayer');
const geo = require('./geo');
const { License } = require('./license');
const LICENSE_CFG = require('./license-key');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const SELFTEST = process.env.SUARA_SELFTEST === '1';
// Nama aplikasi kini "Mihrab"; data lama tetap dipakai dari folder "Suara Masjid" bila sudah ada.
{
  const oldData = path.join(app.getPath('appData'), 'Suara Masjid');
  if (fs.existsSync(path.join(oldData, 'data.json'))) app.setPath('userData', oldData);
}
if (process.env.SUARA_DATA_DIR) app.setPath('userData', process.env.SUARA_DATA_DIR); // folder data alternatif
if (SELFTEST) {
  app.setPath('userData', process.env.SUARA_SELFTEST_DIR);
  app.commandLine.appendSwitch('mute-audio');
}

// Format input jam/tanggal di jendela aplikasi (harus diatur sebelum Electron siap):
// 12 jam -> en-US; 24 jam -> Indonesia atau en-GB (dd/mm/yyyy).
(function inputLocale() {
  let st = {};
  try { st = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'data.json'), 'utf8')).settings || {}; } catch {}
  app.commandLine.appendSwitch('lang', st.timeFormat === '12' ? 'en-US' : st.language === 'id' ? 'id' : 'en-GB');
})();

/** Instalasi baru: bahasa bawaan English (bisa diganti di Pengaturan); lokasi & mata uang mengikuti negara Windows/Linux. */
function firstRunDefaults() {
  const osLang = String(app.getLocale() || '').toLowerCase();
  const lang = 'en';
  const cc = String(app.getLocaleCountryCode() || '').toUpperCase() || (/^(id|ms)/.test(osLang) ? 'ID' : '');
  const d = store.get();
  const L = (k) => I18N.tl(lang, k);
  store.set('settings', { ...d.settings, language: lang, publicLanguage: lang });
  if (lang !== 'id') {
    store.set('mosque', { ...d.mosque, name: L(d.mosque.name), address: L(d.mosque.address), runningText: L(d.mosque.runningText) });
  }
  if (cc && cc !== 'ID') {
    // Lokasi sementara (Makkah) sampai pengurus mencari kota masjidnya; Beranda menampilkan pengingat.
    const method = 'UMMALQURA';
    store.set('location', { ...d.location, city: lang === 'ar' ? 'مكة المكرمة' : 'Makkah', country: 'SA', timezone: 'Asia/Riyadh', lat: 21.4225, lon: 39.8262, method, adjustments: methodAdjustments(method), imsakMinutes: 0, configured: false });
    const cur = geo.currencyForCountry(cc);
    if (cur) store.set('kas', { ...d.kas, currency: cur });
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let win = null;
let tray = null;
let store, scheduler, server, tunnel, updater;
let playerBusy = false;
let playerState = { title: '', top: 0, quiet: false, channels: {} };
let admin, health, eventlog, license;
let servicesOn = false; // penjadwal, server publik & panel HP hanya jalan bila lisensi aktif
let probeSeq = 0;
const probeWaiters = new Map();
let serverState = { port: 0, error: '' };
let quitting = false;
const ICON = path.join(__dirname, '..', 'assets', 'icon.png');

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'Mihrab',
    icon: ICON,
    backgroundColor: '#0f1f1a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false, // pemutar & jam tetap jalan saat jendela disembunyikan
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Penjaga: bila tampilan (pemutar) crash atau macet, muat ulang otomatis.
  let hangTimer = null;
  win.webContents.on('render-process-gone', (_e, d) => {
    if (quitting || d.reason === 'clean-exit') return;
    if (health) health.noteCrash(T('Tampilan aplikasi berhenti ({reason}) — dimuat ulang otomatis', { reason: d.reason }));
    setTimeout(() => { if (win && !win.isDestroyed()) win.reload(); }, 1500);
  });
  win.on('unresponsive', () => {
    clearTimeout(hangTimer);
    hangTimer = setTimeout(() => {
      if (health) health.noteCrash(T('Tampilan aplikasi macet 30 detik — dimuat ulang otomatis'));
      try { win.webContents.forcefullyCrashRenderer(); } catch {}
      win.reload();
    }, 30000);
  });
  win.on('responsive', () => clearTimeout(hangTimer));
  win.on('close', (e) => {
    if (!quitting && store.get().settings.closeToTray) {
      e.preventDefault();
      win.hide();
    }
  });
}

function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  } catch {
    return;
  }
  tray.setToolTip('Mihrab');
  buildTrayMenu();
  tray.on('click', () => { win.isVisible() ? win.focus() : win.show(); });
}
function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: T('Buka Mihrab'), click: () => { win.show(); win.focus(); } },
    { label: T('Buka layar jadwal publik'), click: () => shell.openExternal(`http://localhost:${serverState.port}`) },
    { type: 'separator' },
    { label: T('Hentikan semua suara'), click: () => send('player:stopAll') },
    { type: 'separator' },
    { label: T('Keluar'), click: () => { quitting = true; app.quit(); } },
  ]));
}
/** Bahasa aplikasi berubah: perbarui teks dari proses utama. */
function applyAppLanguage() {
  I18N.lang = I18N.norm(store.get().settings.language);
  buildTrayMenu();
  if (health) health.rebuild();
}

function startServer() {
  const port = +store.get().settings.publicPort || 8787;
  if (server && serverState.port === port && !serverState.error) return;
  if (server) try { server.close(); } catch {}
  server = createPublicServer(store);
  serverState = { port, error: '' };
  server.on('error', (e) => {
    serverState.error = e.code === 'EADDRINUSE' ? T('Port {port} sudah dipakai program lain. Ganti port di Pengaturan.', { port }) : e.message;
    send('status:changed');
  });
  server.listen(port, '0.0.0.0', () => send('status:changed'));
  if (store.get().settings.tunnelEnabled) tunnel.start(port, store.get().settings.cloudflaredPath);
}

/** Nyalakan penjadwal, server layar publik, panel HP & pemeriksaan kesehatan (lisensi aktif). */
function startServices() {
  if (servicesOn) return;
  servicesOn = true;
  startServer();
  scheduler.start();
  admin.apply();
  if (!SELFTEST) health.start();
  send('status:changed');
}
/** Lisensi tidak aktif: hentikan semua suara & layanan. */
function stopServices() {
  if (!servicesOn) return;
  servicesOn = false;
  scheduler.stop();
  admin.stop();
  health.stop();
  if (tunnel) tunnel.stop();
  if (server) { try { server.close(); } catch {} }
  server = null;
  serverState = { port: 0, error: '' };
  send('player:stopAll');
  send('status:changed');
}

function startLicense() {
  // Uji otomatis (hanya dari source, bukan aplikasi terpasang) memakai kunci & server uji sendiri.
  const dev = !app.isPackaged;
  let publicKey = (dev && process.env.SUARA_LICENSE_PUBKEY) || LICENSE_CFG.PUBLIC_KEY;
  const apiBase = (dev && process.env.SUARA_LICENSE_API) || LICENSE_CFG.API_BASE;
  let testKit = null;
  if (SELFTEST && dev) {
    testKit = require('../tools/license-testkit')(app.getPath('userData'));
    publicKey = testKit.publicKey;
  }
  license = new License({
    dir: app.getPath('userData'),
    publicKey,
    apiBase: testKit ? testKit.apiBase : apiBase,
    version: app.getVersion(),
    machineId: testKit ? testKit.machineId : undefined,
    onChange: (st) => {
      if (st.active) {
        if (!servicesOn) eventlog.add('info', T('Lisensi aktif — layanan dinyalakan'));
        startServices();
      } else {
        if (servicesOn) eventlog.add('warn', T('Lisensi tidak aktif — adzan, jadwal & layar publik dihentikan'));
        stopServices();
      }
      send('license:changed', st);
    },
  });
  global.__mihrabLicenseTest = testKit;
  if (license.status().active) startServices();
  license.start();
}

function applyAutoLaunch(enabled) {
  if (process.platform === 'linux') {
    const dir = path.join(os.homedir(), '.config', 'autostart');
    const file = path.join(dir, 'suara-masjid.desktop');
    if (enabled) {
      const exec = process.env.APPIMAGE || process.execPath;
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Mihrab\nExec="${exec}" --hidden\nX-GNOME-Autostart-enabled=true\n`);
    } else if (fs.existsSync(file)) {
      fs.renameSync(file, file + '.nonaktif'); // tidak dihapus, cukup dinonaktifkan
    }
  } else {
    app.setLoginItemSettings({ openAtLogin: !!enabled, args: ['--hidden'] });
  }
}

function registerIpc() {
  ipcMain.handle('data:get', () => store.get());
  ipcMain.handle('data:set', (_e, key, value) => {
    const before = store.get().settings;
    if (key === 'settings') value = { ...value, adminPin: before.adminPin }; // PIN hanya diubah lewat admin:setPin
    if (key === 'location') value = { ...value, configured: true }; // pengguna sudah mengatur lokasi
    store.set(key, value);
    if (key === 'settings') {
      if (servicesOn && (before.adminEnabled !== value.adminEnabled || +before.adminPort !== +value.adminPort)) admin.apply();
      if (before.language !== value.language) applyAppLanguage();
      if (servicesOn && +before.publicPort !== +value.publicPort) startServer();
      if (before.tunnelEnabled !== value.tunnelEnabled || before.cloudflaredPath !== value.cloudflaredPath) {
        if (value.tunnelEnabled && servicesOn) tunnel.start(serverState.port, value.cloudflaredPath); else { tunnel.stop(); send('status:changed'); }
      }
      if (before.autoLaunch !== value.autoLaunch) applyAutoLaunch(value.autoLaunch);
    }
    return true;
  });
  ipcMain.handle('data:export', async () => {
    const r = await dialog.showSaveDialog(win, {
      title: T('Simpan cadangan pengaturan'),
      defaultPath: path.join(app.getPath('documents'), `mihrab-pengaturan-${ymd(new Date())}.json`),
      filters: [{ name: 'Pengaturan Mihrab', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return '';
    fs.writeFileSync(r.filePath, JSON.stringify(store.get(), null, 2));
    return r.filePath;
  });
  ipcMain.handle('data:import', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: T('Impor pengaturan'),
      properties: ['openFile'],
      filters: [{ name: 'Pengaturan Mihrab', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    let obj;
    try { obj = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch (e) { return { ok: false, error: T('File bukan JSON yang valid:') + ' ' + e.message }; }
    if (!obj || typeof obj !== 'object' || !(obj.location || obj.mosque || obj.adzan)) return { ok: false, error: T('File ini bukan pengaturan Mihrab.') };
    const before = store.get().settings;
    store.replaceAll(obj);
    const after = store.get().settings;
    if (servicesOn && +before.publicPort !== +after.publicPort) startServer();
    if (before.autoLaunch !== after.autoLaunch) applyAutoLaunch(after.autoLaunch);
    if (after.tunnelEnabled && servicesOn) tunnel.start(serverState.port, after.cloudflaredPath); else tunnel.stop();
    admin.logoutAll();
    if (servicesOn) admin.apply();
    applyAppLanguage();
    return { ok: true, file: r.filePaths[0] };
  });
  ipcMain.handle('files:pick', async (_e, opts = {}) => {
    const r = await dialog.showOpenDialog(win, {
      title: opts.title || T('Pilih file audio/video'),
      properties: opts.multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [{ name: 'Audio/Video', extensions: ['mp3', 'wav', 'mp4', 'm4a', 'ogg', 'webm'] }],
    });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('files:pickExe', async () => {
    const r = await dialog.showOpenDialog(win, { title: T('Pilih program cloudflared'), properties: ['openFile'] });
    return r.canceled ? '' : r.filePaths[0];
  });
  ipcMain.handle('files:exists', (_e, paths) => paths.map((p) => { try { return fs.existsSync(p); } catch { return false; } }));
  ipcMain.handle('prayer:range', (_e, startYmd, days, loc) => {
    const [y, m, d] = startYmd.split('-').map(Number);
    const out = [];
    for (let i = 0; i < days; i++) {
      const t = timesFor(loc || store.get().location, new Date(y, m - 1, d + i));
      out.push({ date: t.date, ...t.hhmm });
    }
    return out;
  });
  ipcMain.handle('prayer:methods', () => Object.fromEntries(Object.entries(METHODS).map(([k, v]) => [k, v.label])));
  ipcMain.handle('prayer:methodAdj', (_e, m) => methodAdjustments(m));
  ipcMain.handle('geo:search', async (_e, q) => {
    try { return { results: await geo.searchCity(q, I18N.lang) }; } catch (e) { return { error: e.message || String(e) }; }
  });
  ipcMain.handle('app:status', () => {
    const st = store.get().settings;
    const ch = parseHosts(st.customHosts);
    return {
    net: { hosts: ch.hosts, badHosts: ch.bad, badNets: parseNets(st.adminAllowNets).bad },
    version: app.getVersion(),
    port: serverState.port,
    serverError: serverState.error,
    lan: lanAddresses(serverState.port),
    lanInfo: lanInfo(serverState.port),
    tunnel: tunnel.info(),
    upcoming: scheduler.upcoming(36).slice(0, 8),
    dataFile: store.file,
    today: ymd(new Date()),
    admin: { ...admin.info(), hasPin: !!(store.get().settings.adminPin || {}).hash, lan: admin.info().running ? lanAddresses(admin.port) : [] },
    };
  });
  ipcMain.handle('admin:qr', (_e, url) => QRCode.toDataURL(String(url), { margin: 1, width: 220 }));
  ipcMain.handle('admin:setPin', (_e, pin) => {
    pin = String(pin || '');
    if (!/^\d{6,12}$/.test(pin)) return { ok: false, error: T('PIN harus 6–12 angka.') };
    store.set('settings', { ...store.get().settings, adminPin: hashPin(pin) });
    admin.logoutAll(); // HP yang sudah login harus login ulang dengan PIN baru
    if (servicesOn) admin.apply();
    return { ok: true, settings: store.get().settings };
  });
  ipcMain.handle('health:get', () => ({ report: health.report, clock: health.clock, audio: health.audio }));
  ipcMain.handle('health:check', () => health.checkAll());
  ipcMain.handle('health:log', (_e, limit) => eventlog.recent(Math.min(+limit || 300, 2000)));
  ipcMain.handle('health:open', (_e, what) => {
    if (process.platform !== 'win32') return false;
    const uri = { clock: 'ms-settings:dateandtime', power: 'ms-settings:powersleep', sound: 'ms-settings:sound' }[what];
    if (uri) shell.openExternal(uri);
    return !!uri;
  });
  ipcMain.on('health:audio', (_e, a) => health && health.setAudio(a));
  ipcMain.on('health:probeResult', (_e, id, res) => { const w = probeWaiters.get(id); if (w) { probeWaiters.delete(id); w(res); } });
  ipcMain.on('log:add', (_e, level, msg) => eventlog && eventlog.add(level === 'err' ? 'err' : 'info', String(msg).slice(0, 500)));
  ipcMain.handle('admin:logoutAll', () => { admin.logoutAll(); return true; });
  ipcMain.handle('app:openExternal', (_e, url) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  ipcMain.handle('phase:get', () => (scheduler ? scheduler.currentPhase() : null));
  ipcMain.handle('phase:end', () => { scheduler.endPhaseNow(); return true; });
  ipcMain.handle('iqamah:windows', (_e, startYmd, days) => {
    const [y, m, d] = startYmd.split('-').map(Number);
    const out = [];
    for (let i = 0; i < days; i++) {
      const day = new Date(y, m - 1, d + i);
      out.push({ date: ymd(day), windows: windowsFor(store.get(), day, timesFor(store.get().location, day)) });
    }
    return out;
  });
  const posterDir = () => path.join(path.dirname(store.file), 'posters');
  ipcMain.handle('posters:dir', () => posterDir());
  ipcMain.handle('posters:add', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: T('Pilih gambar poster'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Gambar', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }],
    });
    if (r.canceled) return [];
    fs.mkdirSync(posterDir(), { recursive: true });
    return r.filePaths.map((src) => {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const file = id + path.extname(src).toLowerCase();
      fs.copyFileSync(src, path.join(posterDir(), file)); // disalin: file asli tidak diubah
      return { id, file, title: path.basename(src).replace(/\.[^.]+$/, ''), from: '', to: '', enabled: true, added: Date.now() };
    });
  });
  // Gambar latar layar publik: satu file, disalin ke folder data/background.
  const bgDir = () => path.join(path.dirname(store.file), 'background');
  const dropBg = (file) => {
    if (!file) return;
    const full = path.normalize(path.join(bgDir(), String(file)));
    if (full.startsWith(bgDir() + path.sep) && fs.existsSync(full)) fs.unlinkSync(full); // hanya salinan milik aplikasi
  };
  ipcMain.handle('bg:dir', () => bgDir());
  ipcMain.handle('bg:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: T('Pilih gambar latar'),
      properties: ['openFile'],
      filters: [{ name: 'Gambar', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const src = r.filePaths[0];
    fs.mkdirSync(bgDir(), { recursive: true });
    const file = 'bg-' + Date.now().toString(36) + path.extname(src).toLowerCase();
    fs.copyFileSync(src, path.join(bgDir(), file)); // disalin: file asli tidak diubah
    const before = store.get().settings;
    store.set('settings', { ...before, publicBgFile: file, publicBgEnabled: true, publicBgAdded: Date.now() });
    dropBg(before.publicBgFile);
    return store.get().settings;
  });
  ipcMain.handle('bg:remove', () => {
    const before = store.get().settings;
    store.set('settings', { ...before, publicBgFile: '', publicBgEnabled: false, publicBgAdded: Date.now() });
    dropBg(before.publicBgFile);
    return store.get().settings;
  });
  ipcMain.handle('posters:remove', (_e, file) => {
    const full = path.normalize(path.join(posterDir(), String(file)));
    if (full.startsWith(posterDir()) && fs.existsSync(full)) fs.unlinkSync(full); // hanya salinan milik aplikasi
    return true;
  });
  ipcMain.handle('file:saveText', async (_e, defaultName, content) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), defaultName) });
    if (r.canceled || !r.filePath) return '';
    fs.writeFileSync(r.filePath, '\ufeff' + content); // BOM agar Excel membaca UTF-8
    return r.filePath;
  });
  ipcMain.handle('kas:summary', () => require('./kas').kasSummary({ ...store.get().kas, enabled: true }));
  ipcMain.handle('license:status', () => license.tick());
  ipcMain.handle('license:activate', (_e, code) => license.activate(code));
  ipcMain.handle('license:refresh', () => license.refresh());
  ipcMain.handle('license:deactivate', () => license.deactivate());
  ipcMain.handle('update:status', () => updater.status());
  ipcMain.handle('update:check', () => updater.check());
  ipcMain.handle('update:install', () => updater.install());
  ipcMain.on('player:state', (_e, state) => {
    playerBusy = !!(state && state.title);
    if (state) playerState = state;
    if (tray) tray.setToolTip(state && state.title ? `Mihrab — ${state.title}` : 'Mihrab');
  });
}

// Jangan sampai error tak terduga memunculkan dialog/menghentikan aplikasi di PC tanpa penjaga.
process.on('uncaughtException', (e) => { console.error(e); if (eventlog) eventlog.add('err', T('Kesalahan internal:') + ' ' + (e && e.message)); });
process.on('unhandledRejection', (e) => { console.error(e); if (eventlog) eventlog.add('err', T('Kesalahan internal:') + ' ' + (e && e.message)); });

app.on('second-instance', () => {
  if (win) { win.show(); win.focus(); }
});

app.whenReady().then(() => {
  store = new Store(app.getPath('userData'));
  if (store.isNew && !SELFTEST) firstRunDefaults();
  I18N.lang = I18N.norm(store.get().settings.language);
  eventlog = new EventLog(app.getPath('userData'));
  eventlog.add('info', T('Aplikasi dimulai (versi {v})', { v: app.getVersion() }));
  tunnel = new Tunnel(() => send('status:changed'));
  registerIpc();
  createWindow();
  createTray();
  scheduler = new Scheduler(store, (level, payload) => {
    eventlog.add('info', T('Diputar otomatis:') + ' ' + payload.title);
    send('player:trigger', level, payload);
  }, (ph) => send('phase:changed', ph));
  admin = new AdminServer({
    store,
    version: app.getVersion(),
    posterDir: () => path.join(path.dirname(store.file), 'posters'),
    control: (c) => send('admin:control', c),
    playerState: () => playerState,
    phase: () => scheduler.currentPhase(),
    endPhase: () => scheduler.endPhaseNow(),
    upcoming: () => scheduler.upcoming(24).slice(0, 6),
    health: () => (health ? { level: health.report.level, items: health.report.items.filter((i) => i.level === 'err' || i.level === 'warn') } : null),
    notify: (key) => send('data:changed', key, store.get()[key]),
    onStatus: () => send('status:changed'),
  });
  health = new Health({
    store,
    log: eventlog,
    posterDir: () => path.join(path.dirname(store.file), 'posters'),
    servers: () => ({ publicError: serverState.error, adminError: admin.info().error }),
    upcomingBetween: (a, b) => scheduler.between(a, b),
    // File adzan diuji di tampilan (Chromium) — pemutar yang sama yang nanti memutarnya.
    probeMedia: (paths) => new Promise((resolve) => {
      const id = ++probeSeq;
      const t = setTimeout(() => { probeWaiters.delete(id); resolve({}); }, 30000);
      probeWaiters.set(id, (r) => { clearTimeout(t); resolve(r || {}); });
      send('health:probe', id, paths);
    }),
    onChange: (report, newProblem) => {
      send('health:changed', report);
      if (tray) tray.setToolTip(report.level === 'err' ? 'Mihrab — ⚠ ' + T('perlu dicek') : 'Mihrab');
      if (newProblem && !SELFTEST && Notification.isSupported()) {
        const n = new Notification({ title: 'Mihrab: ' + T('perlu dicek'), body: report.items.filter((i) => i.level === 'err').map((i) => i.title).join('\n'), icon: ICON });
        n.on('click', () => { win.show(); win.focus(); send('nav:tab', 'home'); });
        n.show();
      }
    },
  });
  startLicense();
  let suspendedAt = 0;
  powerMonitor.on('suspend', () => { suspendedAt = Date.now(); eventlog.add('warn', T('PC masuk mode tidur')); });
  powerMonitor.on('resume', () => {
    if (suspendedAt) health.noteSleep(suspendedAt, Date.now());
    suspendedAt = 0;
    setTimeout(() => health.checkAll(), 15000); // jaringan biasanya perlu beberapa detik setelah bangun
  });
  updater = new Updater({
    app,
    store,
    // Sibuk = ada yang diputar, atau ada adzan/jadwal dalam beberapa menit ke depan.
    isBusy: (hours) => playerBusy || scheduler.upcoming(hours).length > 0,
    beforeInstall: () => { quitting = true; if (tunnel) tunnel.stop(); },
    onChange: (st) => send('update:changed', st),
  });
  if (!SELFTEST) updater.start();
  powerSaveBlocker.start('prevent-app-suspension'); // cegah aplikasi ditidurkan agar adzan tidak terlewat
  if (process.argv.includes('--hidden') && store.get().settings.closeToTray) win.once('ready-to-show', () => win.hide());
  else win.once('ready-to-show', () => win.show());
  if (SELFTEST) {
    win.webContents.once('did-finish-load', async () => {
      try {
        const res = await require('../tools/selftest')(win, store, { license, testKit: global.__mihrabLicenseTest, services: () => servicesOn });
        process.exitCode = res.every((r) => r.ok) ? 0 : 1;
      } catch (e) {
        console.error(e);
        process.exitCode = 2;
      }
      quitting = true;
      app.quit();
    });
  }
});

app.on('before-quit', () => {
  quitting = true;
  if (tunnel) tunnel.stop();
});
app.on('window-all-closed', () => app.quit());
