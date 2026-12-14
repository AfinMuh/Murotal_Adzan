// Periksa kelengkapan terjemahan: kumpulkan semua kunci (kalimat Indonesia) yang dipakai
// di kode, lalu laporkan yang belum ada di kamus en/ar.
//   node tools/i18n-check.js          → ringkasan + daftar yang kurang
//   node tools/i18n-check.js --json   → semua kunci (JSON) untuk diolah
const fs = require('fs');
const path = require('path');
const I18N = require('../src/i18n');

const ROOT = path.join(__dirname, '..');
const FILES = [
  'src/renderer/app.js', 'src/renderer/player.js', 'src/renderer/index.html',
  'src/main.js', 'src/health.js', 'src/scheduler.js', 'src/admin.js', 'src/server.js', 'src/updater.js', 'src/tunnel.js', 'src/prayer.js', 'src/store.js', 'src/geo.js',
  'public/index.html', 'public/public.js', 'admin/index.html', 'admin/admin.js',
];

const keys = new Map(); // kunci -> file pertama
const IGNORE = new Set(['err', 'warn', 'out', 'ok', 'info', 'sholat', 'Kesalahan server: ']); // literal pembanding, bukan teks
const add = (k, f) => { if (k && /[A-Za-z]/.test(k) && !IGNORE.has(k) && !keys.has(k)) keys.set(k, f); };

/** Ambil semua literal string di argumen pertama pemanggilan t()/T()/I18N.t()/I18N.tl(lang, …). */
function scanCalls(src, f) {
  const re = /(?:\bI18N\.tl\(|\bI18N\.t\(|(?<![\w.$])[tT]\()/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    if (m[0] === 'I18N.tl(') { // lewati argumen bahasa
      let d = 0;
      for (; i < src.length; i++) { const c = src[i]; if (c === '(') d++; else if (c === ')') d--; else if (c === ',' && d === 0) { i++; break; } }
    }
    let depth = 0;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '\'' || c === '"' || c === '`') {
        let j = i + 1, s = '';
        while (j < src.length && src[j] !== c) { if (src[j] === '\\') { s += src[j + 1]; j += 2; } else s += src[j++]; }
        if (depth === 0 && !(c === '`' && s.includes('${'))) add(s, f);
        i = j;
      } else if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') { if (depth === 0) break; depth--; }
      else if (c === ',' && depth === 0) break;
    }
  }
}

for (const f of FILES) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (/\.html$/.test(f)) {
    for (const m of src.matchAll(/data-i18n(?:-title|-ph)?="([^"]+)"/g)) add(m[1].replace(/&amp;/g, '&'), f);
    continue;
  }
  scanCalls(src, f);
  // Kunci yang dipakai tidak langsung (lewat tabel/variabel)
  if (f === 'src/renderer/app.js') {
    for (const name of ['PHASE_TEXT', 'UPD_TEXT', 'LIC_REASON']) {
      const body = src.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\};`))[1];
      for (const m of body.matchAll(/:\s*'([^']+)'/g)) add(m[1], f);
    }
    for (const m of src.matchAll(/\['([^']+)', \(\) =>/g)) add(m[1], f);
  }
  if (f === 'admin/admin.js') {
    const body = src.match(/const PHASE_TEXT = \{([^}]*)\}/)[1];
    for (const m of body.matchAll(/:\s*'([^']+)'/g)) add(m[1], f);
  }
  if (f === 'src/health.js') for (const m of src.matchAll(/\badd\((?:[^,()]|\([^)]*\))*,\s*'([^']+)'/g)) add(m[1], f);
  if (f === 'src/admin.js') for (const m of src.matchAll(/error: '([^']+)'/g)) add(m[1], f);
  if (f === 'src/updater.js') for (const m of src.matchAll(/return '([^']+)'/g)) add(m[1], f);
  if (f === 'src/tunnel.js') for (const m of src.matchAll(/'(Program [^']+)'/g)) add(m[1], f);
  if (f === 'src/prayer.js') for (const m of src.matchAll(/label: '([^']+)'/g)) add(m[1], f);
  // Label jenis alamat & tata letak layar publik (dipakai lewat t(v))
  if (f === 'src/renderer/app.js') for (const blk of src.match(/^const (?:URL_KIND|LAYOUTS) = [\s\S]*?(?:^\};|\]\];)/gm) || []) for (const m of blk.matchAll(/'([^']*)'/g)) if (/[A-Z ]/.test(m[1])) add(m[1], f);
  // Data contoh instalasi baru (diterjemahkan oleh firstRunDefaults di main.js)
  if (f === 'src/store.js') for (const m of src.matchAll(/^      (?:name|address|runningText): '([^']+)'/gm)) add(m[1], f);
}
for (const v of Object.values(I18N.PRAYER_ID)) add(v, 'src/i18n.js');
for (const s of ['mati', 'memulai', 'menghubungkan', 'aktif', 'gagal']) add(s, 'src/tunnel.js'); // status tunnel
add('Tidak bisa menghubungi server waktu (tidak ada internet?)', 'src/health.js');
for (const s of ['tidak merespons', 'durasi kosong', 'format tidak didukung / file rusak', 'tidak bisa dibuka']) add(s, 'src/renderer/app.js'); // hasil uji file
for (const s of ['PIN salah. Login dikunci 5 menit.', 'PIN salah.', 'Ukuran data terlalu besar', 'Data tidak valid', 'Kesalahan server:']) add(s, 'src/admin.js');

if (process.argv.includes('--json')) { console.log(JSON.stringify([...keys.keys()], null, 1)); process.exit(0); }

let bad = 0;
for (const lang of ['en', 'ar']) {
  const d = I18N.dict[lang];
  const missing = [...keys].filter(([k]) => !Object.prototype.hasOwnProperty.call(d, k));
  const unused = Object.keys(d).filter((k) => !keys.has(k));
  // Placeholder harus sama persis
  const ph = [...keys.keys()].filter((k) => d[k] && (k.match(/\{\w+\}/g) || []).sort().join() !== (d[k].match(/\{\w+\}/g) || []).sort().join());
  console.log(`[${lang}] ${keys.size - missing.length}/${keys.size} kunci terjemah · ${unused.length} tak terpakai · ${ph.length} placeholder beda`);
  missing.forEach(([k, f]) => console.log(`   kurang: ${JSON.stringify(k)}  (${f})`));
  ph.forEach((k) => console.log(`   placeholder: ${JSON.stringify(k)} → ${JSON.stringify(d[k])}`));
  if (process.argv.includes('--unused')) unused.forEach((k) => console.log(`   tak terpakai: ${JSON.stringify(k)}`));
  bad += missing.length + ph.length;
}
process.exit(bad ? 1 : 0);
