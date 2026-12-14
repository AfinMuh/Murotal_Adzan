// Panel admin Mihrab untuk HP. Semua perubahan dikirim ke aplikasi di PC.
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const T = (k, v) => I18N.t(k, v);
  const PN = (k) => I18N.prayer(k);
  // Mata uang & format jam mengikuti pengaturan di PC (dikirim lewat /api/state dan /api/kas)
  let CUR = 'IDR';
  let TF = '24';
  const fmtNum = (n) => I18N.num(n, CUR);
  const rupiah = (n) => I18N.money(n, CUR);
  const parseAmount = (s) => I18N.parseMoney(s, CUR);
  const TM = (hhmm) => I18N.time(hhmm, TF);
  const setCurrency = (c) => {
    CUR = c || 'IDR';
    const lbl = $('#tAmtLbl');
    if (lbl) lbl.textContent = T('Jumlah ({cur})', { cur: I18N.cur(CUR).sym });
    const inp = $('#tAmt');
    if (inp) inp.placeholder = fmtNum(1500000);
  };
  const tgl = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${I18N.monthShort(m - 1)} ${y}`; };
  const LEVEL = { get 1() { return T('Murotal'); }, get 2() { return T('Jadwal'); }, get 3() { return T('Adzan'); } };
  const PHASE_TEXT = { iqamah: 'Menuju iqamah', khotbah: 'Khotbah', sholat: 'Sholat berjamaah' };

  // ---------- bahasa ----------
  // Bawaan: bahasa aplikasi PC. Tiap HP boleh memilih sendiri (disimpan di HP ini).
  const LS = 'suaraMasjid.lang';
  let pcLang = 'en';
  function applyLang() {
    let mine = '';
    try { mine = localStorage.getItem(LS) || ''; } catch {}
    I18N.lang = I18N.norm(mine || pcLang);
    document.documentElement.lang = I18N.lang;
    document.documentElement.dir = I18N.dir();
    $$('[data-i18n]').forEach((el) => (el.textContent = T(el.dataset.i18n)));
    $$('[data-i18n-title]').forEach((el) => (el.title = T(el.dataset.i18nTitle)));
    $$('[data-i18n-ph]').forEach((el) => (el.placeholder = T(el.dataset.i18nPh)));
    $$('select.lang').forEach((sel) => {
      sel.innerHTML = `<option value="">${esc(T('Ikuti PC'))}</option>` +
        Object.keys(I18N.LANGS).map((k) => `<option value="${k}">${esc(I18N.LANGS[k])}</option>`).join('');
      sel.value = mine;
    });
    setCurrency(CUR);
  }
  $$('select.lang').forEach((sel) => (sel.onchange = () => {
    try { if (sel.value) localStorage.setItem(LS, sel.value); else localStorage.removeItem(LS); } catch {}
    applyLang();
    if (!$('#app').hidden) { tickClock(); go(view); }
  }));

  let toastT;
  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast' + (bad ? ' bad' : '');
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.hidden = true), 3000);
  }

  async function call(method, url, body, headers = {}) {
    const opt = { method, credentials: 'same-origin', headers: { 'X-Suara-Masjid': '1', ...headers } };
    if (body instanceof Blob) opt.body = body;
    else if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
    let r;
    try { r = await fetch(url, opt); } catch { throw new Error(T('Tidak terhubung ke PC masjid. Pastikan HP di Wi-Fi yang sama.')); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && url !== '/api/login') { showLogin(); throw new Error(T('Sesi berakhir, silakan masuk lagi.')); }
    if (!r.ok) throw new Error(j.error ? T(j.error, j.vars) : T('Gagal ({status})', { status: r.status }));
    return j;
  }
  const act = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

  // ---------- login ----------
  function showLogin() {
    $('#app').hidden = true;
    $('#login').hidden = false;
    $('#pin').value = '';
    setTimeout(() => $('#pin').focus(), 50);
  }
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    $('#loginErr').textContent = '';
    const btn = $('#loginForm button');
    btn.disabled = true;
    try {
      await call('POST', '/api/login', { pin: $('#pin').value });
      start();
    } catch (err) {
      $('#loginErr').textContent = err.message;
      $('#pin').select();
    } finally { btn.disabled = false; }
  };
  $('#logout').onclick = act(async () => { await call('POST', '/api/logout', {}); showLogin(); });

  // ---------- navigasi ----------
  let view = 'home';
  $$('.tabs button').forEach((b) => (b.onclick = () => go(b.dataset.v)));
  function go(v) {
    view = v;
    $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    $$('.view').forEach((s) => (s.hidden = s.id !== 'v-' + v));
    window.scrollTo(0, 0);
    ({ home: loadHome, info: loadInfo, kas: loadKas, poster: loadPosters })[v]();
  }

  // ---------- beranda ----------
  let S = null;
  let pollT;
  async function loadHome() {
    S = await call('GET', '/api/state').catch((e) => { toast(e.message, true); return null; });
    if (!S) return;
    $('#mosque').textContent = S.mosque;
    if (S.lang && S.lang !== pcLang) { pcLang = S.lang; applyLang(); tickClock(); }
    if (S.timeFormat !== TF || S.currency !== CUR) { TF = S.timeFormat || '24'; setCurrency(S.currency); tickClock(); }
    const p = S.player || { channels: {} };
    $('#nowTitle').textContent = p.title || T('Tidak ada yang diputar');
    $('#lanes').innerHTML = [1, 2, 3].map((l) => {
      const c = p.channels[l] || {};
      if (!c.active) return `<span class="lane">${LEVEL[l]}: –</span>`;
      const st = T(c.held ? 'dijeda' : l === p.top ? 'diputar' : p.quiet && l < 3 ? 'ditahan' : 'menunggu');
      return `<span class="lane on">${LEVEL[l]}: ${st}<button data-stop="${l}" title="${esc(T('Hentikan'))}">✕</button></span>`;
    }).join('');
    $$('[data-stop]').forEach((b) => (b.onclick = act(async () => { await call('POST', '/api/control', { cmd: 'stop', level: +b.dataset.stop }); refreshSoon(); })));
    const m = (p.channels[1] || {});
    $('#mToggle').textContent = m.active && !m.held ? '⏸ ' + T('Jeda') : '▶ ' + T('Murotal');
    $('#mNext').disabled = !m.active;

    const hp = (S.health && S.health.items) || [];
    $('#healthCard').hidden = !hp.length;
    $('#healthCard').className = 'card health ' + ((S.health || {}).level || '');
    $('#healthList').innerHTML = hp.map((i) => `<li><div class="grow"><b>${i.level === 'err' ? '✕' : '!'} ${esc(i.title)}</b><small>${esc(i.detail)}</small></div></li>`).join('');

    const ph = S.phase;
    $('#phaseCard').hidden = !ph;
    if (ph) {
      $('#phaseTitle').textContent = `${T(PHASE_TEXT[ph.phase] || ph.phase)} ${PN(ph.jumat ? 'jumat' : ph.key)}`;
      $('#phaseNote').textContent = T('Murotal & jadwal ditahan sampai {time}.', { time: ph.end });
    }

    const keys = ['imsak', 'fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
    const nowHm = `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`;
    const next = keys.find((k) => k !== 'imsak' && k !== 'sunrise' && S.times[k] > nowHm);
    const isFri = new Date().getDay() === 5;
    $('#times').innerHTML = keys.map((k) => `<div class="${k === next ? 'next' : ''}"><small>${PN(k === 'dhuhr' && isFri ? 'jumat' : k)}</small><b>${TM(S.times[k])}</b></div>`).join('');

    const today = S.today;
    $('#upcoming').innerHTML = S.upcoming.map((u) => {
      const [d, t] = u.at.split(' ');
      const when = d === today ? t : d === ymd(new Date(Date.now() + 86400000)) ? `${T('Besok')} ${t}` : `${I18N.day(new Date(d + 'T12:00').getDay())} ${t}`;
      return `<li><div class="grow">${esc(u.title)}<small>${LEVEL[u.level]}</small></div><b>${when}</b></li>`;
    }).join('') || `<li class="muted">${esc(T('Tidak ada dalam 24 jam ke depan.'))}</li>`;

    $('#schedules').innerHTML = S.schedules.map((s) => `<li><div class="grow">${esc(s.name || T('Jadwal'))}</div>
      <button class="btn small" data-play="${esc(s.id)}">▶ ${esc(T('Putar'))}</button>
      <label class="sw" title="${esc(T('Aktif'))}"><input type="checkbox" data-sch="${esc(s.id)}" ${s.enabled ? 'checked' : ''} /><span></span></label></li>`).join('') || `<li class="muted">${esc(T('Belum ada jadwal. Buat di aplikasi PC.'))}</li>`;
    $$('[data-sch]').forEach((i) => (i.onchange = act(async () => {
      await call('POST', '/api/schedules/' + i.dataset.sch, { enabled: i.checked });
      toast(T(i.checked ? 'Jadwal diaktifkan' : 'Jadwal dinonaktifkan'));
      loadHome();
    })));
    $$('[data-play]').forEach((b) => (b.onclick = act(async () => {
      if (!confirm(T('Putar jadwal ini sekarang di masjid?'))) return;
      await call('POST', '/api/control', { cmd: 'schedule-play', id: b.dataset.play });
      toast(T('Diputar di PC masjid'));
      refreshSoon();
    })));
  }
  const refreshSoon = () => setTimeout(() => view === 'home' && loadHome(), 900);
  $('#mToggle').onclick = act(async () => {
    if (S && !S.murotal.count) return toast(T('Playlist murotal masih kosong di PC.'), true);
    await call('POST', '/api/control', { cmd: 'murotal-toggle' });
    refreshSoon();
  });
  $('#mNext').onclick = act(async () => { await call('POST', '/api/control', { cmd: 'murotal-next' }); refreshSoon(); });
  $('#stopAll').onclick = act(async () => {
    if (!confirm(T('Hentikan semua suara (murotal, jadwal, dan adzan) sekarang?'))) return;
    await call('POST', '/api/control', { cmd: 'stop-all' });
    refreshSoon();
  });
  $('#phaseEnd').onclick = act(async () => {
    if (!confirm(T('Akhiri jeda sholat sekarang? Murotal & jadwal yang tertahan langsung lanjut.'))) return;
    await call('POST', '/api/control', { cmd: 'end-phase' });
    refreshSoon();
  });

  // ---------- info: teks berjalan & khotbah ----------
  let khMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  async function loadInfo() {
    if (!S) S = await call('GET', '/api/state').catch(() => null);
    if (S && document.activeElement !== $('#runText')) $('#runText').value = S.runningText || '';
    await loadKhotbah();
  }
  $('#runSave').onclick = act(async () => {
    await call('POST', '/api/running-text', { text: $('#runText').value });
    if (S) S.runningText = $('#runText').value;
    toast(T('Teks berjalan disimpan'));
  });
  async function loadKhotbah() {
    const key = `${khMonth.getFullYear()}-${pad(khMonth.getMonth() + 1)}`;
    $('#khMonth').textContent = `${I18N.month(khMonth.getMonth())} ${khMonth.getFullYear()}`;
    const r = await call('GET', '/api/khotbah?month=' + key).catch((e) => { toast(e.message, true); return null; });
    if (!r) return;
    $('#khList').innerHTML = r.fridays.map((f) => `<div class="kh" data-date="${f.date}">
      <b>${esc(PN('jumat'))}, ${tgl(f.date)}</b>
      <div class="g">
        <input data-f="khatib" placeholder="${esc(T('Khatib'))}" value="${esc(f.khatib)}" />
        <input data-f="imam" placeholder="${esc(T('Imam'))}" value="${esc(f.imam)}" />
        <input data-f="muadzin" placeholder="${esc(T('Muadzin'))}" value="${esc(f.muadzin)}" />
        <input data-f="tema" placeholder="${esc(T('Tema'))}" value="${esc(f.tema)}" />
      </div>
      <button class="btn small" data-khsave>${esc(T('Simpan'))}</button> <span class="muted" data-st></span>
    </div>`).join('');
    $$('[data-khsave]').forEach((b) => (b.onclick = act(async () => {
      const box = b.closest('.kh');
      const body = { date: box.dataset.date };
      $$('[data-f]', box).forEach((i) => (body[i.dataset.f] = i.value));
      await call('POST', '/api/khotbah', body);
      $('[data-st]', box).textContent = '✓ ' + T('tersimpan');
      $('[data-st]', box).className = 'ok';
    })));
    $$('.kh input').forEach((i) => (i.oninput = () => { const st = $('[data-st]', i.closest('.kh')); st.textContent = T('belum disimpan'); st.className = 'muted'; }));
  }
  $('#kmPrev').onclick = () => { khMonth = new Date(khMonth.getFullYear(), khMonth.getMonth() - 1, 1); loadKhotbah(); };
  $('#kmNext').onclick = () => { khMonth = new Date(khMonth.getFullYear(), khMonth.getMonth() + 1, 1); loadKhotbah(); };

  // ---------- kas ----------
  let tType = 'in';
  $$('.seg button').forEach((b) => (b.onclick = () => { tType = b.dataset.type; $$('.seg button').forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#tAmt').onblur = (e) => { const v = parseAmount(e.target.value); e.target.value = v ? fmtNum(v) : ''; };
  $('#tAmt').oninput = (e) => { if (I18N.cur(CUR).dec) return; const v = parseAmount(e.target.value); e.target.value = v ? fmtNum(v) : ''; };
  async function loadKas() {
    if (!$('#tDate').value) $('#tDate').value = ymd(new Date());
    const r = await call('GET', '/api/kas').catch((e) => { toast(e.message, true); return null; });
    if (!r) return;
    if (r.currency !== CUR) setCurrency(r.currency);
    const s = r.summary;
    $('#kasLabel').textContent = `${T('Laporan kas')} · ${kasLabel(s)}`;
    $('#kasOff').hidden = r.enabled;
    $('#kasSum').innerHTML = `<div><small>${T('Saldo awal')}</small><b>${rupiah(s.saldoAwal)}</b></div>
      <div class="in"><small>${T('Pemasukan')}</small><b>${rupiah(s.masuk)}</b></div>
      <div class="out"><small>${T('Pengeluaran')}</small><b>${rupiah(s.keluar)}</b></div>
      <div class="end"><small>${T('Saldo akhir')}</small><b>${rupiah(s.saldoAkhir)}</b></div>`;
    $('#kasItems').innerHTML = r.items.map((x) => `<li><div class="grow">${esc(x.desc)}<small>${tgl(x.date)}</small></div>
      <span class="amt ${x.type === 'out' ? 'out' : 'in'}">${x.type === 'out' ? '−' : '+'} ${rupiah(x.amount)}</span>
      <button class="x" data-del="${esc(x.id)}" data-desc="${esc(x.desc)}" data-amt="${x.amount}" title="${esc(T('Hapus'))}">✕</button></li>`).join('') || `<li class="muted">${esc(T('Belum ada transaksi.'))}</li>`;
    $$('[data-del]').forEach((b) => (b.onclick = act(async () => {
      if (!confirm(T('Hapus transaksi "{desc}" ({amount})?', { desc: b.dataset.desc, amount: rupiah(b.dataset.amt) }))) return;
      await call('DELETE', '/api/kas/' + b.dataset.del);
      toast(T('Transaksi dihapus'));
      loadKas();
    })));
  }
  $('#tAdd').onclick = act(async () => {
    const body = { date: $('#tDate').value, desc: $('#tDesc').value.trim(), amount: parseAmount($('#tAmt').value), type: tType };
    if (!body.date) return toast(T('Isi tanggal.'), true);
    if (!body.desc) return toast(T('Isi keterangan.'), true);
    if (!body.amount) return toast(T('Isi jumlah.'), true);
    $('#tAdd').disabled = true;
    try {
      await call('POST', '/api/kas', body);
      $('#tDesc').value = '';
      $('#tAmt').value = '';
      toast(T('{type} {amount} disimpan', { type: T(tType === 'out' ? 'Pengeluaran' : 'Pemasukan'), amount: rupiah(body.amount) }));
      loadKas();
    } finally { $('#tAdd').disabled = false; }
  });

  // ---------- poster ----------
  async function loadPosters() {
    const r = await call('GET', '/api/posters').catch((e) => { toast(e.message, true); return null; });
    if (!r) return;
    const today = ymd(new Date());
    $('#posters').innerHTML = r.posters.slice().reverse().map((p) => {
      const live = p.enabled !== false && (!p.from || p.from <= today) && (!p.to || p.to >= today);
      return `<div class="card poster" data-id="${esc(p.id)}">
        <img src="${esc(p.img)}" alt="" loading="lazy" />
        <div class="body">
          <div class="row"><b class="grow" style="flex:1">${esc(p.title || T('Poster'))}</b>
            <span class="badge ${live ? 'on' : ''}">${esc(T(live ? 'tampil hari ini' : 'tidak tampil'))}</span>
            <label class="sw" title="${esc(T('Aktif'))}"><input type="checkbox" data-pf="enabled" ${p.enabled !== false ? 'checked' : ''} /><span></span></label></div>
          <div class="dates">
            <label>${esc(T('Tampil dari'))}<input type="date" data-pf="from" value="${esc(p.from)}" /></label>
            <label>${esc(T('sampai'))}<input type="date" data-pf="to" value="${esc(p.to)}" /></label>
          </div>
          <button class="btn small danger" data-pdel style="margin-top:10px">${esc(T('Hapus poster'))}</button>
        </div></div>`;
    }).join('') || `<p class="muted" style="text-align:center">${esc(T('Belum ada poster.'))}</p>`;
    $$('#posters [data-pf]').forEach((i) => (i.onchange = act(async () => {
      const id = i.closest('[data-id]').dataset.id;
      await call('POST', '/api/posters/' + id, { [i.dataset.pf]: i.type === 'checkbox' ? i.checked : i.value });
      toast(T('Poster diperbarui'));
      loadPosters();
    })));
    $$('#posters [data-pdel]').forEach((b) => (b.onclick = act(async () => {
      if (!confirm(T('Hapus poster ini dari layar masjid?'))) return;
      await call('DELETE', '/api/posters/' + b.closest('[data-id]').dataset.id);
      toast(T('Poster dihapus'));
      loadPosters();
    })));
  }

  // Foto HP bisa 5–10 MB: kecilkan ke maks. 1920 px (JPEG) sebelum dikirim. GIF dikirim apa adanya.
  async function shrink(file) {
    if (file.type === 'image/gif' || !window.createImageBitmap) return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
      if (k === 1 && file.size < 1.5e6 && /jpeg|png|webp/.test(file.type)) return file;
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', 0.88));
    } catch { return file; }
  }
  $('#posterFile').onchange = act(async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type)) return toast(T('Pilih file gambar.'), true);
    $('#upMsg').textContent = T('Menyiapkan gambar…');
    try {
      const blob = await shrink(f);
      $('#upMsg').textContent = T('Mengirim {mb} MB…', { mb: (blob.size / 1e6).toFixed(1) });
      await call('POST', '/api/posters', blob, { 'Content-Type': blob.type || f.type, 'X-Filename': encodeURIComponent(f.name) });
      toast(T('Poster ditambahkan'));
      loadPosters();
    } finally { $('#upMsg').textContent = ''; }
  });

  // ---------- mulai ----------
  function tickClock() {
    const d = new Date();
    $('#clock').textContent = `${I18N.day(d.getDay())}${I18N.lang === 'ar' ? '،' : ','} ${d.getDate()} ${I18N.month(d.getMonth())} · ${TM(`${pad(d.getHours())}:${pad(d.getMinutes())}`)}`;
  }
  async function start() {
    $('#login').hidden = true;
    $('#app').hidden = false;
    tickClock();
    go(view);
    clearInterval(pollT);
    pollT = setInterval(() => { tickClock(); if (view === 'home' && !document.hidden) loadHome(); }, 5000);
  }
  function kasLabel(s) {
    if (!s.start) return s.label;
    const [y1, m1, d1] = s.start.split('-'), [, m2, d2] = s.end.split('-');
    if (s.period === 'bulan') return `${I18N.month(+m1 - 1)} ${y1}`;
    return `${T('Pekan')} ${+d1}${m1 !== m2 ? ' ' + I18N.monthShort(+m1 - 1) : ''} – ${+d2} ${I18N.monthShort(+m2 - 1)} ${s.end.slice(0, 4)}`;
  }

  // Bahasa awal: setelan HP ini, atau bahasa aplikasi PC (boleh dibaca tanpa login).
  applyLang();
  // Tema ikut "Tampilan aplikasi" di PC. Disimpan di HP agar tidak berkedip saat dibuka lagi.
  const THEME_BAR = { gelap: '#0a1512', kaca: '#efe6d6', neon: '#060a14', bento: '#eef1f6' };
  function applyTheme(th) {
    if (!THEME_BAR[th]) th = 'gelap';
    const root = document.documentElement;
    ['kaca', 'neon', 'bento'].forEach((x) => root.classList.toggle('theme-' + x, x === th));
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = THEME_BAR[th];
    try { localStorage.setItem('mihrab-theme', th); } catch (e) { /* mode privat */ }
  }
  try { applyTheme(localStorage.getItem('mihrab-theme') || 'gelap'); } catch (e) { /* mode privat */ }
  function loadPcPrefs() {
    return fetch('/api/lang', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => {
      if (j.lang && j.lang !== pcLang) { pcLang = j.lang; applyLang(); }
      if (j.theme) applyTheme(j.theme);
    }).catch(() => {});
  }
  loadPcPrefs();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadPcPrefs(); });
  // Sudah login? (cookie sesi masih berlaku)
  fetch('/api/state', { credentials: 'same-origin' }).then((r) => (r.ok ? start() : showLogin())).catch(showLogin);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden && view === 'home') loadHome(); });
  // PWA: service worker hanya diizinkan browser di alamat aman (HTTPS / localhost).
  // Di http://192.168.x.x tetap bisa "Tambahkan ke layar utama" tanpa service worker.
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
