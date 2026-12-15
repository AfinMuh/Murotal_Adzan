// Panel admin lewat HP: server terpisah (port sendiri), hanya untuk jaringan lokal/Tailscale,
// dilindungi PIN. Tunnel internet TIDAK pernah diarahkan ke server ini.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ymd, timesFor, NAMES } = require('./prayer');
const { kasSummary } = require('./kas');
const I18N = require('./i18n');
const { parseNets, inNet, pcNets } = require('./netaddr');

const ADMIN_DIR = path.join(__dirname, '..', 'admin');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const IMG_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const SESSION_DAYS = 30;
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;
const COOKIE = 'sm_admin';

// ---------- PIN ----------
function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') };
}
function checkPin(pin, stored) {
  if (!stored || !stored.salt || !stored.hash) return false;
  const a = Buffer.from(hashPin(pin, stored.salt).hash, 'hex');
  const b = Buffer.from(stored.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Alamat yang boleh mengakses: localhost, jaringan lokal, Tailscale (100.64.0.0/10), IPv6 lokal.
function isLocalAddress(addr) {
  const a = String(addr || '').replace(/^::ffff:/, '');
  if (a === '127.0.0.1' || a === '::1') return true;
  const m = a.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
  if (m) {
    const [x, y] = [+m[1], +m[2]];
    return x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127) || (x === 169 && y === 254);
  }
  return /^(fe80|fc|fd)/i.test(a);
}

/**
 * Boleh membuka panel HP? Jaringan lokal biasa, jaringan yang sama dengan PC ini
 * (mis. hotel yang memakai IP publik di jaringan dalamnya), atau rentang yang diizinkan di Pengaturan.
 */
function isAllowedClient(addr, allowNets, ownNets = pcNets()) {
  if (isLocalAddress(addr)) return true;
  const a = String(addr || '').replace(/^::ffff:/, '');
  return ownNets.some((c) => inNet(a, c)) || parseNets(allowNets).nets.some((c) => inNet(a, c));
}

class AdminServer {
  /**
   * deps: { store, posterDir(), control(cmd), playerState(), phase(), endPhase(), upcoming(), notify(key), version }
   */
  constructor(deps) {
    this.d = deps;
    this.sessions = new Map(); // token -> expiry ms
    this.fails = new Map(); // ip -> {n, until}
    this.server = null;
    this.port = 0;
    this.error = '';
  }

  info() { return { running: !!this.server && !this.error, port: this.port, error: this.error, sessions: this.sessions.size }; }

  /** Nyalakan/matikan sesuai pengaturan. */
  apply() {
    const s = this.d.store.get().settings;
    const want = !!s.adminEnabled && !!(s.adminPin && s.adminPin.hash);
    const port = +s.adminPort || 8788;
    if (!want) return this.stop();
    if (this.server && this.port === port && !this.error) return;
    this.stop();
    this.port = port;
    this.error = '';
    this.server = http.createServer((req, res) => this.handle(req, res).catch((e) => {
      if (!res.headersSent) this.json(res, 500, { error: require('./i18n').t('Kesalahan server:') + ' ' + e.message });
    }));
    this.server.on('error', (e) => {
      this.error = e.code === 'EADDRINUSE' ? require('./i18n').t('Port {port} sudah dipakai program lain.', { port }) : e.message;
      this.d.onStatus && this.d.onStatus();
    });
    this.server.listen(port, '0.0.0.0', () => this.d.onStatus && this.d.onStatus());
  }

  stop() {
    if (this.server) { try { this.server.close(); } catch {} }
    this.server = null;
    this.error = '';
  }

  logoutAll() { this.sessions.clear(); }

  // ---------- util HTTP ----------
  json(res, code, obj, headers = {}) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(obj));
  }
  readBody(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > limit) { reject(Object.assign(new Error('Ukuran data terlalu besar'), { status: 413 })); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }
  async readJson(req) {
    const buf = await this.readBody(req, 200 * 1024);
    try { return JSON.parse(buf.toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Data tidak valid'), { status: 400 }); }
  }
  token(req) {
    const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
    if (!m) return null;
    const exp = this.sessions.get(m[1]);
    if (!exp || exp < Date.now()) { this.sessions.delete(m[1]); return null; }
    return m[1];
  }

  // ---------- routing ----------
  async handle(req, res) {
    const ip = req.socket.remoteAddress;
    if (!isAllowedClient(ip, this.d.store.get().settings.adminAllowNets)) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('Hanya dari jaringan masjid'); }
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;

    if (p === '/i18n.js') return this.static('/../src/i18n.js', res, path.join(__dirname, 'i18n.js'));
    if (!p.startsWith('/api/')) return this.static(p, res);

    // Perlindungan CSRF: semua perubahan wajib JSON/gambar dari halaman ini sendiri.
    if (req.method !== 'GET' && req.headers['x-suara-masjid'] !== '1') return this.json(res, 403, { error: 'Permintaan ditolak' });

    if (p === '/api/login' && req.method === 'POST') return this.login(req, res, ip);
    if (p === '/api/lang' && req.method === 'GET') {
      const st = this.d.store.get().settings;
      return this.json(res, 200, { lang: st.language || 'en', theme: ['kaca', 'neon', 'bento'].includes(st.appTheme) ? st.appTheme : 'gelap' });
    }
    if (p === '/api/logout' && req.method === 'POST') {
      const t = this.token(req);
      if (t) this.sessions.delete(t);
      return this.json(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict` });
    }
    if (!this.token(req)) return this.json(res, 401, { error: 'Perlu login' });

    try {
      return await this.api(req, res, url, p);
    } catch (e) {
      return this.json(res, e.status || 500, { error: e.message });
    }
  }

  static(p, res, fixed) {
    const file = p === '/' ? '/index.html' : p;
    const full = fixed || path.normalize(path.join(ADMIN_DIR, file));
    if (!(fixed || full.startsWith(ADMIN_DIR)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); return res.end('Tidak ditemukan'); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'",
    });
    fs.createReadStream(full).pipe(res);
  }

  async login(req, res, ip) {
    const f = this.fails.get(ip) || { n: 0, until: 0 };
    if (f.until > Date.now()) return this.json(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi {n} menit lagi.', vars: { n: Math.ceil((f.until - Date.now()) / 60000) } });
    const body = await this.readJson(req).catch(() => ({}));
    await new Promise((r) => setTimeout(r, 400)); // perlambat tebakan
    if (!checkPin(body.pin, this.d.store.get().settings.adminPin)) {
      f.n += 1;
      if (f.n >= MAX_FAILS) { f.until = Date.now() + LOCK_MS; f.n = 0; }
      this.fails.set(ip, f);
      return this.json(res, 401, { error: f.until > Date.now() ? 'PIN salah. Login dikunci 5 menit.' : 'PIN salah.' });
    }
    this.fails.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, Date.now() + SESSION_DAYS * 86400000);
    return this.json(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE}=${token}; Max-Age=${SESSION_DAYS * 86400}; Path=/; HttpOnly; SameSite=Strict` });
  }

  update(key, fn) {
    const store = this.d.store;
    const val = structuredClone(store.get()[key]);
    fn(val);
    store.set(key, val);
    this.d.notify(key);
    return val;
  }

  async api(req, res, url, p) {
    const { store } = this.d;
    const data = store.get();
    const M = req.method;
    let m;

    if (p === '/api/state' && M === 'GET') {
      const t = timesFor(data.location, new Date());
      return this.json(res, 200, {
        mosque: data.mosque.name, version: this.d.version, today: ymd(new Date()),
        times: t.hhmm, names: NAMES,
        player: this.d.playerState(), phase: this.d.phase(), upcoming: this.d.upcoming(),
        runningText: data.mosque.runningText,
        lang: data.settings.language || 'en',
        timeFormat: data.settings.timeFormat === '12' ? '12' : '24',
        currency: data.kas.currency || 'IDR',
        murotal: { count: data.murotal.playlist.length },
        schedules: (data.schedules || []).map((s) => ({ id: s.id, name: s.name, enabled: !!s.enabled })),
        kasEnabled: !!data.kas.enabled,
        health: this.d.health ? this.d.health() : null,
      });
    }

    if (p === '/api/control' && M === 'POST') {
      const b = await this.readJson(req);
      if (b.cmd === 'end-phase') this.d.endPhase();
      else if (b.cmd === 'schedule-play') {
        const s = data.schedules.find((x) => x.id === b.id);
        if (!s) return this.json(res, 404, { error: 'Jadwal tidak ditemukan' });
        this.d.control({ cmd: 'trigger', level: 2, payload: { title: s.name, items: s.files.map((f) => ({ ...f, volume: s.volume ?? 100 })) } });
      } else if (['murotal-play', 'murotal-toggle', 'murotal-next', 'stop', 'stop-all'].includes(b.cmd)) {
        this.d.control({ cmd: b.cmd, level: +b.level || 0 });
      } else return this.json(res, 400, { error: 'Perintah tidak dikenal' });
      return this.json(res, 200, { ok: true });
    }

    if ((m = p.match(/^\/api\/schedules\/([\w-]+)$/)) && M === 'POST') {
      const b = await this.readJson(req);
      let found = false;
      this.update('schedules', (list) => { const s = list.find((x) => x.id === m[1]); if (s) { s.enabled = !!b.enabled; found = true; } });
      return this.json(res, found ? 200 : 404, found ? { ok: true } : { error: 'Jadwal tidak ditemukan' });
    }

    if (p === '/api/running-text' && M === 'POST') {
      const b = await this.readJson(req);
      this.update('mosque', (mo) => { mo.runningText = String(b.text || '').slice(0, 2000); });
      return this.json(res, 200, { ok: true });
    }

    if (p === '/api/khotbah' && M === 'GET') {
      const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month')) ? url.searchParams.get('month') : ymd(new Date()).slice(0, 7);
      const [y, mo] = month.split('-').map(Number);
      const out = [];
      for (let d = new Date(y, mo - 1, 1); d.getMonth() === mo - 1; d.setDate(d.getDate() + 1)) {
        if (d.getDay() === 5) out.push({ date: ymd(d), ...(data.khotbah[ymd(d)] || {}) });
      }
      return this.json(res, 200, { month, fridays: out });
    }
    if (p === '/api/khotbah' && M === 'POST') {
      const b = await this.readJson(req);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || new Date(b.date + 'T12:00').getDay() !== 5) return this.json(res, 400, { error: 'Tanggal harus hari Jumat' });
      this.update('khotbah', (k) => {
        const v = {};
        for (const f of ['khatib', 'imam', 'muadzin', 'tema']) if (String(b[f] || '').trim()) v[f] = String(b[f]).trim().slice(0, 200);
        if (Object.keys(v).length) k[b.date] = v; else delete k[b.date];
      });
      return this.json(res, 200, { ok: true });
    }

    if (p === '/api/kas' && M === 'GET') {
      const items = data.kas.items.slice().reverse().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 60);
      return this.json(res, 200, { enabled: !!data.kas.enabled, currency: data.kas.currency || 'IDR', summary: kasSummary({ ...data.kas, enabled: true }), items });
    }
    if (p === '/api/kas' && M === 'POST') {
      const b = await this.readJson(req);
      const mul = 10 ** I18N.cur(data.kas.currency).dec; // sen hanya untuk mata uang yang memakainya
      const amount = Math.round(Math.abs(+b.amount || 0) * mul) / mul;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !String(b.desc || '').trim() || !amount) return this.json(res, 400, { error: 'Lengkapi tanggal, keterangan, dan jumlah' });
      const item = { id: crypto.randomBytes(5).toString('hex'), date: b.date, desc: String(b.desc).trim().slice(0, 200), type: b.type === 'out' ? 'out' : 'in', amount };
      this.update('kas', (k) => { k.items.push(item); });
      return this.json(res, 200, { ok: true, item });
    }
    if ((m = p.match(/^\/api\/kas\/([\w-]+)$/)) && M === 'DELETE') {
      let found = false;
      this.update('kas', (k) => { const i = k.items.findIndex((x) => x.id === m[1]); if (i >= 0) { k.items.splice(i, 1); found = true; } });
      return this.json(res, found ? 200 : 404, found ? { ok: true } : { error: 'Transaksi tidak ditemukan' });
    }

    if (p === '/api/posters' && M === 'GET') {
      return this.json(res, 200, { posters: (data.slides.posters || []).map((x) => ({ ...x, img: `/api/poster-img/${x.id}?v=${x.added || 0}` })) });
    }
    if ((m = p.match(/^\/api\/poster-img\/([\w-]+)$/)) && M === 'GET') {
      const x = (data.slides.posters || []).find((q) => q.id === m[1]);
      const full = x && path.normalize(path.join(this.d.posterDir(), x.file));
      if (!full || !full.startsWith(this.d.posterDir()) || !fs.existsSync(full)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' }[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'private, max-age=86400' });
      return fs.createReadStream(full).pipe(res);
    }
    if (p === '/api/posters' && M === 'POST') {
      const ext = IMG_TYPES[String(req.headers['content-type'] || '').split(';')[0]];
      if (!ext) return this.json(res, 415, { error: 'Hanya gambar JPG, PNG, WEBP, atau GIF' });
      const buf = await this.readBody(req, 25 * 1024 * 1024);
      if (!buf.length) return this.json(res, 400, { error: 'Gambar kosong' });
      const id = Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
      fs.mkdirSync(this.d.posterDir(), { recursive: true });
      fs.writeFileSync(path.join(this.d.posterDir(), id + ext), buf);
      let title = 'Poster dari HP';
      try { title = decodeURIComponent(String(req.headers['x-filename'] || '')).replace(/\.[^.]+$/, '').slice(0, 120) || title; } catch {}
      const poster = { id, file: id + ext, title, from: '', to: '', enabled: true, added: Date.now() };
      this.update('slides', (sl) => { sl.posters.push(poster); });
      return this.json(res, 200, { ok: true, poster });
    }
    if ((m = p.match(/^\/api\/posters\/([\w-]+)$/))) {
      if (M === 'POST') {
        const b = await this.readJson(req);
        let found = false;
        this.update('slides', (sl) => {
          const x = sl.posters.find((q) => q.id === m[1]);
          if (!x) return;
          found = true;
          if ('enabled' in b) x.enabled = !!b.enabled;
          for (const f of ['from', 'to']) if (f in b) x[f] = /^\d{4}-\d{2}-\d{2}$/.test(b[f]) ? b[f] : '';
          if ('title' in b) x.title = String(b.title || '').slice(0, 120);
        });
        return this.json(res, found ? 200 : 404, found ? { ok: true } : { error: 'Poster tidak ditemukan' });
      }
      if (M === 'DELETE') {
        let gone = null;
        this.update('slides', (sl) => { const i = sl.posters.findIndex((q) => q.id === m[1]); if (i >= 0) [gone] = sl.posters.splice(i, 1); });
        if (!gone) return this.json(res, 404, { error: 'Poster tidak ditemukan' });
        const full = path.normalize(path.join(this.d.posterDir(), gone.file));
        if (full.startsWith(this.d.posterDir()) && fs.existsSync(full)) fs.unlinkSync(full); // salinan milik aplikasi
        return this.json(res, 200, { ok: true });
      }
    }

    return this.json(res, 404, { error: 'Tidak ditemukan' });
  }
}

module.exports = { AdminServer, hashPin, checkPin, isLocalAddress, isAllowedClient };
