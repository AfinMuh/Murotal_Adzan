// Perhitungan waktu sholat (offline) memakai pustaka adhan.
// Waktu ditampilkan dalam zona waktu komputer, jadi pastikan zona waktu PC sesuai lokasi masjid.
const adhan = require('adhan');

// builtin: nama metode bawaan pustaka adhan (lengkap dgn koreksi resminya). adj: koreksi ihtiyath bawaan.
const METHODS = {
  KEMENAG: { label: 'Kemenag RI (Subuh 20°, Isya 18°)', fajr: 20, isha: 18, adj: { fajr: 2, sunrise: -2, dhuhr: 2, asr: 2, maghrib: 2, isha: 2 } },
  MWL: { label: 'Muslim World League (18° / 17°)', fajr: 18, isha: 17 },
  SINGAPORE: { label: 'MUIS Singapura (20° / 18°)', fajr: 20, isha: 18 },
  JAKIM: { label: 'JAKIM Malaysia (20° / 18°)', fajr: 20, isha: 18 },
  EGYPT: { label: 'Mesir (19,5° / 17,5°)', fajr: 19.5, isha: 17.5 },
  KARACHI: { label: 'Karachi (18° / 18°)', fajr: 18, isha: 18 },
  ISNA: { label: 'ISNA Amerika Utara (15° / 15°)', fajr: 15, isha: 15 },
  UMMALQURA: { label: 'Umm al-Qura Makkah (18,5° / 90 mnt)', fajr: 18.5, ishaInterval: 90 },
  DUBAI: { label: 'Dubai / UEA (18,2° / 18,2°)', builtin: 'Dubai' },
  KUWAIT: { label: 'Kuwait (18° / 17,5°)', builtin: 'Kuwait' },
  QATAR: { label: 'Qatar (18° / 90 mnt)', builtin: 'Qatar' },
  TURKEY: { label: 'Diyanet Turki (18° / 17°)', builtin: 'Turkey' },
  TEHRAN: { label: 'Institut Geofisika Teheran (17,7° / 14°)', builtin: 'Tehran' },
  MOONSIGHTING: { label: 'Moonsighting Committee (18° / 18°, musiman)', builtin: 'MoonsightingCommittee' },
  FRANCE: { label: 'UOIF Prancis (12° / 12°)', fajr: 12, isha: 12 },
  RUSSIA: { label: 'Rusia (16° / 15°)', fajr: 16, isha: 15 },
  ALGERIA: { label: 'Aljazair (18° / 17°)', fajr: 18, isha: 17 },
  MOROCCO: { label: 'Maroko (19° / 17°)', fajr: 19, isha: 17 },
  TUNISIA: { label: 'Tunisia (18° / 18°)', fajr: 18, isha: 18 },
};

// Metode yang lazim dipakai di tiap negara (kode ISO 3166). Selain ini: MWL.
const COUNTRY_METHOD = {
  ID: 'KEMENAG', MY: 'JAKIM', BN: 'JAKIM', SG: 'SINGAPORE',
  SA: 'UMMALQURA', YE: 'UMMALQURA', BH: 'UMMALQURA', OM: 'UMMALQURA', AE: 'DUBAI', KW: 'KUWAIT', QA: 'QATAR',
  TR: 'TURKEY', AZ: 'TURKEY', IR: 'TEHRAN',
  EG: 'EGYPT', SD: 'EGYPT', LY: 'EGYPT', SY: 'EGYPT', LB: 'EGYPT', JO: 'EGYPT', PS: 'EGYPT', IQ: 'EGYPT',
  PK: 'KARACHI', IN: 'KARACHI', BD: 'KARACHI', AF: 'KARACHI', LK: 'KARACHI', NP: 'KARACHI',
  US: 'ISNA', CA: 'ISNA', GB: 'MOONSIGHTING', IE: 'MOONSIGHTING',
  FR: 'FRANCE', RU: 'RUSSIA', DZ: 'ALGERIA', MA: 'MOROCCO', TN: 'TUNISIA',
};
const methodForCountry = (cc) => COUNTRY_METHOD[String(cc || '').toUpperCase()] || 'MWL';
const ZERO_ADJ = { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };
const methodAdjustments = (m) => ({ ...ZERO_ADJ, ...((METHODS[m] || {}).adj || {}) });

// Lintang tinggi (Eropa utara, Kanada, dst.): Subuh/Isya bisa tidak terjadi di musim panas.
const HIGH_LAT = {
  auto: null, // Sepertujuh malam di atas 48°, selain itu tengah malam
  middle: adhan.HighLatitudeRule.MiddleOfTheNight,
  seventh: adhan.HighLatitudeRule.SeventhOfTheNight,
  angle: adhan.HighLatitudeRule.TwilightAngle,
};

const NAMES = {
  imsak: 'Imsak', fajr: 'Subuh', sunrise: 'Terbit', dhuhr: 'Dzuhur',
  asr: 'Ashar', maghrib: 'Maghrib', isha: 'Isya',
};

const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => (d && !isNaN(d) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '--:--');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function params(loc) {
  const m = METHODS[loc.method] || METHODS.KEMENAG;
  let p;
  if (m.builtin) p = adhan.CalculationMethod[m.builtin]();
  else {
    p = adhan.CalculationMethod.Other();
    p.fajrAngle = m.fajr;
    if (m.ishaInterval) p.ishaInterval = m.ishaInterval; else p.ishaAngle = m.isha;
  }
  p.madhab = loc.madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  p.highLatitudeRule = HIGH_LAT[loc.highLat] || (Math.abs(+loc.lat) > 48 ? adhan.HighLatitudeRule.SeventhOfTheNight : adhan.HighLatitudeRule.MiddleOfTheNight);
  // Di atas lingkar kutub (matahari tidak terbit/terbenam): pakai hari terdekat yang normal.
  p.polarCircleResolution = adhan.PolarCircleResolution.AqrabBalad;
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

module.exports = { METHODS, NAMES, HIGH_LAT, methodForCountry, methodAdjustments, timesFor, hijriString, masehiString, hm, ymd, pad };
