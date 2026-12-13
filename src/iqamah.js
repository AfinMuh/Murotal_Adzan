// Jendela jeda sholat: adzan -> (khotbah) -> iqamah -> sholat selesai.
// Selama jendela, murotal & jadwal audio ditahan; adzan dan bel iqamah tetap berbunyi.
const { NAMES, hm } = require('./prayer');
const { PRAYERS } = require('./store');

const DEFAULTS = {
  fajr: { iqamah: 15, sholat: 10 },
  dhuhr: { iqamah: 10, sholat: 10 },
  asr: { iqamah: 10, sholat: 10 },
  maghrib: { iqamah: 7, sholat: 10 },
  isha: { iqamah: 10, sholat: 10 },
  jumat: { iqamah: 30, sholat: 15 }, // adzan -> khotbah -> iqamah
};

/**
 * Jendela jeda untuk satu tanggal lokal. `pt` = hasil timesFor() untuk tanggal itu.
 * Hasil: [{ key, name, jumat, adzanAt, iqamahAt, endAt (ms), adzan/iqamah/end (HH:MM) }]
 */
function windowsFor(data, day, pt) {
  const cfg = data.iqamah || {};
  if (!cfg.enabled) return [];
  const out = [];
  for (const p of PRAYERS) {
    const jumat = p === 'dhuhr' && day.getDay() === 5;
    const c = (cfg.prayers || {})[jumat ? 'jumat' : p] || DEFAULTS[jumat ? 'jumat' : p];
    if (c.enabled === false) continue;
    const adzanAt = pt.dates[p].getTime();
    const iqamahAt = adzanAt + Math.max(0, +c.iqamah || 0) * 60000;
    const endAt = iqamahAt + Math.max(0, +c.sholat || 0) * 60000;
    if (endAt <= adzanAt) continue;
    out.push({
      key: p, name: jumat ? 'Jumat' : NAMES[p], jumat,
      adzanAt, iqamahAt, endAt,
      adzan: hm(new Date(adzanAt)), iqamah: hm(new Date(iqamahAt)), end: hm(new Date(endAt)),
    });
  }
  return out;
}

/** Fase saat `now` (ms): null, atau {...window, phase: 'iqamah'|'khotbah'|'sholat'}. */
function phaseAt(windows, now) {
  for (const w of windows) {
    if (now >= w.adzanAt && now < w.endAt) {
      const phase = now < w.iqamahAt ? (w.jumat ? 'khotbah' : 'iqamah') : 'sholat';
      return { ...w, phase };
    }
  }
  return null;
}

module.exports = { windowsFor, phaseAt, DEFAULTS };
