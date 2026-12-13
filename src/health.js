// Pemeriksaan keandalan: jam PC vs jam internet (NTP), file adzan/murotal/jadwal,
// speaker, ruang disk, server, PC sempat tidur. Hasilnya ditampilkan di Beranda & panel HP.
const dgram = require('dgram');
const fs = require('fs');
const path = require('path');
const { PRAYERS } = require('./store');
const { NAMES, ymd, hm } = require('./prayer');

const NTP_SERVERS = ['id.pool.ntp.org', 'time.cloudflare.com', 'time.google.com', 'time.windows.com'];
const NTP_EPOCH = 2208988800; // detik 1900 → 1970
const CLOCK_WARN_MS = 30 * 1000;
const CLOCK_ERR_MS = 90 * 1000;

/** Satu permintaan SNTP. Hasil: selisih (ms) = jam server − jam PC. */
function sntp(host, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket('udp4');
    const msg = Buffer.alloc(48);
    msg[0] = 0x1b; // LI=0, VN=3, Mode=3 (client)
    let t0;
    const done = (err, val) => { clearTimeout(timer); try { sock.close(); } catch {} err ? reject(err) : resolve(val); };
    const timer = setTimeout(() => done(new Error('waktu habis')), timeoutMs);
    sock.on('error', (e) => done(e));
    sock.on('message', (buf) => {
      const t3 = Date.now();
      if (buf.length < 48) return done(new Error('balasan tidak valid'));
      const read = (o) => (buf.readUInt32BE(o) - NTP_EPOCH) * 1000 + Math.round((buf.readUInt32BE(o + 4) * 1000) / 2 ** 32);
      const t1 = read(32); // server terima
      const t2 = read(40); // server kirim
      if (!buf.readUInt32BE(40)) return done(new Error('server belum sinkron'));
      done(null, Math.round(((t1 - t0) + (t2 - t3)) / 2));
    });
    t0 = Date.now();
    sock.send(msg, 0, 48, 123, host, (e) => e && done(e));
  });
}

/** Cadangan bila UDP 123 diblokir: header Date dari server HTTPS (presisi ±1 detik). */
async function httpDateOffset() {
  const t0 = Date.now();
  const r = await fetch('https://www.cloudflare.com/cdn-cgi/trace', { method: 'HEAD', signal: AbortSignal.timeout(6000) });
  const t1 = Date.now();
  const d = Date.parse(r.headers.get('date'));
  if (!d) throw new Error('tanpa header Date');
  return Math.round(d + 500 - (t0 + t1) / 2);
}

async function measureClock() {
  for (const host of NTP_SERVERS) {
    try { return { offsetMs: await sntp(host), source: host }; } catch {}
  }
  try { return { offsetMs: await httpDateOffset(), source: 'https' }; } catch {}
  return null;
}

function fmtOffset(ms) {
  const s = Math.round(Math.abs(ms) / 1000);
  const t = s >= 3600 ? `${Math.floor(s / 3600)} jam ${Math.round((s % 3600) / 60)} menit` : s >= 60 ? `${Math.floor(s / 60)} menit ${s % 60} detik` : `${s} detik`;
  return `${t} ${ms > 0 ? 'terlambat' : 'terlalu cepat'}`;
}

class Health {
  /**
   * deps: { store, log: EventLog, posterDir(), servers(): {publicError, adminError},
   *         probeMedia(paths) -> Promise<{[path]: ''|errorText}>, upcomingBetween(fromMs, toMs), onChange(report) }
   */
  constructor(deps) {
    this.d = deps;
    this.clock = { state: 'unknown', offsetMs: 0, source: '', checkedAt: 0 };
    this.audio = { selected: '', label: '', found: true, count: null }; // dilaporkan renderer (null = belum)
    this.sleep = null; // {from, to, missed: [...]}
    this.crashes = [];
    this.report = { at: 0, level: 'ok', items: [] };
    this.timer = null;
    this.running = null;
  }

  start() {
    setTimeout(() => this.checkAll(), 20 * 1000);
    this.timer = setInterval(() => this.checkAll(), 6 * 3600 * 1000);
  }
  stop() { clearInterval(this.timer); }

