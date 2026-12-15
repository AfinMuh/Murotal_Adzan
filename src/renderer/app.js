// UI pengaturan Mihrab.
// `api` disediakan oleh preload.js (window.api). `I18N` dari ../i18n.js.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtDur = (s) => (isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}` : '0:00');
const uid = () => Math.random().toString(36).slice(2, 10);
const t = (k, v) => I18N.t(k, v);
const pname = (k) => I18N.prayer(k);
const dayName = (i) => I18N.day(i);
const monthName = (i) => I18N.month(i);
const LOC = () => I18N.locale();
// Format jam (24/12) & mata uang kas — mengikuti pengaturan
const tm = (hhmm) => I18N.time(hhmm, D && D.settings && D.settings.timeFormat);
const CUR = () => (D && D.kas && D.kas.currency) || 'IDR';
const money = (n) => I18N.money(n, CUR());
const parseAmount = (s) => I18N.parseMoney(s, CUR());
const numFmt = (n) => I18N.num(n, CUR());

const PRAYER_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const STRIP_KEYS = ['imsak', 'fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

let D = null; // data aplikasi
let STATUS = null;
let METHODS = {};
let times2 = []; // waktu sholat hari ini & besok
let currentTab = 'home';
let POSTER_DIR = '';
let BG_DIR = '';
let khotbahMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
const logs = [];

// ---------------- util ----------------
function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => (a[k] ??= {}), o)[last] = v; }
async function save(key) { if (key === 'location') D.location.configured = true; await api.setData(key, D[key]); }
let toastT;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600); }
function log(msg, isErr) {
  const d = new Date();
  logs.unshift({ t: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, msg, isErr });
  logs.length = Math.min(logs.length, 100);
  if (currentTab === 'home') renderLog();
  if (isErr) { toast(msg); api.logEvent('err', msg); }
}

/** Terapkan bahasa ke teks statis (data-i18n) & arah tulisan. */
function applyLanguage(lang) {
  I18N.lang = I18N.norm(lang);
  document.documentElement.lang = I18N.lang;
  document.documentElement.dir = I18N.dir();
  $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  $$('#nav button').forEach((b) => { const s = b.querySelector('[data-i18n]'); if (s) b.title = s.textContent; });
}
/** Tema aplikasi PC: 'gelap' (bawaan), 'kaca', 'neon', atau 'bento'. */
const APP_THEMES = ['kaca', 'neon', 'bento'];
function applyTheme(th) { APP_THEMES.forEach((x) => document.body.classList.toggle('theme-' + x, th === x)); }

/** Ikat semua input ber-atribut data-k ke D; simpan otomatis saat berubah. */
function bindInputs(root, after) {
  $$('[data-k]', root).forEach((el) => {
    const v = getPath(D, el.dataset.k);
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? '';
    el.addEventListener('change', async () => {
      const val = el.type === 'checkbox' ? el.checked : (el.type === 'number' || el.type === 'range') ? Number(el.value) : el.value;
      setPath(D, el.dataset.k, val);
      await save(el.dataset.k.split('.')[0]);
      after && after(el.dataset.k, val);
    });
  });
}

function fileChips(files, removeAttr) {
  if (!files.length) return `<span class="hint">${t('Belum ada file.')}</span>`;
  return files.map((f, i) => `<span class="chip" title="${esc(f.path)}">${esc(f.title || baseName(f.path))}<button ${removeAttr}="${i}" title="${t('Hapus dari daftar')}">✕</button></span>`).join('');
}

// ---------------- pemutar ----------------
const player = new Player({ 1: $('#v1'), 2: $('#v2'), 3: $('#v3') }, {
  getFadeMs: () => (D ? +D.settings.fadeMs || 0 : 800),
  onChange: renderNowbar,
  onLog: log,
});

let lastReported = '';
function renderNowbar(s) {
  const top = s.channels[s.top];
  $('#nowLevel').textContent = s.top ? `${t('Level')} ${s.top} · ${LEVEL_NAME[s.top]}` : t('Diam');
  $('#nowTitle').textContent = top ? `${top.title}${top.item && top.item !== top.title ? ' — ' + top.item : ''}${top.count > 1 ? ` (${top.idx + 1}/${top.count})` : ''}` : t('Tidak ada yang diputar');
  $('#nowProg').style.width = top && top.duration ? `${(top.current / top.duration) * 100}%` : '0';
  $('#nowTime').textContent = top ? `${fmtDur(top.current)} / ${fmtDur(top.duration)}` : '';
  $('#lanes').innerHTML = [1, 2, 3].map((l) => {
    const c = s.channels[l];
    const st = c.active ? t(c.held ? 'dijeda' : l === s.top ? 'diputar' : s.quiet && l < 3 ? 'ditahan (sholat)' : 'menunggu') : '–';
    return `<span class="lane l${l} ${c.active ? 'active' : ''} ${l === s.top ? 'top' : ''} ${s.quiet && l < 3 && c.active ? 'quiet' : ''}">${LEVEL_NAME[l]}: ${st}</span>`;
  }).join('');
  [1, 2, 3].forEach((l) => $(`#v${l}`).classList.toggle('show', l === s.top && s.channels[l].hasVideo));
  const rep = JSON.stringify({ title: s.title, top: s.top, quiet: s.quiet, channels: Object.fromEntries([1, 2, 3].map((l) => {
    const c = s.channels[l];
    return [l, { active: c.active, held: c.held, title: c.title, item: c.item, idx: c.idx, count: c.count }];
  })) });
  if (rep !== lastReported) { lastReported = rep; api.reportPlayer(JSON.parse(rep)); }
  if (currentTab === 'murotal') markPlaying();
}
$('#nowProg').parentElement.addEventListener('click', (e) => {
  const s = player.state(); const c = s.channels[s.top];
  if (!c || !c.duration) return;
  const r = e.currentTarget.getBoundingClientRect();
  const x = I18N.dir() === 'rtl' ? r.right - e.clientX : e.clientX - r.left;
  player.seek(s.top, (x / r.width) * c.duration);
});
$('#stopAll').onclick = () => player.stopAll();

api.on('player:trigger', (level, payload) => player.trigger(level, payload));
api.on('player:stopAll', () => player.stopAll());
// Perintah dari panel admin HP
api.on('admin:control', (c) => {
  switch (c.cmd) {
    case 'trigger': player.trigger(c.level, c.payload); break;
    case 'murotal-play': playMurotal(0); break;
    case 'murotal-toggle': if (player.state().channels[1].active) player.togglePause(1); else playMurotal(0); break;
    case 'murotal-next': player.next(1); break;
    case 'stop': if ([1, 2, 3].includes(c.level)) player.stop(c.level); break;
    case 'stop-all': player.stopAll(); break;
  }
});
// Data diubah dari panel admin HP: perbarui salinan di sini agar tidak tertimpa
const TAB_KEYS = { kas: ['kas'], publik: ['slides', 'mosque'], khotbah: ['khotbah'], jadwal: ['schedules'], home: ['schedules', 'mosque'] };
api.on('data:changed', (key, value) => {
  D[key] = value;
  if ((TAB_KEYS[currentTab] || []).includes(key) && $('#modal').hidden && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName)) render();
});
api.on('status:changed', async () => { STATUS = await api.status(); if (['home', 'publik', 'setelan'].includes(currentTab)) render(); });

function murotalOpts() {
  const m = D.murotal;
  return { loop: m.loop, shuffle: m.shuffle, volume: m.volume, resumeAfterInterrupt: m.resumeAfterInterrupt };
}
function playMurotal(i = 0) {
  if (!LIC || !LIC.active) return;
  if (!D.murotal.playlist.length) return toast(t('Playlist murotal masih kosong.'));
  if (PHASE) toast(t('Sedang jeda sholat — murotal mulai setelah {time}.', { time: PHASE.end }));
  player.startMurotal(D.murotal.playlist, murotalOpts(), i);
}

