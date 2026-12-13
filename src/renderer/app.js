// UI pengaturan Suara Masjid.
// `api` disediakan oleh preload.js (window.api).
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtDur = (s) => (isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}` : '0:00');
const uid = () => Math.random().toString(36).slice(2, 10);

const PRAYER_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const PNAME = { imsak: 'Imsak', fajr: 'Subuh', sunrise: 'Terbit', dhuhr: 'Dzuhur', asr: 'Ashar', maghrib: 'Maghrib', isha: 'Isya' };
const STRIP_KEYS = ['imsak', 'fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

let D = null; // data aplikasi
let STATUS = null;
let METHODS = {};
let times2 = []; // waktu sholat hari ini & besok
let currentTab = 'home';
let POSTER_DIR = '';
let khotbahMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
const logs = [];

// ---------------- util ----------------
function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => (a[k] ??= {}), o)[last] = v; }
async function save(key) { await api.setData(key, D[key]); }
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function log(msg, isErr) {
  const d = new Date();
  logs.unshift({ t: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, msg, isErr });
  logs.length = Math.min(logs.length, 100);
  if (currentTab === 'home') renderLog();
  if (isErr) { toast(msg); api.logEvent('err', msg); }
}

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
  if (!files.length) return '<span class="hint">Belum ada file.</span>';
  return files.map((f, i) => `<span class="chip" title="${esc(f.path)}">${esc(f.title || baseName(f.path))}<button ${removeAttr}="${i}" title="Hapus dari daftar">✕</button></span>`).join('');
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
  $('#nowLevel').textContent = s.top ? `Level ${s.top} · ${LEVEL_NAME[s.top]}` : 'Diam';
  $('#nowTitle').textContent = top ? `${top.title}${top.item && top.item !== top.title ? ' — ' + top.item : ''}${top.count > 1 ? ` (${top.idx + 1}/${top.count})` : ''}` : 'Tidak ada yang diputar';
  $('#nowProg').style.width = top && top.duration ? `${(top.current / top.duration) * 100}%` : '0';
  $('#nowTime').textContent = top ? `${fmtDur(top.current)} / ${fmtDur(top.duration)}` : '';
  $('#lanes').innerHTML = [1, 2, 3].map((l) => {
    const c = s.channels[l];
    const st = c.active ? (c.held ? 'dijeda' : l === s.top ? 'diputar' : s.quiet && l < 3 ? 'ditahan (sholat)' : 'menunggu') : '–';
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
  player.seek(s.top, ((e.clientX - r.left) / r.width) * c.duration);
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
  if (!D.murotal.playlist.length) return toast('Playlist murotal masih kosong.');
  if (PHASE) toast(`Sedang jeda sholat — murotal mulai setelah ${PHASE.end}.`);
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
      const t = new Date(y, mo - 1, d, h, m);
      if (t > now) return { key: k, time: day[k], at: t };
    }
  }
  return null;
}
let lastDay = ymd(new Date());
setInterval(async () => {
  const now = new Date();
  $('#sideClock').textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  if (ymd(now) !== lastDay) { lastDay = ymd(now); await refreshTimes(); if (currentTab === 'home') render(); }
  const n = nextPrayer();
  if (n) {
    const diff = Math.max(0, Math.floor((n.at - now) / 1000));
    const name = n.key === 'dhuhr' && n.at.getDay() === 5 ? 'Jumat' : PNAME[n.key];
    $('#sideNext').textContent = `${name} ${n.time} · −${Math.floor(diff / 3600)}:${pad(Math.floor((diff % 3600) / 60))}:${pad(diff % 60)}`;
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
function setPhase(ph) {
  PHASE = ph;
  player.setQuiet(!!ph);
  $('#phaseBar').hidden = !ph;
  if (ph) {
    $('#phaseTitle').textContent = `${PHASE_TEXT[ph.phase]} ${ph.name}`;
    $('#phaseNote').textContent = `Murotal & jadwal ditahan sampai ${ph.end}, lalu dilanjutkan otomatis.`;
  }
  updatePhaseCount();
  if (currentTab === 'iqamah') renderIqamah();
}
function updatePhaseCount() {
  if (!PHASE) return;
  const target = PHASE.phase === 'sholat' ? PHASE.endAt : PHASE.iqamahAt;
  const s = Math.max(0, Math.round((target - Date.now()) / 1000));
  const label = PHASE.phase === 'sholat' ? 'selesai' : 'iqamah';
  $('#phaseCount').textContent = `${label} ${PHASE.phase === 'sholat' ? PHASE.end : PHASE.iqamah} · −${Math.floor(s / 60)}:${pad(s % 60)}`;
}
setInterval(updatePhaseCount, 1000);
api.on('phase:changed', setPhase);
$('#phaseEnd').onclick = () => { if (confirm('Akhiri jeda sholat sekarang? Murotal & jadwal yang tertahan akan langsung lanjut.')) api.endPhase(); };

// ---------------- IQAMAH & SHOLAT ----------------
async function renderIqamah() {
  const el = $('#tab-iqamah');
  const Q = D.iqamah;
  const [today] = await api.iqamahWindows(ymd(new Date()), 1);
  const byKey = Object.fromEntries(today.windows.map((w) => [w.jumat ? 'jumat' : w.key, w]));
  const isFri = new Date().getDay() === 5;
  const rows = [...PRAYER_KEYS, 'jumat'];
  const label = (k) => (k === 'jumat' ? 'Jumat <small class="hint">(adzan → khotbah → iqamah)</small>' : PNAME[k]);
  el.innerHTML = `
    <h2>Jeda Iqamah &amp; Mode Sholat</h2>
    <p class="hint">Setelah adzan, murotal dan jadwal audio <b>ditahan</b> sampai sholat selesai, lalu dilanjutkan otomatis. Jadwal yang jatuh di tengah jeda ditunda sampai jeda selesai. Adzan dan bel iqamah tetap berbunyi.</p>
    ${PHASE ? `<div class="card" style="margin-bottom:16px;border-color:var(--gold)"><b>Sedang jeda: ${esc(PHASE_TEXT[PHASE.phase])} ${esc(PHASE.name)}</b> — sampai ${esc(PHASE.end)}</div>` : ''}
    <div class="card">
      <div class="row"><input type="checkbox" id="iq0" data-k="iqamah.enabled" /><label for="iq0">Aktifkan jeda iqamah &amp; mode sholat</label></div>
      <table><tr><th>Aktif</th><th>Waktu</th><th class="num">Adzan → iqamah (menit)</th><th class="num">Lama sholat (menit)</th><th class="num">Hari ini</th></tr>
      ${rows.map((k) => {
        const w = byKey[k];
        const isToday = k === 'jumat' ? isFri : !(k === 'dhuhr' && isFri);
        return `<tr class="${PHASE && w && PHASE.adzanAt === w.adzanAt ? 'today' : ''}">
          <td><input type="checkbox" data-k="iqamah.prayers.${k}.enabled" /></td><td>${label(k)}</td>
          <td><input type="number" min="0" max="120" data-k="iqamah.prayers.${k}.iqamah" style="width:80px" /></td>
          <td><input type="number" min="0" max="120" data-k="iqamah.prayers.${k}.sholat" style="width:80px" /></td>
          <td class="num">${w && isToday ? `${w.adzan} → <b>${w.iqamah}</b> → ${w.end}` : '<span class="hint">–</span>'}</td></tr>`;
      }).join('')}</table>
      <p class="hint">Contoh Jumat: adzan 11:33 + 30 menit (khotbah) = iqamah 12:03, lalu sholat 15 menit, jadi jeda selesai 12:18.</p>
    </div>
    <div class="grid" style="margin-top:16px">
      <div class="card">
        <h3>Bel iqamah (opsional)</h3>
        <p class="hint">Diputar tepat pada waktu iqamah. Kosongkan jika tidak memakai bel.</p>
        <div class="row"><span class="url" style="flex:1">${Q.bellFile ? esc(baseName(Q.bellFile)) : '<span class="hint">tidak ada</span>'}</span>
          <button class="btn small" id="bellPick">Pilih…</button>
          ${Q.bellFile ? '<button class="btn small" id="bellTest">▶ Coba</button><button class="btn small" id="bellClear">✕</button>' : ''}</div>
        <div class="row"><label>Volume bel</label><input type="range" min="0" max="100" data-k="iqamah.bellVolume" /></div>
      </div>
      <div class="card">
        <h3>Layar publik</h3>
        <div class="row"><input type="checkbox" id="iq1" data-k="iqamah.showOnScreen" /><label for="iq1">Tampilkan hitung mundur iqamah &amp; layar "sholat berlangsung"</label></div>
        <p class="hint">Pratinjau:</p>
        <div class="row">
          <button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=iqamah">Menuju iqamah</button>
          <button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=khotbah">Khotbah Jumat</button>
          <button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=sholat">Sholat berlangsung</button>
        </div>
      </div>
    </div>`;
  bindInputs(el, () => setTimeout(renderIqamah, 50));
  $('#bellPick').onclick = async () => {
    const [p] = await api.pickFiles({ title: 'Pilih file bel iqamah' });
    if (!p) return;
    Q.bellFile = p; await save('iqamah'); renderIqamah();
  };
  if ($('#bellClear')) $('#bellClear').onclick = async () => { Q.bellFile = ''; await save('iqamah'); renderIqamah(); };
  if ($('#bellTest')) $('#bellTest').onclick = () => player.trigger(3, { title: 'Coba bel iqamah', items: [{ path: Q.bellFile, title: baseName(Q.bellFile), volume: Q.bellVolume }] });
}

// ---------------- BERANDA ----------------
function prayerStrip(day, highlightNext = true) {
  const n = highlightNext ? nextPrayer() : null;
  const isFri = new Date(day.date + 'T12:00').getDay() === 5;
  return `<div class="prayer-strip">${STRIP_KEYS.map((k) => `<div class="${n && n.key === k && ymd(n.at) === day.date ? 'next' : ''}"><small>${k === 'dhuhr' && isFri ? 'Jumat' : PNAME[k]}</small><b>${day[k]}</b></div>`).join('')}</div>`;
}
function publicUrls() {
  if (!STATUS) return '';
  const urls = [`http://localhost:${STATUS.port}`, ...STATUS.lan];
  if (STATUS.tunnel && STATUS.tunnel.url) urls.push(STATUS.tunnel.url);
  return urls.map((u) => `<div class="row"><span class="url">${esc(u)}</span><button class="btn small" data-open="${esc(u)}">Buka</button></div>`).join('')
    + (STATUS.serverError ? `<p class="err">${esc(STATUS.serverError)}</p>` : '');
}
function renderHome() {
  const el = $('#tab-home');
  const today = times2[0];
  const m = D.murotal;
  el.innerHTML = `
    <h2>${esc(D.mosque.name)}</h2>
    <p class="hint">${esc(D.location.city)} · ${METHODS[D.location.method] || ''}</p>
    <div class="card" style="margin-bottom:16px">${today ? prayerStrip(today) : ''}</div>
    <div class="card health ${HEALTH.level}" id="healthCard" style="margin-bottom:16px">${healthCard()}</div>
    <div class="grid">
      <div class="card">
        <h3>Murotal (level 1)</h3>
        <p class="hint">${m.playlist.length} file di playlist · ${m.loop ? 'berulang' : 'sekali jalan'}${m.shuffle ? ' · acak' : ''}</p>
        <div class="row">
          <button class="btn primary" id="hPlay">▶ Putar murotal</button>
          <button class="btn" id="hPause">⏯ Jeda/Lanjut</button>
          <button class="btn" id="hNext">⏭</button>
          <button class="btn danger" id="hStop">■ Stop</button>
        </div>
        <div class="row"><label>Volume murotal</label><input type="range" min="0" max="100" data-k="murotal.volume" /></div>
      </div>
      <div class="card">
        <h3>Akan datang (36 jam)</h3>
        <div id="upcoming" class="list"></div>
      </div>
      <div class="card">
        <h3>Alamat layar publik</h3>
        <p class="hint">Buka di TV/HP yang tersambung ke jaringan (Wi-Fi/LAN) yang sama.</p>
        ${publicUrls()}
      </div>
      <div class="card">
        <h3>Catatan kejadian</h3>
        <div class="log" id="log"></div>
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
  const dayLabel = (d) => (d === today ? '' : d === besok ? 'Besok ' : DAYS[new Date(d + 'T12:00').getDay()] + ' ');
  box.innerHTML = STATUS.upcoming.length ? STATUS.upcoming.map((e) => `
    <div class="item"><span class="lv lv${e.level}">${e.level}</span>
      <div class="t">${esc(e.title)}</div>
      <b class="num">${dayLabel(e.at.slice(0, 10))}${e.at.slice(11)}</b></div>`).join('')
    : '<p class="hint">Belum ada. Pasang file adzan di menu Adzan &amp; Lokasi.</p>';
}
function renderLog() {
  const box = $('#log');
  if (box) box.innerHTML = logs.length ? logs.map((l) => `<div class="${l.isErr ? 'e' : ''}">${l.t} — ${esc(l.msg)}</div>`).join('') : '<p class="hint">Belum ada kejadian.</p>';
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
  clock: ['Atur jam Windows', () => api.healthOpen('clock').then((ok) => ok || toast('Aktifkan sinkronisasi waktu otomatis: sudo timedatectl set-ntp true'))],
  power: ['Atur mode tidur', () => api.healthOpen('power').then((ok) => ok || toast('Matikan suspend otomatis di pengaturan daya.'))],
};
function goTab(t) { const b = $(`#nav button[data-tab="${t}"]`); if (b) b.click(); }
function healthCard() {
  const H = HEALTH;
  const head = H.level === 'err' ? 'Ada masalah yang perlu dicek' : H.level === 'warn' ? 'Berjalan, ada yang perlu diperhatikan' : 'Semua baik';
  const when = H.checkedAt ? new Date(H.checkedAt).toLocaleString('id-ID', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : 'belum';
  const shown = H.items.filter((i) => i.level !== 'ok');
  const oks = H.items.filter((i) => i.level === 'ok');
  return `
    <div class="row" style="margin:0"><h3 style="margin:0;flex:1">Kesehatan sistem — ${head}</h3>
      <span class="hint" style="margin:0">Diperiksa: ${esc(when)}</span>
      <button class="btn small" id="hCheck">Periksa sekarang</button><button class="btn small" id="hLog">Riwayat…</button></div>
    ${shown.map((i) => `<div class="hitem ${i.level}"><span class="hi">${H_ICON[i.level]}</span><div class="t"><b>${esc(i.title)}</b><small>${esc(i.detail)}</small></div>
      ${FIX[i.fix] ? `<button class="btn small" data-fix="${i.fix}">${FIX[i.fix][0]}</button>` : ''}</div>`).join('')}
    ${oks.length ? `<div class="hoks">${oks.map((i) => `<span title="${esc(i.detail)}">✓ ${esc(i.title)}</span>`).join('')}</div>` : ''}`;
}
function bindHealthCard() {
  const el = $('#healthCard');
  if (!el) return;
  $('#hCheck').onclick = async () => {
    $('#hCheck').disabled = true; $('#hCheck').textContent = 'Memeriksa…';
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
  if (el) { el.className = `card health ${r.level}`; el.innerHTML = healthCard(); bindHealthCard(); }
}
api.on('health:changed', setHealth);
api.on('nav:tab', goTab);
async function showHistory() {
  const rows = await api.healthLog(400);
  const fmt = (t) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  openModal(`
    <h2>Riwayat kejadian</h2>
    <p class="hint">Adzan & jadwal yang diputar, file gagal, PC tidur, jam melenceng, dll. Tersimpan walau aplikasi ditutup.</p>
    <div class="row"><label><input type="checkbox" id="histErr" /> Hanya masalah</label></div>
    <div class="log hist" id="histBox"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn" id="histClose">Tutup</button></div>`, () => {
    const draw = () => {
      const only = $('#histErr').checked;
      $('#histBox').innerHTML = rows.filter((r) => !only || r.level !== 'info').map((r) => `<div class="${r.level === 'err' ? 'e' : r.level === 'warn' ? 'w' : ''}">${fmt(r.t)} — ${esc(r.msg)}</div>`).join('') || '<p class="hint">Kosong.</p>';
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
      const end = (v) => { clearTimeout(t); a.removeAttribute('src'); a.load(); resolve(v); };
      const t = setTimeout(() => end('tidak merespons'), 10000);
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
    if (v.setSinkId && v.sinkId !== sink) await v.setSinkId(sink).catch((e) => log('Gagal memilih speaker: ' + e.message, true));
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
  await a.play().catch((e) => toast('Gagal memutar nada uji: ' + e.message));
}
function speakerCard() {
  const S = D.settings;
  const opts = AUDIO_DEVICES.filter((d) => !['default', 'communications'].includes(d.deviceId));
  const missing = S.audioDeviceId && !AUDIO_DEVICES.some((d) => d.deviceId === S.audioDeviceId || (S.audioDeviceLabel && d.label === S.audioDeviceLabel));
  return `
    <h3>Speaker / output suara</h3>
    <p class="hint">Pilih ke mana murotal, jadwal, dan adzan dikeluarkan (mis. amplifier masjid lewat USB/HDMI). Bila speaker pilihan terlepas, suara otomatis pindah ke speaker bawaan dan muncul peringatan.</p>
    <div class="row"><select id="spSel" style="flex:1">
      <option value="">Speaker bawaan sistem</option>
      ${opts.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === S.audioDeviceId ? 'selected' : ''}>${esc(d.label || 'Perangkat suara ' + (i + 1))}</option>`).join('')}
      ${missing ? `<option value="${esc(S.audioDeviceId)}" selected>${esc(S.audioDeviceLabel || 'Speaker pilihan')} — tidak tersambung</option>` : ''}
    </select><button class="btn" id="spTest">🔊 Tes suara</button></div>
    ${missing ? '<p class="err">Speaker pilihan tidak tersambung — suara keluar dari speaker bawaan.</p>' : ''}`;
}
function bindSpeakerCard() {
  $('#spSel').onchange = async (e) => {
    const dev = AUDIO_DEVICES.find((d) => d.deviceId === e.target.value);
    D.settings = { ...D.settings, audioDeviceId: e.target.value, audioDeviceLabel: dev ? dev.label : '' };
    await save('settings');
    await applyAudioDevice();
    toast(dev ? `Suara dikeluarkan ke: ${dev.label}` : 'Memakai speaker bawaan.');
    renderSetelan();
  };
  $('#spTest').onclick = () => testSpeaker($('#spSel').value);
}

// ---------------- MUROTAL ----------------
async function addMurotalPaths(paths) {
  const ok = paths.filter((p) => /\.(mp3|wav|mp4|m4a|ogg|webm)$/i.test(p));
  if (!ok.length) return toast('Hanya file .mp3, .wav, .mp4 (juga .m4a/.ogg/.webm).');
  D.murotal.playlist.push(...ok.map((p) => ({ path: p, title: baseName(p) })));
  await save('murotal');
  renderMurotal();
  toast(`${ok.length} file ditambahkan.`);
}
async function renderMurotal() {
  const el = $('#tab-murotal');
  const pl = D.murotal.playlist;
  const exists = pl.length ? await api.filesExist(pl.map((x) => x.path)) : [];
  el.innerHTML = `
    <h2>Murotal <span class="lv lv1">Level 1</span></h2>
    <p class="hint">Prioritas paling rendah. Otomatis dijeda saat ada jadwal atau adzan, lalu dilanjutkan dari posisi terakhir.</p>
    <div class="grid" style="grid-template-columns: 2fr 1fr">
      <div class="card">
        <div class="drop" id="drop">Seret file .mp3 / .wav / .mp4 ke sini, atau <button class="btn small" id="addFiles">Pilih file…</button></div>
        <div class="list" id="plist">${pl.map((f, i) => `
          <div class="item ${exists[i] ? '' : 'missing'}" data-i="${i}">
            <button class="btn small" data-act="play" title="Putar dari sini">▶</button>
            <div class="t">${i + 1}. ${esc(f.title)}<small>${exists[i] ? esc(f.path) : 'File tidak ditemukan: ' + esc(f.path)}</small></div>
            <button class="btn small" data-act="up" title="Naik">▲</button>
            <button class="btn small" data-act="down" title="Turun">▼</button>
            <button class="btn small danger" data-act="del" title="Hapus dari playlist (file asli tidak dihapus)">✕</button>
          </div>`).join('') || '<p class="hint">Playlist kosong.</p>'}</div>
      </div>
      <div class="card">
        <h3>Kontrol</h3>
        <div class="row">
          <button class="btn primary" id="mPlay">▶ Putar</button>
          <button class="btn" id="mPause">⏯</button>
          <button class="btn" id="mPrev">⏮</button>
          <button class="btn" id="mNext">⏭</button>
          <button class="btn danger" id="mStop">■</button>
        </div>
        <h3 style="margin-top:16px">Opsi</h3>
        <div class="row"><label>Volume</label><input type="range" min="0" max="100" data-k="murotal.volume" /></div>
        <div class="row"><input type="checkbox" id="o1" data-k="murotal.loop" /><label for="o1">Ulangi playlist terus</label></div>
        <div class="row"><input type="checkbox" id="o2" data-k="murotal.shuffle" /><label for="o2">Acak urutan</label></div>
        <div class="row"><input type="checkbox" id="o3" data-k="murotal.resumeAfterInterrupt" /><label for="o3">Lanjutkan setelah disela jadwal/adzan</label></div>
        <div class="row"><input type="checkbox" id="o4" data-k="murotal.autoStart" /><label for="o4">Putar otomatis saat aplikasi dibuka</label></div>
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
  const t = (s.times || []).map((x) => x.type === 'prayer'
    ? `${x.offset ? (Math.abs(x.offset) + ' mnt ' + (x.offset < 0 ? 'sebelum' : 'setelah')) : 'tepat'} ${PNAME[x.prayer]}`
    : x.time).join(', ') || '(belum ada jam)';
  let d = 'setiap hari';
  if (s.dateMode === 'dates') d = 'tanggal ' + ((s.dates || []).join(', ') || '–');
  if (s.dateMode === 'range') d = `${s.rangeStart || '…'} s/d ${s.rangeEnd || '…'}`;
  const days = (s.days || []).length ? ' · hari ' + s.days.slice().sort().map((x) => DAYS[x]).join(', ') : '';
  return `Jam ${t} · ${d}${days}`;
}
function renderJadwal() {
  const el = $('#tab-jadwal');
  const list = D.schedules;
  el.innerHTML = `
    <h2>Jadwal Audio <span class="lv lv2">Level 2</span></h2>
    <p class="hint">Memutar file pilihan pada jam tertentu — bisa setiap hari, tanggal tertentu, rentang tanggal, dan/atau hari tertentu (mis. Senin &amp; Jumat jam 05:00), atau relatif terhadap waktu sholat (mis. tarhim 15 menit sebelum Subuh). Menyela murotal, tapi kalah oleh adzan.</p>
    <div class="row"><button class="btn primary" id="addSched">＋ Tambah jadwal</button></div>
    <div class="list">${list.map((s, i) => `
      <div class="card sched" data-i="${i}">
        <input type="checkbox" data-act="toggle" ${s.enabled ? 'checked' : ''} title="Aktif/nonaktif" />
        <div class="meta"><b>${esc(s.name || 'Tanpa nama')}</b> <span class="badge ${s.enabled ? 'on' : ''}">${s.enabled ? 'aktif' : 'nonaktif'}</span>
          <div>${esc(describeSchedule(s))}</div>
          <div>${(s.files || []).length} file · volume ${s.volume ?? 100}%</div></div>
        <button class="btn small" data-act="test">▶ Coba</button>
        <button class="btn small" data-act="edit">Ubah</button>
        <button class="btn small" data-act="dup">Duplikat</button>
        <button class="btn small danger" data-act="del">Hapus</button>
      </div>`).join('') || '<p class="hint">Belum ada jadwal.</p>'}</div>`;
  $('#addSched').onclick = () => editSchedule(null);
  el.querySelector('.list').onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = +b.closest('[data-i]').dataset.i;
    const s = list[i];
    switch (b.dataset.act) {
      case 'toggle': s.enabled = b.checked; await save('schedules'); renderJadwal(); break;
      case 'test': player.trigger(2, { title: s.name, items: s.files.map((f) => ({ ...f, volume: s.volume })) }); break;
      case 'edit': editSchedule(i); break;
      case 'dup': list.splice(i + 1, 0, { ...structuredClone(s), id: uid(), name: s.name + ' (salinan)' }); await save('schedules'); renderJadwal(); break;
      case 'del':
        if (confirm(`Hapus jadwal "${s.name}"? (File audionya tidak ikut terhapus.)`)) { list.splice(i, 1); await save('schedules'); renderJadwal(); }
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
      <h2>${index == null ? 'Jadwal baru' : 'Ubah jadwal'}</h2>
      <div class="field"><span>Nama jadwal</span><input type="text" id="sName" value="${esc(S.name)}" placeholder="mis. Tarhim Subuh, Kajian Senin-Jumat" /></div>
      <div class="field"><span>File yang diputar (berurutan)</span><div>${fileChips(S.files, 'data-rmf')}</div>
        <div><button class="btn small" id="sAdd">＋ Tambah file…</button></div></div>
      <div class="row"><label>Volume</label><input type="range" min="0" max="100" id="sVol" value="${S.volume}" /> <span id="sVolV">${S.volume}%</span></div>
      <h3>Jam putar</h3>
      <div id="sTimes">${S.times.map((t, i) => `
        <div class="row" data-ti="${i}">
          <select data-tf="type"><option value="fixed" ${t.type !== 'prayer' ? 'selected' : ''}>Jam tetap</option><option value="prayer" ${t.type === 'prayer' ? 'selected' : ''}>Relatif waktu sholat</option></select>
          ${t.type === 'prayer'
            ? `<input type="number" data-tf="offset" value="${t.offset || 0}" style="width:80px" /> menit (negatif = sebelum)
               <select data-tf="prayer">${['imsak', 'fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'].map((p) => `<option value="${p}" ${t.prayer === p ? 'selected' : ''}>${PNAME[p]}</option>`).join('')}</select>`
            : `<input type="time" data-tf="time" value="${esc(t.time || '')}" />`}
          <button class="btn small danger" data-rmt="${i}">✕</button>
        </div>`).join('')}</div>
      <button class="btn small" id="sAddT">＋ Tambah jam</button>
      <h3 style="margin-top:16px">Tanggal</h3>
      <div class="row">
        <label><input type="radio" name="dm" value="every" ${S.dateMode === 'every' ? 'checked' : ''} /> Setiap hari</label>
        <label><input type="radio" name="dm" value="dates" ${S.dateMode === 'dates' ? 'checked' : ''} /> Tanggal tertentu</label>
        <label><input type="radio" name="dm" value="range" ${S.dateMode === 'range' ? 'checked' : ''} /> Rentang tanggal</label>
      </div>
      ${S.dateMode === 'dates' ? `<div class="row"><input type="date" id="sDate" /><button class="btn small" id="sAddD">＋ Tambah tanggal</button></div>
        <div>${S.dates.map((d, i) => `<span class="chip">${d}<button data-rmd="${i}">✕</button></span>`).join('') || '<span class="hint">Belum ada tanggal.</span>'}</div>` : ''}
      ${S.dateMode === 'range' ? `<div class="row"><label>Dari</label><input type="date" id="sR1" value="${esc(S.rangeStart)}" /><label style="min-width:0">s/d</label><input type="date" id="sR2" value="${esc(S.rangeEnd)}" /> <span class="hint">kosongkan "s/d" untuk tanpa batas</span></div>` : ''}
      <h3 style="margin-top:16px">Hari (opsional)</h3>
      <p class="hint">Kosongkan semua = berlaku semua hari.</p>
      <div class="days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label><input type="checkbox" data-day="${d}" ${S.days.includes(d) ? 'checked' : ''} /> ${DAYS[d]}</label>`).join('')}</div>
      <div class="row" style="margin-top:14px"><input type="checkbox" id="sEn" ${S.enabled ? 'checked' : ''} /><label for="sEn">Aktif</label></div>
      <p class="hint" id="sSum">${esc(describeSchedule(S))}</p>
      <div class="row" style="justify-content:flex-end"><button class="btn" id="sCancel">Batal</button><button class="btn primary" id="sSave">Simpan</button></div>`;

    $('#sName').oninput = (e) => (S.name = e.target.value);
    $('#sVol').oninput = (e) => { S.volume = +e.target.value; $('#sVolV').textContent = S.volume + '%'; };
    $('#sAdd').onclick = async () => { const ps = await api.pickFiles({ multi: true }); S.files.push(...ps.map((p) => ({ path: p, title: baseName(p) }))); draw(); };
    $$('[data-rmf]', box).forEach((b) => (b.onclick = () => { S.files.splice(+b.dataset.rmf, 1); draw(); }));
    $('#sAddT').onclick = () => { S.times.push({ type: 'fixed', time: '' }); draw(); };
    $$('[data-rmt]', box).forEach((b) => (b.onclick = () => { S.times.splice(+b.dataset.rmt, 1); draw(); }));
    $$('[data-tf]', box).forEach((inp) => (inp.onchange = () => {
      const t = S.times[+inp.closest('[data-ti]').dataset.ti];
      const f = inp.dataset.tf;
      if (f === 'type') { t.type = inp.value; if (t.type === 'prayer') { t.prayer ??= 'fajr'; t.offset ??= 0; } return draw(); }
      t[f] = f === 'offset' ? +inp.value : inp.value;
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
      S.times = S.times.filter((t) => (t.type === 'prayer' ? t.prayer : t.time));
      if (!S.name.trim()) return toast('Isi nama jadwal.');
      if (!S.files.length) return toast('Tambahkan minimal satu file.');
      if (!S.times.length) return toast('Tambahkan minimal satu jam putar.');
      if (S.dateMode === 'dates' && !S.dates.length) return toast('Tambahkan minimal satu tanggal.');
      if (S.dateMode === 'range' && S.rangeEnd && S.rangeStart && S.rangeEnd < S.rangeStart) return toast('Tanggal akhir sebelum tanggal mulai.');
      if (index == null) D.schedules.push(S); else D.schedules[index] = S;
      await save('schedules');
      closeModal();
      renderJadwal();
      toast('Jadwal disimpan.');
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
    <h2>Adzan &amp; Lokasi <span class="lv lv3">Level 3</span></h2>
    <p class="hint">Prioritas tertinggi: adzan menyela murotal dan jadwal, lalu keduanya dilanjutkan setelah adzan selesai.</p>
    <div class="grid">
      <div class="card">
        <h3>Lokasi masjid</h3>
        <div class="field"><span>Pilih kota</span><select id="city"><option value="-1">— isi manual —</option>${CITIES.map((c, i) => `<option value="${i}" ${i === cityIdx ? 'selected' : ''}>${c[0]}</option>`).join('')}</select></div>
        <div class="field"><span>Nama lokasi (tampil di layar)</span><input type="text" data-k="location.city" /></div>
        <div class="row"><label>Lintang (latitude)</label><input type="number" step="0.0001" data-k="location.lat" style="width:140px" /></div>
        <div class="row"><label>Bujur (longitude)</label><input type="number" step="0.0001" data-k="location.lon" style="width:140px" /></div>
        <p class="hint">Koordinat tepat bisa diambil dari Google Maps (klik kanan pada lokasi masjid). Zona waktu mengikuti jam komputer.</p>
        <div class="field"><span>Metode perhitungan</span><select data-k="location.method">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
        <div class="row"><label>Mazhab Ashar</label><select data-k="location.madhab"><option value="shafi">Syafi'i (bayangan 1×)</option><option value="hanafi">Hanafi (bayangan 2×)</option></select></div>
        <div class="row"><label>Imsak</label><input type="number" data-k="location.imsakMinutes" style="width:70px" /> menit sebelum Subuh</div>
        <div class="row"><label>Koreksi Hijriah</label><input type="number" data-k="location.hijriOffset" style="width:70px" /> hari</div>
      </div>
      <div class="card">
        <h3>Koreksi waktu (ihtiyath, menit)</h3>
        <p class="hint">Bawaan Kemenag: +2 menit (Terbit −2). Sesuaikan dengan jadwal resmi daerah Anda.</p>
        ${['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'].map((k) => `<div class="row"><label>${PNAME[k]}</label><input type="number" data-k="location.adjustments.${k}" style="width:80px" /></div>`).join('')}
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <h3>File adzan</h3>
      <div class="row"><label>Adzan bawaan</label><span class="url" style="flex:1">${esc(fname(A.defaultFile)) || '<span class="err">belum dipilih</span>'}</span>
        <button class="btn small" data-pick="default">Pilih…</button>${A.defaultFile ? '<button class="btn small" data-test="default">▶ Coba</button>' : ''}</div>
      <p class="hint">Dipakai untuk waktu yang tidak punya file sendiri. Umumnya Subuh memakai adzan khusus (ada "ash-shalatu khairum minan naum").</p>
      <table><tr><th>Aktif</th><th>Waktu</th><th>File khusus</th><th>Volume</th><th></th></tr>
      ${PRAYER_KEYS.map((k) => {
        const c = A.prayers[k];
        return `<tr><td><input type="checkbox" data-k="adzan.prayers.${k}.enabled" /></td><td>${PNAME[k]}</td>
          <td>${c.file ? esc(fname(c.file)) : '<span class="hint">(pakai adzan bawaan)</span>'}</td>
          <td><input type="range" min="0" max="100" data-k="adzan.prayers.${k}.volume" /></td>
          <td><button class="btn small" data-pick="${k}">Pilih…</button>${c.file ? `<button class="btn small" data-clear="${k}">✕</button>` : ''}<button class="btn small" data-test="${k}">▶</button></td></tr>`;
      }).join('')}</table>
      <div class="row" style="margin-top:10px"><input type="checkbox" id="jd" data-k="adzan.jumatDhuhr" /><label for="jd">Tetap putar adzan Dzuhur pada hari Jumat</label></div>
    </div>
    <div class="card" style="margin-top:16px">
      <h3>Jadwal 7 hari ke depan</h3>
      <table><tr><th>Tanggal</th>${STRIP_KEYS.map((k) => `<th class="num">${PNAME[k]}</th>`).join('')}</tr>
      ${week.map((d, i) => `<tr class="${i === 0 ? 'today' : ''}"><td>${DAYS[new Date(d.date + 'T12:00').getDay()]}, ${d.date}</td>${STRIP_KEYS.map((k) => `<td class="num">${d[k]}</td>`).join('')}</tr>`).join('')}</table>
    </div>`;
  bindInputs(el, async (k) => {
    if (k.startsWith('location')) { await refreshTimes(); renderAdzan(); }
  });
  $('#city').onchange = async (e) => {
    const c = CITIES[+e.target.value];
    if (!c) return;
    Object.assign(D.location, { city: c[0], lat: c[1], lon: c[2] });
    await save('location');
    await refreshTimes();
    renderAdzan();
  };
  $$('[data-pick]', el).forEach((b) => (b.onclick = async () => {
    const [p] = await api.pickFiles({ title: 'Pilih file adzan' });
    if (!p) return;
    if (b.dataset.pick === 'default') A.defaultFile = p; else A.prayers[b.dataset.pick].file = p;
    await save('adzan'); renderAdzan();
  }));
  $$('[data-clear]', el).forEach((b) => (b.onclick = async () => { A.prayers[b.dataset.clear].file = ''; await save('adzan'); renderAdzan(); }));
  $$('[data-test]', el).forEach((b) => (b.onclick = () => {
    const k = b.dataset.test;
    const file = k === 'default' ? A.defaultFile : (A.prayers[k].file || A.defaultFile);
    if (!file) return toast('Pilih file adzan dulu.');
    player.trigger(3, { title: `Coba adzan ${PNAME[k] || ''}`.trim(), items: [{ path: file, title: baseName(file), volume: k === 'default' ? 100 : A.prayers[k].volume }] });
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
    <h2>Jadwal Khotbah Jumat</h2>
    <p class="hint">Isi per bulan, bisa untuk bulan-bulan ke depan. Pada hari Jumat, layar publik otomatis berganti ke tampilan khusus Jumat. Tersimpan otomatis.</p>
    <div class="row">
      <button class="btn" id="kPrev">◀</button>
      <b style="min-width:160px;text-align:center;font-size:16px">${BULAN[khotbahMonth.getMonth()]} ${khotbahMonth.getFullYear()}</b>
      <button class="btn" id="kNext">▶</button>
      <button class="btn small" id="kNow">Bulan ini</button>
      <span class="hint" style="margin:0 0 0 10px">Bulan yang sudah terisi: ${[...filledMonths].sort().map((m) => { const [y, mo] = m.split('-'); return `${BULAN[+mo - 1].slice(0, 3)} ${y}`; }).join(', ') || '–'}</span>
    </div>
    <div class="card">
      <div class="khotbah-row head"><span>Tanggal</span><span>Khatib</span><span>Imam</span><span>Muadzin</span><span>Tema khotbah</span></div>
      ${list.map((d) => {
        const k = D.khotbah[d] || {};
        const [y, m, dd] = d.split('-');
        return `<div class="khotbah-row" data-d="${d}">
          <div class="tgl"><b>${+dd} ${BULAN[+m - 1]}</b><small>${d < today ? 'sudah lewat' : d === today ? 'HARI INI' : ''}</small></div>
          <input type="text" data-f="khatib" value="${esc(k.khatib)}" placeholder="Nama khatib" />
          <input type="text" data-f="imam" value="${esc(k.imam)}" placeholder="Nama imam" />
          <input type="text" data-f="muadzin" value="${esc(k.muadzin)}" placeholder="Nama muadzin" />
          <input type="text" data-f="tema" value="${esc(k.tema)}" placeholder="Tema / judul khotbah" />
        </div>`;
      }).join('')}
    </div>
    <div class="row" style="margin-top:12px"><button class="btn" id="kCopy">Salin susunan imam &amp; muadzin dari bulan sebelumnya</button></div>`;
  $('#kPrev').onclick = () => { khotbahMonth = new Date(khotbahMonth.getFullYear(), khotbahMonth.getMonth() - 1, 1); renderKhotbah(); };
  $('#kNext').onclick = () => { khotbahMonth = new Date(khotbahMonth.getFullYear(), khotbahMonth.getMonth() + 1, 1); renderKhotbah(); };
  $('#kNow').onclick = () => { khotbahMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1); renderKhotbah(); };
  $$('[data-f]', el).forEach((inp) => (inp.onchange = async () => {
    const d = inp.closest('[data-d]').dataset.d;
    const k = { ...(D.khotbah[d] || {}), [inp.dataset.f]: inp.value.trim() };
    if (Object.values(k).some((v) => v)) D.khotbah[d] = k; else delete D.khotbah[d];
    await save('khotbah');
    toast('Tersimpan.');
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
async function renderPublik() {
  STATUS = await api.status();
  const el = $('#tab-publik');
  const T = STATUS.tunnel;
  el.innerHTML = `
    <h2>Layar Publik</h2>
    <p class="hint">Halaman jadwal sholat yang bisa dibuka di TV, HP, atau komputer lain. Hanya-baca — pengaturan tidak bisa diubah dari halaman itu.</p>
    <div class="grid">
      <div class="card">
        <h3>Identitas masjid</h3>
        <div class="field"><span>Nama masjid</span><input type="text" data-k="mosque.name" /></div>
        <div class="field"><span>Alamat</span><input type="text" data-k="mosque.address" /></div>
        <div class="field"><span>Teks berjalan (pengumuman)</span><textarea rows="3" data-k="mosque.runningText"></textarea></div>
        <div class="field"><span>Tema warna</span><select data-k="mosque.theme"><option value="hijau">Hijau zamrud</option><option value="biru">Biru malam</option><option value="coklat">Coklat kayu</option><option value="terang">Terang</option></select></div>
      </div>
      <div class="card">
        <h3>Alamat di jaringan lokal</h3>
        ${publicUrls()}
        <div class="row"><button class="btn" data-open="http://localhost:${STATUS.port}/?mode=jumat">Pratinjau tampilan Jumat</button></div>
      </div>
      <div class="card">
        <h3>URL publik internet (opsional)</h3>
        <p class="hint">Memakai Cloudflare Quick Tunnel (gratis, tanpa akun). Perlu program <b>cloudflared</b>. Alamat berubah setiap kali tunnel dinyalakan ulang.</p>
        <div class="row"><input type="checkbox" id="tun" data-k="settings.tunnelEnabled" /><label for="tun">Aktifkan URL publik</label></div>
        <div class="row"><span class="url" style="flex:1">${esc(D.settings.cloudflaredPath || 'cloudflared (dari PATH)')}</span><button class="btn small" id="pickCf">Pilih program…</button></div>
        <div class="row">Status: <b class="${T.status === 'aktif' ? 'ok' : T.status === 'gagal' ? 'err' : ''}">${esc(T.status)}</b></div>
        ${T.url ? `<div class="row"><span class="url">${esc(T.url)}</span><button class="btn small" data-open="${esc(T.url)}">Buka</button></div>` : ''}
        ${T.error ? `<p class="err">${esc(T.error)}</p>` : ''}
        <p class="hint"><a href="#" data-open="https://github.com/cloudflare/cloudflared/releases/latest" style="color:var(--gold)">Unduh cloudflared</a></p>
      </div>
    </div>
    <div class="grid" style="margin-top:16px">
      <div class="card">
        <h3>Slide bergantian</h3>
        <p class="hint">Bagian tengah layar bergantian: jadwal → laporan kas → poster. Jam, waktu sholat, dan teks berjalan tetap tampil.</p>
        <div class="row"><input type="checkbox" id="sl0" data-k="slides.enabled" /><label for="sl0">Aktifkan slide</label></div>
        <div class="row"><label>Tampilan jadwal</label><input type="number" min="5" data-k="slides.mainSeconds" style="width:80px" /> detik</div>
        <div class="row"><label>Laporan kas</label><input type="number" min="5" data-k="slides.kasSeconds" style="width:80px" /> detik</div>
        <div class="row"><label>Tiap poster</label><input type="number" min="3" data-k="slides.posterSeconds" style="width:80px" /> detik</div>
        <div class="row"><label>Berhenti menjelang adzan</label><input type="number" min="0" data-k="slides.pauseBeforeMin" style="width:80px" /> menit sebelumnya</div>
      </div>
      <div class="card" style="grid-column: span 2">
        <h3>Poster</h3>
        <p class="hint">Gambar .jpg / .png / .webp, idealnya mendatar 16:9. Gambar disalin ke folder data aplikasi (file asli tidak diubah). Isi tanggal agar poster tampil hanya pada rentang itu.</p>
        <div class="row"><button class="btn primary" id="addPoster">＋ Tambah poster…</button></div>
        <div class="list" id="posterList">${(D.slides.posters || []).map((p, i) => {
          const today = ymd(new Date());
          const live = p.enabled !== false && (!p.from || p.from <= today) && (!p.to || p.to >= today);
          return `<div class="item poster" data-i="${i}">
            <img src="${esc(toFileUrl(POSTER_DIR + '/' + p.file))}" alt="" />
            <div class="t"><input type="text" data-pf="title" value="${esc(p.title)}" placeholder="Judul (tidak ditampilkan)" />
              <small>Tampil <input type="date" data-pf="from" value="${esc(p.from)}" /> s/d <input type="date" data-pf="to" value="${esc(p.to)}" />
              <span class="badge ${live ? 'on' : ''}">${live ? 'tampil hari ini' : 'tidak tampil hari ini'}</span></small></div>
            <input type="checkbox" data-pf="enabled" ${p.enabled !== false ? 'checked' : ''} title="Aktif" />
            <button class="btn small" data-pa="up" title="Naik">▲</button>
            <button class="btn small" data-pa="down" title="Turun">▼</button>
            <button class="btn small danger" data-pa="del" title="Hapus poster">✕</button>
          </div>`;
        }).join('') || '<p class="hint">Belum ada poster.</p>'}</div>
        <div class="row" style="margin-top:10px"><button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=poster">Pratinjau poster di layar</button><button class="btn small" data-open="http://localhost:${STATUS.port}/?mode=kas">Pratinjau laporan kas</button></div>
      </div>
    </div>`;
  bindInputs(el, (k) => { if (k === 'settings.tunnelEnabled') setTimeout(renderPublik, 300); });
  $('#addPoster').onclick = async () => {
    const added = await api.addPosters();
    if (!added.length) return;
    D.slides.posters.push(...added);
    await save('slides');
    toast(`${added.length} poster ditambahkan.`);
    renderPublik();
  };
  const PL = D.slides.posters;
  $$('#posterList [data-pf]').forEach((inp) => (inp.onchange = async () => {
    const p = PL[+inp.closest('[data-i]').dataset.i];
    p[inp.dataset.pf] = inp.type === 'checkbox' ? inp.checked : inp.value;
    if (p.from && p.to && p.to < p.from) toast('Tanggal "s/d" lebih awal dari "tampil".');
    await save('slides');
    if (inp.dataset.pf !== 'title') renderPublik();
  }));
  $$('#posterList [data-pa]').forEach((b) => (b.onclick = async () => {
    const i = +b.closest('[data-i]').dataset.i;
    const a = b.dataset.pa;
    if (a === 'up' && i > 0) [PL[i - 1], PL[i]] = [PL[i], PL[i - 1]];
    if (a === 'down' && i < PL.length - 1) [PL[i + 1], PL[i]] = [PL[i], PL[i + 1]];
    if (a === 'del') {
      if (!confirm(`Hapus poster "${PL[i].title}" dari layar? (File asli Anda tidak terhapus.)`)) return;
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
const rupiah = (n) => 'Rp ' + new Intl.NumberFormat('id-ID').format(Math.round(+n || 0));
const parseAmount = (s) => +String(s).replace(/[^\d]/g, '') || 0;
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
  el.innerHTML = `
    <h2>Kas Masjid</h2>
    <p class="hint">Catat pemasukan &amp; pengeluaran. Laporan ringkas tampil bergantian di layar publik.</p>
    <div class="grid">
      <div class="card">
        <h3>Pengaturan</h3>
        <div class="row"><input type="checkbox" id="k0" data-k="kas.enabled" /><label for="k0">Aktifkan laporan kas</label></div>
        <div class="row"><input type="checkbox" id="k1" data-k="kas.showOnScreen" /><label for="k1">Tampilkan di layar publik</label></div>
        <div class="row"><label>Periode laporan</label><select data-k="kas.period"><option value="pekan">Pekanan (Jumat – Kamis)</option><option value="bulan">Bulanan</option></select></div>
        <div class="row"><label>Saldo awal</label><input type="text" id="kOpen" value="${new Intl.NumberFormat('id-ID').format(+K.openingBalance || 0)}" style="width:160px" /></div>
        <div class="row"><label>per tanggal</label><input type="date" data-k="kas.openingDate" /></div>
        <p class="hint">Transaksi sebelum tanggal ini diabaikan.</p>
      </div>
      <div class="card">
        <h3>Laporan saat ini — ${esc(sum.label)}</h3>
        <table>
          <tr><td>Saldo awal periode</td><td class="num" style="text-align:right">${rupiah(sum.saldoAwal)}</td></tr>
          <tr><td>Pemasukan</td><td class="num ok" style="text-align:right">+ ${rupiah(sum.masuk)}</td></tr>
          <tr><td>Pengeluaran</td><td class="num err" style="text-align:right">− ${rupiah(sum.keluar)}</td></tr>
          <tr><td><b>Saldo akhir</b></td><td class="num" style="text-align:right"><b>${rupiah(sum.saldoAkhir)}</b></td></tr>
        </table>
        ${K.enabled ? '' : '<p class="err">Laporan kas belum diaktifkan, jadi belum tampil di layar.</p>'}
      </div>
      <div class="card">
        <h3>Tambah transaksi</h3>
        <div class="row"><label>Tanggal</label><input type="date" id="tDate" value="${ymd(new Date())}" /></div>
        <div class="row"><label>Jenis</label><select id="tType"><option value="in">Pemasukan</option><option value="out">Pengeluaran</option></select></div>
        <div class="field"><span>Keterangan</span><input type="text" id="tDesc" placeholder="mis. Infaq Jumat, Listrik PLN, Kotak amal" /></div>
        <div class="row"><label>Jumlah (Rp)</label><input type="text" id="tAmt" inputmode="numeric" placeholder="1.500.000" style="width:160px" /></div>
        <button class="btn primary" id="tAdd">＋ Tambah</button>
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <div class="row">
        <button class="btn" id="kmPrev">◀</button>
        <b style="min-width:160px;text-align:center;font-size:16px">${BULAN[kasMonth.getMonth()]} ${kasMonth.getFullYear()}</b>
        <button class="btn" id="kmNext">▶</button>
        <span class="hint" style="margin:0 0 0 10px">Bulan ini: masuk ${rupiah(mIn)} · keluar ${rupiah(mOut)}</span>
        <span style="flex:1"></span>
        <button class="btn small" id="kCsv">Ekspor semua (CSV)…</button>
      </div>
      <table><tr><th>Tanggal</th><th>Keterangan</th><th class="num" style="text-align:right">Masuk</th><th class="num" style="text-align:right">Keluar</th><th></th></tr>
      ${items.map((x) => `<tr><td class="num">${esc(x.date)}</td><td>${esc(x.desc)}</td>
        <td class="num ok" style="text-align:right">${x.type !== 'out' ? rupiah(x.amount) : ''}</td>
        <td class="num err" style="text-align:right">${x.type === 'out' ? rupiah(x.amount) : ''}</td>
        <td><button class="btn small danger" data-kdel="${x.i}" title="Hapus transaksi">✕</button></td></tr>`).join('') || '<tr><td colspan="5" class="hint">Belum ada transaksi di bulan ini.</td></tr>'}</table>
    </div>`;
  bindInputs(el, () => setTimeout(renderKas, 50));
  $('#kOpen').onchange = async (e) => { K.openingBalance = parseAmount(e.target.value); await save('kas'); renderKas(); };
  $('#tAmt').oninput = (e) => { const v = parseAmount(e.target.value); e.target.value = v ? new Intl.NumberFormat('id-ID').format(v) : ''; };
  $('#tAdd').onclick = async () => {
    const date = $('#tDate').value, desc = $('#tDesc').value.trim(), amount = parseAmount($('#tAmt').value);
    if (!date) return toast('Isi tanggal.');
    if (!desc) return toast('Isi keterangan.');
    if (!amount) return toast('Isi jumlah.');
    K.items.push({ id: uid(), date, desc, type: $('#tType').value, amount });
    await save('kas');
    kasMonth = new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, 1);
    toast('Transaksi ditambahkan.');
    renderKas();
  };
  $('#kmPrev').onclick = () => { kasMonth = new Date(kasMonth.getFullYear(), kasMonth.getMonth() - 1, 1); renderKas(); };
  $('#kmNext').onclick = () => { kasMonth = new Date(kasMonth.getFullYear(), kasMonth.getMonth() + 1, 1); renderKas(); };
  $$('[data-kdel]', el).forEach((b) => (b.onclick = async () => {
    const it = K.items[+b.dataset.kdel];
    if (!confirm(`Hapus transaksi "${it.desc}" (${rupiah(it.amount)}) tanggal ${it.date}?`)) return;
    K.items.splice(+b.dataset.kdel, 1);
    await save('kas');
    renderKas();
  }));
  $('#kCsv').onclick = async () => {
    const rows = [['Tanggal', 'Keterangan', 'Jenis', 'Jumlah']].concat(
      K.items.slice().sort((a, b) => (a.date < b.date ? -1 : 1)).map((x) => [x.date, x.desc, x.type === 'out' ? 'Pengeluaran' : 'Pemasukan', x.amount]));
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const f = await api.saveText(`kas-masjid-${ymd(new Date())}.csv`, csv);
    if (f) toast('Tersimpan: ' + f);
  };
}

// ---------------- PANEL ADMIN HP ----------------
function adminUrl(a) {
  const urls = (a.lan || []).filter((u) => !/localhost|127\.0\.0\.1/.test(u));
  return urls.find((u) => /\/\/192\.168\./.test(u)) || urls.find((u) => /\/\/(10|172)\./.test(u)) || urls[0] || '';
}
function adminCard(a) {
  const main = adminUrl(a);
  return `
    <h3>Panel admin lewat HP</h3>
    <p class="hint">Pengurus bisa mengatur murotal, jadwal, khotbah, kas, dan poster dari HP — hanya dari Wi-Fi/jaringan masjid (bukan lewat internet).</p>
    <div class="row"><label>PIN</label><b class="${a.hasPin ? 'ok' : 'err'}">${a.hasPin ? 'sudah diatur' : 'belum diatur'}</b>
      <button class="btn small" id="setPin">${a.hasPin ? 'Ganti PIN…' : 'Buat PIN…'}</button></div>
    <div class="row"><input type="checkbox" id="ad0" data-k="settings.adminEnabled" ${a.hasPin ? '' : 'disabled'} /><label for="ad0">Aktifkan panel admin</label></div>
    <div class="row"><label>Port</label><input type="number" min="1024" max="65535" data-k="settings.adminPort" style="width:100px" /></div>
    ${a.error ? `<p class="err">${esc(a.error)}</p>` : ''}
    ${a.running && main ? `
      <div class="row" style="align-items:flex-start;gap:14px;margin-top:8px">
        <img id="adminQr" alt="QR" style="width:150px;height:150px;border-radius:8px;background:#fff" />
        <div><p class="hint" style="margin-top:0">Pindai dengan kamera HP (HP harus tersambung ke Wi-Fi yang sama):</p>
          <div class="url">${esc(main)}</div>
          ${(a.lan || []).filter((u) => u !== main && !/localhost/.test(u)).map((u) => `<div class="hint" style="margin:4px 0 0">${esc(u)}</div>`).join('')}
          <p class="hint">${a.sessions} HP sedang masuk. <button class="btn small" id="adminLogoutAll">Keluarkan semua HP</button></p>
        </div>
      </div>` : a.hasPin && !a.running && !a.error ? '<p class="hint">Panel belum aktif.</p>' : ''}`;
}
function bindAdminCard() {
  const a = STATUS.admin;
  if (a.running && adminUrl(a)) api.adminQr(adminUrl(a)).then((src) => { const i = $('#adminQr'); if (i) i.src = src; });
  if ($('#adminLogoutAll')) $('#adminLogoutAll').onclick = async () => { await api.adminLogoutAll(); toast('Semua HP dikeluarkan — perlu masuk ulang dengan PIN.'); renderSetelan(); };
  $('#setPin').onclick = () => openModal(`
    <h3>${a.hasPin ? 'Ganti' : 'Buat'} PIN panel admin</h3>
    <p class="hint">6–12 angka. Berikan hanya kepada pengurus. Mengganti PIN akan mengeluarkan semua HP yang sudah masuk.</p>
    <div class="row"><label>PIN baru</label><input type="password" inputmode="numeric" id="pin1" maxlength="12" /></div>
    <div class="row"><label>Ulangi PIN</label><input type="password" inputmode="numeric" id="pin2" maxlength="12" /></div>
    <p class="err" id="pinErr"></p>
    <div class="row" style="justify-content:flex-end"><button class="btn" id="pinCancel">Batal</button><button class="btn primary" id="pinOk">Simpan PIN</button></div>`, () => {
    $('#pin1').focus();
    $('#pinCancel').onclick = closeModal;
    $('#pinOk').onclick = async () => {
      const p1 = $('#pin1').value, p2 = $('#pin2').value;
      if (!/^\d{6,12}$/.test(p1)) return ($('#pinErr').textContent = 'PIN harus 6–12 angka.');
      if (/^(\d)\1+$/.test(p1) || '01234567890123'.includes(p1) || '98765432109876'.includes(p1)) return ($('#pinErr').textContent = 'PIN terlalu mudah ditebak (angka sama/berurutan).');
      if (p1 !== p2) return ($('#pinErr').textContent = 'Kedua PIN tidak sama.');
      const r = await api.adminSetPin(p1);
      if (!r.ok) return ($('#pinErr').textContent = r.error);
      D.settings = r.settings;
      if (!D.settings.adminEnabled) { D.settings.adminEnabled = true; await save('settings'); }
      closeModal();
      toast('PIN disimpan. Panel admin aktif.');
      setTimeout(renderSetelan, 400);
    };
  });
}

// ---------------- PENGATURAN ----------------
const UPD_TEXT = {
  idle: 'Belum diperiksa', memeriksa: 'Memeriksa…', terbaru: 'Sudah versi terbaru', mengunduh: 'Mengunduh update',
  siap: 'Update siap dipasang', gagal: 'Gagal', 'tidak-didukung': 'Tidak tersedia', 'belum-diatur': 'Sumber update belum diatur',
};
function updateCard(u) {
  const when = u.lastCheck ? new Date(u.lastCheck).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '–';
  return `
    <h3>Pembaruan aplikasi</h3>
    <div class="row"><label>Versi terpasang</label><b>${esc(u.current)}</b></div>
    <div class="row"><label>Status</label><b class="${u.state === 'siap' || u.state === 'terbaru' ? 'ok' : u.state === 'gagal' ? 'err' : ''}">${esc(UPD_TEXT[u.state] || u.state)}${u.available && u.state !== 'terbaru' ? ' — versi ' + esc(u.available) : ''}${u.state === 'mengunduh' ? ` (${u.progress}%)` : ''}</b></div>
    ${u.reason ? `<p class="hint">${esc(u.reason)}</p>` : ''}
    ${u.error ? `<p class="err">${esc(u.error)}</p>` : ''}
    <div class="row"><label>Terakhir diperiksa</label><span>${esc(when)}</span></div>
    <div class="row">
      <button class="btn" id="updCheck" ${u.supported ? '' : 'disabled'}>Periksa sekarang</button>
      ${u.state === 'siap' ? '<button class="btn gold" id="updInstall">Pasang &amp; mulai ulang sekarang</button>' : ''}
    </div>
    <div class="row"><input type="checkbox" id="s9" data-k="settings.autoUpdate" /><label for="s9">Periksa tiap 6 jam &amp; pasang otomatis saat senggang (tidak ada audio dan tidak ada adzan/jadwal 20 menit ke depan)</label></div>
    <div class="field"><span>Alamat server update (opsional — kosongkan untuk memakai sumber bawaan)</span><input type="text" data-k="settings.updateUrl" placeholder="mis. https://contoh.com/suara-masjid/" /></div>`;
}
async function renderSetelan() {
  STATUS = await api.status();
  const U = await api.updateStatus();
  const el = $('#tab-setelan');
  el.innerHTML = `
    <h2>Pengaturan</h2>
    <div class="grid">
      <div class="card">
        <h3>Umum</h3>
        <div class="row"><input type="checkbox" id="s1" data-k="settings.autoLaunch" /><label for="s1">Jalankan otomatis saat komputer menyala</label></div>
        <div class="row"><input type="checkbox" id="s2" data-k="settings.closeToTray" /><label for="s2">Tombol tutup (✕) hanya menyembunyikan ke tray — tetap berjalan</label></div>
        <div class="row"><label>Fade masuk/keluar</label><input type="number" min="0" max="5000" step="100" data-k="settings.fadeMs" style="width:90px" /> ms</div>
        <div class="row"><label>Port layar publik</label><input type="number" min="1024" max="65535" data-k="settings.publicPort" style="width:100px" /></div>
        ${STATUS.serverError ? `<p class="err">${esc(STATUS.serverError)}</p>` : ''}
        <p class="hint">Agar perangkat lain bisa membuka layar publik, izinkan aplikasi di firewall saat Windows menanyakannya.</p>
      </div>
      <div class="card" id="speakerCard">${speakerCard()}</div>
      <div class="card" id="adminCard">${adminCard(STATUS.admin)}</div>
      <div class="card" id="updCard">${updateCard(U)}</div>
      <div class="card">
        <h3>Data</h3>
        <p class="hint">Semua pengaturan tersimpan di:</p>
        <div class="url" style="word-break:break-all">${esc(STATUS.dataFile)}</div>
        <p class="hint" style="margin-top:12px">File audio tidak disalin — aplikasi memutar langsung dari lokasi aslinya, jadi jangan pindahkan/ganti nama foldernya.</p>
        <div class="row" style="margin-top:12px">
          <button class="btn" id="expData">Ekspor (cadangan)…</button>
          <button class="btn" id="impData">Impor pengaturan…</button>
        </div>
        <p class="hint">Ekspor untuk cadangan atau pindah ke PC lain. Impor mengganti semua pengaturan (salinan lama disimpan otomatis di folder data).</p>
        <p class="hint">Versi ${esc(STATUS.version)}</p>
      </div>
    </div>`;
  bindInputs(el, (k) => { if (['settings.publicPort', 'settings.adminEnabled', 'settings.adminPort'].includes(k)) setTimeout(renderSetelan, 500); });
  bindAdminCard();
  bindSpeakerCard();
  bindUpdateButtons();
  $('#expData').onclick = async () => { const f = await api.exportData(); if (f) toast('Tersimpan: ' + f); };
  $('#impData').onclick = async () => {
    if (!confirm('Impor akan mengganti semua pengaturan saat ini (salinan lama disimpan). Lanjutkan?')) return;
    const r = await api.importData();
    if (r.error) return toast(r.error);
    if (!r.ok) return;
    player.stopAll();
    D = await api.getData();
    await refreshTimes();
    toast('Pengaturan diimpor.');
    render();
  };
}

function bindUpdateButtons() {
  if ($('#updCheck')) $('#updCheck').onclick = () => api.updateCheck();
  if ($('#updInstall')) $('#updInstall').onclick = () => {
    if (confirm('Aplikasi akan ditutup, update dipasang, lalu dibuka lagi (±30 detik). Lanjutkan?')) api.updateInstall();
  };
}
api.on('update:changed', (u) => {
  $('#ver').textContent = 'v' + u.current + (u.state === 'siap' ? ' · update siap' : '');
  const card = $('#updCard');
  if (card && currentTab === 'setelan') {
    card.innerHTML = updateCard(u);
    bindInputs(card);
    bindUpdateButtons();
  }
});

// ---------------- mulai ----------------
(async function init() {
  D = await api.getData();
  METHODS = await api.methods();
  STATUS = await api.status();
  POSTER_DIR = await api.posterDir();
  $('#ver').textContent = 'v' + STATUS.version;
  await refreshTimes();
  render();
  renderNowbar(player.state());
  log('Aplikasi dimulai');
  await applyAudioDevice();
  const h = await api.healthGet();
  if (h.report.at) setHealth(h.report);
  setPhase(await api.getPhase());
  if (D.murotal.autoStart && D.murotal.playlist.length) playMurotal();
})();
