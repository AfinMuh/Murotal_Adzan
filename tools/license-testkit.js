// Perlengkapan uji lisensi (hanya untuk tools/selftest.js, tidak ikut ke aplikasi terpasang):
// kunci Ed25519 sementara + tiruan API Sendora di 127.0.0.1 yang mengikuti docs/sendora-license-server.md.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const PORT = 18799;
const DAY = 86400;
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uDecode = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

module.exports = function licenseTestkit(dir) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64');
  const machineId = crypto.createHash('sha256').update('selftest-pc').digest('hex');
  const now = () => Math.floor(Date.now() / 1000);

  const sign = (payload) => {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    return b64u(body) + '.' + b64u(crypto.sign(null, body, privateKey));
  };
  const read = (token) => {
    const [p, s] = String(token || '').split('.');
    try { if (crypto.verify(null, b64uDecode(p), publicKey, b64uDecode(s))) return JSON.parse(b64uDecode(p).toString('utf8')); } catch {}
    return null;
  };

  // Lisensi tiruan. "L-AKTIF" sudah terpasang di PC uji; "MHRB-TEST-..." untuk uji aktivasi.
  const licenses = {
    'L-AKTIF': { id: 'L-AKTIF', code: 'MHRB-AKTF-AKTF-AKTF', customer: 'Masjid Uji', exp: now() + 365 * DAY, max: 1, status: 'active', act: { [machineId]: { released: false } } },
    'L-BARU': { id: 'L-BARU', code: 'MHRB-TEST-2345-ABCD', customer: 'Masjid Baru', exp: null, days: 30, max: 1, status: 'active', act: {} },
    'L-HABIS': { id: 'L-HABIS', code: 'MHRB-HABS-HABS-HABS', customer: 'Masjid Lama', exp: now() - DAY, max: 1, status: 'active', act: {} },
  };
  const tokenFor = (L, mid) => sign({ v: 1, lic: L.id, mid, cus: L.customer, code: 'MHRB-••••-••••-' + L.code.slice(-4), iat: now(), exp: L.exp, chk: now() });
  const norm = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  // PC uji sudah aktif sejak awal agar uji-uji lain berjalan seperti biasa.
  fs.writeFileSync(path.join(dir, 'license.json'), JSON.stringify({ token: tokenFor(licenses['L-AKTIF'], machineId), lastCheck: now(), lastSeen: now() }));

  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      let b = {};
      try { b = JSON.parse(body || '{}'); } catch { return send(400, { error: 'bad_request' }); }
      const ep = req.url.replace(/^\/mihrab\/api\//, '');
      calls.push(ep);
      if (kit.down) return send(503, { message: 'maintenance' });
      if (ep === 'activate') {
        const L = Object.values(licenses).find((x) => norm(x.code) === norm(b.code));
        if (!L) return send(404, { error: 'invalid_code', message: 'not found' });
        if (L.status === 'revoked') return send(403, { error: 'revoked' });
        if (L.exp == null && L.days) L.exp = now() + L.days * DAY;
        if (L.exp != null && L.exp <= now()) return send(403, { error: 'license_expired' });
        const cur = L.act[b.machine_id];
        if (!cur || cur.released) {
          if (Object.values(L.act).filter((a) => !a.released).length >= L.max) return send(409, { error: 'max_devices' });
          L.act[b.machine_id] = { released: false };
        }
        return send(200, { token: tokenFor(L, b.machine_id) });
      }
      const p = read(b.token);
      if (!p) return send(400, { error: 'bad_token' });
      if (p.mid !== b.machine_id) return send(403, { error: 'machine_mismatch' });
      const L = licenses[p.lic];
      if (!L) return send(404, { error: 'invalid_code' });
      if (L.status === 'revoked') return send(403, { error: 'revoked' });
      const a = L.act[b.machine_id];
      if (ep === 'deactivate') { if (a) a.released = true; return send(200, { ok: true }); }
      if (!a || a.released) return send(403, { error: 'released' });
      if (L.exp != null && L.exp <= now()) return send(403, { error: 'license_expired' });
      return send(200, { token: tokenFor(L, b.machine_id) });
    });
  });
  server.listen(PORT, '127.0.0.1');

  const kit = { publicKey: raw, apiBase: `http://127.0.0.1:${PORT}/mihrab/api/`, machineId, licenses, sign, tokenFor, calls, server, down: false };
  return kit;
};