// ---------------- jam & waktu sholat ----------------
async function refreshTimes() {
  times2 = await api.prayerRange(ymd(new Date()), 2);
}
function nextPrayer() {
  const now = new Date();
  for (const day of times2) {
    for (const k of PRAYER_KEYS) {
      const [h, m] = day[k].split(':').map(Number);
      const [y, mo, d] = day.date.split('-').map(Number);
      const at = new Date(y, mo - 1, d, h, m);
      if (at > now) return { key: k, time: day[k], at };
    }
  }
  return null;
}
let lastDay = ymd(new Date());
setInterval(async () => {
  const now = new Date();
  $('#sideClock').textContent = D.settings.timeFormat === '12'
    ? tm(`${pad(now.getHours())}:${pad(now.getMinutes())}`).replace(/ /, `:${pad(now.getSeconds())} `)
    : `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  if (ymd(now) !== lastDay) { lastDay = ymd(now); await refreshTimes(); if (currentTab === 'home') render(); }
  const n = nextPrayer();
  if (n) {
    const diff = Math.max(0, Math.floor((n.at - now) / 1000));
    const name = pname(n.key === 'dhuhr' && n.at.getDay() === 5 ? 'jumat' : n.key);
    $('#sideNext').textContent = `${name} ${tm(n.time)} · −${Math.floor(diff / 3600)}:${pad(Math.floor((diff % 3600) / 60))}:${pad(diff % 60)}`;
  }
  if (currentTab === 'home' && now.getSeconds() === 0) renderUpcoming();
}, 1000);

// ---------------- navigasi ----------------
$('#nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  currentTab = b.dataset.tab;
  $$('#nav button').forEach((x) => x.classList.toggle('on', x === b));
  $$('.tab').forEach((x) => x.classList.toggle('on', x.id === 'tab-' + currentTab));
  render();
});
function render() {
  ({ home: renderHome, kas: renderKas, iqamah: renderIqamah, murotal: renderMurotal, jadwal: renderJadwal, adzan: renderAdzan, khotbah: renderKhotbah, publik: renderPublik, setelan: renderSetelan })[currentTab]();
}

// ---------------- MODE SHOLAT (jeda iqamah) ----------------
let PHASE = null;
const PHASE_TEXT = { iqamah: 'Menuju iqamah', khotbah: 'Khotbah Jumat berlangsung · iqamah', sholat: 'Sholat berlangsung' };
const phaseName = (ph) => pname(ph.jumat ? 'jumat' : ph.key);
function setPhase(ph) {
  PHASE = ph;
  player.setQuiet(!!ph);
  $('#phaseBar').hidden = !ph;
  if (ph) {
    $('#phaseTitle').textContent = `${t(PHASE_TEXT[ph.phase])} ${phaseName(ph)}`;
    $('#phaseNote').textContent = t('Murotal & jadwal ditahan sampai {time}, lalu dilanjutkan otomatis.', { time: ph.end });
  }
  updatePhaseCount();
  if (currentTab === 'iqamah') renderIqamah();
}
function updatePhaseCount() {
  if (!PHASE) return;
  const target = PHASE.phase === 'sholat' ? PHASE.endAt : PHASE.iqamahAt;
  const s = Math.max(0, Math.round((target - Date.now()) / 1000));
  const label = t(PHASE.phase === 'sholat' ? 'selesai' : 'iqamah');
  $('#phaseCount').textContent = `${label} ${tm(PHASE.phase === 'sholat' ? PHASE.end : PHASE.iqamah)} · −${Math.floor(s / 60)}:${pad(s % 60)}`;
}
setInterval(updatePhaseCount, 1000);
api.on('phase:changed', setPhase);
$('#phaseEnd').onclick = () => { if (confirm(t('Akhiri jeda sholat sekarang? Murotal & jadwal yang tertahan akan langsung lanjut.'))) api.endPhase(); };

// ---------------- IQAMAH & SHOLAT ----------------
async function renderIqamah() {
  const el = $('#tab-iqamah');
  const Q = D.iqamah;
  const [today] = await api.iqamahWindows(ymd(new Date()), 1);
  const byKey = Object.fromEntries(today.windows.map((w) => [w.jumat ? 'jumat' : w.key, w]));
  const isFri = new Date().getDay() === 5;
  const rows = [...PRAYER_KEYS, 'jumat'];
  const label = (k) => (k === 'jumat' ? `${pname('jumat')} <small class="hint">${t('(adzan → khotbah → iqamah)')}</small>` : pname(k));
  el.innerHTML = `
    <h2>${t('Jeda Iqamah &amp; Mode Sholat')}</h2>
    <p class="hint">${t('Setelah adzan, murotal dan jadwal audio <b>ditahan</b> sampai sholat selesai, lalu dilanjutkan otomatis. Jadwal yang jatuh di tengah jeda ditunda sampai jeda selesai. Adzan dan bel iqamah tetap berbunyi.')}</p>
    ${PHASE ? `<div class="card" style="margin-bottom:16px;border-color:var(--gold)"><b>${t('Sedang jeda:')} ${esc(t(PHASE_TEXT[PHASE.phase]))} ${esc(phaseName(PHASE))}</b> — ${t('sampai {time}', { time: esc(PHASE.end) })}</div>` : ''}
    <div class="card">
      <div class="row"><input type="checkbox" id="iq0" data-k="iqamah.enabled" /><label for="iq0">${t('Aktifkan jeda iqamah &amp; mode sholat')}</label></div>
      <table><tr><th>${t('Aktif')}</th><th>${t('Waktu')}</th><th class="num">${t('Adzan → iqamah (menit)')}</th><th class="num">${t('Lama sholat (menit)')}</th><th class="num">${t('Hari ini')}</th></tr>
      ${rows.map((k) => {
        const w = byKey[k];
        const isToday = k === 'jumat' ? isFri : !(k === 'dhuhr' && isFri);
        return `<tr class="${PHASE && w && PHASE.adzanAt === w.adzanAt ? 'today' : ''}">
          <td><input type="checkbox" data-k="iqamah.prayers.${k}.enabled" /></td><td>${label(k)}</td>
          <td><input type="number" min="0" max="120" data-k="iqamah.prayers.${k}.iqamah" style="width:80px" /></td>
          <td><input type="number" min="0" max="120" data-k="iqamah.prayers.${k}.sholat" style="width:80px" /></td>
          <td class="num">${w && isToday ? `<bdi>${tm(w.adzan)} → <b>${tm(w.iqamah)}</b> → ${tm(w.end)}</bdi>` : '<span class="hint">–</span>'}</td></tr>`;
      }).join('')}</table>
      <p class="hint">${t('Contoh Jumat: adzan 11:33 + 30 menit (khotbah) = iqamah 12:03, lalu sholat 15 menit, jadi jeda selesai 12:18.')}</p>
    </div>
    <div class="grid" style="margin-top:16px">
      <div class="card">
        <h3>${t('Bel iqamah (opsional)')}</h3>
        <p class="hint">${t('Diputar tepat pada waktu iqamah. Kosongkan jika tidak memakai bel.')}</p>
        <div class="row"><span class="url" style="flex:1">${Q.bellFile ? esc(baseName(Q.bellFile)) : `<span class="hint">${t('tidak ada')}</span>`}</span>
          <button class="btn small" id="bellPick">${t('Pilih…')}</button>
          ${Q.bellFile ? `<button class="btn small" id="bellTest">▶ ${t('Coba')}</button><button class="btn small" id="bellClear">✕</button>` : ''}</div>
        <div class="row"><label>${t('Volume bel')}</label><input type="range" min="0" max="100" data-k="iqamah.bellVolume" /></div>
      </div>
      <div class="card">
        <h3>${t('Layar publik')}</h3>
        <div class="row"><input type="checkbox" id="iq1" data-k="iqamah.showOnScreen" /><label for="iq1">${t('Tampilkan hitung mundur iqamah &amp; layar "sholat berlangsung"')}</label></div>
        <p class="hint">${t('Layar publik berganti sendiri mengikuti jam — tidak perlu membuka alamat lain. Tombol di bawah hanya untuk melihat contoh tampilannya sekarang.')}</p>
        <p class="hint">${t('Pratinjau:')}</p>
        <div class="row">
          <button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=iqamah">${t('Menuju iqamah')}</button>
          <button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=khotbah">${t('Khotbah Jumat')}</button>
          <button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=sholat">${t('Sholat berlangsung')}</button>
        </div>
      </div>
    </div>`;
  bindInputs(el, () => setTimeout(renderIqamah, 50));
  $('#bellPick').onclick = async () => {
    const [p] = await api.pickFiles({ title: t('Pilih file bel iqamah') });
    if (!p) return;
    Q.bellFile = p; await save('iqamah'); renderIqamah();
  };
  if ($('#bellClear')) $('#bellClear').onclick = async () => { Q.bellFile = ''; await save('iqamah'); renderIqamah(); };
  if ($('#bellTest')) $('#bellTest').onclick = () => player.trigger(3, { title: t('Coba bel iqamah'), items: [{ path: Q.bellFile, title: baseName(Q.bellFile), volume: Q.bellVolume }] });
}

// ---------------- BERANDA ----------------
function prayerStrip(day, highlightNext = true) {
  const n = highlightNext ? nextPrayer() : null;
  const isFri = new Date(day.date + 'T12:00').getDay() === 5;
  return `<div class="prayer-strip">${STRIP_KEYS.map((k) => `<div class="${n && n.key === k && ymd(n.at) === day.date ? 'next' : ''}"><small>${pname(k === 'dhuhr' && isFri ? 'jumat' : k)}</small><b>${tm(day[k])}</b></div>`).join('')}</div>`;
}
const URL_KIND = {
  local: ['Komputer ini saja', 'Hanya bisa dibuka di PC ini sendiri.'],
  lan: ['Wi-Fi / kabel LAN', 'Pakai alamat ini di TV & HP yang tersambung ke Wi-Fi/router masjid yang sama.'],
  vpn: ['VPN (Tailscale dll.)', 'Untuk perangkat yang memasang VPN yang sama — bisa dari luar masjid.'],
  virtual: ['Adaptor virtual', 'Dibuat oleh WSL/Hyper-V/Docker/VirtualBox. Tidak bisa dibuka TV/HP — abaikan.'],
  internet: ['Internet (tunnel)', 'Bisa dibuka dari mana saja lewat internet.'],
  custom: ['Alamat khusus', 'Diisi sendiri di Pengaturan → Alamat jaringan (mis. IP publik jaringan hotel).'],
};
const customUrls = (port) => ((STATUS && STATUS.net && STATUS.net.hosts) || []).map((h) => `http://${h}:${port}`);
function publicUrls(full) {
  if (!STATUS) return '';
  const info = STATUS.lanInfo || STATUS.lan.map((url) => ({ url, kind: 'lan' }));
  const urls = [{ url: `http://localhost:${STATUS.port}`, kind: 'local' }, ...customUrls(STATUS.port).map((url) => ({ url, kind: 'custom' })), ...info];
  if (STATUS.tunnel && STATUS.tunnel.url) urls.push({ url: STATUS.tunnel.url, kind: 'internet' });
  const row = (x) => `<div class="url-row ${x.kind}"><div class="row" style="margin:0"><span class="url" dir="ltr">${esc(x.url)}</span><button class="btn small" data-open="${esc(x.url)}">${t('Buka')}</button>
      <span class="badge kind-${x.kind}">${t(URL_KIND[x.kind][0])}</span></div>${full ? `<div class="hint">${t(URL_KIND[x.kind][1])}${x.iface ? ` <span dir="ltr">(${esc(x.iface)})</span>` : ''}</div>` : ''}</div>`;
  const shown = urls.filter((x) => x.kind !== 'virtual' || full);
  const virt = urls.filter((x) => x.kind === 'virtual');
  return (full ? urls.filter((x) => x.kind !== 'virtual').map(row).join('') + (virt.length ? `<details class="virt"><summary>${t('{n} alamat adaptor virtual (tidak dipakai)', { n: virt.length })}</summary>${virt.map(row).join('')}</details>` : '')
    : shown.map(row).join(''))
    + (STATUS.serverError ? `<p class="err">${esc(STATUS.serverError)}</p>` : '');
}
function renderHome() {
  const el = $('#tab-home');
  const today = times2[0];
  const m = D.murotal;
  el.innerHTML = `
    <h2>${esc(D.mosque.name)}</h2>
    <p class="hint">${esc(D.location.city)} · ${esc(t(METHODS[D.location.method] || ''))}</p>
    <div class="card" style="margin-bottom:16px">${today ? prayerStrip(today) : ''}</div>
    ${LIC && LIC.warn ? `<div class="card lic-warn"><b>${t('Lisensi berakhir dalam {n} hari', { n: LIC.daysLeft })}</b> <span class="hint">${t('Hubungi penyedia Mihrab untuk memperpanjang, lalu tekan Cek sekarang di Pengaturan.')}</span></div>` : ''}
    <div class="home-grid">
      <div class="card home-murotal">
        <h3>${t('Murotal (level 1)')}</h3>
        <p class="hint">${t('{n} file di playlist', { n: m.playlist.length })} · ${t(m.loop ? 'berulang' : 'sekali jalan')}${m.shuffle ? ' · ' + t('acak') : ''}</p>
        <div class="row transport">
          <button class="btn primary" id="hPlay">▶ ${t('Putar murotal')}</button>
          <button class="btn icon" id="hPause" title="${t('Jeda/Lanjut')}">⏯</button>
          <button class="btn icon" id="hNext" title="${t('Berikutnya')}">⏭</button>
          <button class="btn icon danger" id="hStop" title="${t('Stop')}">■</button>
        </div>
        <div class="row"><label>${t('Volume murotal')}</label><input type="range" min="0" max="100" data-k="murotal.volume" /></div>
      </div>
      <div class="card health home-health ${HEALTH.level}" id="healthCard">${healthCard()}</div>
      <div class="card home-log">
        <h3>${t('Catatan kejadian')}</h3>
        <div class="log" id="log"></div>
      </div>
      <div class="card">
        <h3>${t('Akan datang (36 jam)')}</h3>
        <div id="upcoming" class="list"></div>
      </div>
      <div class="card">
        <h3>${t('Alamat layar publik')}</h3>
        <p class="hint">${t('Buka di TV/HP yang tersambung ke jaringan (Wi-Fi/LAN) yang sama.')}</p>
        ${publicUrls()}
      </div>
    </div>`;
  bindInputs(el, () => player.updateMurotalOpts(murotalOpts()));
  $('#hPlay').onclick = () => playMurotal();
  $('#hPause').onclick = () => player.togglePause(1);
  $('#hNext').onclick = () => player.next(1);
  $('#hStop').onclick = () => player.stop(1);
  renderUpcoming();
  renderLog();
  bindHealthCard();
}
async function renderUpcoming() {
  STATUS = await api.status();
  const box = $('#upcoming');
  if (!box) return;
  const now = new Date();
  const today = ymd(now);
  const besok = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const dayLabel = (d) => (d === today ? '' : d === besok ? t('Besok') + ' ' : dayName(new Date(d + 'T12:00').getDay()) + ' ');
  box.innerHTML = STATUS.upcoming.length ? STATUS.upcoming.map((e) => `
    <div class="item"><span class="lv lv${e.level}">${e.level}</span>
      <div class="t">${esc(e.title)}</div>
      <b class="num">${dayLabel(e.at.slice(0, 10))}${tm(e.at.slice(11))}</b></div>`).join('')
    : `<p class="hint">${t('Belum ada. Pasang file adzan di menu Adzan &amp; Lokasi.')}</p>`;
}
function renderLog() {
  const box = $('#log');
  if (box) box.innerHTML = logs.length ? logs.map((l) => `<div class="${l.isErr ? 'e' : ''}">${l.t} — ${esc(l.msg)}</div>`).join('') : `<p class="hint">${t('Belum ada kejadian.')}</p>`;
}
document.addEventListener('click', (e) => {
  const o = e.target.closest('[data-open]');
  if (o) api.openExternal(o.dataset.open);
});

// ---------------- KEANDALAN ----------------
let HEALTH = { level: 'ok', items: [], checkedAt: 0 };
const H_ICON = { ok: '✓', warn: '!', err: '✕', info: 'i' };
const FIX = {
  adzan: ['Buka Adzan', () => goTab('adzan')], iqamah: ['Buka Iqamah', () => goTab('iqamah')], murotal: ['Buka Murotal', () => goTab('murotal')],
  jadwal: ['Buka Jadwal', () => goTab('jadwal')], publik: ['Buka Layar Publik', () => goTab('publik')], setelan: ['Buka Pengaturan', () => goTab('setelan')],
  clock: ['Atur jam Windows', () => api.healthOpen('clock').then((ok) => ok || toast(t('Aktifkan sinkronisasi waktu otomatis: sudo timedatectl set-ntp true')))],
  power: ['Atur mode tidur', () => api.healthOpen('power').then((ok) => ok || toast(t('Matikan suspend otomatis di pengaturan daya.')))],
};
function goTab(tab) { const b = $(`#nav button[data-tab="${tab}"]`); if (b) b.click(); }
function healthCard() {
  const H = HEALTH;
  const head = t(H.level === 'err' ? 'Ada masalah yang perlu dicek' : H.level === 'warn' ? 'Berjalan, ada yang perlu diperhatikan' : 'Semua baik');
  const when = H.checkedAt ? new Date(H.checkedAt).toLocaleString(LOC(), { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : t('belum');
  const shown = H.items.filter((i) => i.level !== 'ok');
  const oks = H.items.filter((i) => i.level === 'ok');
  return `
    <div class="row" style="margin:0"><h3 style="margin:0;flex:1">${t('Kesehatan sistem')} — ${head}</h3>
      <span class="hint" style="margin:0">${t('Diperiksa:')} ${esc(when)}</span>
      <button class="btn small" id="hCheck">${t('Periksa sekarang')}</button><button class="btn small" id="hLog">${t('Riwayat…')}</button></div>
    ${shown.map((i) => `<div class="hitem ${i.level}"><span class="hi">${H_ICON[i.level]}</span><div class="t"><b>${esc(i.title)}</b><small>${esc(i.detail)}</small></div>
      ${FIX[i.fix] ? `<button class="btn small" data-fix="${i.fix}">${t(FIX[i.fix][0])}</button>` : ''}</div>`).join('')}
    ${oks.length ? `<div class="hoks">${oks.map((i) => `<span title="${esc(i.detail)}">✓ ${esc(i.title)}</span>`).join('')}</div>` : ''}`;
}
function bindHealthCard() {
  const el = $('#healthCard');
  if (!el) return;
  $('#hCheck').onclick = async () => {
    $('#hCheck').disabled = true; $('#hCheck').textContent = t('Memeriksa…');
    await api.healthCheck();
  };
  $('#hLog').onclick = showHistory;
  $$('[data-fix]', el).forEach((b) => (b.onclick = FIX[b.dataset.fix][1]));
}
function setHealth(r) {
  if (!r) return;
  HEALTH = r;
  const nb = $('#nav button[data-tab="home"]');
  nb.classList.toggle('alert', r.level === 'err');
  const el = $('#healthCard');
  if (el) { el.className = `card health home-health ${r.level}`; el.innerHTML = healthCard(); bindHealthCard(); }
}
api.on('health:changed', setHealth);
api.on('nav:tab', goTab);
async function showHistory() {
  const rows = await api.healthLog(400);
  const fmt = (ms) => new Date(ms).toLocaleString(LOC(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  openModal(`
    <h2>${t('Riwayat kejadian')}</h2>
    <p class="hint">${t('Adzan & jadwal yang diputar, file gagal, PC tidur, jam melenceng, dll. Tersimpan walau aplikasi ditutup.')}</p>
    <div class="row"><label><input type="checkbox" id="histErr" /> ${t('Hanya masalah')}</label></div>
    <div class="log hist" id="histBox"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn" id="histClose">${t('Tutup')}</button></div>`, () => {
    const draw = () => {
      const only = $('#histErr').checked;
      $('#histBox').innerHTML = rows.filter((r) => !only || r.level !== 'info').map((r) => `<div class="${r.level === 'err' ? 'e' : r.level === 'warn' ? 'w' : ''}">${fmt(r.t)} — ${esc(r.msg)}</div>`).join('') || `<p class="hint">${t('Kosong.')}</p>`;
    };
    $('#histErr').onchange = draw;
    $('#histClose').onclick = closeModal;
    draw();
  });
}

// Uji apakah file benar-benar bisa diputar (bukan sekadar ada): muat metadata di pemutar Chromium.
api.on('health:probe', async (id, paths) => {
  const res = {};
  for (const p of paths) {
    res[p] = await new Promise((resolve) => {
      const a = document.createElement('video');
      a.preload = 'metadata';
      a.muted = true;
      const end = (v) => { clearTimeout(timer); a.removeAttribute('src'); a.load(); resolve(v); };
      // Kirim kunci (Indonesia); proses utama menerjemahkan sesuai bahasa saat ditampilkan.
      const timer = setTimeout(() => end('tidak merespons'), 10000);
      a.onloadedmetadata = () => end(a.duration > 0.3 ? '' : 'durasi kosong');
      a.onerror = () => end(a.error && a.error.code === 4 ? 'format tidak didukung / file rusak' : 'tidak bisa dibuka');
      a.src = toFileUrl(p);
    });
  }
  api.probeResult(id, res);
});

// ---- Speaker (perangkat output suara) ----
let AUDIO_DEVICES = [];
async function listOutputs() {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
  } catch { return []; }
}
async function applyAudioDevice() {
  AUDIO_DEVICES = await listOutputs();
  const S = D.settings;
  let sink = '', found = true, label = S.audioDeviceLabel || '';
  if (S.audioDeviceId) {
    const dev = AUDIO_DEVICES.find((d) => d.deviceId === S.audioDeviceId) || AUDIO_DEVICES.find((d) => label && d.label === label);
    if (dev) { sink = dev.deviceId; label = dev.label || label; } else found = false;
  }
  for (const l of [1, 2, 3]) {
    const v = $(`#v${l}`);
    if (v.setSinkId && v.sinkId !== sink) await v.setSinkId(sink).catch((e) => log(t('Gagal memilih speaker:') + ' ' + e.message, true));
  }
  api.reportAudio({ selected: S.audioDeviceId, label, found, count: AUDIO_DEVICES.filter((d) => !['default', 'communications'].includes(d.deviceId)).length });
}
if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', () => setTimeout(async () => {
  await applyAudioDevice();
  if (currentTab === 'setelan') renderSetelan();
}, 800));
function beepUrl() {
  // Nada uji 1 detik (880 Hz lalu 660 Hz), dibuat di memori.
  const rate = 22050, n = rate, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const f = i < n / 2 ? 880 : 660, env = Math.min(1, i / 400, (n - i) / 400, Math.abs(i - n / 2) / 300 + 0.0);
    v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * f * i) / rate) * 0.5 * env * 32767, true);
  }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
