// Penjadwal: tiap detik mengecek apakah ada adzan atau jadwal audio yang jatuh pada menit ini.
// Level prioritas: 1 = murotal, 2 = jadwal, 3 = adzan (lebih tinggi menyela yang lebih rendah).
const { timesFor, ymd, hm, pad, NAMES } = require('./prayer');
const I18N = require('./i18n');
const { PRAYERS } = require('./store');
const { windowsFor, phaseAt } = require('./iqamah');

const LEVEL = { MUROTAL: 1, SCHEDULE: 2, ADZAN: 3 };

/** Apakah jadwal `s` aktif pada tanggal `d` (tanpa melihat jam). */
function scheduleMatchesDate(s, d) {
  const date = ymd(d);
  if (s.dateMode === 'dates') {
    if (!(s.dates || []).includes(date)) return false;
  } else if (s.dateMode === 'range') {
    if (s.rangeStart && date < s.rangeStart) return false;
    if (s.rangeEnd && date > s.rangeEnd) return false;
  }
  const days = s.days || [];
  if (days.length && !days.includes(d.getDay())) return false;
  return true;
}

/** Daftar jam (HH:MM) jadwal `s` pada tanggal `d`. */
function scheduleTimesOn(s, d, prayerHHMM) {
  const out = [];
  for (const t of s.times || []) {
    if (t.type === 'prayer') {
      const base = prayerHHMM[t.prayer];
      if (!base) continue;
      const [h, m] = base.split(':').map(Number);
      const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m + (+t.offset || 0));
      if (ymd(x) === ymd(d)) out.push(hm(x));
    } else if (t.time) {
      out.push(t.time);
    }
  }
  return out;
}

class Scheduler {
  constructor(store, fire, onPhase) {
    this.store = store;
    this.fire = fire; // fire(level, payload)
    this.onPhase = onPhase || (() => {}); // dipanggil saat fase jeda sholat berubah
    this.phaseKey = '';
    this.phase = null;
    this.skipUntil = 0; // "Akhiri jeda" manual: abaikan jendela yang berakhir sebelum waktu ini
    this.lastMinute = '';
    this.cache = { date: '', times: null };
  }
  start() {
    this.timer = setInterval(() => this.tick(), 1000);
    this.tick();
  }
  stop() { clearInterval(this.timer); }

  prayerToday(now = new Date()) {
    const key = ymd(now) + JSON.stringify(this.store.get().location);
    if (this.cache.date !== key) {
      this.cache = { date: key, times: timesFor(this.store.get().location, now) };
    }
    return this.cache.times;
  }

  /** Jendela jeda hari ini. */
  windowsToday(now = new Date()) {
    return windowsFor(this.store.get(), now, this.prayerToday(now));
  }

  /** Fase jeda sholat saat ini (null jika tidak sedang jeda). */
  currentPhase(now = new Date()) {
    const ph = phaseAt(this.windowsToday(now), now.getTime());
    if (ph && ph.endAt <= this.skipUntil) return null;
    return ph;
  }

  /** Akhiri jeda yang sedang berjalan (mis. sholat selesai lebih cepat). */
  endPhaseNow() {
    if (this.phase) this.skipUntil = this.phase.endAt;
    this.checkPhase(new Date());
  }

  checkPhase(now) {
    const ph = this.currentPhase(now);
    const key = ph ? `${ph.key}|${ph.adzanAt}|${ph.phase}` : '';
    if (key !== this.phaseKey) {
      this.phaseKey = key;
      this.phase = ph;
      this.onPhase(ph);
    }
  }

