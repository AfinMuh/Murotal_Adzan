// Server publik (hanya-baca): halaman jadwal sholat + info khotbah Jumat.
// Tidak ada endpoint yang bisa mengubah data — pengaturan hanya lewat jendela aplikasi.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { timesFor, hijriString, masehiString, ymd, NAMES } = require('./prayer');
const { windowsFor } = require('./iqamah');
const { kasSummary } = require('./kas');
const I18N = require('./i18n');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const LAYOUTS = ['klasik', 'samping', 'potret', 'besar', 'kisi', 'minimal', 'cincin'];
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };

function fridaysOfMonth(year, month) {
  const out = [];
  const d = new Date(year, month, 1);
  while (d.getMonth() === month) {
    if (d.getDay() === 5) out.push(ymd(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function publicPayload(store) {
  const data = store.get();
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const today = timesFor(data.location, now);
  const next = timesFor(data.location, tomorrow);
  const isFriday = now.getDay() === 5;
  const lang = I18N.norm(data.settings.publicLanguage);
  const names = {};
  for (const k of Object.keys(NAMES)) names[k] = I18N.prayer(k, lang);
  names.jumat = I18N.prayer('jumat', lang);
  if (isFriday) names.dhuhr = names.jumat;

  // Jumat berikutnya (hari ini jika Jumat)
  const nf = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((5 - now.getDay() + 7) % 7));
  const nextFriday = ymd(nf);
  const monthFridays = fridaysOfMonth(nf.getFullYear(), nf.getMonth()).map((date) => ({ date, ...(data.khotbah[date] || {}) }));

  return {
    serverTime: now.getTime(),
    tzOffsetMin: -now.getTimezoneOffset(),
    mosque: data.mosque,
    city: data.location.city,
    lang,
    dir: I18N.dir(lang),
    timeFormat: data.settings.timeFormat === '12' ? '12' : '24',
    layout: LAYOUTS.includes(data.settings.publicLayout) ? data.settings.publicLayout : 'klasik',
    masehi: masehiString(now, lang),
    hijri: hijriString(now, data.location.hijriOffset, lang),
    names,
    today: today.hhmm,
    tomorrow: next.hhmm,
    tomorrowDate: next.date,
    isFriday,
    // Jendela iqamah & sholat hari ini (layar publik menghitung fasenya sendiri dari jam)
    iqamah: (data.iqamah || {}).showOnScreen === false ? [] : windowsFor(data, now, today).map((w) => ({
      key: w.key, name: w.name, jumat: w.jumat, adzan: w.adzan, iqamah: w.iqamah, end: w.end,
    })),
    slides: slidesPayload(data, ymd(now)),
    bg: bgPayload(data.settings || {}),
    kas: data.kas && data.kas.showOnScreen ? { ...kasSummary(data.kas, now), currency: data.kas.currency || 'IDR' } : null,
    nextFriday: { date: nextFriday, ...(data.khotbah[nextFriday] || {}) },
    monthFridays,
  };
}

function bgPayload(s) {
  if (!s.publicBgEnabled || !s.publicBgFile) return null;
  return { url: `/background?v=${+s.publicBgAdded || 0}`, mode: s.publicBgMode === 'penuh' ? 'penuh' : 'samar', opacity: Math.min(100, Math.max(5, +s.publicBgOpacity || 25)) };
}

function activePosters(data, today) {
  const sl = data.slides || {};
  return (sl.posters || []).filter((p) => p.enabled !== false && p.file && (!p.from || p.from <= today) && (!p.to || p.to >= today));
}

function slidesPayload(data, today) {
  const sl = data.slides || {};
  return {
    enabled: !!sl.enabled,
    mainSeconds: Math.max(5, +sl.mainSeconds || 30),
    kasSeconds: Math.max(5, +sl.kasSeconds || 15),
    posterSeconds: Math.max(3, +sl.posterSeconds || 12),
    pauseBeforeMin: Math.max(0, +sl.pauseBeforeMin || 0),
    posterFull: !!sl.posterFull,
    posters: activePosters(data, today).map((p) => ({ id: p.id, title: p.title || '', url: `/poster/${encodeURIComponent(p.id)}?v=${p.added || 0}` })),
  };
}

// Jenis alamat: lan = Wi-Fi/kabel (untuk TV & HP di masjid), vpn = Tailscale/ZeroTier/VPN,
// virtual = adaptor buatan WSL/Hyper-V/Docker/VirtualBox/VMware (tidak bisa dibuka perangkat lain).
const VIRTUAL_IF = /vethernet|wsl|hyper-?v|docker|virtualbox|vbox|vmware|vmnet|virbr|veth|br-|default switch|loopback|npcap/i;
const VPN_IF = /tailscale|zerotier|wireguard|wg\d|tun\d|tap|vpn|hamachi|radmin|openvpn|nordlynx/i;
function ipKind(name, ip) {
  if (VPN_IF.test(name) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) return 'vpn';
  if (VIRTUAL_IF.test(name)) return 'virtual';
  return 'lan';
}
/** Semua alamat IPv4 PC ini, urut: jaringan lokal dulu, lalu VPN, lalu adaptor virtual. */
function lanInfo(port) {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ url: `http://${a.address}:${port}`, iface: name, kind: ipKind(name, a.address) });
    }
  }
  const rank = { lan: 0, vpn: 1, virtual: 2 };
  return out.sort((x, y) => rank[x.kind] - rank[y.kind]);
}
function lanAddresses(port) { return lanInfo(port).filter((x) => x.kind !== 'virtual').map((x) => x.url); }

function createPublicServer(store) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    if (url.pathname === '/api/public') {
      const body = JSON.stringify(publicPayload(store));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      return res.end(body);
    }
    if (url.pathname === '/background') {
      const s = store.get().settings;
      const dir = path.join(path.dirname(store.file), 'background');
      const full = s.publicBgEnabled && s.publicBgFile && path.normalize(path.join(dir, s.publicBgFile));
      if (!full || !full.startsWith(dir + path.sep) || !fs.existsSync(full)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'max-age=86400' });
      return fs.createReadStream(full).pipe(res);
    }
    const pm = url.pathname.match(/^\/poster\/([\w-]+)$/);
    if (pm) {
      // Hanya poster yang terdaftar & sedang aktif yang bisa diambil.
      const p = activePosters(store.get(), ymd(new Date())).find((x) => x.id === pm[1]);
      const dir = path.join(path.dirname(store.file), 'posters');
      const full = p && path.normalize(path.join(dir, p.file));
      if (!full || !full.startsWith(dir) || !fs.existsSync(full)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'max-age=86400' });
      return fs.createReadStream(full).pipe(res);
    }
    let file = url.pathname === '/' ? '/index.html' : url.pathname;
    const shared = file === '/i18n.js'; // kamus bersama dari src/
    const full = shared ? path.join(__dirname, 'i18n.js') : path.normalize(path.join(PUBLIC_DIR, file));
    if (!(shared || full.startsWith(PUBLIC_DIR)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Tidak ditemukan');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(full).pipe(res);
  });
  return server;
}

module.exports = { createPublicServer, lanAddresses, lanInfo, publicPayload, fridaysOfMonth };
