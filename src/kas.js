// Ringkasan kas masjid untuk layar publik.
// Periode "pekan" = Jumat s/d Kamis (kebiasaan laporan Jumat), "bulan" = tanggal 1 s/d akhir bulan.
const { ymd } = require('./prayer');

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function periodRange(period, now) {
  let start, end;
  if (period === 'bulan') {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
    end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  } else {
    const back = (now.getDay() - 5 + 7) % 7; // hari sejak Jumat terakhir
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  }
  return { start: ymd(start), end: ymd(end), label: rangeLabel(start, end, period) };
}

function rangeLabel(a, b, period) {
  if (period === 'bulan') return `${['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'][a.getMonth()]} ${a.getFullYear()}`;
  const left = a.getMonth() === b.getMonth() ? `${a.getDate()}` : `${a.getDate()} ${BULAN[a.getMonth()]}`;
  return `${left} – ${b.getDate()} ${BULAN[b.getMonth()]} ${b.getFullYear()}`;
}

function kasSummary(kas, now = new Date()) {
  if (!kas || !kas.enabled) return null;
  const today = ymd(now);
  const p = periodRange(kas.period, now);
  const items = (kas.items || []).filter((i) => i.date && i.date <= today && (!kas.openingDate || i.date >= kas.openingDate));
  let saldoAwal = +kas.openingBalance || 0;
  let masuk = 0;
  let keluar = 0;
  const inPeriod = [];
  for (const i of items) {
    const v = Math.abs(+i.amount || 0) * (i.type === 'out' ? -1 : 1);
    if (i.date < p.start) saldoAwal += v;
    else { if (v >= 0) masuk += v; else keluar -= v; inPeriod.push(i); }
  }
  inPeriod.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return {
    period: kas.period === 'bulan' ? 'bulan' : 'pekan',
    label: p.label,
    start: p.start,
    end: p.end,
    saldoAwal, masuk, keluar, saldoAkhir: saldoAwal + masuk - keluar,
    recent: inPeriod.slice(0, 6).map((i) => ({ date: i.date, desc: i.desc, type: i.type, amount: Math.abs(+i.amount || 0) })),
    count: inPeriod.length,
  };
}

module.exports = { kasSummary, periodRange };
