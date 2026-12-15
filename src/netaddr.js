// Alamat & jaringan khusus: untuk jaringan besar (hotel, kantor, kampus) yang memakai IP publik
// atau beberapa jaringan sekaligus. Semua isian berupa teks bebas, dipisah koma/spasi/baris.
const os = require('os');

const split = (s) => [...new Set(String(s || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];

/** "http://203.0.113.10:8787/" → "203.0.113.10"; nama host biasa dibiarkan. null bila tidak sah. */
function cleanHost(raw) {
  const h = String(raw).replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return ipv4Int(h) == null ? null : h;
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(h) ? h : null;
}

/** Daftar alamat khusus → { hosts: [...], bad: [...] } */
function parseHosts(str) {
  const hosts = [], bad = [];
  for (const x of split(str)) { const h = cleanHost(x); if (h) { if (!hosts.includes(h)) hosts.push(h); } else bad.push(x); }
  return { hosts, bad };
}

function ipv4Int(ip) {
  const m = String(ip).replace(/^::ffff:/, '').match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return null;
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}

/** "203.0.113.0/24" atau "203.0.113.7" → {base, bits}; null bila tidak sah. */
function parseCidr(s) {
  const [ip, b] = String(s).split('/');
  const n = ipv4Int(ip);
  const bits = b === undefined ? 32 : /^\d{1,2}$/.test(b) ? +b : NaN;
  if (n == null || !(bits >= 0 && bits <= 32)) return null;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return { base: (n & mask) >>> 0, mask, bits };
}

/** Daftar rentang IP → { nets: [...], bad: [...] } */
function parseNets(str) {
  const nets = [], bad = [];
  for (const x of split(str)) { const c = parseCidr(x); if (c) nets.push(c); else bad.push(x); }
  return { nets, bad };
}

const inNet = (ip, c) => { const n = ipv4Int(ip); return n != null && ((n & c.mask) >>> 0) === c.base; };

/** Jaringan tempat PC ini tersambung (mis. 203.0.113.10/24 → 203.0.113.0/24). */
function pcNets() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || !a.cidr) continue;
      const c = parseCidr(a.cidr);
      if (c && c.bits >= 8) out.push(c); // jaringan /0–/7 terlalu luas untuk dianggap "satu jaringan"
    }
  }
  return out;
}

module.exports = { parseHosts, parseNets, parseCidr, ipv4Int, inNet, pcNets };
