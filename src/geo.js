// Lokasi global: cari kota di seluruh dunia (online, layanan gratis Open-Meteo, tanpa akun),
// tebakan mata uang per negara, dan pemeriksaan zona waktu PC vs zona waktu lokasi masjid.
// Yang dikirim ke layanan hanya nama kota yang diketik.
const { methodForCountry } = require('./prayer');

const COUNTRY_CURRENCY = {
  ID: 'IDR', MY: 'MYR', SG: 'SGD', BN: 'BND', PH: 'PHP', TH: 'THB',
  US: 'USD', CA: 'CAD', AU: 'AUD', NZ: 'NZD', GB: 'GBP', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', RU: 'RUB', ZA: 'ZAR',
  DE: 'EUR', FR: 'EUR', NL: 'EUR', BE: 'EUR', AT: 'EUR', IT: 'EUR', ES: 'EUR', PT: 'EUR', IE: 'EUR', FI: 'EUR', GR: 'EUR', LU: 'EUR', XK: 'EUR', BA: 'EUR',
  SA: 'SAR', AE: 'AED', QA: 'QAR', KW: 'KWD', BH: 'BHD', OM: 'OMR', JO: 'JOD', EG: 'EGP', MA: 'MAD', DZ: 'DZD', TN: 'TND', LY: 'LYD',
  IQ: 'IQD', IR: 'IRR', TR: 'TRY', AZ: 'AZN', KZ: 'KZT', UZ: 'UZS', PK: 'PKR', IN: 'INR', BD: 'BDT', LK: 'LKR', AF: 'AFN',
  NG: 'NGN', KE: 'KES', TZ: 'TZS', UG: 'UGX', SN: 'XOF', ML: 'XOF', NE: 'XOF', CI: 'XOF', BF: 'XOF', CM: 'XAF', TD: 'XAF',
  SD: 'SDG', SO: 'SOS', ET: 'ETB', JP: 'JPY', CN: 'CNY', KR: 'KRW', HK: 'HKD',
};
const currencyForCountry = (cc) => COUNTRY_CURRENCY[String(cc || '').toUpperCase()] || '';

/** Cari kota. Hasil: [{name, region, country, cc, lat, lon, timezone, method}] */
async function searchCity(query, lang = 'en') {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const url = 'https://geocoding-api.open-meteo.com/v1/search?count=10&format=json'
    + `&language=${encodeURIComponent(lang)}&name=${encodeURIComponent(q)}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  return (j.results || []).map((x) => ({
    name: x.name,
    region: [x.admin2, x.admin1].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i && v !== x.name).join(', '),
    country: x.country || x.country_code || '',
    cc: (x.country_code || '').toUpperCase(),
    lat: Math.round(x.latitude * 10000) / 10000,
    lon: Math.round(x.longitude * 10000) / 10000,
    timezone: x.timezone || '',
    method: methodForCountry(x.country_code),
    currency: currencyForCountry(x.country_code),
  }));
}

/** Selisih UTC (menit) sebuah zona waktu pada saat tertentu; null bila zona tidak dikenal. */
function tzOffsetMin(tz, at = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(at).reduce((o, p) => ((o[p.type] = p.value), o), {});
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
  } catch {
    return null;
  }
}

/** Zona waktu PC berbeda dengan zona waktu lokasi masjid? */
function tzMismatch(loc, at = new Date()) {
  if (!loc || !loc.timezone) return null;
  const want = tzOffsetMin(loc.timezone, at);
  const have = -at.getTimezoneOffset();
  if (want === null || want === have) return null;
  const pcTz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const fmt = (m) => `UTC${m < 0 ? '−' : '+'}${Math.floor(Math.abs(m) / 60)}${Math.abs(m) % 60 ? ':' + String(Math.abs(m) % 60).padStart(2, '0') : ''}`;
  return { want: `${loc.timezone} (${fmt(want)})`, have: `${pcTz} (${fmt(have)})` };
}

module.exports = { searchCity, currencyForCountry, tzOffsetMin, tzMismatch, COUNTRY_CURRENCY };
