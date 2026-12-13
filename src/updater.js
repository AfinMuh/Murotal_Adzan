// Pembaruan otomatis (electron-updater).
// Sumber update: settings.updateUrl (server/URL biasa berisi latest.yml + installer) jika diisi,
// selain itu "suaraUpdate" di package.json (mis. GitHub Releases).
// Update diunduh diam-diam lalu dipasang saat aplikasi sedang senggang
// (tidak ada yang diputar dan tidak ada adzan/jadwal dalam 20 menit ke depan).
const fs = require('fs');
const path = require('path');

const CHECK_EVERY_MS = 6 * 3600 * 1000;
const FIRST_CHECK_MS = 60 * 1000;
const QUIET_WINDOW_H = 20 / 60;
const DRYRUN = process.env.SUARA_UPDATE_DRYRUN === '1'; // uji: cek & unduh saja, tidak memasang

class Updater {
  constructor({ app, store, isBusy, beforeInstall, onChange }) {
    this.app = app;
    this.store = store;
    this.isBusy = isBusy;
    this.beforeInstall = beforeInstall;
    this.onChange = onChange;
    this.au = null;
    this.s = { state: 'idle', current: app.getVersion(), available: '', progress: 0, error: '', lastCheck: 0, supported: true, reason: '' };
    this.timers = [];
  }

  status() { return { ...this.s, configured: !!this.feed() }; }
  set(patch) {
    Object.assign(this.s, patch);
    if (DRYRUN) console.log('[update]', JSON.stringify(this.status()));
    this.onChange && this.onChange(this.status());
  }

  feed() {
    const url = (this.store.get().settings.updateUrl || '').trim();
    if (url) return { provider: 'generic', url: url.replace(/\/?$/, '/') };
    try {
      const pkg = require('../package.json');
      return pkg.suaraUpdate || null;
    } catch { return null; }
  }

  detectSupport() {
    if (!this.app.isPackaged) return 'Mode pengembangan — update otomatis hanya di versi terpasang.';
    if (process.env.PORTABLE_EXECUTABLE_DIR) return 'Versi Portable tidak bisa update otomatis. Pakai versi Setup (installer).';
    if (process.platform === 'linux') {
      const pkgType = path.join(process.resourcesPath, 'package-type');
      if (!process.env.APPIMAGE && !fs.existsSync(pkgType)) return 'Versi .tar.gz tidak bisa update otomatis. Pakai AppImage atau .deb.';
    }
    if (!['win32', 'linux'].includes(process.platform)) return 'Sistem operasi ini belum didukung.';
    return '';
  }

  start() {
    const reason = this.detectSupport();
    if (reason) { this.set({ supported: false, reason, state: 'tidak-didukung' }); return; }
    this.au = require('electron-updater').autoUpdater;
    this.au.autoDownload = true;
    this.au.autoInstallOnAppQuit = true;
    this.au.logger = null;
    this.au.on('checking-for-update', () => this.set({ state: 'memeriksa', error: '' }));
    this.au.on('update-not-available', () => this.set({ state: 'terbaru', lastCheck: Date.now() }));
    this.au.on('update-available', (i) => this.set({ state: 'mengunduh', available: i.version, progress: 0, lastCheck: Date.now() }));
    this.au.on('download-progress', (p) => this.set({ state: 'mengunduh', progress: Math.round(p.percent || 0) }));
    this.au.on('update-downloaded', (i) => { this.set({ state: 'siap', available: i.version, progress: 100 }); this.tryAutoInstall(); });
    this.au.on('error', (e) => this.set({ state: 'gagal', error: friendly(e), lastCheck: Date.now() }));

    this.timers.push(setTimeout(() => this.auto(), DRYRUN ? 3000 : FIRST_CHECK_MS));
    this.timers.push(setInterval(() => this.auto(), CHECK_EVERY_MS));
    this.timers.push(setInterval(() => this.tryAutoInstall(), 60 * 1000));
  }

  auto() { if (this.store.get().settings.autoUpdate) this.check(); }

  async check() {
    if (!this.au) return this.status();
    if (['memeriksa', 'mengunduh'].includes(this.s.state)) return this.status();
    if (this.s.state === 'siap') return this.status();
    const feed = this.feed();
    if (!feed) { this.set({ state: 'belum-diatur', error: '' }); return this.status(); }
    try {
      this.au.setFeedURL(feed);
      await this.au.checkForUpdates();
    } catch (e) {
      this.set({ state: 'gagal', error: friendly(e), lastCheck: Date.now() });
    }
    return this.status();
  }

  tryAutoInstall() {
    if (DRYRUN || this.s.state !== 'siap' || !this.store.get().settings.autoUpdate) return;
    if (this.isBusy(QUIET_WINDOW_H)) return; // tunggu sampai senggang
    this.install();
  }

  install() {
    if (!this.au || this.s.state !== 'siap') return false;
    this.beforeInstall && this.beforeInstall();
    setImmediate(() => this.au.quitAndInstall(true, true)); // senyap, lalu buka lagi aplikasinya
    return true;
  }
}

function friendly(e) {
  const m = String((e && e.message) || e);
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|net::ERR/i.test(m)) return 'Tidak bisa terhubung ke server update (cek internet).';
  if (/404/.test(m)) return 'File update tidak ditemukan di server (404). Cek alamat atau apakah rilis sudah diunggah.';
  return m.split('\n')[0].slice(0, 300);
}

module.exports = { Updater };
