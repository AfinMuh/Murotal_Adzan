// Lisensi Mihrab: aplikasi baru bisa dipakai setelah diaktifkan dengan kode dari Sendora.
// Server menandatangani token (Ed25519); di sini hanya diverifikasi dengan kunci publik,
// jadi token tidak bisa dibuat sendiri. Kontrak API: docs/sendora-license-server.md.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const OFFLINE_GRACE_DAYS = 30; // PC boleh tidak tersambung ke server selama ini
const REFRESH_HOURS = 12; // cek ke server tiap sekian jam
const WARN_DAYS = 14; // peringatan di Beranda menjelang habis
const DAY = 86400;
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

const b64uDecode = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** ID mesin dari sistem operasi (tidak berubah saat aplikasi dipasang ulang), di-hash agar tidak terbaca. */
function rawMachineId() {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      const m = out.match(/MachineGuid\s+REG_SZ\s+([\w-]+)/i);
      if (m) return m[1];
    } else {
      for (const f of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
        if (fs.existsSync(f)) { const v = fs.readFileSync(f, 'utf8').trim(); if (v) return v; }
      }
    }
  } catch { /* jatuh ke cadangan di bawah */ }
  const macs = Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal && i.mac && i.mac !== '00:00:00:00:00:00').map((i) => i.mac).sort();
  return os.hostname() + '|' + (macs[0] || '');
}