  tick() {
    const now = new Date();
    this.checkPhase(now);
    const minute = `${ymd(now)} ${hm(now)}`;
    if (minute === this.lastMinute) return;
    // Jangan "mengejar" menit yang terlewat (mis. PC baru bangun dari sleep) — hanya menit sekarang.
    this.lastMinute = minute;
    if (now.getSeconds() > 20) return; // baru dinyalakan di tengah menit: lewati agar tidak telat jauh
    const data = this.store.get();
    const pt = this.prayerToday(now);
    const cur = hm(now);

    // Adzan
    for (const p of PRAYERS) {
      if (pt.hhmm[p] !== cur) continue;
      const cfg = data.adzan.prayers[p] || {};
      if (!cfg.enabled) continue;
      if (p === 'dhuhr' && now.getDay() === 5 && !data.adzan.jumatDhuhr) continue;
      const file = cfg.file || data.adzan.defaultFile;
      if (!file) continue;
      const name = I18N.prayer(p === 'dhuhr' && now.getDay() === 5 ? 'jumat' : p);
      this.fire(LEVEL.ADZAN, {
        title: I18N.t('Adzan {prayer}', { prayer: name }),
        items: [{ path: file, title: I18N.t('Adzan {prayer}', { prayer: name }), volume: cfg.volume ?? 100 }],
      });
    }

    // Bel iqamah
    const iq = data.iqamah || {};
    if (iq.bellFile) {
      for (const w of this.windowsToday(now)) {
        if (w.iqamah !== cur || w.iqamahAt === w.adzanAt || w.endAt <= this.skipUntil) continue;
        const iqt = I18N.t('Iqamah {prayer}', { prayer: I18N.prayer(w.jumat ? 'jumat' : w.key) });
        this.fire(LEVEL.ADZAN, { title: iqt, items: [{ path: iq.bellFile, title: iqt, volume: iq.bellVolume ?? 100 }] });
      }
    }

    // Jadwal audio (jika jatuh saat jeda sholat, pemutar menundanya sampai jeda selesai)
    for (const s of data.schedules || []) {
      if (!s.enabled || !(s.files || []).length) continue;
      if (!scheduleMatchesDate(s, now)) continue;
      if (!scheduleTimesOn(s, now, pt.hhmm).includes(cur)) continue;
      this.fire(LEVEL.SCHEDULE, {
        title: s.name || I18N.t('Jadwal'),
        items: s.files.map((f) => ({ path: f.path, title: f.title, volume: s.volume ?? 100 })),
      });
    }
  }

  /** Daftar kejadian berikutnya (untuk ditampilkan di beranda). */
  upcoming(hours = 36) {
    return this.between(Date.now(), Date.now() + hours * 3600000);
  }

  /** Semua kejadian (adzan, bel iqamah, jadwal) dari fromMs s/d toMs. */
  between(fromMs, toMs) {
    const data = this.store.get();
    const now = new Date(fromMs);
    const end = toMs;
    const out = [];
    const days = Math.min(14, Math.ceil((toMs - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000) + 1);
    for (let i = 0; i < days; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const pt = timesFor(data.location, d);
      for (const p of PRAYERS) {
        const cfg = data.adzan.prayers[p] || {};
        if (!cfg.enabled || !(cfg.file || data.adzan.defaultFile)) continue;
        if (p === 'dhuhr' && d.getDay() === 5 && !data.adzan.jumatDhuhr) continue;
        out.push({ at: `${ymd(d)} ${pt.hhmm[p]}`, level: LEVEL.ADZAN, title: I18N.t('Adzan {prayer}', { prayer: I18N.prayer(p === 'dhuhr' && d.getDay() === 5 ? 'jumat' : p) }) });
      }
      if ((data.iqamah || {}).bellFile) {
        for (const w of windowsFor(data, d, pt)) if (w.iqamahAt > w.adzanAt) out.push({ at: `${ymd(d)} ${w.iqamah}`, level: LEVEL.ADZAN, title: I18N.t('Iqamah {prayer}', { prayer: I18N.prayer(w.jumat ? 'jumat' : w.key) }) });
      }
      for (const s of data.schedules || []) {
        if (!s.enabled || !(s.files || []).length || !scheduleMatchesDate(s, d)) continue;
        for (const t of scheduleTimesOn(s, d, pt.hhmm)) out.push({ at: `${ymd(d)} ${t}`, level: LEVEL.SCHEDULE, title: s.name || I18N.t('Jadwal') });
      }
    }
    const nowKey = `${ymd(now)} ${hm(now)}`;
    return out
      .filter((e) => e.at >= nowKey && new Date(e.at.replace(' ', 'T')).getTime() <= end)
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : b.level - a.level));
  }
}

module.exports = { Scheduler, LEVEL, scheduleMatchesDate, scheduleTimesOn, pad };
