// Perhitungan waktu sholat (offline) memakai pustaka adhan.
// Waktu ditampilkan dalam zona waktu komputer, jadi pastikan zona waktu PC sesuai lokasi masjid.
const adhan = require('adhan');

const METHODS = {
  KEMENAG: { label: 'Kemenag RI (Subuh 20°, Isya 18°)', fajr: 20, isha: 18 },
  MWL: { label: 'Muslim World League (18° / 17°)', fajr: 18, isha: 17 },
  SINGAPORE: { label: 'MUIS Singapura (20° / 18°)', fajr: 20, isha: 18 },
  JAKIM: { label: 'JAKIM Malaysia (20° / 18°)', fajr: 20, isha: 18 },
  EGYPT: { label: 'Mesir (19,5° / 17,5°)', fajr: 19.5, isha: 17.5 },
  KARACHI: { label: 'Karachi (18° / 18°)', fajr: 18, isha: 18 },
  ISNA: { label: 'ISNA Amerika Utara (15° / 15°)', fajr: 15, isha: 15 },
  UMMALQURA: { label: 'Umm al-Qura Makkah (18,5° / 90 mnt)', fajr: 18.5, ishaInterval: 90 },
};

const NAMES = {
  imsak: 'Imsak', fajr: 'Subuh', sunrise: 'Terbit', dhuhr: 'Dzuhur',
  asr: 'Ashar', maghrib: 'Maghrib', isha: 'Isya',
};

const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function params(loc) {
  const m = METHODS[loc.method] || METHODS.KEMENAG;
  const p = adhan.CalculationMethod.Other();
  p.fajrAngle = m.fajr;
  if (m.ishaInterval) p.ishaInterval = m.ishaInterval; else p.ishaAngle = m.isha;
  p.madhab = loc.madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  p.rounding = adhan.Rounding.Up;
  const a = loc.adjustments || {};
  p.adjustments = {
    fajr: +a.fajr || 0, sunrise: +a.sunrise || 0, dhuhr: +a.dhuhr || 0,
    asr: +a.asr || 0, maghrib: +a.maghrib || 0, isha: +a.isha || 0,
  };
  return p;
}

/** Waktu sholat untuk tanggal lokal tertentu. Mengembalikan Date dan string HH:MM. */
function timesFor(loc, date = new Date()) {
  const coords = new adhan.Coordinates(+loc.lat, +loc.lon);
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const pt = new adhan.PrayerTimes(coords, day, params(loc));
  const dates = {
    imsak: new Date(pt.fajr.getTime() - (+loc.imsakMinutes || 0) * 60000),
    fajr: pt.fajr, sunrise: pt.sunrise, dhuhr: pt.dhuhr,
    asr: pt.asr, maghrib: pt.maghrib, isha: pt.isha,
  };
  const hhmm = {};
  for (const k of Object.keys(dates)) hhmm[k] = hm(dates[k]);
  return { date: ymd(day), dates, hhmm };
}

const I18N = require('./i18n');
function hijriString(date, offsetDays = 0, lang = 'id') {
  const d = new Date(date.getTime() + (+offsetDays || 0) * 86400000);
  lang = I18N.norm(lang);
  const base = { id: 'id-ID', en: 'en-GB', ar: 'ar' }[lang];
  try {
    return new Intl.DateTimeFormat(`${base}-u-ca-islamic-umalqura-nu-latn`, {
      day: 'numeric', month: 'long', year: 'numeric',
    }).format(d).replace(/\s*(SH|AH|H|هـ)\.?$/i, '') + { id: ' H', en: ' AH', ar: ' هـ' }[lang];
  } catch {
    return '';
  }
}

function masehiString(date, lang = 'id') {
  return new Intl.DateTimeFormat(I18N.locale(I18N.norm(lang)), {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(date);
}

module.exports = { METHODS, NAMES, timesFor, hijriString, masehiString, hm, ymd, pad };