class License {
  /**
   * @param {object} o
   * @param {string} o.dir        folder data aplikasi (license.json disimpan di sini)
   * @param {string} o.publicKey  kunci publik Ed25519 (base64, 32 byte)
   * @param {string} o.apiBase    alamat API, diakhiri "/"
   * @param {string} o.version    versi aplikasi
   * @param {Function} o.onChange dipanggil (status) saat status lisensi berubah
   * @param {string} [o.machineId] hanya untuk uji
   */
  constructor(o) {
    this.file = path.join(o.dir, 'license.json');
    this.apiBase = o.apiBase;
    this.version = o.version;
    this.onChange = o.onChange || (() => {});
    this.machineId = o.machineId || crypto.createHash('sha256').update('mihrab:' + rawMachineId()).digest('hex');
    this.key = null;
    try { if (o.publicKey) this.key = crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(o.publicKey, 'base64')]), format: 'der', type: 'spki' }); } catch { this.key = null; }
    this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch { this.data = {}; }
    this.lastError = '';
    this.timer = null;
    this.last = this.status();
  }

  save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2)); } catch { /* disk penuh dll. — status tetap di memori */ }
  }

  /** Periksa token: tanda tangan, PC, masa aktif, batas offline, jam mundur. */
  verify(token, nowS = Math.floor(Date.now() / 1000)) {
    if (!this.key) return { ok: false, reason: 'no_key' };
    if (!token) return { ok: false, reason: 'none' };
    const parts = String(token).split('.');
    if (parts.length !== 2) return { ok: false, reason: 'bad_token' };
    let body, p;
    try {
      body = b64uDecode(parts[0]);
      if (!crypto.verify(null, body, this.key, b64uDecode(parts[1]))) return { ok: false, reason: 'bad_token' };
      p = JSON.parse(body.toString('utf8'));
    } catch { return { ok: false, reason: 'bad_token' }; }
    if (!p || p.v !== 1) return { ok: false, reason: 'bad_token' };
    if (p.mid !== this.machineId) return { ok: false, reason: 'machine_mismatch', payload: p };
    if (p.exp != null && nowS >= +p.exp) return { ok: false, reason: 'license_expired', payload: p };
    const seen = +this.data.lastSeen || 0;
    if (seen && nowS < seen - DAY) return { ok: false, reason: 'clock_back', payload: p };
    if (nowS - (+p.chk || 0) > OFFLINE_GRACE_DAYS * DAY) return { ok: false, reason: 'offline_too_long', payload: p };
    return { ok: true, payload: p };
  }

  status() {
    const nowS = Math.floor(Date.now() / 1000);
    const r = this.verify(this.data.token, nowS);
    const p = r.payload || {};
    const daysLeft = p.exp != null && p.exp ? Math.max(0, Math.ceil((+p.exp - nowS) / DAY)) : null;
    return {
      active: r.ok,
      reason: r.ok ? '' : (this.data.revoked || r.reason),
      configured: !!this.key,
      customer: p.cus || '',
      code: p.code || '',
      expiresAt: p.exp ? +p.exp * 1000 : null,
      daysLeft,
      warn: r.ok && daysLeft != null && daysLeft <= WARN_DAYS,
      lastCheck: (+this.data.lastCheck || 0) * 1000,
      machineId: this.machineId.slice(0, 4) + '-' + this.machineId.slice(4, 8) + '-' + this.machineId.slice(8, 12),
      error: this.lastError,
    };
  }

  /** Hitung ulang status; beri tahu bila berubah. */
  tick() {
    const nowS = Math.floor(Date.now() / 1000);
    const st = this.status();
    if (st.active && nowS > (+this.data.lastSeen || 0)) { this.data.lastSeen = nowS; this.save(); }
    const changed = st.active !== this.last.active || st.reason !== this.last.reason || st.expiresAt !== this.last.expiresAt || st.error !== this.last.error || st.customer !== this.last.customer;
    this.last = st;
    if (changed) this.onChange(st);
    return st;
  }

  async call(endpoint, body) {
    if (!this.key) return { ok: false, error: 'no_key' };
    let res;
    try {
      res = await fetch(this.apiBase + endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mihrab/' + this.version },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
    } catch { return { ok: false, error: 'network', soft: true }; }
    let j = {};
    try { j = await res.json(); } catch { j = {}; }
    if (res.ok && j.token) return { ok: true, token: j.token, body: j };
    if (res.ok) return { ok: true, body: j };
    // 5xx, 429 (rate limit) / respons aneh = server gangguan → jangan mengunci aplikasi.
    return { ok: false, error: j.error || 'server', message: j.message || '', soft: res.status >= 500 || res.status === 429 || !j.error };
  }

  /** Aktivasi dengan kode dari Sendora. */
  async activate(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return { ok: false, error: 'bad_request' };
    const r = await this.call('activate', { code: clean, machine_id: this.machineId, machine_name: os.hostname(), platform: process.platform, app_version: this.version });
    if (!r.ok) { this.lastError = r.error; this.tick(); return r; }
    const v = this.verify(r.token);
    if (!v.ok) { this.lastError = v.reason; this.tick(); return { ok: false, error: v.reason }; }
    this.data = { token: r.token, lastCheck: Math.floor(Date.now() / 1000), lastSeen: Math.floor(Date.now() / 1000) };
    this.lastError = '';
    this.save();
    return { ok: true, status: this.tick() };
  }

  /** Cek ke server: ambil token baru (perpanjangan) atau kunci bila dicabut/habis. */
  async refresh() {
    if (!this.data.token) return this.tick();
    const r = await this.call('validate', { token: this.data.token, machine_id: this.machineId, app_version: this.version });
    if (r.ok && r.token && this.verify(r.token).ok) {
      this.data.token = r.token;
      this.data.lastCheck = Math.floor(Date.now() / 1000);
      delete this.data.revoked;
      this.lastError = '';
      this.save();
    } else if (r.ok && r.token) {
      // Token baru dari server ditolak di sini (mis. sudah habis): pakai alasan itu.
      this.data.token = r.token;
      this.save();
    } else if (!r.soft && r.error && r.error !== 'no_key') {
      // Dicabut, dilepas, habis, dll. → kunci sekarang juga.
      this.data.revoked = r.error;
      delete this.data.token;
      this.lastError = r.error;
      this.save();
    } else {
      this.lastError = r.error === 'network' ? 'network' : '';
    }
    return this.tick();
  }

  /** Lepas lisensi dari PC ini (agar bisa dipakai di PC lain). */
  async deactivate() {
    if (this.data.token) {
      const r = await this.call('deactivate', { token: this.data.token, machine_id: this.machineId });
      if (!r.ok && r.soft) return { ok: false, error: r.error };
    }
    this.data = { lastSeen: this.data.lastSeen };
    this.lastError = '';
    this.save();
    return { ok: true, status: this.tick() };
  }

  start() {
    this.tick();
    this.refresh().catch(() => {});
    let n = 0;
    this.timer = setInterval(() => {
      n++;
      if (n % (REFRESH_HOURS * 60) === 0) this.refresh().catch(() => {});
      else this.tick();
    }, 60000);
  }

  stop() { clearInterval(this.timer); }
}

module.exports = { License, OFFLINE_GRACE_DAYS };