  async checkClock() {
    const r = await measureClock();
    if (!r) {
      this.clock = { ...this.clock, state: 'unknown', checkedAt: Date.now(), error: 'Tidak bisa menghubungi server waktu (tidak ada internet?)' };
      return this.clock;
    }
    const abs = Math.abs(r.offsetMs);
    const state = abs >= CLOCK_ERR_MS ? 'err' : abs >= CLOCK_WARN_MS ? 'warn' : 'ok';
    if (state !== 'ok' && this.clock.state === 'ok') this.d.log.add(state, `Jam PC ${fmtOffset(r.offsetMs)} dibanding jam internet`);
    this.clock = { state, offsetMs: r.offsetMs, source: r.source, checkedAt: Date.now() };
    return this.clock;
  }

  setAudio(a) {
    const was = this.audio.found;
    this.audio = { ...this.audio, ...a };
    if (was && !this.audio.found) this.d.log.add('err', `Speaker "${this.audio.label}" tidak ditemukan — suara dialihkan ke speaker bawaan`);
    if (!was && this.audio.found) this.d.log.add('info', `Speaker "${this.audio.label}" tersambung kembali`);
    this.rebuild();
  }

  noteSleep(from, to) {
    const missed = this.d.upcomingBetween(from, to);
    this.sleep = { from, to, missed };
    this.d.log.add(missed.length ? 'err' : 'warn', `PC tidur ${new Date(from).toLocaleString('id-ID')} – ${new Date(to).toLocaleTimeString('id-ID')}`
      + (missed.length ? `; terlewat: ${missed.map((m) => `${m.title} ${m.at.slice(11)}`).join(', ')}` : ''));
    this.rebuild();
  }

  noteCrash(what) {
    this.crashes.push(Date.now());
    this.crashes = this.crashes.filter((t) => t > Date.now() - 86400000);
    this.d.log.add('err', what);
    this.rebuild();
  }

  /** Periksa semua (jam + file + media). Dipanggil berkala, saat bangun dari tidur, atau dari tombol. */
  async checkAll() {
    if (this.running) return this.running;
    this.running = (async () => {
      await this.checkClock().catch(() => {});
      this.media = await this.probeAdzanFiles().catch(() => ({}));
      this.rebuild(true);
      return this.report;
    })().finally(() => { this.running = null; });
    return this.running;
  }

  adzanFiles() {
    const data = this.d.store.get();
    const out = new Map(); // path -> [label]
    const add = (p, label) => { if (p) out.set(p, [...(out.get(p) || []), label]); };
    for (const k of PRAYERS) {
      const c = data.adzan.prayers[k] || {};
      if (c.enabled) add(c.file || data.adzan.defaultFile, `Adzan ${NAMES[k]}`);
    }
    if (data.iqamah && data.iqamah.enabled && data.iqamah.bellFile) add(data.iqamah.bellFile, 'Bel iqamah');
    return out;
  }

  async probeAdzanFiles() {
    const paths = [...this.adzanFiles().keys()].filter((p) => fs.existsSync(p));
    if (!paths.length || !this.d.probeMedia) return {};
    return this.d.probeMedia(paths);
  }

