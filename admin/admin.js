// Panel admin Suara Masjid untuk HP. Semua perubahan dikirim ke aplikasi di PC.
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const fmtNum = (n) => new Intl.NumberFormat('id-ID').format(Math.round(+n || 0));
  const rupiah = (n) => 'Rp ' + fmtNum(n);
  const parseAmount = (s) => +String(s).replace(/[^\d]/g, '') || 0;
  const tgl = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${BULAN[m - 1].slice(0, 3)} ${y}`; };
  const LEVEL = { 1: 'Murotal', 2: 'Jadwal', 3: 'Adzan' };
  const PHASE_TEXT = { iqamah: 'Menuju iqamah', khotbah: 'Khotbah', sholat: 'Sholat berjamaah' };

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
    try { r = await fetch(url, opt); } catch { throw new Error('Tidak terhubung ke PC masjid. Pastikan HP di Wi-Fi yang sama.'); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && url !== '/api/login') { showLogin(); throw new Error('Sesi berakhir, silakan masuk lagi.'); }
    if (!r.ok) throw new Error(j.error || `Gagal (${r.status})`);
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
    const p = S.player || { channels: {} };
    $('#nowTitle').textContent = p.title || 'Tidak ada yang diputar';
    $('#lanes').innerHTML = [1, 2, 3].map((l) => {
      const c = p.channels[l] || {};
      if (!c.active) return `<span class="lane">${LEVEL[l]}: –</span>`;
      const st = c.held ? 'dijeda' : l === p.top ? 'diputar' : p.quiet && l < 3 ? 'ditahan' : 'menunggu';
      return `<span class="lane on">${LEVEL[l]}: ${st}<button data-stop="${l}" title="Hentikan">✕</button></span>`;
    }).join('');
    $$('[data-stop]').forEach((b) => (b.onclick = act(async () => { await call('POST', '/api/control', { cmd: 'stop', level: +b.dataset.stop }); refreshSoon(); })));
    const m = (p.channels[1] || {});
    $('#mToggle').textContent = m.active && !m.held ? '⏸ Jeda' : '▶ Murotal';
    $('#mNext').disabled = !m.active;

    const hp = (S.health && S.health.items) || [];
    $('#healthCard').hidden = !hp.length;
    $('#healthCard').className = 'card health ' + ((S.health || {}).level || '');
    $('#healthList').innerHTML = hp.map((i) => `<li><div class="grow"><b>${i.level === 'err' ? '✕' : '!'} ${esc(i.title)}</b><small>${esc(i.detail)}</small></div></li>`).join('');

    const ph = S.phase;
    $('#phaseCard').hidden = !ph;
    if (ph) {
      $('#phaseTitle').textContent = `${PHASE_TEXT[ph.phase] || ph.phase} ${ph.name}`;
      $('#phaseNote').textContent = `Murotal & jadwal ditahan sampai ${ph.end}.`;
    }

    const keys = ['imsak', 'fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
    const nowHm = `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`;
    const next = keys.find((k) => k !== 'imsak' && k !== 'sunrise' && S.times[k] > nowHm);
    const isFri = new Date().getDay() === 5;
    $('#times').innerHTML = keys.map((k) => `<div class="${k === next ? 'next' : ''}"><small>${k === 'dhuhr' && isFri ? 'Jumat' : S.names[k]}</small><b>${S.times[k]}</b></div>`).join('');

    const today = S.today;
    $('#upcoming').innerHTML = S.upcoming.map((u) => {
      const [d, t] = u.at.split(' ');
      const when = d === today ? t : d === ymd(new Date(Date.now() + 86400000)) ? `Besok ${t}` : `${HARI[new Date(d + 'T12:00').getDay()]} ${t}`;
      return `<li><div class="grow">${esc(u.title)}<small>${LEVEL[u.level]}</small></div><b>${when}</b></li>`;
    }).join('') || '<li class="muted">Tidak ada dalam 24 jam ke depan.</li>';

    $('#schedules').innerHTML = S.schedules.map((s) => `<li><div class="grow">${esc(s.name || 'Jadwal')}</div>
      <button class="btn small" data-play="${esc(s.id)}">▶ Putar</button>
      <label class="sw" title="Aktif"><input type="checkbox" data-sch="${esc(s.id)}" ${s.enabled ? 'checked' : ''} /><span></span></label></li>`).join('') || '<li class="muted">Belum ada jadwal. Buat di aplikasi PC.</li>';
    $$('[data-sch]').forEach((i) => (i.onchange = act(async () => {
      await call('POST', '/api/schedules/' + i.dataset.sch, { enabled: i.checked });
      toast(i.checked ? 'Jadwal diaktifkan' : 'Jadwal dinonaktifkan');
      loadHome();
    })));
    $$('[data-play]').forEach((b) => (b.onclick = act(async () => {
      if (!confirm('Putar jadwal ini sekarang di masjid?')) return;
      await call('POST', '/api/control', { cmd: 'schedule-play', id: b.dataset.play });
      toast('Diputar di PC masjid');
      refreshSoon();
    })));
  }
  const refreshSoon = () => setTimeout(() => view === 'home' && loadHome(), 900);
  $('#mToggle').onclick = act(async () => {
    if (S && !S.murotal.count) return toast('Playlist murotal masih kosong di PC.', true);
    await call('POST', '/api/control', { cmd: 'murotal-toggle' });
    refreshSoon();
  });
  $('#mNext').onclick = act(async () => { await call('POST', '/api/control', { cmd: 'murotal-next' }); refreshSoon(); });
  $('#stopAll').onclick = act(async () => {
    if (!confirm('Hentikan semua suara (murotal, jadwal, dan adzan) sekarang?')) return;
    await call('POST', '/api/control', { cmd: 'stop-all' });
    refreshSoon();
  });
  $('#phaseEnd').onclick = act(async () => {
    if (!confirm('Akhiri jeda sholat sekarang? Murotal & jadwal yang tertahan langsung lanjut.')) return;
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
    toast('Teks berjalan disimpan');
  });
  async function loadKhotbah() {
    const key = `${khMonth.getFullYear()}-${pad(khMonth.getMonth() + 1)}`;
    $('#khMonth').textContent = `${BULAN[khMonth.getMonth()]} ${khMonth.getFullYear()}`;
    const r = await call('GET', '/api/khotbah?month=' + key).catch((e) => { toast(e.message, true); return null; });
    if (!r) return;
    $('#khList').innerHTML = r.fridays.map((f) => `<div class="kh" data-date="${f.date}">
      <b>Jumat, ${tgl(f.date)}</b>
      <div class="g">
        <input data-f="khatib" placeholder="Khatib" value="${esc(f.khatib)}" />
        <input data-f="imam" placeholder="Imam" value="${esc(f.imam)}" />
        <input data-f="muadzin" placeholder="Muadzin" value="${esc(f.muadzin)}" />
        <input data-f="tema" placeholder="Tema" value="${esc(f.tema)}" />
      </div>
      <button class="btn small" data-khsave>Simpan</button> <span class="muted" data-st></span>
    </div>`).join('');
    $$('[data-khsave]').forEach((b) => (b.onclick = act(async () => {
      const box = b.closest('.kh');
      const body = { date: box.dataset.date };
      $$('[data-f]', box).forEach((i) => (body[i.dataset.f] = i.value));
      await call('POST', '/api/khotbah', body);
      $('[data-st]', box).textContent = '✓ tersimpan';
      $('[data-st]', box).className = 'ok';
    })));
    $$('.kh input').forEach((i) => (i.oninput = () => { const st = $('[data-st]', i.closest('.kh')); st.textContent = 'belum disimpan'; st.className = 'muted'; }));
  }
  $('#kmPrev').onclick = () => { khMonth = new Date(khMonth.getFullYear(), khMonth.getMonth() - 1, 1); loadKhotbah(); };
  $('#kmNext').onclick = () => { khMonth = new Date(khMonth.getFullYear(), khMonth.getMonth() + 1, 1); loadKhotbah(); };

  // ---------- kas ----------
  let tType = 'in';
  $$('.seg button').forEach((b) => (b.onclick = () => { tType = b.dataset.type; $$('.seg button').forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#tAmt').oninput = (e) => { const v = parseAmount(e.target.value); e.target.value = v ? fmtNum(v) : ''; };
  async function loadKas() {
    if (!$('#tDate').value) $('#tDate').value = ymd(new Date());
    const r = await call('GET', '/api/kas').catch((e) => { toast(e.message, true); return null; });
    if (!r) return;
    const s = r.summary;
    $('#kasLabel').textContent = `Laporan kas · ${s.label}`;
    $('#kasOff').hidden = r.enabled;
    $('#kasSum').innerHTML = `<div><small>Saldo awal</small><b>${rupiah(s.saldoAwal)}</b></div>
      <div class="in"><small>Pemasukan</small><b>${rupiah(s.masuk)}</b></div>
      <div class="out"><small>Pengeluaran</small><b>${rupiah(s.keluar)}</b></div>
      <div class="end"><small>Saldo akhir</small><b>${rupiah(s.saldoAkhir)}</b></div>`;
    $('#kasItems').innerHTML = r.items.map((x) => `<li><div class="grow">${esc(x.desc)}<small>${tgl(x.date)}</small></div>
      <span class="amt ${x.type === 'out' ? 'out' : 'in'}">${x.type === 'out' ? '−' : '+'} ${rupiah(x.amount)}</span>
      <button class="x" data-del="${esc(x.id)}" data-desc="${esc(x.desc)}" data-amt="${x.amount}" title="Hapus">✕</button></li>`).join('') || '<li class="muted">Belum ada transaksi.</li>';
    $$('[data-del]').forEach((b) => (b.onclick = act(async () => {
      if (!confirm(`Hapus transaksi "${b.dataset.desc}" (${rupiah(b.dataset.amt)})?`)) return;
      await call('DELETE', '/api/kas/' + b.dataset.del);
      toast('Transaksi dihapus');
      loadKas();
    })));
  }
  $('#tAdd').onclick = act(async () => {
    const body = { date: $('#tDate').value, desc: $('#tDesc').value.trim(), amount: parseAmount($('#tAmt').value), type: tType };
    if (!body.date) return toast('Isi tanggal.', true);
    if (!body.desc) return toast('Isi keterangan.', true);
    if (!body.amount) return toast('Isi jumlah.', true);
    $('#tAdd').disabled = true;
    try {
      await call('POST', '/api/kas', body);
      $('#tDesc').value = '';
      $('#tAmt').value = '';
      toast(`${tType === 'out' ? 'Pengeluaran' : 'Pemasukan'} ${rupiah(body.amount)} disimpan`);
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
          <div class="row"><b class="grow" style="flex:1">${esc(p.title || 'Poster')}</b>
            <span class="badge ${live ? 'on' : ''}">${live ? 'tampil hari ini' : 'tidak tampil'}</span>
            <label class="sw" title="Aktif"><input type="checkbox" data-pf="enabled" ${p.enabled !== false ? 'checked' : ''} /><span></span></label></div>
          <div class="dates">
            <label>Tampil dari<input type="date" data-pf="from" value="${esc(p.from)}" /></label>
            <label>sampai<input type="date" data-pf="to" value="${esc(p.to)}" /></label>
          </div>
          <button class="btn small danger" data-pdel style="margin-top:10px">Hapus poster</button>
        </div></div>`;
    }).join('') || '<p class="muted" style="text-align:center">Belum ada poster.</p>';
    $$('#posters [data-pf]').forEach((i) => (i.onchange = act(async () => {
      const id = i.closest('[data-id]').dataset.id;
      await call('POST', '/api/posters/' + id, { [i.dataset.pf]: i.type === 'checkbox' ? i.checked : i.value });
      toast('Poster diperbarui');
      loadPosters();
    })));
    $$('#posters [data-pdel]').forEach((b) => (b.onclick = act(async () => {
      if (!confirm('Hapus poster ini dari layar masjid?')) return;
      await call('DELETE', '/api/posters/' + b.closest('[data-id]').dataset.id);
      toast('Poster dihapus');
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
    if (!/^image\//.test(f.type)) return toast('Pilih file gambar.', true);
    $('#upMsg').textContent = 'Menyiapkan gambar…';
    try {
      const blob = await shrink(f);
      $('#upMsg').textContent = `Mengirim ${(blob.size / 1e6).toFixed(1)} MB…`;
      await call('POST', '/api/posters', blob, { 'Content-Type': blob.type || f.type, 'X-Filename': encodeURIComponent(f.name) });
      toast('Poster ditambahkan');
      loadPosters();
    } finally { $('#upMsg').textContent = ''; }
  });

  // ---------- mulai ----------
  function tickClock() {
    const d = new Date();
    $('#clock').textContent = `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  async function start() {
    $('#login').hidden = true;
    $('#app').hidden = false;
    tickClock();
    go(view);
    clearInterval(pollT);
    pollT = setInterval(() => { tickClock(); if (view === 'home' && !document.hidden) loadHome(); }, 5000);
  }
  // Sudah login? (cookie sesi masih berlaku)
  fetch('/api/state', { credentials: 'same-origin' }).then((r) => (r.ok ? start() : showLogin())).catch(showLogin);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden && view === 'home') loadHome(); });
})();