async function testSpeaker(deviceId) {
  const a = new Audio(beepUrl());
  if (deviceId && a.setSinkId) await a.setSinkId(deviceId).catch(() => {});
  await a.play().catch((e) => toast(t('Gagal memutar nada uji:') + ' ' + e.message));
}
function speakerCard() {
  const S = D.settings;
  const opts = AUDIO_DEVICES.filter((d) => !['default', 'communications'].includes(d.deviceId));
  const missing = S.audioDeviceId && !AUDIO_DEVICES.some((d) => d.deviceId === S.audioDeviceId || (S.audioDeviceLabel && d.label === S.audioDeviceLabel));
  return `
    <h3>${t('Speaker / output suara')}</h3>
    <p class="hint">${t('Pilih ke mana murotal, jadwal, dan adzan dikeluarkan (mis. amplifier masjid lewat USB/HDMI). Bila speaker pilihan terlepas, suara otomatis pindah ke speaker bawaan dan muncul peringatan.')}</p>
    <div class="row"><select id="spSel" style="flex:1">
      <option value="">${t('Speaker bawaan sistem')}</option>
      ${opts.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === S.audioDeviceId ? 'selected' : ''}>${esc(d.label || t('Perangkat suara {n}', { n: i + 1 }))}</option>`).join('')}
      ${missing ? `<option value="${esc(S.audioDeviceId)}" selected>${esc(S.audioDeviceLabel || t('Speaker pilihan'))} — ${t('tidak tersambung')}</option>` : ''}
    </select><button class="btn" id="spTest">🔊 ${t('Tes suara')}</button></div>
    ${missing ? `<p class="err">${t('Speaker pilihan tidak tersambung — suara keluar dari speaker bawaan.')}</p>` : ''}`;
}
function bindSpeakerCard() {
  $('#spSel').onchange = async (e) => {
    const dev = AUDIO_DEVICES.find((d) => d.deviceId === e.target.value);
    D.settings = { ...D.settings, audioDeviceId: e.target.value, audioDeviceLabel: dev ? dev.label : '' };
    await save('settings');
    await applyAudioDevice();
    toast(dev ? t('Suara dikeluarkan ke: {name}', { name: dev.label }) : t('Memakai speaker bawaan.'));
    renderSetelan();
  };
  $('#spTest').onclick = () => testSpeaker($('#spSel').value);
}

// ---------------- MUROTAL ----------------
async function addMurotalPaths(paths) {
  const ok = paths.filter((p) => /\.(mp3|wav|mp4|m4a|ogg|webm)$/i.test(p));
  if (!ok.length) return toast(t('Hanya file .mp3, .wav, .mp4 (juga .m4a/.ogg/.webm).'));
  D.murotal.playlist.push(...ok.map((p) => ({ path: p, title: baseName(p) })));
  await save('murotal');
  renderMurotal();
  toast(t('{n} file ditambahkan.', { n: ok.length }));
}
async function renderMurotal() {
  const el = $('#tab-murotal');
  const pl = D.murotal.playlist;
  const exists = pl.length ? await api.filesExist(pl.map((x) => x.path)) : [];
  el.innerHTML = `
    <h2>${t('Murotal')} <span class="lv lv1">${t('Level')} 1</span></h2>
    <p class="hint">${t('Prioritas paling rendah. Otomatis dijeda saat ada jadwal atau adzan, lalu dilanjutkan dari posisi terakhir.')}</p>
    <div class="grid" style="grid-template-columns: 2fr 1fr">
      <div class="card">
        <div class="drop" id="drop">${t('Seret file .mp3 / .wav / .mp4 ke sini, atau')} <button class="btn small" id="addFiles">${t('Pilih file…')}</button></div>
        <div class="list" id="plist">${pl.map((f, i) => `
          <div class="item ${exists[i] ? '' : 'missing'}" data-i="${i}">
            <button class="btn small" data-act="play" title="${t('Putar dari sini')}">▶</button>
            <div class="t">${i + 1}. ${esc(f.title)}<small dir="ltr">${exists[i] ? esc(f.path) : t('File tidak ditemukan:') + ' ' + esc(f.path)}</small></div>
            <button class="btn small" data-act="up" title="${t('Naik')}">▲</button>
            <button class="btn small" data-act="down" title="${t('Turun')}">▼</button>
            <button class="btn small danger" data-act="del" title="${t('Hapus dari playlist (file asli tidak dihapus)')}">✕</button>
          </div>`).join('') || `<p class="hint">${t('Playlist kosong.')}</p>`}</div>
      </div>
      <div class="card">
        <h3>${t('Kontrol')}</h3>
        <div class="transport-grid">
          <button class="btn primary" id="mPlay">▶ ${t('Putar')}</button>
          <button class="btn icon" id="mPause" title="${t('Jeda/Lanjut')}">⏯</button>
          <button class="btn icon" id="mPrev" title="${t('Sebelumnya')}">⏮</button>
          <button class="btn icon" id="mNext" title="${t('Berikutnya')}">⏭</button>
          <button class="btn icon danger" id="mStop" title="${t('Stop')}">■</button>
        </div>
        <h3 style="margin-top:16px">${t('Opsi')}</h3>
        <div class="row"><label>${t('Volume')}</label><input type="range" min="0" max="100" data-k="murotal.volume" /></div>
        <div class="row"><input type="checkbox" id="o1" data-k="murotal.loop" /><label for="o1">${t('Ulangi playlist terus')}</label></div>
        <div class="row"><input type="checkbox" id="o2" data-k="murotal.shuffle" /><label for="o2">${t('Acak urutan')}</label></div>
        <div class="row"><input type="checkbox" id="o3" data-k="murotal.resumeAfterInterrupt" /><label for="o3">${t('Lanjutkan setelah disela jadwal/adzan')}</label></div>
        <div class="row"><input type="checkbox" id="o4" data-k="murotal.autoStart" /><label for="o4">${t('Putar otomatis saat aplikasi dibuka')}</label></div>
      </div>
    </div>`;
  bindInputs(el, () => player.updateMurotalOpts(murotalOpts()));
  $('#addFiles').onclick = async () => addMurotalPaths(await api.pickFiles({ multi: true }));
  const drop = $('#drop');
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); addMurotalPaths([...e.dataTransfer.files].map((f) => api.pathForFile(f))); };
  $('#plist').onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = +b.closest('[data-i]').dataset.i;
    const act = b.dataset.act;
    if (act === 'play') return playMurotal(i);
    if (act === 'up' && i > 0) [pl[i - 1], pl[i]] = [pl[i], pl[i - 1]];
    if (act === 'down' && i < pl.length - 1) [pl[i + 1], pl[i]] = [pl[i], pl[i + 1]];
    if (act === 'del') pl.splice(i, 1);
    await save('murotal');
    renderMurotal();
  };
  $('#mPlay').onclick = () => playMurotal();
  $('#mPause').onclick = () => player.togglePause(1);
  $('#mPrev').onclick = () => player.prev(1);
  $('#mNext').onclick = () => player.next(1);
  $('#mStop').onclick = () => player.stop(1);
  markPlaying();
}
function markPlaying() {
  const c = player.ch[1];
  const cur = c.active && c.item ? c.item.path : null;
  $$('#plist .item').forEach((it) => {
    const f = D.murotal.playlist[+it.dataset.i];
    it.classList.toggle('playing', !!cur && f && f.path === cur);
  });
}

// ---------------- JADWAL ----------------
function describeSchedule(s) {
  const tms = (s.times || []).map((x) => x.type === 'prayer'
    ? (x.offset ? t(x.offset < 0 ? '{n} mnt sebelum {prayer}' : '{n} mnt setelah {prayer}', { n: Math.abs(x.offset), prayer: pname(x.prayer) }) : t('tepat {prayer}', { prayer: pname(x.prayer) }))
    : tm(x.time)).join(', ') || t('(belum ada jam)');
  let d = t('setiap hari');
  if (s.dateMode === 'dates') d = t('tanggal') + ' ' + ((s.dates || []).join(', ') || '–');
  if (s.dateMode === 'range') d = `${s.rangeStart || '…'} ${t('s/d')} ${s.rangeEnd || '…'}`;
  const days = (s.days || []).length ? ' · ' + t('hari') + ' ' + s.days.slice().sort().map((x) => dayName(x)).join(I18N.dir() === 'rtl' ? '، ' : ', ') : '';
  return `${t('Jam')} ${tms} · ${d}${days}`;
}
function renderJadwal() {
  const el = $('#tab-jadwal');
  const list = D.schedules;
  el.innerHTML = `
    <h2>${t('Jadwal Audio')} <span class="lv lv2">${t('Level')} 2</span></h2>
    <p class="hint">${t('Memutar file pilihan pada jam tertentu — bisa setiap hari, tanggal tertentu, rentang tanggal, dan/atau hari tertentu (mis. Senin &amp; Jumat jam 05:00), atau relatif terhadap waktu sholat (mis. tarhim 15 menit sebelum Subuh). Menyela murotal, tapi kalah oleh adzan.')}</p>
    <div class="row"><button class="btn primary" id="addSched">＋ ${t('Tambah jadwal')}</button></div>
    <div class="list">${list.map((s, i) => `
      <div class="card sched" data-i="${i}">
        <input type="checkbox" data-act="toggle" ${s.enabled ? 'checked' : ''} title="${t('Aktif/nonaktif')}" />
        <div class="meta"><b>${esc(s.name || t('Tanpa nama'))}</b> <span class="badge ${s.enabled ? 'on' : ''}">${t(s.enabled ? 'aktif' : 'nonaktif')}</span>
          <div>${esc(describeSchedule(s))}</div>
          <div>${t('{n} file · volume {v}%', { n: (s.files || []).length, v: s.volume ?? 100 })}</div></div>
        <button class="btn small" data-act="test">▶ ${t('Coba')}</button>
        <button class="btn small" data-act="edit">${t('Ubah')}</button>
        <button class="btn small" data-act="dup">${t('Duplikat')}</button>
        <button class="btn small danger" data-act="del">${t('Hapus')}</button>
      </div>`).join('') || `<p class="hint">${t('Belum ada jadwal.')}</p>`}</div>`;
  $('#addSched').onclick = () => editSchedule(null);
  el.querySelector('.list').onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = +b.closest('[data-i]').dataset.i;
    const s = list[i];
    switch (b.dataset.act) {
      case 'toggle': s.enabled = b.checked; await save('schedules'); renderJadwal(); break;
      case 'test': player.trigger(2, { title: s.name, items: s.files.map((f) => ({ ...f, volume: s.volume })) }); break;
      case 'edit': editSchedule(i); break;
      case 'dup': list.splice(i + 1, 0, { ...structuredClone(s), id: uid(), name: s.name + ' ' + t('(salinan)') }); await save('schedules'); renderJadwal(); break;
      case 'del':
        if (confirm(t('Hapus jadwal "{name}"? (File audionya tidak ikut terhapus.)', { name: s.name }))) { list.splice(i, 1); await save('schedules'); renderJadwal(); }
        break;
    }
  };
}

function editSchedule(index) {
  const S = index == null
    ? { id: uid(), name: '', enabled: true, files: [], volume: 100, times: [{ type: 'fixed', time: '05:00' }], dateMode: 'every', dates: [], rangeStart: ymd(new Date()), rangeEnd: '', days: [] }
    : structuredClone(D.schedules[index]);
  const box = $('#modalBox');
  const draw = () => {
    box.innerHTML = `
      <h2>${t(index == null ? 'Jadwal baru' : 'Ubah jadwal')}</h2>
      <div class="field"><span>${t('Nama jadwal')}</span><input type="text" id="sName" value="${esc(S.name)}" placeholder="${t('mis. Tarhim Subuh, Kajian Senin-Jumat')}" /></div>
      <div class="field"><span>${t('File yang diputar (berurutan)')}</span><div>${fileChips(S.files, 'data-rmf')}</div>
        <div><button class="btn small" id="sAdd">＋ ${t('Tambah file…')}</button></div></div>
      <div class="row"><label>${t('Volume')}</label><input type="range" min="0" max="100" id="sVol" value="${S.volume}" /> <span id="sVolV">${S.volume}%</span></div>
      <h3>${t('Jam putar')}</h3>
      <div id="sTimes">${S.times.map((tm, i) => `
        <div class="row" data-ti="${i}">
          <select data-tf="type"><option value="fixed" ${tm.type !== 'prayer' ? 'selected' : ''}>${t('Jam tetap')}</option><option value="prayer" ${tm.type === 'prayer' ? 'selected' : ''}>${t('Relatif waktu sholat')}</option></select>
          ${tm.type === 'prayer'
            ? `<input type="number" data-tf="offset" value="${tm.offset || 0}" style="width:80px" /> ${t('menit (negatif = sebelum)')}
               <select data-tf="prayer">${STRIP_KEYS.map((p) => `<option value="${p}" ${tm.prayer === p ? 'selected' : ''}>${pname(p)}</option>`).join('')}</select>`
            : `<input type="time" data-tf="time" value="${esc(tm.time || '')}" />`}
          <button class="btn small danger" data-rmt="${i}">✕</button>
        </div>`).join('')}</div>
      <button class="btn small" id="sAddT">＋ ${t('Tambah jam')}</button>
      <h3 style="margin-top:16px">${t('Tanggal')}</h3>
      <div class="row">
        <label><input type="radio" name="dm" value="every" ${S.dateMode === 'every' ? 'checked' : ''} /> ${t('Setiap hari')}</label>
        <label><input type="radio" name="dm" value="dates" ${S.dateMode === 'dates' ? 'checked' : ''} /> ${t('Tanggal tertentu')}</label>
        <label><input type="radio" name="dm" value="range" ${S.dateMode === 'range' ? 'checked' : ''} /> ${t('Rentang tanggal')}</label>
      </div>
      ${S.dateMode === 'dates' ? `<div class="row"><input type="date" id="sDate" /><button class="btn small" id="sAddD">＋ ${t('Tambah tanggal')}</button></div>
        <div>${S.dates.map((d, i) => `<span class="chip">${d}<button data-rmd="${i}">✕</button></span>`).join('') || `<span class="hint">${t('Belum ada tanggal.')}</span>`}</div>` : ''}
      ${S.dateMode === 'range' ? `<div class="row"><label>${t('Dari')}</label><input type="date" id="sR1" value="${esc(S.rangeStart)}" /><label style="min-width:0">${t('s/d')}</label><input type="date" id="sR2" value="${esc(S.rangeEnd)}" /> <span class="hint">${t('kosongkan "s/d" untuk tanpa batas')}</span></div>` : ''}
      <h3 style="margin-top:16px">${t('Hari (opsional)')}</h3>
      <p class="hint">${t('Kosongkan semua = berlaku semua hari.')}</p>
      <div class="days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label><input type="checkbox" data-day="${d}" ${S.days.includes(d) ? 'checked' : ''} /> ${dayName(d)}</label>`).join('')}</div>
      <div class="row" style="margin-top:14px"><input type="checkbox" id="sEn" ${S.enabled ? 'checked' : ''} /><label for="sEn">${t('Aktif')}</label></div>
      <p class="hint" id="sSum">${esc(describeSchedule(S))}</p>
      <div class="row" style="justify-content:flex-end"><button class="btn" id="sCancel">${t('Batal')}</button><button class="btn primary" id="sSave">${t('Simpan')}</button></div>`;

    $('#sName').oninput = (e) => (S.name = e.target.value);
    $('#sVol').oninput = (e) => { S.volume = +e.target.value; $('#sVolV').textContent = S.volume + '%'; };
    $('#sAdd').onclick = async () => { const ps = await api.pickFiles({ multi: true }); S.files.push(...ps.map((p) => ({ path: p, title: baseName(p) }))); draw(); };
    $$('[data-rmf]', box).forEach((b) => (b.onclick = () => { S.files.splice(+b.dataset.rmf, 1); draw(); }));
    $('#sAddT').onclick = () => { S.times.push({ type: 'fixed', time: '' }); draw(); };
    $$('[data-rmt]', box).forEach((b) => (b.onclick = () => { S.times.splice(+b.dataset.rmt, 1); draw(); }));
    $$('[data-tf]', box).forEach((inp) => (inp.onchange = () => {
      const tm = S.times[+inp.closest('[data-ti]').dataset.ti];
      const f = inp.dataset.tf;
      if (f === 'type') { tm.type = inp.value; if (tm.type === 'prayer') { tm.prayer ??= 'fajr'; tm.offset ??= 0; } return draw(); }
      tm[f] = f === 'offset' ? +inp.value : inp.value;
      $('#sSum').textContent = describeSchedule(S);
    }));
    $$('input[name=dm]', box).forEach((r) => (r.onchange = () => { S.dateMode = r.value; draw(); }));
    if ($('#sAddD')) $('#sAddD').onclick = () => { const v = $('#sDate').value; if (v && !S.dates.includes(v)) { S.dates.push(v); S.dates.sort(); } draw(); };
    $$('[data-rmd]', box).forEach((b) => (b.onclick = () => { S.dates.splice(+b.dataset.rmd, 1); draw(); }));
    if ($('#sR1')) { $('#sR1').onchange = (e) => (S.rangeStart = e.target.value); $('#sR2').onchange = (e) => (S.rangeEnd = e.target.value); }
    $$('[data-day]', box).forEach((c) => (c.onchange = () => {
      const d = +c.dataset.day;
      S.days = c.checked ? [...new Set([...S.days, d])] : S.days.filter((x) => x !== d);
      $('#sSum').textContent = describeSchedule(S);
    }));
    $('#sEn').onchange = (e) => (S.enabled = e.target.checked);
    $('#sCancel').onclick = closeModal;
    $('#sSave').onclick = async () => {
      S.times = S.times.filter((tm) => (tm.type === 'prayer' ? tm.prayer : tm.time));
      if (!S.name.trim()) return toast(t('Isi nama jadwal.'));
      if (!S.files.length) return toast(t('Tambahkan minimal satu file.'));
      if (!S.times.length) return toast(t('Tambahkan minimal satu jam putar.'));
      if (S.dateMode === 'dates' && !S.dates.length) return toast(t('Tambahkan minimal satu tanggal.'));
      if (S.dateMode === 'range' && S.rangeEnd && S.rangeStart && S.rangeEnd < S.rangeStart) return toast(t('Tanggal akhir sebelum tanggal mulai.'));
      if (index == null) D.schedules.push(S); else D.schedules[index] = S;
      await save('schedules');
      closeModal();
      renderJadwal();
      toast(t('Jadwal disimpan.'));
    };
  };
  draw();
  $('#modal').hidden = false;
}
function closeModal() { $('#modal').hidden = true; $('#modalBox').innerHTML = ''; }
function openModal(html, after) { $('#modalBox').innerHTML = html; $('#modal').hidden = false; if (after) after(); }
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });

// ---------------- ADZAN ----------------
async function renderAdzan() {
  const el = $('#tab-adzan');
  const A = D.adzan;
  const L = D.location;
  const cityIdx = CITIES.findIndex((c) => c[0] === L.city && Math.abs(c[1] - L.lat) < 0.01 && Math.abs(c[2] - L.lon) < 0.01);
  const week = await api.prayerRange(ymd(new Date()), 7);
  const fname = (p) => (p ? baseName(p) : '');
  el.innerHTML = `
    <h2>${t('Adzan &amp; Lokasi')} <span class="lv lv3">${t('Level')} 3</span></h2>
    <p class="hint">${t('Prioritas tertinggi: adzan menyela murotal dan jadwal, lalu keduanya dilanjutkan setelah adzan selesai.')}</p>
    <div class="grid">
      <div class="card">
        <h3>${t('Lokasi masjid')}</h3>
        ${L.configured ? '' : `<p class="err">${t('Lokasi belum diatur — waktu sholat masih memakai lokasi contoh.')}</p>`}
        <div class="field"><span>${t('Cari kota (seluruh dunia, perlu internet)')}</span>
          <div class="row" style="margin:0"><input type="text" id="geoQ" placeholder="${t('mis. Bantul, Birmingham, Istanbul')}" style="flex:1" /><button class="btn small" id="geoGo">${t('Cari')}</button></div></div>
        <div id="geoRes"></div>
        <div class="field"><span>${t('Kota di Indonesia (tanpa internet)')}</span><select id="city"><option value="-1">${t('— isi manual —')}</option>${CITIES.map((c, i) => `<option value="${i}" ${i === cityIdx ? 'selected' : ''}>${c[0]}</option>`).join('')}</select></div>
        <div class="field"><span>${t('Nama lokasi (tampil di layar)')}</span><input type="text" data-k="location.city" /></div>
        <div class="row"><label>${t('Lintang (latitude)')}</label><input type="number" step="0.0001" data-k="location.lat" style="width:140px" /></div>
        <div class="row"><label>${t('Bujur (longitude)')}</label><input type="number" step="0.0001" data-k="location.lon" style="width:140px" /></div>
        <p class="hint">${t('Koordinat tepat bisa diambil dari Google Maps (klik kanan pada lokasi masjid). Zona waktu mengikuti jam komputer.')}</p>
        ${L.timezone ? `<p class="hint">${t('Zona waktu lokasi')}: <span dir="ltr">${esc(L.timezone)}</span></p>` : ''}
        <div class="field"><span>${t('Metode perhitungan')}</span><select data-k="location.method">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}">${esc(t(v))}</option>`).join('')}</select></div>
        <div class="row"><label>${t('Mazhab Ashar')}</label><select data-k="location.madhab"><option value="shafi">${t("Syafi'i (bayangan 1×)")}</option><option value="hanafi">${t('Hanafi (bayangan 2×)')}</option></select></div>
        <div class="field"><span>${t('Lintang tinggi (Subuh/Isya saat malam pendek)')}</span><select data-k="location.highLat">
          <option value="auto">${t('Otomatis (disarankan)')}</option><option value="middle">${t('Tengah malam')}</option>
          <option value="seventh">${t('Sepertujuh malam')}</option><option value="angle">${t('Menurut sudut fajar')}</option></select></div>
        ${Math.abs(+L.lat) > 45 ? `<p class="hint">${t('Lokasi di atas 45° lintang: Subuh & Isya di musim panas dihitung dengan aturan di atas. Bandingkan dengan jadwal masjid/otoritas setempat dan atur koreksi bila perlu.')}</p>` : ''}
        <div class="row"><label>${pname('imsak')}</label><input type="number" data-k="location.imsakMinutes" style="width:70px" /> ${t('menit sebelum Subuh')}</div>
        <div class="row"><label>${t('Koreksi Hijriah')}</label><input type="number" data-k="location.hijriOffset" style="width:70px" /> ${t('hari')}</div>
      </div>
      <div class="card">
        <h3>${t('Koreksi waktu (ihtiyath, menit)')}</h3>
        <p class="hint">${L.method === 'KEMENAG' ? t('Bawaan Kemenag: +2 menit (Terbit −2). Sesuaikan dengan jadwal resmi daerah Anda.') : t('Tambah/kurangi menit agar sama dengan jadwal resmi masjid atau otoritas setempat.')}</p>
        <button class="btn small" id="adjReset">${t('Kembalikan ke bawaan metode')}</button>
        ${['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'].map((k) => `<div class="row"><label>${pname(k)}</label><input type="number" data-k="location.adjustments.${k}" style="width:80px" /></div>`).join('')}
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <h3>${t('File adzan')}</h3>
      <div class="row"><label>${t('Adzan bawaan')}</label><span class="url" style="flex:1">${esc(fname(A.defaultFile)) || `<span class="err">${t('belum dipilih')}</span>`}</span>
        <button class="btn small" data-pick="default">${t('Pilih…')}</button>${A.defaultFile ? `<button class="btn small" data-test="default">▶ ${t('Coba')}</button>` : ''}</div>
      <p class="hint">${t('Dipakai untuk waktu yang tidak punya file sendiri. Umumnya Subuh memakai adzan khusus (ada "ash-shalatu khairum minan naum").')}</p>
      <table><tr><th>${t('Aktif')}</th><th>${t('Waktu')}</th><th>${t('File khusus')}</th><th>${t('Volume')}</th><th></th></tr>
      ${PRAYER_KEYS.map((k) => {
        const c = A.prayers[k];
        return `<tr><td><input type="checkbox" data-k="adzan.prayers.${k}.enabled" /></td><td>${pname(k)}</td>
          <td>${c.file ? esc(fname(c.file)) : `<span class="hint">${t('(pakai adzan bawaan)')}</span>`}</td>
          <td><input type="range" min="0" max="100" data-k="adzan.prayers.${k}.volume" /></td>
          <td><button class="btn small" data-pick="${k}">${t('Pilih…')}</button>${c.file ? `<button class="btn small" data-clear="${k}">✕</button>` : ''}<button class="btn small" data-test="${k}">▶</button></td></tr>`;
      }).join('')}</table>
      <div class="row" style="margin-top:10px"><input type="checkbox" id="jd" data-k="adzan.jumatDhuhr" /><label for="jd">${t('Tetap putar adzan Dzuhur pada hari Jumat')}</label></div>
    </div>
    <div class="card" style="margin-top:16px">
      <h3>${t('Jadwal 7 hari ke depan')}</h3>
      <table><tr><th>${t('Tanggal')}</th>${STRIP_KEYS.map((k) => `<th class="num">${pname(k)}</th>`).join('')}</tr>
      ${week.map((d, i) => `<tr class="${i === 0 ? 'today' : ''}"><td>${dayName(new Date(d.date + 'T12:00').getDay())}, ${d.date}</td>${STRIP_KEYS.map((k) => `<td class="num">${tm(d[k])}</td>`).join('')}</tr>`).join('')}</table>
    </div>`;
  bindInputs(el, async (k) => {
    if (k.startsWith('location')) { await refreshTimes(); renderAdzan(); }
  });
  const geoSearch = async () => {
    const q = $('#geoQ').value.trim();
    if (q.length < 2) return;
    $('#geoRes').innerHTML = `<p class="hint">${t('Mencari…')}</p>`;
    const r = await api.geoSearch(q);
    if (r.error) { $('#geoRes').innerHTML = `<p class="err">${t('Pencarian gagal (tidak ada internet?). Pilih dari daftar atau isi koordinat manual.')}</p>`; return; }
    if (!r.results.length) { $('#geoRes').innerHTML = `<p class="hint">${t('Kota tidak ditemukan.')}</p>`; return; }
    $('#geoRes').innerHTML = `<div class="geo-list">${r.results.map((c, i) => `<button class="btn small geo" data-geo="${i}"><b>${esc(c.name)}</b> <span class="hint">${esc([c.region, c.country].filter(Boolean).join(', '))}</span></button>`).join('')}</div>`;
    $$('[data-geo]', el).forEach((b) => (b.onclick = async () => {
      const c = r.results[+b.dataset.geo];
      Object.assign(D.location, { city: c.name, country: c.cc, timezone: c.timezone, lat: c.lat, lon: c.lon, method: c.method, adjustments: await api.methodAdj(c.method) });
      if (c.cc !== 'ID') D.location.imsakMinutes = 0;
      await save('location');
      // Mata uang kas ikut negara, selama belum ada transaksi
      if (c.currency && !D.kas.items.length && D.kas.currency !== c.currency) { D.kas.currency = c.currency; await save('kas'); }
      await refreshTimes();
      renderAdzan();
      toast(t('Lokasi: {city}. Metode: {method} — bisa diubah.', { city: c.name, method: t(METHODS[c.method] || c.method) }));
    }));
  };
  $('#geoGo').onclick = geoSearch;
  $('#geoQ').onkeydown = (e) => { if (e.key === 'Enter') geoSearch(); };
  $('#adjReset').onclick = async () => {
    D.location.adjustments = await api.methodAdj(D.location.method);
    await save('location'); await refreshTimes(); renderAdzan();
  };
  $('#city').onchange = async (e) => {
    const c = CITIES[+e.target.value];
    if (!c) return;
    Object.assign(D.location, { city: c[0], lat: c[1], lon: c[2], country: 'ID', timezone: '' });
    await save('location');
    await refreshTimes();
    renderAdzan();
  };
  $$('[data-pick]', el).forEach((b) => (b.onclick = async () => {
    const [p] = await api.pickFiles({ title: t('Pilih file adzan') });
    if (!p) return;
    if (b.dataset.pick === 'default') A.defaultFile = p; else A.prayers[b.dataset.pick].file = p;
    await save('adzan'); renderAdzan();
  }));
  $$('[data-clear]', el).forEach((b) => (b.onclick = async () => { A.prayers[b.dataset.clear].file = ''; await save('adzan'); renderAdzan(); }));
  $$('[data-test]', el).forEach((b) => (b.onclick = () => {
    const k = b.dataset.test;
    const file = k === 'default' ? A.defaultFile : (A.prayers[k].file || A.defaultFile);
    if (!file) return toast(t('Pilih file adzan dulu.'));
    player.trigger(3, { title: k === 'default' ? t('Coba adzan') : t('Coba adzan {prayer}', { prayer: pname(k) }), items: [{ path: file, title: baseName(file), volume: k === 'default' ? 100 : A.prayers[k].volume }] });
  }));
}

// ---------------- KHOTBAH JUMAT ----------------
function fridays(month) {
  const out = []; const d = new Date(month);
  while (d.getMonth() === month.getMonth()) { if (d.getDay() === 5) out.push(ymd(d)); d.setDate(d.getDate() + 1); }
  return out;
}
function renderKhotbah() {
  const el = $('#tab-khotbah');
  const list = fridays(khotbahMonth);
  const today = ymd(new Date());
  const filledMonths = new Set(Object.keys(D.khotbah).filter((k) => k >= today.slice(0, 7)).map((k) => k.slice(0, 7)));
  el.innerHTML = `
    <h2>${t('Jadwal Khotbah Jumat')}</h2>
    <p class="hint">${t('Isi per bulan, bisa untuk bulan-bulan ke depan. Pada hari Jumat, layar publik otomatis berganti ke tampilan khusus Jumat. Tersimpan otomatis.')}</p>
    <div class="row">
      <button class="btn" id="kPrev">${I18N.dir() === 'rtl' ? '▶' : '◀'}</button>
      <b style="min-width:160px;text-align:center;font-size:16px">${monthName(khotbahMonth.getMonth())} ${khotbahMonth.getFullYear()}</b>
      <button class="btn" id="kNext">${I18N.dir() === 'rtl' ? '◀' : '▶'}</button>
      <button class="btn small" id="kNow">${t('Bulan ini')}</button>
      <span class="hint" style="margin:0 10px">${t('Bulan yang sudah terisi:')} ${[...filledMonths].sort().map((m) => { const [y, mo] = m.split('-'); return `${I18N.monthShort(+mo - 1)} ${y}`; }).join(', ') || '–'}</span>
    </div>
    <div class="card">
      <div class="khotbah-row head"><span>${t('Tanggal')}</span><span>${t('Khatib')}</span><span>${t('Imam')}</span><span>${t('Muadzin')}</span><span>${t('Tema khotbah')}</span></div>
      ${list.map((d) => {
        const k = D.khotbah[d] || {};
        const [, m, dd] = d.split('-');
        return `<div class="khotbah-row" data-d="${d}">
          <div class="tgl"><b>${+dd} ${monthName(+m - 1)}</b><small>${d < today ? t('sudah lewat') : d === today ? t('HARI INI') : ''}</small></div>
          <input type="text" data-f="khatib" value="${esc(k.khatib)}" placeholder="${t('Nama khatib')}" />
          <input type="text" data-f="imam" value="${esc(k.imam)}" placeholder="${t('Nama imam')}" />
          <input type="text" data-f="muadzin" value="${esc(k.muadzin)}" placeholder="${t('Nama muadzin')}" />
          <input type="text" data-f="tema" value="${esc(k.tema)}" placeholder="${t('Tema / judul khotbah')}" />
        </div>`;
      }).join('')}
    </div>
    <div class="row" style="margin-top:12px"><button class="btn" id="kCopy">${t('Salin susunan imam &amp; muadzin dari bulan sebelumnya')}</button></div>`;
  $('#kPrev').onclick = () => { khotbahMonth = new Date(khotbahMonth.getFullYear(), khotbahMonth.getMonth() - 1, 1); renderKhotbah(); };
  $('#kNext').onclick = () => { khotbahMonth = new Date(khotbahMonth.getFullYear(), khotbahMonth.getMonth() + 1, 1); renderKhotbah(); };
  $('#kNow').onclick = () => { khotbahMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1); renderKhotbah(); };
  $$('[data-f]', el).forEach((inp) => (inp.onchange = async () => {
    const d = inp.closest('[data-d]').dataset.d;
    const k = { ...(D.khotbah[d] || {}), [inp.dataset.f]: inp.value.trim() };
    if (Object.values(k).some((v) => v)) D.khotbah[d] = k; else delete D.khotbah[d];
    await save('khotbah');
    toast(t('Tersimpan.'));
  }));
  $('#kCopy').onclick = async () => {
    const prev = fridays(new Date(khotbahMonth.getFullYear(), khotbahMonth.getMonth() - 1, 1));
    list.forEach((d, i) => {
      const src = D.khotbah[prev[i]] || {};
      const k = { ...(D.khotbah[d] || {}) };
      if (!k.imam && src.imam) k.imam = src.imam;
      if (!k.muadzin && src.muadzin) k.muadzin = src.muadzin;
      if (Object.values(k).some((v) => v)) D.khotbah[d] = k;
    });
    await save('khotbah');
    renderKhotbah();
  };
}

// ---------------- LAYAR PUBLIK ----------------
const LAYOUTS = [['klasik', 'Klasik (jadwal di bawah)'], ['samping', 'Daftar di samping'], ['potret', 'TV berdiri (potret)'], ['besar', 'Jam besar'], ['kisi', 'Kartu besar (kisi)'], ['minimal', 'Minimalis'], ['cincin', 'Cincin hitung mundur']];
// Ukuran area poster (px) di TV 1920×1080 (potret: 1080×1920), diukur dari layar publik.
const POSTER_AREA = {
  klasik: [1805, 553], samping: [1094, 729], potret: [1015, 576], besar: [1805, 326], kisi: [1805, 324], minimal: [1805, 608], cincin: [1805, 588],
};
const POSTER_AREA_FULL = [1874, 986];
const POSTER_AREA_FULL_POTRET = [1054, 1793];
function posterArea(layout, full) {
  if (full) return layout === 'potret' ? POSTER_AREA_FULL_POTRET : POSTER_AREA_FULL;
  return POSTER_AREA[layout] || POSTER_AREA.klasik;
}
const ratioText = (w, h) => w >= h ? `${(w / h).toFixed(1).replace(/\.0$/, '')} : 1` : `1 : ${(h / w).toFixed(1).replace(/\.0$/, '')}`;
function bgCard() {
  const S = D.settings;
  const thumb = S.publicBgFile ? toFileUrl(BG_DIR + '/' + S.publicBgFile) + '?v=' + (S.publicBgAdded || 0) : '';
  return `
    <h3>${t('Gambar latar layar')}</h3>
    <p class="hint">${t('Opsional. Gambar Anda tampil di belakang layar publik; jam, waktu sholat, poster, dan teks berjalan tetap tampil seperti biasa.')}</p>
    <div class="bg-pick">
      ${thumb ? `<img class="bg-thumb" src="${esc(thumb)}" alt="" />` : `<div class="bg-thumb empty">${t('Belum ada gambar')}</div>`}
      <div>
        <div class="row" style="margin-top:0"><button class="btn primary" id="bgPick">${t(thumb ? 'Ganti gambar…' : 'Pilih gambar…')}</button>
          ${thumb ? `<button class="btn small danger" id="bgDel">${t('Hapus')}</button>` : ''}</div>
        <p class="hint" id="bgSize">${t('Ukuran ideal 1920×1080 px (TV mendatar) atau 1080×1920 px (TV berdiri).')}</p>
      </div>
    </div>
    ${thumb ? `
    <div class="row"><input type="checkbox" id="bg0" data-k="settings.publicBgEnabled" /><label for="bg0">${t('Tampilkan gambar latar')}</label></div>
    <div class="field"><span>${t('Cara tampil')}</span><select data-k="settings.publicBgMode">
      <option value="samar">${t('Samar di belakang tema')}</option>
      <option value="penuh">${t('Ganti penuh latar tema')}</option></select></div>
    <div class="field"><span>${t('Kepekatan gambar')} <b id="bgOpVal">${+S.publicBgOpacity || 25}%</b></span>
      <input type="range" min="5" max="100" step="5" data-k="settings.publicBgOpacity" /></div>
    <p class="hint">${t('Makin kecil makin samar (transparan). Untuk "Samar" biasanya 15–35%. Untuk "Ganti penuh" 100% = gambar asli; lebih kecil = gambar digelapkan.')}</p>
    <div class="row"><button class="btn small" data-open="http://localhost:${STATUS.port}/">${t('Pratinjau di layar')}</button></div>` : ''}`;
}
function bindBgCard() {
  const r = $('#bgCard');
  const op = $('[data-k="settings.publicBgOpacity"]', r);
  if (op) op.oninput = () => { $('#bgOpVal').textContent = op.value + '%'; };
  const img = $('.bg-thumb', r);
  if (img && img.tagName === 'IMG') img.onload = () => {
    const w = img.naturalWidth, h = img.naturalHeight;
    const low = Math.max(w, h) < 1600;
    $('#bgSize').innerHTML = `${t('Ukuran gambar ini:')} <b dir="ltr">${w}×${h} px</b>${low ? ` — <span class="warn">${t('agak kecil, bisa tampak buram di TV besar')}</span>` : ''}. ${t('Ukuran ideal 1920×1080 px (TV mendatar) atau 1080×1920 px (TV berdiri).')}`;
  };
  $('#bgPick').onclick = async () => {
    const st = await api.pickBackground();
    if (!st) return;
    D.settings = st;
    toast(t('Gambar latar dipasang. Layar TV menyesuaikan dalam 1 menit.'));
    renderPublik();
  };
  if ($('#bgDel')) $('#bgDel').onclick = async () => {
    if (!confirm(t('Hapus gambar latar? (File asli Anda tidak terhapus.)'))) return;
    D.settings = await api.removeBackground();
    renderPublik();
  };
}
function posterSizeInfo() {
  const lay = D.settings.publicLayout || 'klasik';
  const full = !!D.slides.posterFull;
  const [w, h] = posterArea(lay, full);
  const name = (LAYOUTS.find((x) => x[0] === lay) || LAYOUTS[0])[1];
  const rows = LAYOUTS.map(([k, v]) => { const [a, b] = posterArea(k, full); return `<tr${k === lay ? ' class="cur"' : ''}><td>${t(v)}</td><td dir="ltr">${a}×${b} px</td><td dir="ltr">${ratioText(a, b)}</td></tr>`; }).join('');
  return `
    <div class="poster-size">
      <p>${t('Area poster di TV 1920×1080 untuk tata letak "{layout}": {size} (rasio {ratio}).', { layout: t(name), size: `<b dir="ltr">${w}×${h} px</b>`, ratio: `<b dir="ltr">${ratioText(w, h)}</b>` })}
        ${t('Buat poster dengan ukuran ini agar memenuhi area tanpa sisi kosong. Poster dengan rasio lain tetap tampil utuh, sisanya diisi versi buram dari poster itu sendiri.')}</p>
      <details><summary>${t('Ukuran area poster semua tata letak')}</summary>
        <table class="size-table"><tr><th>${t('Tata letak')}</th><th>${t('Ukuran')}</th><th>${t('Rasio')}</th></tr>${rows}</table>
        <p class="hint">${t('TV berdiri (potret) diukur pada layar 1080×1920. Di TV dengan resolusi lain ukurannya berubah sebanding.')}</p>
      </details>
    </div>`;
}
async function renderPublik() {
  STATUS = await api.status();
  const el = $('#tab-publik');
  const T = STATUS.tunnel;
  el.innerHTML = `
    <h2>${t('Layar Publik')}</h2>
    <p class="hint">${t('Halaman jadwal sholat yang bisa dibuka di TV, HP, atau komputer lain. Hanya-baca — pengaturan tidak bisa diubah dari halaman itu.')}</p>
    <div class="grid masonry">
      <div class="card">
        <h3>${t('Identitas masjid')}</h3>
        <div class="field"><span>${t('Nama masjid')}</span><input type="text" data-k="mosque.name" /></div>
        <div class="field"><span>${t('Alamat')}</span><input type="text" data-k="mosque.address" /></div>
        <div class="field"><span>${t('Teks berjalan (pengumuman)')}</span><textarea rows="3" data-k="mosque.runningText"></textarea></div>
        <div class="field"><span>${t('Tema warna')}</span><select data-k="mosque.theme"><option value="hijau">${t('Hijau zamrud')}</option><option value="biru">${t('Biru malam')}</option><option value="coklat">${t('Coklat kayu')}</option><option value="terang">${t('Terang')}</option><option value="kaca">${t('Kaca (terang transparan)')}</option><option value="neon">${t('Neon malam')}</option><option value="bento">${t('Bento cerah')}</option></select></div>
        <div class="field"><span>${t('Bahasa layar publik')}</span><select data-k="settings.publicLanguage">${langOptions()}</select></div>
        <div class="field"><span>${t('Tata letak')}</span><select data-k="settings.publicLayout">${LAYOUTS.map(([k, v]) => `<option value="${k}">${t(v)}</option>`).join('')}</select></div>
        <div class="row" style="flex-wrap:wrap">${t('Pratinjau:')} ${LAYOUTS.map(([k, v]) => `<button class="btn small" data-open="http://localhost:${STATUS.port}/?layout=${k}">${t(v)}</button>`).join('')}</div>
        <p class="hint">${t('Tiap TV bisa memakai tata letak sendiri dengan menambahkan {param} di akhir alamat, mis. {example}.', { param: '<code dir="ltr">?layout=potret</code>', example: `<code dir="ltr">http://192.168.x.x:${STATUS.port}/?layout=potret</code>` })}</p>
      </div>
      <div class="card">
        <h3>${t('Alamat layar publik')}</h3>
        <p class="hint">${t('Satu alamat untuk semua tampilan: jadwal, menuju iqamah, khotbah Jumat, dan sholat berlangsung berganti otomatis mengikuti jam.')}</p>
        ${publicUrls(true)}
        <div class="row"><button class="btn" data-open="http://localhost:${STATUS.port}/?mode=jumat">${t('Pratinjau tampilan Jumat')}</button></div>
      </div>
      <div class="card">
        <h3>${t('URL publik internet (opsional)')}</h3>
        <p class="hint">${t('Memakai Cloudflare Quick Tunnel (gratis, tanpa akun). Perlu program <b>cloudflared</b>. Alamat berubah setiap kali tunnel dinyalakan ulang.')}</p>
        <div class="row"><input type="checkbox" id="tun" data-k="settings.tunnelEnabled" /><label for="tun">${t('Aktifkan URL publik')}</label></div>
        <div class="row"><span class="url" style="flex:1" dir="ltr">${esc(D.settings.cloudflaredPath || t('cloudflared (dari PATH)'))}</span><button class="btn small" id="pickCf">${t('Pilih program…')}</button></div>
        <div class="row">${t('Status:')} <b class="${T.status === 'aktif' ? 'ok' : T.status === 'gagal' ? 'err' : ''}">${esc(t(T.status))}</b></div>
        ${T.url ? `<div class="row"><span class="url" dir="ltr">${esc(T.url)}</span><button class="btn small" data-open="${esc(T.url)}">${t('Buka')}</button></div>` : ''}
        ${T.error ? `<p class="err">${esc(t(T.error))}</p>` : ''}
        <p class="hint"><a href="#" data-open="https://github.com/cloudflare/cloudflared/releases/latest" style="color:var(--gold)">${t('Unduh cloudflared')}</a></p>
      </div>
      <div class="card" id="bgCard">${bgCard()}</div>
    </div>
    <div class="grid" style="margin-top:16px">
      <div class="card">
        <h3>${t('Slide bergantian')}</h3>
        <p class="hint">${t('Bagian tengah layar bergantian: jadwal → laporan kas → poster. Jam, waktu sholat, dan teks berjalan tetap tampil.')}</p>
        <div class="row"><input type="checkbox" id="sl0" data-k="slides.enabled" /><label for="sl0">${t('Aktifkan slide')}</label></div>
        <div class="row"><label>${t('Tampilan jadwal')}</label><input type="number" min="5" data-k="slides.mainSeconds" style="width:80px" /> ${t('detik')}</div>
        <div class="row"><label>${t('Laporan kas')}</label><input type="number" min="5" data-k="slides.kasSeconds" style="width:80px" /> ${t('detik')}</div>
        <div class="row"><label>${t('Tiap poster')}</label><input type="number" min="3" data-k="slides.posterSeconds" style="width:80px" /> ${t('detik')}</div>
        <div class="row"><label>${t('Berhenti menjelang adzan')}</label><input type="number" min="0" data-k="slides.pauseBeforeMin" style="width:80px" /> ${t('menit sebelumnya')}</div>
        <div class="row"><input type="checkbox" id="slFull" data-k="slides.posterFull" /><label for="slFull">${t('Poster memenuhi layar')}</label></div>
        <p class="hint">${t('Selama poster tampil, jam dan waktu sholat disembunyikan agar poster tampil besar (area ±16:9). Teks berjalan tetap tampil.')}</p>
      </div>
      <div class="card" style="grid-column: span 2">
        <h3>${t('Poster')}</h3>
        <p class="hint">${t('Gambar .jpg / .png / .webp. Gambar disalin ke folder data aplikasi (file asli tidak diubah). Isi tanggal agar poster tampil hanya pada rentang itu.')}</p>
        ${posterSizeInfo()}
        <div class="row"><button class="btn primary" id="addPoster">＋ ${t('Tambah poster…')}</button></div>
        <div class="list" id="posterList">${(D.slides.posters || []).map((p, i) => {
          const today = ymd(new Date());
          const live = p.enabled !== false && (!p.from || p.from <= today) && (!p.to || p.to >= today);
          return `<div class="item poster" data-i="${i}">
            <img src="${esc(toFileUrl(POSTER_DIR + '/' + p.file))}" alt="" />
            <div class="t"><input type="text" data-pf="title" value="${esc(p.title)}" placeholder="${t('Judul (tidak ditampilkan)')}" />
              <small>${t('Tampil')} <input type="date" data-pf="from" value="${esc(p.from)}" /> ${t('s/d')} <input type="date" data-pf="to" value="${esc(p.to)}" />
              <span class="badge ${live ? 'on' : ''}">${t(live ? 'tampil hari ini' : 'tidak tampil hari ini')}</span></small>
              <small class="psize" data-psize></small></div>
            <input type="checkbox" data-pf="enabled" ${p.enabled !== false ? 'checked' : ''} title="${t('Aktif')}" />
            <button class="btn small" data-pa="up" title="${t('Naik')}">▲</button>
            <button class="btn small" data-pa="down" title="${t('Turun')}">▼</button>
            <button class="btn small danger" data-pa="del" title="${t('Hapus poster')}">✕</button>
          </div>`;
        }).join('') || `<p class="hint">${t('Belum ada poster.')}</p>`}</div>
        <div class="row" style="margin-top:10px"><button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=poster">${t('Pratinjau poster di layar')}</button><button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=kas">${t('Pratinjau laporan kas')}</button></div>
      </div>
    </div>`;
  bindInputs(el, (k) => {
    if (['settings.tunnelEnabled', 'settings.publicLayout', 'slides.posterFull', 'settings.publicBgEnabled'].includes(k)) setTimeout(renderPublik, 300);
    if (k === 'settings.publicLanguage') toast(t('Bahasa layar publik diubah. Layar TV menyesuaikan dalam 1 menit.'));
  });
  bindBgCard();
  const [aw, ah] = posterArea(D.settings.publicLayout || 'klasik', !!D.slides.posterFull);
  $$('#posterList .item.poster').forEach((row) => {
    const img = $('img', row), out = $('[data-psize]', row);
    const show = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) return;
      const fill = Math.round(Math.min((w / h) / (aw / ah), (aw / ah) / (w / h)) * 100);
      out.innerHTML = `${t('Ukuran asli')} <b dir="ltr">${w}×${h} px</b> (${ratioText(w, h)}) · ${t('mengisi ±{n}% area poster', { n: fill })}`;
      out.className = 'psize ' + (fill >= 85 ? 'ok' : fill >= 55 ? 'mid' : 'low');
    };
    if (img.complete) show(); else img.onload = show;
  });
  $('#addPoster').onclick = async () => {
    const added = await api.addPosters();
    if (!added.length) return;
    D.slides.posters.push(...added);
    await save('slides');
    toast(t('{n} poster ditambahkan.', { n: added.length }));
    renderPublik();
  };
  const PL = D.slides.posters;
  $$('#posterList [data-pf]').forEach((inp) => (inp.onchange = async () => {
    const p = PL[+inp.closest('[data-i]').dataset.i];
    p[inp.dataset.pf] = inp.type === 'checkbox' ? inp.checked : inp.value;
    if (p.from && p.to && p.to < p.from) toast(t('Tanggal "s/d" lebih awal dari "tampil".'));
    await save('slides');
    if (inp.dataset.pf !== 'title') renderPublik();
  }));
  $$('#posterList [data-pa]').forEach((b) => (b.onclick = async () => {
    const i = +b.closest('[data-i]').dataset.i;
    const a = b.dataset.pa;
    if (a === 'up' && i > 0) [PL[i - 1], PL[i]] = [PL[i], PL[i - 1]];
    if (a === 'down' && i < PL.length - 1) [PL[i + 1], PL[i]] = [PL[i], PL[i + 1]];
    if (a === 'del') {
      if (!confirm(t('Hapus poster "{name}" dari layar? (File asli Anda tidak terhapus.)', { name: PL[i].title }))) return;
      const [gone] = PL.splice(i, 1);
      await api.removePoster(gone.file);
    }
    await save('slides');
    renderPublik();
  }));
  $('#pickCf').onclick = async () => {
    const p = await api.pickExe(); if (!p) return;
    D.settings = { ...D.settings, cloudflaredPath: p };
    await save('settings'); renderPublik();
  };
}

// ---------------- KAS MASJID ----------------
const rupiah = money;
function currencyOptions() {
  return Object.keys(I18N.CURRENCIES).sort().map((c) => `<option value="${c}">${c} (${esc(I18N.CURRENCIES[c][0])})</option>`).join('');
}
let kasMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
async function renderKas() {
  const el = $('#tab-kas');
  const K = D.kas;
  const sum = await api.kasSummary();
  const mKey = ymd(kasMonth).slice(0, 7);
  const items = K.items.map((it, i) => ({ ...it, i })).filter((it) => it.date.slice(0, 7) === mKey)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.i - a.i));
  const mIn = items.filter((x) => x.type !== 'out').reduce((a, x) => a + x.amount, 0);
  const mOut = items.filter((x) => x.type === 'out').reduce((a, x) => a + x.amount, 0);
  const end = I18N.dir() === 'rtl' ? 'left' : 'right';
  el.innerHTML = `
    <h2>${t('Kas Masjid')}</h2>
    <p class="hint">${t('Catat pemasukan &amp; pengeluaran. Laporan ringkas tampil bergantian di layar publik.')}</p>
    <div class="grid">
      <div class="card">
        <h3>${t('Pengaturan')}</h3>
        <div class="row"><input type="checkbox" id="k0" data-k="kas.enabled" /><label for="k0">${t('Aktifkan laporan kas')}</label></div>
        <div class="row"><input type="checkbox" id="k1" data-k="kas.showOnScreen" /><label for="k1">${t('Tampilkan di layar publik')}</label></div>
        <div class="row"><label>${t('Periode laporan')}</label><select data-k="kas.period"><option value="pekan">${t('Pekanan (Jumat – Kamis)')}</option><option value="bulan">${t('Bulanan')}</option></select></div>
        <div class="row"><label>${t('Mata uang')}</label><select data-k="kas.currency">${currencyOptions()}</select></div>
        <div class="row"><label>${t('Saldo awal')}</label><input type="text" id="kOpen" dir="ltr" value="${numFmt(+K.openingBalance || 0)}" style="width:160px" /></div>
        <div class="row"><label>${t('per tanggal')}</label><input type="date" data-k="kas.openingDate" /></div>
        <p class="hint">${t('Transaksi sebelum tanggal ini diabaikan.')}</p>
      </div>
      <div class="card">
        <h3>${t('Laporan saat ini')} — ${esc(kasLabel(sum))}</h3>
        <table>
          <tr><td>${t('Saldo awal periode')}</td><td class="num" style="text-align:${end}">${rupiah(sum.saldoAwal)}</td></tr>
          <tr><td>${t('Pemasukan')}</td><td class="num ok" style="text-align:${end}">+ ${rupiah(sum.masuk)}</td></tr>
          <tr><td>${t('Pengeluaran')}</td><td class="num err" style="text-align:${end}">− ${rupiah(sum.keluar)}</td></tr>
          <tr><td><b>${t('Saldo akhir')}</b></td><td class="num" style="text-align:${end}"><b>${rupiah(sum.saldoAkhir)}</b></td></tr>
        </table>
        ${K.enabled ? '' : `<p class="err">${t('Laporan kas belum diaktifkan, jadi belum tampil di layar.')}</p>`}
      </div>
      <div class="card">
        <h3>${t('Tambah transaksi')}</h3>
        <div class="row"><label>${t('Tanggal')}</label><input type="date" id="tDate" value="${ymd(new Date())}" /></div>
        <div class="row"><label>${t('Jenis')}</label><select id="tType"><option value="in">${t('Pemasukan')}</option><option value="out">${t('Pengeluaran')}</option></select></div>
        <div class="field"><span>${t('Keterangan')}</span><input type="text" id="tDesc" placeholder="${t('mis. Infaq Jumat, Listrik PLN, Kotak amal')}" /></div>
        <div class="row"><label>${t('Jumlah ({cur})', { cur: I18N.cur(CUR()).sym })}</label><input type="text" id="tAmt" dir="ltr" inputmode="decimal" placeholder="${numFmt(1500000)}" style="width:160px" /></div>
        <button class="btn primary" id="tAdd">＋ ${t('Tambah')}</button>
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <div class="row">
        <button class="btn" id="kmPrev">${I18N.dir() === 'rtl' ? '▶' : '◀'}</button>
        <b style="min-width:160px;text-align:center;font-size:16px">${monthName(kasMonth.getMonth())} ${kasMonth.getFullYear()}</b>
        <button class="btn" id="kmNext">${I18N.dir() === 'rtl' ? '◀' : '▶'}</button>
        <span class="hint" style="margin:0 10px">${t('Bulan ini: masuk {in} · keluar {out}', { in: rupiah(mIn), out: rupiah(mOut) })}</span>
        <span style="flex:1"></span>
        <button class="btn small" id="kCsv">${t('Ekspor semua (CSV)…')}</button>
      </div>
      <table><tr><th>${t('Tanggal')}</th><th>${t('Keterangan')}</th><th class="num" style="text-align:${end}">${t('Masuk')}</th><th class="num" style="text-align:${end}">${t('Keluar')}</th><th></th></tr>
      ${items.map((x) => `<tr><td class="num">${esc(x.date)}</td><td>${esc(x.desc)}</td>
        <td class="num ok" style="text-align:${end}">${x.type !== 'out' ? rupiah(x.amount) : ''}</td>
        <td class="num err" style="text-align:${end}">${x.type === 'out' ? rupiah(x.amount) : ''}</td>
        <td><button class="btn small danger" data-kdel="${x.i}" title="${t('Hapus transaksi')}">✕</button></td></tr>`).join('') || `<tr><td colspan="5" class="hint">${t('Belum ada transaksi di bulan ini.')}</td></tr>`}</table>
    </div>`;
  bindInputs(el, () => setTimeout(renderKas, 50));
  $('#kOpen').onchange = async (e) => { K.openingBalance = parseAmount(e.target.value); await save('kas'); renderKas(); };
  $('#tAmt').onblur = (e) => { const v = parseAmount(e.target.value); e.target.value = v ? numFmt(v) : ''; };
  if (!I18N.cur(CUR()).dec) $('#tAmt').oninput = (e) => { const v = parseAmount(e.target.value); e.target.value = v ? numFmt(v) : ''; };
  $('#tAdd').onclick = async () => {
    const date = $('#tDate').value, desc = $('#tDesc').value.trim(), amount = parseAmount($('#tAmt').value);
    if (!date) return toast(t('Isi tanggal.'));
    if (!desc) return toast(t('Isi keterangan.'));
    if (!amount) return toast(t('Isi jumlah.'));
    K.items.push({ id: uid(), date, desc, type: $('#tType').value, amount });
    await save('kas');
    kasMonth = new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, 1);
    toast(t('Transaksi ditambahkan.'));
    renderKas();
  };
  $('#kmPrev').onclick = () => { kasMonth = new Date(kasMonth.getFullYear(), kasMonth.getMonth() - 1, 1); renderKas(); };
  $('#kmNext').onclick = () => { kasMonth = new Date(kasMonth.getFullYear(), kasMonth.getMonth() + 1, 1); renderKas(); };
  $$('[data-kdel]', el).forEach((b) => (b.onclick = async () => {
    const it = K.items[+b.dataset.kdel];
    if (!confirm(t('Hapus transaksi "{desc}" ({amount}) tanggal {date}?', { desc: it.desc, amount: rupiah(it.amount), date: it.date }))) return;
    K.items.splice(+b.dataset.kdel, 1);
    await save('kas');
    renderKas();
  }));
  $('#kCsv').onclick = async () => {
    const rows = [[t('Tanggal'), t('Keterangan'), t('Jenis'), `${t('Jumlah')} (${CUR()})`]].concat(
      K.items.slice().sort((a, b) => (a.date < b.date ? -1 : 1)).map((x) => [x.date, x.desc, t(x.type === 'out' ? 'Pengeluaran' : 'Pemasukan'), x.amount]));
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const f = await api.saveText(`kas-masjid-${ymd(new Date())}.csv`, csv);
    if (f) toast(t('Tersimpan:') + ' ' + f);
  };
}
/** Label periode kas sesuai bahasa: "Pekan 11 – 17 Des 2026" / "Desember 2026". */
function kasLabel(sum) {
  if (sum.period === 'bulan') { const [y, m] = sum.start.split('-'); return `${monthName(+m - 1)} ${y}`; }
  const [y1, m1, d1] = sum.start.split('-'), [y2, m2, d2] = sum.end.split('-');
  return `${t('Pekan')} ${+d1}${m1 !== m2 ? ' ' + I18N.monthShort(+m1 - 1) : ''}${y1 !== y2 ? ' ' + y1 : ''} – ${+d2} ${I18N.monthShort(+m2 - 1)} ${y2}`;
}

// ---------------- PANEL ADMIN HP ----------------
function adminUrls(a) {
  return [...customUrls(a.port), ...(a.lan || []).filter((u) => !/localhost|127\.0\.0\.1/.test(u))];
}
function adminUrl(a) {
  const custom = customUrls(a.port);
  if (custom.length) return custom[0];
  const urls = adminUrls(a);
  return urls.find((u) => /\/\/192\.168\./.test(u)) || urls.find((u) => /\/\/(10|172)\./.test(u)) || urls[0] || '';
}
function adminCard(a) {
  const main = adminUrl(a);
  return `
    <h3>${t('Panel admin lewat HP')}</h3>
    <p class="hint">${t('Pengurus bisa mengatur murotal, jadwal, khotbah, kas, dan poster dari HP — hanya dari Wi-Fi/jaringan masjid (bukan lewat internet).')}</p>
    <div class="row"><label>PIN</label><b class="${a.hasPin ? 'ok' : 'err'}">${t(a.hasPin ? 'sudah diatur' : 'belum diatur')}</b>
      <button class="btn small" id="setPin">${t(a.hasPin ? 'Ganti PIN…' : 'Buat PIN…')}</button></div>
    <div class="row"><input type="checkbox" id="ad0" data-k="settings.adminEnabled" ${a.hasPin ? '' : 'disabled'} /><label for="ad0">${t('Aktifkan panel admin')}</label></div>
    <div class="row"><label>${t('Port')}</label><input type="number" min="1024" max="65535" data-k="settings.adminPort" style="width:100px" /></div>
    ${a.error ? `<p class="err">${esc(a.error)}</p>` : ''}
    ${a.running && main ? `
      <div class="row" style="align-items:flex-start;gap:14px;margin-top:8px">
        <img id="adminQr" alt="QR" style="width:150px;height:150px;border-radius:8px;background:#fff" />
        <div><p class="hint" style="margin-top:0">${t('Pindai dengan kamera HP (HP harus tersambung ke Wi-Fi yang sama):')}</p>
          <div class="url" dir="ltr">${esc(main)}</div>
          ${adminUrls(a).filter((u) => u !== main).map((u) => `<div class="hint" dir="ltr" style="margin:4px 0 0">${esc(u)}</div>`).join('')}
          <p class="hint">${t('Tips: di HP pilih menu browser → "Tambahkan ke layar utama" agar panel terbuka seperti aplikasi.')}</p>
          <p class="hint">${t('{n} HP sedang masuk.', { n: a.sessions })} <button class="btn small" id="adminLogoutAll">${t('Keluarkan semua HP')}</button></p>
        </div>
      </div>` : a.hasPin && !a.running && !a.error ? `<p class="hint">${t('Panel belum aktif.')}</p>` : ''}`;
}
function netCard() {
  const n = STATUS.net || { badHosts: [], badNets: [] };
  const bad = (list) => list.length ? `<p class="err">${t('Tidak dikenali, diabaikan:')} <span dir="ltr">${esc(list.join(', '))}</span></p>` : '';
  return `
    <h3>${t('Alamat jaringan (lanjutan)')}</h3>
    <p class="hint">${t('Untuk jaringan besar seperti hotel, kantor, atau kampus yang memakai IP publik atau beberapa jaringan. Kosongkan bila tidak perlu.')}</p>
    <div class="field"><span>${t('Alamat PC ini yang dipakai perangkat lain')}</span>
      <input type="text" data-k="settings.customHosts" dir="ltr" placeholder="${t('mis.')} 203.0.113.10, mihrab.hotel.co.id" /></div>
    <p class="hint">${t('Ditampilkan di daftar alamat layar publik dan dipakai untuk QR panel HP. Aplikasi tidak mengubah jaringan: alamat ini harus memang mengarah ke PC ini.')}</p>
    ${bad(n.badHosts)}
    <div class="field"><span>${t('Panel HP juga boleh dibuka dari')}</span>
      <input type="text" data-k="settings.adminAllowNets" dir="ltr" placeholder="${t('mis.')} 203.0.113.0/24, 198.51.100.7" /></div>
    <p class="hint">${t('Panel HP selalu menerima jaringan lokal biasa (192.168.x.x, 10.x.x.x, 172.16–31.x.x) dan jaringan yang sama dengan PC ini. Tambahkan IP atau rentang (CIDR) lain di sini. PIN tetap wajib.')}</p>
    ${bad(n.badNets)}`;
}
function bindAdminCard() {
  const a = STATUS.admin;
  if (a.running && adminUrl(a)) api.adminQr(adminUrl(a)).then((src) => { const i = $('#adminQr'); if (i) i.src = src; });
  if ($('#adminLogoutAll')) $('#adminLogoutAll').onclick = async () => { await api.adminLogoutAll(); toast(t('Semua HP dikeluarkan — perlu masuk ulang dengan PIN.')); renderSetelan(); };
  $('#setPin').onclick = () => openModal(`
    <h3>${t(a.hasPin ? 'Ganti PIN panel admin' : 'Buat PIN panel admin')}</h3>
    <p class="hint">${t('6–12 angka. Berikan hanya kepada pengurus. Mengganti PIN akan mengeluarkan semua HP yang sudah masuk.')}</p>
    <div class="row"><label>${t('PIN baru')}</label><input type="password" inputmode="numeric" id="pin1" maxlength="12" /></div>
    <div class="row"><label>${t('Ulangi PIN')}</label><input type="password" inputmode="numeric" id="pin2" maxlength="12" /></div>
    <p class="err" id="pinErr"></p>
    <div class="row" style="justify-content:flex-end"><button class="btn" id="pinCancel">${t('Batal')}</button><button class="btn primary" id="pinOk">${t('Simpan PIN')}</button></div>`, () => {
    $('#pin1').focus();
    $('#pinCancel').onclick = closeModal;
    $('#pinOk').onclick = async () => {
      const p1 = $('#pin1').value, p2 = $('#pin2').value;
      if (!/^\d{6,12}$/.test(p1)) return ($('#pinErr').textContent = t('PIN harus 6–12 angka.'));
      if (/^(\d)\1+$/.test(p1) || '01234567890123'.includes(p1) || '98765432109876'.includes(p1)) return ($('#pinErr').textContent = t('PIN terlalu mudah ditebak (angka sama/berurutan).'));
      if (p1 !== p2) return ($('#pinErr').textContent = t('Kedua PIN tidak sama.'));
      const r = await api.adminSetPin(p1);
      if (!r.ok) return ($('#pinErr').textContent = r.error);
      D.settings = r.settings;
      if (!D.settings.adminEnabled) { D.settings.adminEnabled = true; await save('settings'); }
      closeModal();
      toast(t('PIN disimpan. Panel admin aktif.'));
      setTimeout(renderSetelan, 400);
    };
  });
}

// ---------------- PENGATURAN ----------------
const UPD_TEXT = {
  idle: 'Belum diperiksa', memeriksa: 'Memeriksa…', terbaru: 'Sudah versi terbaru', mengunduh: 'Mengunduh update',
  siap: 'Update siap dipasang', gagal: 'Gagal', 'tidak-didukung': 'Tidak tersedia', 'belum-diatur': 'Sumber update belum diatur',
};
function langOptions() { return Object.entries(I18N.LANGS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(''); }
function updateCard(u) {
  const when = u.lastCheck ? new Date(u.lastCheck).toLocaleString(LOC(), { dateStyle: 'medium', timeStyle: 'short' }) : '–';
  return `
    <h3>${t('Pembaruan aplikasi')}</h3>
    <div class="row"><label>${t('Versi terpasang')}</label><b>${esc(u.current)}</b></div>
    <div class="row"><label>${t('Status')}</label><b class="${u.state === 'siap' || u.state === 'terbaru' ? 'ok' : u.state === 'gagal' ? 'err' : ''}">${esc(t(UPD_TEXT[u.state] || u.state))}${u.available && u.state !== 'terbaru' ? ' — ' + t('versi') + ' ' + esc(u.available) : ''}${u.state === 'mengunduh' ? ` (${u.progress}%)` : ''}</b></div>
    ${u.reason ? `<p class="hint">${esc(t(u.reason))}</p>` : ''}
    ${u.error ? `<p class="err">${esc(t(u.error))}</p>` : ''}
    <div class="row"><label>${t('Terakhir diperiksa')}</label><span>${esc(when)}</span></div>
    <div class="row">
      <button class="btn" id="updCheck" ${u.supported ? '' : 'disabled'}>${t('Periksa sekarang')}</button>
      ${u.state === 'siap' ? `<button class="btn gold" id="updInstall">${t('Pasang &amp; mulai ulang sekarang')}</button>` : ''}
    </div>
    <div class="row"><input type="checkbox" id="s9" data-k="settings.autoUpdate" /><label for="s9">${t('Periksa tiap 6 jam &amp; pasang otomatis saat senggang (tidak ada audio dan tidak ada adzan/jadwal 20 menit ke depan)')}</label></div>
    <div class="field"><span>${t('Alamat server update (opsional — kosongkan untuk memakai sumber bawaan)')}</span><input type="text" dir="ltr" data-k="settings.updateUrl" placeholder="${t('mis. https://contoh.com/suara-masjid/')}" /></div>`;
}
async function renderSetelan() {
  STATUS = await api.status();
  const U = await api.updateStatus();
  const el = $('#tab-setelan');
  el.innerHTML = `
    <h2>${t('Pengaturan')}</h2>
    <div class="grid masonry">
      <div class="card">
        <h3>${t('Umum')}</h3>
        <div class="row"><label>${t('Bahasa aplikasi')}</label><select data-k="settings.language">${langOptions()}</select></div>
        <div class="row"><label>${t('Bahasa layar publik')}</label><select data-k="settings.publicLanguage">${langOptions()}</select></div>
        <div class="row"><label>${t('Tampilan aplikasi')}</label><select data-k="settings.appTheme"><option value="gelap">${t('Gelap (hijau zamrud)')}</option><option value="kaca">${t('Kaca (terang transparan)')}</option><option value="neon">${t('Neon malam')}</option><option value="bento">${t('Bento cerah')}</option></select></div>
        <div class="row"><label>${t('Format jam')}</label><select data-k="settings.timeFormat"><option value="24">${t('24 jam (16:05)')}</option><option value="12">${t('12 jam (4:05 PM)')}</option></select></div>
        <div class="row"><input type="checkbox" id="s1" data-k="settings.autoLaunch" /><label for="s1">${t('Jalankan otomatis saat komputer menyala')}</label></div>
        <div class="row"><input type="checkbox" id="s2" data-k="settings.closeToTray" /><label for="s2">${t('Tombol tutup (✕) hanya menyembunyikan ke tray — tetap berjalan')}</label></div>
        <div class="row"><label>${t('Fade masuk/keluar')}</label><input type="number" min="0" max="5000" step="100" data-k="settings.fadeMs" style="width:90px" /> ms</div>
        <div class="row"><label>${t('Port layar publik')}</label><input type="number" min="1024" max="65535" data-k="settings.publicPort" style="width:100px" /></div>
        ${STATUS.serverError ? `<p class="err">${esc(STATUS.serverError)}</p>` : ''}
        <p class="hint">${t('Agar perangkat lain bisa membuka layar publik, izinkan aplikasi di firewall saat Windows menanyakannya.')}</p>
      </div>
      <div class="card" id="speakerCard">${speakerCard()}</div>
      <div class="card" id="netCard">${netCard()}</div>
      <div class="card" id="adminCard">${adminCard(STATUS.admin)}</div>
      <div class="card" id="licCard">${licenseCard()}</div>
      <div class="card" id="updCard">${updateCard(U)}</div>
      <div class="card">
        <h3>${t('Data')}</h3>
        <p class="hint">${t('Semua pengaturan tersimpan di:')}</p>
        <div class="url" dir="ltr" style="word-break:break-all">${esc(STATUS.dataFile)}</div>
        <p class="hint" style="margin-top:12px">${t('File audio tidak disalin — aplikasi memutar langsung dari lokasi aslinya, jadi jangan pindahkan/ganti nama foldernya.')}</p>
        <div class="row" style="margin-top:12px">
          <button class="btn" id="expData">${t('Ekspor (cadangan)…')}</button>
          <button class="btn" id="impData">${t('Impor pengaturan…')}</button>
        </div>
        <p class="hint">${t('Ekspor untuk cadangan atau pindah ke PC lain. Impor mengganti semua pengaturan (salinan lama disimpan otomatis di folder data).')}</p>
        <p class="hint">${t('Versi')} ${esc(STATUS.version)}</p>
      </div>
    </div>`;
  bindInputs(el, (k, v) => {
    if (k === 'settings.language') { applyLanguage(v); renderNowbar(player.state()); setPhase(PHASE); }
    if (k === 'settings.appTheme') applyTheme(v);
    if (['settings.publicPort', 'settings.adminEnabled', 'settings.adminPort', 'settings.language', 'settings.customHosts', 'settings.adminAllowNets'].includes(k)) setTimeout(renderSetelan, k === 'settings.language' ? 300 : 500);
    if (k === 'settings.timeFormat') toast(t('Format jam diubah. Kolom isian jam ikut berubah setelah aplikasi dibuka ulang.'));
  });
  bindAdminCard();
  bindSpeakerCard();
  bindUpdateButtons();
  bindLicenseCard();
  $('#expData').onclick = async () => { const f = await api.exportData(); if (f) toast(t('Tersimpan:') + ' ' + f); };
  $('#impData').onclick = async () => {
    if (!confirm(t('Impor akan mengganti semua pengaturan saat ini (salinan lama disimpan). Lanjutkan?'))) return;
    const r = await api.importData();
    if (r.error) return toast(r.error);
    if (!r.ok) return;
    player.stopAll();
    D = await api.getData();
    applyLanguage(D.settings.language);
    applyTheme(D.settings.appTheme);
    await refreshTimes();
    toast(t('Pengaturan diimpor.'));
    render();
  };
}

function bindUpdateButtons() {
  if ($('#updCheck')) $('#updCheck').onclick = () => api.updateCheck();
  if ($('#updInstall')) $('#updInstall').onclick = () => {
    if (confirm(t('Aplikasi akan ditutup, update dipasang, lalu dibuka lagi (±30 detik). Lanjutkan?'))) api.updateInstall();
  };
}
api.on('update:changed', (u) => {
  $('#ver').textContent = 'v' + u.current + (u.state === 'siap' ? ' · ' + t('update siap') : '');
  const card = $('#updCard');
  if (card && currentTab === 'setelan') {
    card.innerHTML = updateCard(u);
    bindInputs(card);
    bindUpdateButtons();
  }
});


// ---------------- lisensi ----------------
let LIC = null;
const LIC_REASON = {
  none: 'Masukkan kode lisensi dari penyedia Mihrab untuk mulai memakai aplikasi.',
  no_key: 'Versi aplikasi ini belum dilengkapi kunci lisensi. Hubungi penyedia Mihrab.',
  bad_token: 'Data lisensi di PC ini rusak. Aktifkan ulang dengan kode lisensi.',
  bad_request: 'Masukkan kode lisensi.',
  machine_mismatch: 'Lisensi ini milik komputer lain. Aktifkan dengan kode lisensi untuk PC ini.',
  license_expired: 'Masa aktif lisensi sudah habis. Hubungi penyedia Mihrab untuk memperpanjang.',
  clock_back: 'Jam PC mundur dari sebelumnya. Perbaiki tanggal & jam komputer, lalu cek ulang.',
  offline_too_long: 'PC lebih dari 30 hari tidak tersambung ke server lisensi. Sambungkan ke internet lalu cek ulang.',
  invalid_code: 'Kode lisensi tidak ditemukan. Periksa lagi penulisannya.',
  revoked: 'Lisensi ini sudah dicabut oleh penyedia.',
  code_expired: 'Kode lisensi sudah melewati batas waktu aktivasi.',
  released: 'Lisensi sudah dilepas dari PC ini.',
  max_devices: 'Lisensi ini sudah dipakai di jumlah PC maksimum.',
  rate_limited: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.',
  network: 'Tidak bisa terhubung ke server lisensi. Periksa koneksi internet.',
  server: 'Server lisensi sedang bermasalah. Coba lagi nanti.',
};
const licText = (code) => t(LIC_REASON[code] || LIC_REASON.server);
function licDate(ms) { return ms ? new Date(ms).toLocaleDateString(LOC(), { day: 'numeric', month: 'long', year: 'numeric' }) : t('Seumur hidup'); }

/** Layar aktivasi: menutupi seluruh aplikasi sampai lisensi aktif. */
function renderLock(errCode) {
  const el = $('#lock');
  const on = !(LIC && LIC.active);
  el.hidden = !on;
  document.body.classList.toggle('locked', on);
  if (!on) { el.innerHTML = ''; return; }
  const reason = errCode || (LIC && (LIC.reason || LIC.error)) || 'none';
  el.innerHTML = `
    <div class="lock-box">
      <img src="../../assets/icon.png" alt="" class="lock-logo" />
      <h2>${t('Aktifkan Mihrab')}</h2>
      <p class="hint">${t('Aplikasi ini memerlukan lisensi. Masukkan kode lisensi yang Anda terima dari penyedia Mihrab.')}</p>
      <p class="${reason === 'none' ? 'hint' : 'err'}" id="lockMsg">${esc(licText(reason))}</p>
      <input type="text" id="licCode" dir="ltr" autocomplete="off" spellcheck="false" placeholder="MHRB-XXXX-XXXX-XXXX" maxlength="40" ${LIC && LIC.configured === false ? 'disabled' : ''} />
      <button class="btn primary big" id="licGo" ${LIC && LIC.configured === false ? 'disabled' : ''}>${t('Aktifkan')}</button>
      <div class="lock-foot">
        <button class="btn small" id="licRetry">${t('Cek ulang')}</button>
        <select id="lockLang" class="small">${langOptions()}</select>
      </div>
      <p class="hint lock-id">${t('ID komputer ini')}: <b dir="ltr">${esc(LIC ? LIC.machineId : '')}</b></p>
    </div>`;
  const code = $('#licCode');
  $('#lockLang').value = I18N.lang;
  $('#lockLang').onchange = async (e) => {
    D.settings = { ...D.settings, language: e.target.value };
    await api.setData('settings', D.settings);
    applyLanguage(e.target.value);
    renderLock(errCode);
  };
  const go = async () => {
    const btn = $('#licGo');
    btn.disabled = true;
    btn.textContent = t('Memeriksa…');
    const r = await api.licenseActivate(code.value);
    if (r.ok) { LIC = r.status; toast(t('Lisensi aktif. Terima kasih!')); renderLock(); render(); afterUnlock(); return; }
    btn.disabled = false;
    btn.textContent = t('Aktifkan');
    $('#lockMsg').className = 'err';
    $('#lockMsg').textContent = licText(r.error);
  };
  $('#licGo').onclick = go;
  code.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  $('#licRetry').onclick = async () => {
    $('#licRetry').disabled = true;
    LIC = await api.licenseRefresh();
    renderLock(LIC.active ? '' : (LIC.error || LIC.reason));
    if (LIC.active) { render(); afterUnlock(); }
  };
  setTimeout(() => code.focus(), 50);
}
function afterUnlock() {
  if (D.murotal.autoStart && D.murotal.playlist.length && !player.state().title) playMurotal();
}
api.on('license:changed', (st) => {
  const was = LIC && LIC.active;
  LIC = st;
  renderLock();
  if (!st.active) player.stopAll();
  if (st.active && !was) afterUnlock();
  if (['home', 'setelan'].includes(currentTab)) render();
});

function licenseCard() {
  const L = LIC || {};
  const when = L.lastCheck ? new Date(L.lastCheck).toLocaleString(LOC(), { dateStyle: 'medium', timeStyle: 'short' }) : '–';
  return `
    <h3>${t('Lisensi')}</h3>
    <div class="row"><label>${t('Status')}</label><b class="${L.active ? (L.warn ? 'warn' : 'ok') : 'err'}">${t(L.active ? 'Aktif' : 'Tidak aktif')}</b></div>
    <div class="row"><label>${t('Terdaftar untuk')}</label><span>${esc(L.customer || '–')}</span></div>
    <div class="row"><label>${t('Kode')}</label><span dir="ltr">${esc(L.code || '–')}</span></div>
    <div class="row"><label>${t('Berlaku sampai')}</label><span>${esc(licDate(L.expiresAt))}${L.daysLeft != null ? ' · ' + t('{n} hari lagi', { n: L.daysLeft }) : ''}</span></div>
    <div class="row"><label>${t('Terakhir dicek ke server')}</label><span>${esc(when)}</span></div>
    <div class="row"><label>${t('ID komputer ini')}</label><span dir="ltr">${esc(L.machineId || '')}</span></div>
    ${L.error === 'network' ? `<p class="hint">${esc(licText('network'))} ${t('Aplikasi tetap berjalan; cek akan diulang otomatis.')}</p>` : ''}
    <div class="row">
      <button class="btn" id="licCheck">${t('Cek sekarang')}</button>
      <button class="btn danger" id="licRelease">${t('Lepas lisensi dari PC ini…')}</button>
    </div>
    <p class="hint">${t('Lisensi dicek ke server tiap 12 jam. Perpanjangan dari penyedia langsung berlaku setelah dicek.')}</p>`;
}
function bindLicenseCard() {
  const c = $('#licCheck');
  if (!c) return;
  c.onclick = async () => {
    c.disabled = true;
    LIC = await api.licenseRefresh();
    toast(LIC.active ? (LIC.error === 'network' ? licText('network') : t('Lisensi sudah dicek.')) : licText(LIC.reason || LIC.error));
    renderLock();
    if (LIC.active) render();
  };
  $('#licRelease').onclick = async () => {
    if (!confirm(t('Lepas lisensi dari PC ini? Aplikasi akan terkunci sampai diaktifkan lagi dengan kode lisensi.'))) return;
    const r = await api.licenseDeactivate();
    if (!r.ok) { toast(licText(r.error)); return; }
    LIC = r.status;
    renderLock();
  };
}

// ---------------- mulai ----------------
(async function init() {
  D = await api.getData();
  applyLanguage(D.settings.language);
  applyTheme(D.settings.appTheme);
  METHODS = await api.methods();
  STATUS = await api.status();
  POSTER_DIR = await api.posterDir();
  BG_DIR = await api.bgDir();
  $('#ver').textContent = 'v' + STATUS.version;
  LIC = await api.licenseStatus();
  renderLock();
  await refreshTimes();
  render();
  renderNowbar(player.state());
  log(t('Aplikasi dimulai'));
  await applyAudioDevice();
  const h = await api.healthGet();
  if (h.report.at) setHealth(h.report);
  setPhase(await api.getPhase());
  if (LIC.active) afterUnlock();
})();