  rebuild(full = false) {
    const data = this.d.store.get();
    const items = [];
    const add = (level, title, detail = '', fix = '') => items.push({ level, title, detail, fix });
    const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

    // Adzan
    const missingAdzan = [];
    for (const k of PRAYERS) {
      const c = data.adzan.prayers[k] || {};
      if (!c.enabled) continue;
      const f = c.file || data.adzan.defaultFile;
      if (!f) missingAdzan.push(`${NAMES[k]} (belum dipilih)`);
      else if (!exists(f)) missingAdzan.push(`${NAMES[k]} (file hilang)`);
    }
    if (missingAdzan.length) add('err', 'Adzan tidak akan berbunyi', missingAdzan.join(', '), 'adzan');
    const broken = Object.entries(this.media || {}).filter(([p, e]) => e && exists(p));
    if (broken.length) {
      const labels = this.adzanFiles();
      add('err', 'File adzan tidak bisa diputar', broken.map(([p, e]) => `${(labels.get(p) || []).join('/')}: ${path.basename(p)} (${e})`).join('; '), 'adzan');
    }
    if (!missingAdzan.length && !broken.length) add('ok', 'File adzan', 'Semua adzan yang aktif punya file yang bisa diputar.');

    const iq = data.iqamah || {};
    if (iq.enabled && iq.bellFile && !exists(iq.bellFile)) add('warn', 'File bel iqamah hilang', iq.bellFile, 'iqamah');

    // Murotal & jadwal
    const pl = data.murotal.playlist || [];
    const lostM = pl.filter((f) => !exists(f.path));
    if (lostM.length) add('warn', `${lostM.length} dari ${pl.length} file murotal hilang`, lostM.slice(0, 3).map((f) => path.basename(f.path)).join(', ') + (lostM.length > 3 ? ', …' : ''), 'murotal');
    const lostS = [];
    for (const s of data.schedules || []) {
      if (!s.enabled) continue;
      const lost = (s.files || []).filter((f) => !exists(f.path));
      if (lost.length) lostS.push(`${s.name || 'Jadwal'} (${lost.length} file)`);
    }
    if (lostS.length) add('warn', 'Jadwal audio dengan file hilang', lostS.join(', '), 'jadwal');
    if (!lostM.length && !lostS.length && (pl.length || (data.schedules || []).length)) add('ok', 'File murotal & jadwal', 'Semua file ditemukan.');

    // Poster
    const dir = this.d.posterDir();
    const lostP = (data.slides && data.slides.posters || []).filter((p) => !exists(path.join(dir, p.file)));
    if (lostP.length) add('warn', `${lostP.length} poster hilang dari folder data`, lostP.map((p) => p.title).join(', '), 'publik');

    // Speaker
    if (!this.audio.found) add('err', 'Speaker pilihan tidak ditemukan', `"${this.audio.label}" tidak tersambung — suara keluar dari speaker bawaan.`, 'setelan');
    else if (this.audio.count === 0) add('warn', 'Tidak ada perangkat suara terdeteksi', 'Periksa kabel speaker/amplifier.', 'setelan');
    else add('ok', 'Speaker', this.audio.selected ? `Memakai "${this.audio.label}".` : 'Memakai speaker bawaan Windows/Linux.');

    // Jam
    const c = this.clock;
    if (c.state === 'err' || c.state === 'warn') add(c.state, 'Jam PC melenceng', `${fmtOffset(c.offsetMs)} dibanding jam internet — adzan akan ikut meleset.`, 'clock');
    else if (c.state === 'ok') add('ok', 'Jam PC', `Tepat (selisih ${(Math.abs(c.offsetMs) / 1000).toFixed(1)} detik, ${c.source}).`);
    else if (c.checkedAt) add('info', 'Jam PC belum bisa dicek', c.error || 'Tidak ada koneksi ke server waktu.');

    // Tidur
    if (this.sleep && this.sleep.to > Date.now() - 24 * 3600 * 1000) {
      const m = this.sleep.missed;
      add(m.length ? 'err' : 'warn', 'PC sempat tidur (sleep)', `${hm(new Date(this.sleep.from))}–${hm(new Date(this.sleep.to))}${m.length ? ` · terlewat: ${m.map((x) => x.title).join(', ')}` : ''}. Matikan mode tidur di pengaturan daya.`, 'power');
    }
    if (this.crashes.length) add('warn', `Tampilan aplikasi dimulai ulang ${this.crashes.length}× dalam 24 jam`, 'Aplikasi memulihkan diri otomatis. Bila sering terjadi, periksa RAM/driver.', '');

    // Server & disk
    const sv = this.d.servers();
    if (sv.publicError) add('err', 'Layar publik mati', sv.publicError, 'setelan');
    if (sv.adminError) add('warn', 'Panel admin HP mati', sv.adminError, 'setelan');
    try {
      const st = fs.statfsSync(path.dirname(this.d.store.file));
      const free = st.bavail * st.bsize;
      if (free < 300 * 1024 * 1024) add('warn', 'Ruang disk hampir habis', `Sisa ${(free / 1048576).toFixed(0)} MB di drive data aplikasi.`, '');
    } catch {}

    const rank = { err: 3, warn: 2, info: 1, ok: 0 };
    items.sort((a, b) => rank[b.level] - rank[a.level]);
    const level = items.some((i) => i.level === 'err') ? 'err' : items.some((i) => i.level === 'warn') ? 'warn' : 'ok';
    const prevKey = this.report.items.filter((i) => i.level === 'err').map((i) => i.title).join('|');
    this.report = { at: Date.now(), checkedAt: full ? Date.now() : this.report.checkedAt || 0, level, items };
    const key = items.filter((i) => i.level === 'err').map((i) => i.title).join('|');
    if (full) this.d.log.add(level === 'ok' ? 'info' : level, `Pemeriksaan: ${level === 'ok' ? 'semua baik' : items.filter((i) => i.level === level).map((i) => i.title).join('; ')}`);
    this.d.onChange(this.report, key && key !== prevKey);
    return this.report;
  }
}

module.exports = { Health, sntp, measureClock, fmtOffset };
