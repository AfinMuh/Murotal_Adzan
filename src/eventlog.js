// Riwayat kejadian yang tersimpan di disk (bertahan walau aplikasi ditutup):
// adzan/jadwal yang diputar, file gagal, PC tidur/bangun, jam melenceng, crash, dll.
// Satu baris JSON per kejadian; diputar ke riwayat.1.log saat > 1 MB.
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 1024 * 1024;

class EventLog {
  constructor(dir) {
    this.file = path.join(dir, 'riwayat.log');
    this.old = path.join(dir, 'riwayat.1.log');
  }

  /** level: 'info' | 'warn' | 'err' */
  add(level, msg, extra) {
    const line = JSON.stringify({ t: Date.now(), level, msg, ...(extra ? { x: extra } : {}) }) + '\n';
    try {
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > MAX_BYTES) fs.renameSync(this.file, this.old);
      fs.appendFileSync(this.file, line);
    } catch (e) {
      console.error('riwayat:', e.message);
    }
  }

  /** Kejadian terbaru dulu. */
  recent(limit = 300, sinceMs = 0) {
    const out = [];
    for (const f of [this.file, this.old]) {
      if (!fs.existsSync(f)) continue;
      const lines = fs.readFileSync(f, 'utf8').split('\n');
      for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
        if (!lines[i]) continue;
        try {
          const e = JSON.parse(lines[i]);
          if (e.t < sinceMs) return out;
          out.push(e);
        } catch {}
      }
    }
    return out;
  }
}

module.exports = { EventLog };
