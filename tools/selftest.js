// Uji otomatis (hanya saat SUARA_SELFTEST=1): urutan prioritas pemutar + tangkapan layar tiap menu.
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const I18N_ID = (store) => store.get().settings.language === 'id';

module.exports = async function selftest(win, store, ctx = {}) {
  const media = process.env.SUARA_MEDIA;
  const out = process.env.SUARA_OUT;
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(media, n);
  const results = [];
  const check = (name, ok, info) => { results.push({ name, ok: !!ok, info }); console.log(ok ? 'LULUS' : 'GAGAL', name, info ? JSON.stringify(info) : ''); };
  const js = (code) => win.webContents.executeJavaScript(code);
  const state = () => js('player.state()');

  // Data contoh
  store.set('murotal', { ...store.get().murotal, playlist: [
    { path: f('murotal 01 Al-Fatihah.mp3'), title: 'murotal 01 Al-Fatihah' },
    { path: f('murotal 02.wav'), title: 'murotal 02' },
  ], volume: 80 });
  store.set('adzan', { ...store.get().adzan, defaultFile: f('adzan video.mp4') });
  store.set('schedules', [{ id: 'a1', name: 'Tarhim Subuh', enabled: true, files: [{ path: f('tarhim.mp3'), title: 'tarhim' }], volume: 90,
    times: [{ type: 'prayer', prayer: 'fajr', offset: -15 }], dateMode: 'every', dates: [], rangeStart: '', rangeEnd: '', days: [] },
  { id: 'a2', name: 'Kajian Senin & Jumat', enabled: true, files: [{ path: f('tarhim.mp3'), title: 'kajian' }], volume: 100,
    times: [{ type: 'fixed', time: '05:00' }], dateMode: 'range', dates: [], rangeStart: '2026-12-01', rangeEnd: '2027-03-31', days: [1, 5] }]);
  const k = {};
  ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'].forEach((d, i) => (k[d] = { khatib: ['Ust. Ahmad Fauzi', 'KH. Abdullah', 'Ust. Hasan Basri', 'Dr. Yusuf Mansur'][i], imam: 'Ust. Ridwan', muadzin: 'Bpk. Slamet', tema: ['Menjaga lisan', 'Keutamaan sedekah', 'Birrul walidain', 'Muhasabah akhir tahun'][i] }));
  store.set('khotbah', k);
  if (process.env.SUARA_POSTER) {
    const dir = path.join(path.dirname(store.file), 'posters');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(process.env.SUARA_POSTER, path.join(dir, 'uji.png'));
    store.set('slides', { ...store.get().slides, posters: [{ id: 'uji', file: 'uji.png', title: 'Poster kajian', from: '2026-12-01', to: '2026-12-31', enabled: true, added: 1 }] });
  }
  store.set('kas', { ...store.get().kas, enabled: true, openingBalance: 5000000, openingDate: '2026-12-01', items: [
    { id: 'a', date: '2026-12-04', desc: 'Infaq Jumat', type: 'in', amount: 2350000 },
    { id: 'b', date: '2026-12-09', desc: 'Listrik PLN', type: 'out', amount: 450000 },
    { id: 'c', date: '2026-12-11', desc: 'Infaq Jumat', type: 'in', amount: 2100000 }] });
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') console.log('[renderer]', e.message); });
  await new Promise((r) => { win.webContents.once('did-finish-load', r); win.webContents.reload(); });
  await sleep(1500);

  // Tunggu status lisensi termuat di renderer (playMurotal menolak bila belum aktif).
  for (let i = 0; i < 40 && !(await js('!!(LIC && LIC.active)')); i++) await sleep(250);

  // 1. Murotal
  await js('playMurotal()');
  await sleep(2000);
  let s = await state();
  check('Murotal diputar (level 1)', s.top === 1 && s.channels[1].playing, { top: s.top, t: s.channels[1].current });

  // 2. Jadwal menyela murotal
  win.webContents.send('player:trigger', 2, { title: 'Tarhim Subuh', items: [{ path: f('tarhim.mp3'), title: 'tarhim', volume: 90 }] });
  await sleep(1500);
  s = await state();
  const murotalPos = s.channels[1].current;
  check('Jadwal menyela murotal', s.top === 2 && s.channels[2].playing && !s.channels[1].playing && s.channels[1].active, { top: s.top, murotalPos });

  // 3. Adzan menyela jadwal
  win.webContents.send('player:trigger', 3, { title: 'Adzan Dzuhur', items: [{ path: f('adzan video.mp4'), title: 'adzan', volume: 100 }] });
  await sleep(1500);
  s = await state();
  check('Adzan menyela jadwal', s.top === 3 && s.channels[3].playing && !s.channels[2].playing, { top: s.top, video: s.channels[3].hasVideo });
  check('Video .mp4 terbaca', s.channels[3].hasVideo);
  await win.webContents.capturePage().then((img) => fs.writeFileSync(path.join(out, '0-adzan-menyela.png'), img.toPNG()));

  // 4. Jadwal lain datang saat adzan -> menunggu
  win.webContents.send('player:trigger', 2, { title: 'Jadwal kedua', items: [{ path: f('tarhim.mp3'), title: 'kedua', volume: 90 }] });
  await sleep(300);
  s = await state();
  check('Jadwal saat adzan menunggu', s.top === 3 && s.channels[2].count === 2, { count: s.channels[2].count });

  // 5. Adzan selesai -> jadwal lanjut
  await sleep(4000);
  s = await state();
  check('Setelah adzan, jadwal dilanjutkan', s.top === 2 && s.channels[2].playing, { top: s.top, item: s.channels[2].item });

  // 6. Jadwal selesai -> murotal lanjut dari posisi terakhir
  for (let i = 0; i < 20 && (await state()).top !== 1; i++) await sleep(500);
  await sleep(1500);
  s = await state();
  check('Murotal dilanjutkan dari posisi terakhir', s.top === 1 && s.channels[1].playing && s.channels[1].current >= murotalPos, { murotalPos, now: s.channels[1].current });

  // 6b. Jeda sholat (mode sholat)
  const now = Date.now();
  const fakePhase = (phase) => ({ key: 'dhuhr', name: 'Dzuhur', jumat: false, phase, adzanAt: now, iqamahAt: now + 600000, endAt: now + 1200000, adzan: '11:36', iqamah: '11:46', end: '11:56' });
  const posBefore = (await state()).channels[1].current;
  win.webContents.send('phase:changed', fakePhase('iqamah'));
  await sleep(1500);
  s = await state();
  check('Jeda: murotal ditahan', s.quiet && !s.channels[1].playing && s.channels[1].active && s.top === 0, { top: s.top, quiet: s.quiet });
  win.webContents.send('player:trigger', 2, { title: 'Jadwal saat jeda', items: [{ path: f('tarhim.mp3'), title: 'tertunda', volume: 90 }] });
  await sleep(800);
  s = await state();
  check('Jeda: jadwal ditunda (tidak berbunyi)', s.channels[2].active && !s.channels[2].playing, { top: s.top });
  win.webContents.send('player:trigger', 3, { title: 'Iqamah Dzuhur', items: [{ path: f('adzan video.mp4'), title: 'bel', volume: 100 }] });
  await sleep(1200);
  s = await state();
  check('Jeda: bel/adzan tetap berbunyi', s.top === 3 && s.channels[3].playing, { top: s.top });
  win.webContents.send('phase:changed', fakePhase('sholat'));
  await sleep(500);
  fs.writeFileSync(path.join(out, '9-mode-sholat.png'), (await win.webContents.capturePage()).toPNG());
  for (let i = 0; i < 12 && (await state()).channels[3].active; i++) await sleep(500);
  s = await state();
  check('Jeda: setelah bel selesai tetap diam', s.top === 0 && !s.channels[1].playing && !s.channels[2].playing, { top: s.top });
  win.webContents.send('phase:changed', null);
  await sleep(1500);
  s = await state();
  check('Jeda selesai: jadwal tertunda diputar', !s.quiet && s.top === 2 && s.channels[2].playing, { top: s.top });
  for (let i = 0; i < 20 && (await state()).top !== 1; i++) await sleep(500);
  await sleep(1000);
  s = await state();
  check('Jeda selesai: murotal lanjut dari posisi terakhir', s.top === 1 && s.channels[1].playing && s.channels[1].current >= posBefore, { posBefore, now: s.channels[1].current });

  // 6c. Panel admin HP: buat PIN dari aplikasi, aktif, login, kendalikan pemutar
  await js(`api.adminSetPin('482913').then(async (r) => { D.settings = r.settings; D.settings.adminEnabled = true; await save('settings'); })`);
  await sleep(800);
  const AB = 'http://127.0.0.1:' + (store.get().settings.adminPort || 8788);
  const H = { 'X-Suara-Masjid': '1', 'Content-Type': 'application/json' };
  let ar = await fetch(AB + '/api/state').catch((e) => ({ status: e.message }));
  check('Panel admin aktif & butuh login', ar.status === 401, { status: ar.status });
  ar = await fetch(AB + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ pin: '482913' }) });
  const ck = (ar.headers.get('set-cookie') || '').split(';')[0];
  check('Login PIN dari aplikasi', ar.status === 200 && ck, { status: ar.status });
  await js('player.stopAll()');
  await fetch(AB + '/api/control', { method: 'POST', headers: { ...H, cookie: ck }, body: JSON.stringify({ cmd: 'murotal-toggle' }) });
  await sleep(2500);
  s = await state();
  check('Tombol murotal di HP memutar murotal di PC', s.channels[1].active && s.top === 1, s.channels[1]);
  ar = await (await fetch(AB + '/api/state', { headers: { cookie: ck } })).json();
  check('HP melihat status pemutar PC', /Murotal/.test(ar.player.title), ar.player);
  await fetch(AB + '/api/kas', { method: 'POST', headers: { ...H, cookie: ck }, body: JSON.stringify({ date: '2026-12-12', desc: 'Dari HP', type: 'in', amount: 50000 }) });
  await sleep(300);
  const dk = await js('D.kas.items.length');
  check('Data dari HP langsung masuk ke aplikasi', dk === 4 && store.get().kas.items.length === 4, { renderer: dk });
  await js('player.stopAll()');

  // 6d. Keandalan: speaker, file adzan rusak/hilang, jam, riwayat
  const devs = await js(`navigator.mediaDevices.enumerateDevices().then((d) => d.filter((x) => x.kind === 'audiooutput').map((x) => x.label))`);
  console.log('Perangkat suara:', JSON.stringify(devs));
  check('Daftar speaker terbaca (dengan nama)', devs.length > 0 && devs.some((l) => l), devs);
  const realDev = await js(`navigator.mediaDevices.enumerateDevices().then((d) => d.find((x) => x.kind === 'audiooutput' && !['default','communications'].includes(x.deviceId))).then((x) => ({ deviceId: x.deviceId, label: x.label }))`);
  await js(`(async () => { D.settings = { ...D.settings, audioDeviceId: ${JSON.stringify(realDev.deviceId)}, audioDeviceLabel: ${JSON.stringify(realDev.label)} }; await save('settings'); await applyAudioDevice(); })()`);
  check('Speaker pilihan dipakai pemutar', (await js(`[1,2,3].every((l) => document.getElementById('v' + l).sinkId === ${JSON.stringify(realDev.deviceId)})`)), realDev.label);
  await js(`(async () => { D.settings = { ...D.settings, audioDeviceId: 'tidak-ada', audioDeviceLabel: 'Amplifier Masjid' }; await save('settings'); await applyAudioDevice(); })()`);
  await sleep(300);
  const hs = await js('api.healthGet()');
  check('Speaker terlepas: pindah ke bawaan + peringatan', (await js(`document.getElementById('v1').sinkId`)) === '' && hs.report.items.some((i) => i.title === 'Speaker pilihan tidak ditemukan'), hs.report.items.map((i) => i.title));
  await js(`(async () => { D.settings = { ...D.settings, audioDeviceId: '', audioDeviceLabel: '' }; await save('settings'); await applyAudioDevice(); })()`);
  const rusak = path.join(path.dirname(store.file), 'adzan-rusak.mp3');
  fs.writeFileSync(rusak, 'ini bukan audio');
  const ad = store.get().adzan;
  ad.prayers.isha = { ...ad.prayers.isha, enabled: true, file: rusak };
  ad.prayers.maghrib = { ...ad.prayers.maghrib, enabled: true, file: path.join(media, 'tidak-ada.mp3') };
  store.set('adzan', ad);
  win.webContents.send('data:changed', 'adzan', ad);
  const rep = await js('api.healthCheck()');
  console.log('Kesehatan:', rep.items.map((i) => i.level + ':' + i.title).join(' | '));
  const it = (t) => rep.items.find((i) => i.title === t) || {};
  check('File adzan hilang terdeteksi', /Maghrib \(file hilang\)/.test(it('Adzan tidak akan berbunyi').detail), it('Adzan tidak akan berbunyi'));
  check('File adzan rusak terdeteksi (bukan yang sehat)', /Isya/.test(it('File adzan tidak bisa diputar').detail) && !/adzan video/.test(it('File adzan tidak bisa diputar').detail), it('File adzan tidak bisa diputar'));
  check('Jam PC dicek ke internet', ['Jam PC', 'Jam PC melenceng', 'Jam PC belum bisa dicek'].some((t) => it(t).title), rep.items.map((i) => i.title));
  check('Speaker dilaporkan', !!it('Speaker').title, rep.items.map((i) => i.title));
  const hist = await js('api.healthLog(50)');
  check('Riwayat menyimpan adzan/pemeriksaan', hist.some((h) => /Pemeriksaan/.test(h.msg)), hist.slice(0, 5));
  await js(`document.querySelector('[data-tab="home"]').click()`);
  await sleep(700);
  check('Tanda merah di menu Beranda', await js(`document.querySelector('#nav button[data-tab="home"]').classList.contains('alert')`));

  // 7. Tangkapan layar setiap menu
  win.webContents.send('phase:changed', fakePhase('iqamah'));
  const tabs = ['home', 'murotal', 'jadwal', 'adzan', 'khotbah', 'publik', 'setelan', 'iqamah', 'kas'];
  for (let i = 0; i < tabs.length; i++) {
    await js(`document.querySelector('[data-tab="${tabs[i]}"]').click()`);
    if (tabs[i] === 'khotbah') await js(`(()=>{ khotbahMonth = new Date(2026, 11, 1); renderKhotbah(); })()`);
    await sleep(700);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, `${i + 1}-${tabs[i]}.png`), img.toPNG());
  }
  await js(`document.querySelector('[data-tab="publik"]').click()`);
  await sleep(700);
  await js(`document.getElementById('posterList').scrollIntoView({block:'center'})`);
  await sleep(400);
  fs.writeFileSync(path.join(out, '10-poster.png'), (await win.webContents.capturePage()).toPNG());
  await js(`document.querySelector('[data-tab="jadwal"]').click(); editSchedule(1);`);
  await sleep(500);
  fs.writeFileSync(path.join(out, '8-edit-jadwal.png'), (await win.webContents.capturePage()).toPNG());
  await js('closeModal(); player.stopAll()');

  // 9. Bahasa: aplikasi Arab (RTL), layar publik English, lalu kembali ke Indonesia
  const { BrowserWindow } = require('electron');
  const setLang = async (key, v) => {
    await js(`document.querySelector('[data-tab="setelan"]').click()`);
    await sleep(500);
    await js(`(() => { const s = document.querySelector('[data-k="settings.${key}"]'); s.value = '${v}'; s.dispatchEvent(new Event('change')); })()`);
    await sleep(900);
  };
  await setLang('language', 'ar');
  check('Bahasa Arab: arah kanan-ke-kiri', (await js('document.documentElement.dir')) === 'rtl');
  check('Bahasa Arab: menu diterjemahkan', (await js(`document.querySelector('[data-tab="home"] span').textContent`)) === 'الرئيسية', await js(`document.querySelector('[data-tab="home"] span').textContent`));
  const stAr = await js('api.status()');
  check('Bahasa Arab: judul adzan dari proses utama', stAr.upcoming.some((u) => /أذان/.test(u.title)), stAr.upcoming.slice(0, 2));
  const hAr = await js('api.healthCheck().then(() => api.healthGet())');
  check('Bahasa Arab: pesan kesehatan', hAr.report.items.some((i) => /[؀-ۿ]/.test(i.title)), hAr.report.items.map((i) => i.title).slice(0, 3));
  const adl = await fetch(`http://127.0.0.1:${store.get().settings.adminPort}/api/lang`).then((r) => r.json()).catch((e) => ({ e: e.message }));
  check("Panel HP ikut bahasa aplikasi", adl.lang === "ar", adl);
  // Panel HP (ukuran ponsel) dalam bahasa Arab: login di jendela tersembunyi
  {
    const pw = new BrowserWindow({ show: false, width: 390, height: 844 });
    const AB2 = 'http://127.0.0.1:' + store.get().settings.adminPort;
    await pw.loadURL(AB2 + '/');
    await pw.webContents.executeJavaScript(`fetch('/api/login', { method: 'POST', headers: { 'X-Suara-Masjid': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: '482913' }) }).then((r) => r.status)`);
    await pw.loadURL(AB2 + '/');
    await sleep(1800);
    const pdir = await pw.webContents.executeJavaScript('document.documentElement.dir + "|" + document.querySelector(".tabs button span[data-i18n]").textContent');
    check('Panel HP: Arab & RTL', /^rtl\|/.test(pdir) && !/Beranda/.test(pdir), pdir);
    // PWA: manifest + ikon + service worker (127.0.0.1 dihitung alamat aman, jadi SW boleh aktif)
    const pwa = await pw.webContents.executeJavaScript(`(async () => {
      const m = await fetch('manifest.webmanifest'); const j = await m.json();
      const ic = await Promise.all(j.icons.map((i) => fetch(i.src).then((r) => r.ok)));
      const reg = await Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 5000))]);
      return { type: m.headers.get('content-type'), display: j.display, icons: ic, sw: reg, link: !!document.querySelector('link[rel=manifest]') };
    })()`);
    check('Panel HP bisa dipasang (PWA)', /manifest\+json/.test(pwa.type) && pwa.display === 'standalone' && pwa.icons.every(Boolean) && pwa.sw && pwa.link, pwa);
    // Tema panel HP ikut "Tampilan aplikasi" di PC
    {
      const prevTheme = store.get().settings.appTheme;
      const seen = [];
      for (const th of ['kaca', 'neon', 'bento']) {
        store.set('settings', { ...store.get().settings, appTheme: th });
        await pw.loadURL(AB2 + '/');
        await sleep(1500);
        seen.push(await pw.webContents.executeJavaScript(`document.documentElement.className + '|' + document.querySelector('meta[name=theme-color]').content`));
        fs.writeFileSync(path.join(out, 'hp-' + th + '-home.png'), (await pw.webContents.capturePage()).toPNG());
      }
      store.set('settings', { ...store.get().settings, appTheme: prevTheme || 'gelap' });
      check('Panel HP ikut tema aplikasi', /theme-kaca/.test(seen[0]) && /theme-neon/.test(seen[1]) && /theme-bento\|#eef1f6/.test(seen[2]), seen);
      await pw.loadURL(AB2 + '/');
      await sleep(1200);
    }
    fs.writeFileSync(path.join(out, 'hp-ar-home.png'), (await pw.webContents.capturePage()).toPNG());
    await pw.webContents.executeJavaScript(`document.querySelector('.tabs [data-v="kas"]').click()`);
    await sleep(1200);
    fs.writeFileSync(path.join(out, 'hp-ar-kas.png'), (await pw.webContents.capturePage()).toPNG());
    // HP memilih English sendiri, walau aplikasi PC berbahasa Arab
    await pw.webContents.executeJavaScript(`(() => { const s = document.getElementById('langSel'); s.value = 'en'; s.dispatchEvent(new Event('change')); })()`);
    await sleep(1200);
    const pen = await pw.webContents.executeJavaScript('document.documentElement.dir + "|" + document.querySelector(".tabs button span[data-i18n]").textContent');
    check('Panel HP: pilihan bahasa sendiri (English)', pen === 'ltr|Home', pen);
    fs.writeFileSync(path.join(out, 'hp-en-kas.png'), (await pw.webContents.capturePage()).toPNG());
    pw.destroy();
  }
  win.webContents.send('phase:changed', fakePhase('iqamah'));
  for (const tab of ['home', 'jadwal', 'kas', 'setelan', 'iqamah']) {
    await js(`document.querySelector('[data-tab="${tab}"]').click()`);
    await sleep(700);
    fs.writeFileSync(path.join(out, `ar-${tab}.png`), (await win.webContents.capturePage()).toPNG());
  }
  await js(`document.querySelector('[data-tab="jadwal"]').click(); editSchedule(1);`);
  await sleep(500);
  fs.writeFileSync(path.join(out, 'ar-edit-jadwal.png'), (await win.webContents.capturePage()).toPNG());
  await js('closeModal()');
  win.webContents.send('phase:changed', null);

  const port = store.get().settings.publicPort;
  const shotPublic = async (lang, mode) => {
    const w = new BrowserWindow({ show: false, width: 1280, height: 720 });
    await w.loadURL(`http://127.0.0.1:${port}/?mode=${mode}`);
    await sleep(2500);
    fs.writeFileSync(path.join(out, `publik-${lang}-${mode}.png`), (await w.webContents.capturePage()).toPNG());
    const dir = await w.webContents.executeJavaScript('document.documentElement.dir');
    w.destroy();
    return dir;
  };
  await setLang('publicLanguage', 'en');
  const pubEn = await fetch(`http://127.0.0.1:${port}/api/public`).then((r) => r.json());
  check('Layar publik English', pubEn.lang === 'en' && pubEn.names.fajr === 'Fajr' && /December|January|February|March|April|May|June|July|August|September|October|November/.test(pubEn.masehi), { names: pubEn.names, masehi: pubEn.masehi, hijri: pubEn.hijri });
  await shotPublic('en', 'biasa');
  await shotPublic('en', 'jumat');
  await setLang('publicLanguage', 'ar');
  const pubAr = await fetch(`http://127.0.0.1:${port}/api/public`).then((r) => r.json());
  check('Layar publik Arab', pubAr.lang === 'ar' && pubAr.names.fajr === 'الفجر' && /هـ$/.test(pubAr.hijri), { masehi: pubAr.masehi, hijri: pubAr.hijri });
  check('Layar publik Arab: RTL', (await shotPublic('ar', 'biasa')) === 'rtl');
  for (const m of ['jumat', 'iqamah', 'kas', 'sholat']) await shotPublic('ar', m);
  await setLang('publicLanguage', 'id');
  await setLang('language', 'en');
  check('Bahasa English: menu', (await js(`document.querySelector('[data-tab="home"] span').textContent`)) === 'Home' && (await js('document.documentElement.dir')) === 'ltr');
  await js(`document.querySelector('[data-tab="adzan"]').click()`);
  await sleep(700);
  fs.writeFileSync(path.join(out, 'en-adzan.png'), (await win.webContents.capturePage()).toPNG());
  await setLang('language', 'id');
  check('Kembali ke Indonesia', (await js(`document.querySelector('[data-tab="home"] span').textContent`)) === 'Beranda' && I18N_ID(store));

  // 10. Global: cari kota dunia, metode otomatis, zona waktu, format 12 jam, mata uang
  const I18N = require('../src/i18n');
  const locBefore = JSON.parse(JSON.stringify(store.get().location));
  let hr = await js('api.healthCheck()');
  check('Global: lokasi belum diatur diingatkan', hr.items.some((i) => i.id === 'Lokasi masjid belum diatur'), hr.items.map((i) => i.id));
  await js(`document.querySelector('[data-tab="adzan"]').click()`);
  await sleep(600);
  await js(`document.getElementById('geoQ').value = 'Birmingham'; document.getElementById('geoGo').click()`);
  let found = false;
  for (let i = 0; i < 30 && !found; i++) { await sleep(500); found = await js(`!!document.querySelector('[data-geo="0"]')`); }
  check('Global: cari kota dunia (online)', found, await js(`document.getElementById('geoRes').textContent.slice(0, 200)`));
  if (found) {
    await js(`document.querySelector('[data-geo="0"]').click()`);
    await sleep(1500);
    const L = store.get().location;
    check('Global: kota, negara, zona waktu & metode otomatis', L.city === 'Birmingham' && L.country === 'GB' && L.timezone === 'Europe/London' && L.method === 'MOONSIGHTING' && L.configured && L.adjustments.fajr === 0, L);
    check('Global: mata uang kas tidak berubah bila sudah ada transaksi', store.get().kas.currency === 'IDR', store.get().kas.currency);
    fs.writeFileSync(path.join(out, 'global-lokasi.png'), (await win.webContents.capturePage()).toPNG());
    hr = await js('api.healthCheck()');
    const pcTzLondon = -new Date().getTimezoneOffset() === 0;
    check('Global: peringatan zona waktu PC ≠ lokasi', pcTzLondon || hr.items.some((i) => i.id === 'Zona waktu PC tidak sesuai lokasi masjid'), hr.items.map((i) => i.id));
    check('Global: pengingat lokasi hilang setelah diatur', !hr.items.some((i) => i.id === 'Lokasi masjid belum diatur'));
  }
  // Format 12 jam
  await setLang('timeFormat', '12');
  const pub12 = await fetch(`http://127.0.0.1:${port}/api/public`).then((r) => r.json());
  check('Global: layar publik menerima format 12 jam', pub12.timeFormat === '12');
  {
    const w = new BrowserWindow({ show: false, width: 1280, height: 720 });
    await w.loadURL(`http://127.0.0.1:${port}/?mode=biasa`);
    await sleep(2500);
    fs.writeFileSync(path.join(out, 'publik-12jam.png'), (await w.webContents.capturePage()).toPNG());
    const tile = await w.webContents.executeJavaScript(`(document.querySelector('#tile-isha b') || {}).textContent || ''`);
    const sec = await w.webContents.executeJavaScript(`document.getElementById('sec').textContent`);
    w.destroy();
    check('Global: jam & jadwal tampil AM/PM di TV', /^\d{1,2}:\d\d ?(AM|PM)$/.test(tile) && /(AM|PM)$/.test(sec), { tile, sec });
  }
  check('Global: Beranda aplikasi pakai AM/PM', /(AM|PM)/.test(await js(`document.querySelector('[data-tab="home"]').click(); new Promise((r) => setTimeout(() => r(document.querySelector('.prayer-strip').textContent), 500))`)));
  if (typeof ck === 'string' && ck) {
    const st = await fetch(AB + '/api/state', { headers: { ...H, cookie: ck } }).then((r) => r.json());
    check('Global: panel HP menerima format jam & mata uang', st.timeFormat === '12' && st.currency === 'IDR', { tf: st.timeFormat, cur: st.currency });
  }
  await setLang('timeFormat', '24');
  // Mata uang
  await js(`document.querySelector('[data-tab="kas"]').click()`);
  await sleep(600);
  await js(`(() => { const s = document.querySelector('[data-k="kas.currency"]'); s.value = 'GBP'; s.dispatchEvent(new Event('change')); })()`);
  await sleep(900);
  const pubG = await fetch(`http://127.0.0.1:${port}/api/public`).then((r) => r.json());
  const lbl = await js(`document.getElementById('tAmt').closest('.row').querySelector('label').textContent`);
  fs.writeFileSync(path.join(out, 'global-kas-gbp.png'), (await win.webContents.capturePage()).toPNG());
  check('Global: mata uang kas GBP', store.get().kas.currency === 'GBP' && pubG.kas && pubG.kas.currency === 'GBP' && /£/.test(lbl), { lbl, pub: pubG.kas && pubG.kas.currency });
  const fm = [I18N.money(1234.5, 'GBP', 'en'), I18N.money(1500000, 'IDR', 'id'), I18N.money(-12.345, 'KWD', 'ar'),
    I18N.parseMoney('1,234.56', 'USD', 'en'), I18N.parseMoney('1.234,56', 'EUR', 'id'), I18N.parseMoney('1.500.000', 'IDR', 'id'),
    I18N.time('16:05', '12', 'en'), I18N.time('00:30', '12', 'ar'), I18N.time('12:00', '12', 'en'), I18N.time('16:05', '24', 'en')];
  check('Global: format uang & jam', JSON.stringify(fm) === JSON.stringify(['£ 1,234.50', 'Rp 1.500.000', '−KWD 12.345', 1234.56, 1234.56, 1500000, '4:05 PM', '12:30 ص', '12:00 PM', '16:05']), fm);
  // 11. Layar publik: tata letak, Jumat & khotbah tanpa kolom kosong, label alamat jaringan
  const shotL = async (name, q, w = 1280, h = 720, probe = 'document.body.className') => {
    const bw = new BrowserWindow({ show: false, width: w, height: h });
    await bw.loadURL(`http://127.0.0.1:${port}/${q}`);
    await sleep(2200);
    fs.writeFileSync(path.join(out, `layout-${name}.png`), (await bw.webContents.capturePage()).toPNG());
    const r = await bw.webContents.executeJavaScript(probe);
    bw.destroy();
    return r;
  };
  const layoutsOk = [];
  for (const [l, w, h] of [['klasik', 1280, 720], ['samping', 1280, 720], ['potret', 720, 1280], ['besar', 1280, 720], ['kisi', 1280, 720], ['minimal', 1280, 720], ['cincin', 1280, 720]]) {
    const cls = await shotL(`${l}-biasa`, `?mode=biasa&layout=${l}`, w, h);
    await shotL(`${l}-jumat`, `?mode=jumat&layout=${l}`, w, h);
    layoutsOk.push(new RegExp('\\bl-' + l + '\\b').test(cls));
  }
  check('Layar publik: 7 tata letak lewat ?layout=', layoutsOk.every(Boolean), layoutsOk);
  store.set('settings', { ...store.get().settings, publicLayout: 'samping' });
  const pubL = await fetch(`http://127.0.0.1:${port}/api/public`).then((r) => r.json());
  check('Layar publik: tata letak dari pengaturan', pubL.layout === 'samping' && /\bl-samping\b/.test(await shotL('setelan-samping', '')), pubL.layout);
  store.set('settings', { ...store.get().settings, publicLayout: 'klasik' });
  // Khotbah lengkap -> semua peran tampil di layar khotbah
  const roles = await shotL('khotbah-peran', '?mode=khotbah', 1280, 720, `document.getElementById('phSub').textContent`);
  check('Layar khotbah: khatib, imam, muadzin, tema tampil', /Khatib/.test(roles) && /Imam/.test(roles) && /Muadzin/.test(roles), roles);
  // Hanya khatib terisi -> imam/muadzin/tema disembunyikan
  const kh = JSON.parse(JSON.stringify(store.get().khotbah));
  const nfDate = pubL.nextFriday.date;
  store.set('khotbah', { ...kh, [nfDate]: { khatib: 'Ust. Contoh' } });
  const hid = await shotL('jumat-hanya-khatib', '?mode=jumat', 1280, 720,
    `[getComputedStyle(document.getElementById('jImam').parentNode).display, getComputedStyle(document.getElementById('jMuadzin').parentNode).display, document.getElementById('jTema').textContent, document.getElementById('jKhatib').textContent].join('|')`);
  check('Jumat: kolom kosong tidak ditampilkan', hid === 'none|none||Ust. Contoh', hid);
  const roles2 = await shotL('khotbah-hanya-khatib', '?mode=khotbah', 1280, 720, `document.getElementById('phSub').textContent`);
  check('Layar khotbah: yang kosong tidak ditampilkan', /Ust\. Contoh/.test(roles2) && !/Imam|Muadzin/.test(roles2), roles2);
  store.set('khotbah', kh);
  // 11a. Gambar latar layar publik (samar / ganti penuh) & poster layar penuh
  {
    const bgDir = path.join(path.dirname(store.file), 'background');
    fs.mkdirSync(bgDir, { recursive: true });
    const posterSrc = path.join(path.dirname(store.file), 'posters', 'uji.png');
    fs.copyFileSync(fs.existsSync(posterSrc) ? posterSrc : path.join(__dirname, '..', 'assets', 'icon.png'), path.join(bgDir, 'bg-uji.png'));
    const base = store.get().settings;
    const setBg = (o) => store.set('settings', { ...store.get().settings, publicBgFile: 'bg-uji.png', publicBgAdded: 1, ...o });
    const probe = `[document.body.className, getComputedStyle(document.getElementById('bgLayer')).display, getComputedStyle(document.getElementById('bgLayer')).opacity, getComputedStyle(document.body).backgroundImage.slice(0, 20)].join('|')`;
    setBg({ publicBgEnabled: true, publicBgMode: 'samar', publicBgOpacity: 30 });
    const samar = await shotL('latar-samar', '', 1280, 720, probe);
    const img = await fetch(`http://127.0.0.1:${port}/background?v=1`).then((r) => r.status + '|' + r.headers.get('content-type'));
    check('Latar samar: gambar tampil 30% di atas tema', /\bbg-samar\b/.test(samar) && /\|block\|0\.3\|/.test(samar) && !/\|none$/.test(samar) && img === '200|image/png', { samar, img });
    setBg({ publicBgEnabled: true, publicBgMode: 'penuh', publicBgOpacity: 100 });
    const penuh = await shotL('latar-penuh', '', 1280, 720, probe);
    await shotL('latar-penuh-kaca', '?layout=kisi', 1280, 720);
    check('Latar ganti penuh: latar tema diganti, widget tetap ada', /\bbg-penuh\b/.test(penuh) && /\|block\|1\|none$/.test(penuh), penuh);
    setBg({ publicBgEnabled: false });
    const off = await shotL('latar-mati', '', 1280, 720, probe);
    const gone = await fetch(`http://127.0.0.1:${port}/background?v=1`).then((r) => r.status);
    check('Latar dimatikan: tidak tampil & file tidak dibagikan', /\|none\|/.test(off) && gone === 404, { off, gone });

    // Poster layar penuh: jam & waktu sholat disembunyikan selama poster tampil (pakai poster uji sendiri)
    const pdir = path.join(path.dirname(store.file), 'posters');
    fs.mkdirSync(pdir, { recursive: true });
    fs.copyFileSync(path.join(bgDir, 'bg-uji.png'), path.join(pdir, 'uji-pf.png'));
    const oldSlides = JSON.parse(JSON.stringify(store.get().slides));
    store.set('slides', { ...oldSlides, posters: [{ id: 'ujipf', file: 'uji-pf.png', title: 'Poster uji', from: '', to: '', enabled: true, added: 1 }] });
    const pf = `[document.documentElement.className, getComputedStyle(document.getElementById('times')).display, Math.round(document.getElementById('slidePoster').getBoundingClientRect().height / innerHeight * 100)].join('|')`;
    const biasa = await shotL('poster-biasa', '?mode=poster', 1280, 720, pf);
    store.set('slides', { ...store.get().slides, posterFull: true });
    const full = await shotL('poster-penuh', '?mode=poster', 1280, 720, pf);
    const fullP = await shotL('poster-penuh-potret', '?mode=poster&layout=potret', 720, 1280, pf);
    store.set('slides', { ...store.get().slides, posterFull: false });
    check('Poster memenuhi layar (opsi)', /poster-on/.test(biasa) && !/poster-full/.test(biasa) && /poster-full/.test(full) && /\|none\|/.test(full) && +full.split('|')[2] >= 85 && +fullP.split('|')[2] >= 85, { biasa, full, fullP });

    // Di aplikasi: kartu latar, info ukuran area poster & ukuran asli tiap poster
    setBg({ publicBgEnabled: true, publicBgMode: 'samar', publicBgOpacity: 25 });
    await js('(async () => { D = await api.getData(); })()');
    await js(`document.querySelector('[data-tab="publik"]').click()`);
    await sleep(1500);
    const pubUi = await js(`[document.getElementById('bgCard').innerText, document.querySelector('.poster-size').innerText, [...document.querySelectorAll('[data-psize]')].map((x) => x.innerText).join(';')].join('§')`);
    await js(`document.getElementById('bgCard').scrollIntoView({ block: 'start' })`);
    await sleep(400);
    fs.writeFileSync(path.join(out, 'publik-latar-poster.png'), (await win.webContents.capturePage()).toPNG());
    const [bgTxt, sizeTxt, psTxt] = pubUi.split('§');
    check('Aplikasi: kartu latar & info ukuran poster', /25%/.test(bgTxt) && /\d+×\d+ px/.test(bgTxt) && /1805×553 px/.test(sizeTxt) && /\d+×\d+ px[\s\S]*(mengisi|fills)/.test(psTxt), { bgTxt: bgTxt.slice(0, 160), sizeTxt: sizeTxt.slice(0, 120), psTxt });
    store.set('slides', oldSlides);
    store.set('settings', { ...store.get().settings, publicBgEnabled: base.publicBgEnabled, publicBgFile: base.publicBgFile, publicBgMode: base.publicBgMode, publicBgOpacity: base.publicBgOpacity });
    await js('(async () => { D = await api.getData(); })()');
  }

  // Alamat jaringan berlabel
  const stL = await js('api.status()');
  check('Alamat layar publik diberi jenis jaringan', Array.isArray(stL.lanInfo) && stL.lanInfo.every((x) => ['lan', 'vpn', 'virtual'].includes(x.kind)), stL.lanInfo);
  await js(`document.querySelector('[data-tab="publik"]').click()`);
  await sleep(900);
  fs.writeFileSync(path.join(out, 'publik-alamat.png'), (await win.webContents.capturePage()).toPNG());

  // 11b. Alamat & jaringan khusus (hotel/kantor dengan IP publik atau banyak jaringan)
  {
    const { isAllowedClient } = require('../src/admin');
    const { parseHosts, parseCidr } = require('../src/netaddr');
    const rules = {
      privat: isAllowedClient('192.168.5.9', '', []),
      asingDitolak: !isAllowedClient('203.0.113.5', '', []),
      rentangDiizinkan: isAllowedClient('::ffff:203.0.113.5', '203.0.113.0/24', []),
      ipTunggal: isAllowedClient('198.51.100.7', '198.51.100.7', []) && !isAllowedClient('198.51.100.8', '198.51.100.7', []),
      satuJaringanPC: isAllowedClient('198.51.100.20', '', [parseCidr('198.51.100.7/24')]),
      isianSalah: parseHosts('http://203.0.113.10:8787/, mihrab.hotel.test, x_y, 999.1.1.1').bad.join(','),
    };
    check('Jaringan khusus: aturan akses panel HP', rules.privat && rules.asingDitolak && rules.rentangDiizinkan && rules.ipTunggal && rules.satuJaringanPC && rules.isianSalah === 'x_y,999.1.1.1', rules);

    const setField = (k, v) => js(`(() => { const el = document.querySelector('[data-k="${k}"]'); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('change')); })()`);
    await js(`document.querySelector('[data-tab="setelan"]').click()`);
    await sleep(900);
    await setField('settings.customHosts', 'http://203.0.113.10:8787/, mihrab.hotel.test, x_y');
    await sleep(1200);
    await setField('settings.adminAllowNets', '203.0.113.0/24, 10.0.0.0/99');
    await sleep(1200);
    const saved = store.get().settings;
    const ui = await js(`[document.getElementById('netCard').innerText, document.getElementById('adminCard').innerText].join('§')`);
    await js(`document.getElementById('netCard').scrollIntoView()`);
    await sleep(300);
    fs.writeFileSync(path.join(out, 'setelan-jaringan.png'), (await win.webContents.capturePage()).toPNG());
    const adminOn = (await js('api.status()')).admin.running;
    check('Jaringan khusus: tersimpan & isian salah ditandai',
      saved.customHosts.includes('mihrab.hotel.test') && saved.adminAllowNets.includes('203.0.113.0/24') && /x_y/.test(ui) && /10\.0\.0\.0\/99/.test(ui)
      && (!adminOn || /http:\/\/203\.0\.113\.10:\d+/.test(ui.split('§')[1])), { adminOn, ui: ui.slice(-400) });
    await js(`document.querySelector('[data-tab="publik"]').click()`);
    await sleep(900);
    const pubTxt = await js(`document.getElementById('tab-publik').innerText`);
    check('Jaringan khusus: tampil di alamat layar publik', pubTxt.includes(`http://203.0.113.10:${port}`) && pubTxt.includes(`http://mihrab.hotel.test:${port}`) && !pubTxt.includes('x_y'), pubTxt.match(/http:\/\/[^\s]+/g));
    fs.writeFileSync(path.join(out, 'publik-alamat-khusus.png'), (await win.webContents.capturePage()).toPNG());
    await js(`document.querySelector('[data-tab="setelan"]').click()`);
    await sleep(900);
    await setField('settings.customHosts', '');
    await sleep(800);
    await setField('settings.adminAllowNets', '');
    await sleep(800);
  }

  // 12. Tema Kaca (aplikasi & layar publik) + tampilan layar penuh 1920x1080
  const oldBounds = win.getBounds();
  win.setContentSize(1920, 1080);
  await sleep(500);
  const shotTab = async (name, tab) => {
    await js(`document.querySelector('[data-tab="${tab}"]').click()`);
    await sleep(900);
    fs.writeFileSync(path.join(out, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  await shotTab('fhd-gelap-home', 'home');
  await shotTab('fhd-gelap-murotal', 'murotal');
  store.set('settings', { ...store.get().settings, appTheme: 'kaca' });
  await js(`applyTheme('kaca')`);
  const kacaOn = await js(`document.body.classList.contains('theme-kaca')`);
  for (const tab of ['home', 'murotal', 'adzan', 'publik', 'kas', 'setelan']) await shotTab('fhd-kaca-' + tab, tab);
  const btnW = await js(`Math.max(...[...document.querySelectorAll('#tab-setelan .btn')].map((b) => b.getBoundingClientRect().width))`);
  check('Tema Kaca aktif & tombol tidak melebar di layar penuh', kacaOn && btnW < 420, { kacaOn, btnW });
  for (const th of ['neon', 'bento']) {
    await js(`applyTheme('${th}')`);
    await shotTab(`fhd-${th}-home`, 'home');
    await shotTab(`fhd-${th}-setelan`, 'setelan');
  }
  store.set('settings', { ...store.get().settings, appTheme: 'gelap' });
  await js(`applyTheme('gelap')`);
  win.setContentSize(1366, 768);
  await sleep(600);
  const overflow = `(() => { const bad = []; document.querySelectorAll('.tab:not([hidden]) .card').forEach((c) => { if (c.scrollWidth > c.clientWidth + 1) bad.push((c.querySelector('h3') || c).innerText.slice(0, 40) + ' ' + c.scrollWidth + '>' + c.clientWidth); }); const m = document.querySelector('main'); if (m.scrollWidth > m.clientWidth + 1) bad.push('main ' + m.scrollWidth + '>' + m.clientWidth); return bad; })()`;
  const hdBad = {};
  for (const tab of ['setelan', 'publik', 'home']) {
    await js(`document.querySelector('[data-tab="${tab}"]').click()`);
    await sleep(900);
    hdBad[tab] = await js(overflow);
    const total = await js(`document.querySelector('main').scrollHeight`);
    for (let y = 0, i = 0; y < total && i < 6; y += 640, i++) {
      await js(`document.querySelector('main').scrollTop = ${y}`);
      await sleep(250);
      fs.writeFileSync(path.join(out, `hd1366-${tab}-${i}.png`), (await win.webContents.capturePage()).toPNG());
    }
    await js(`document.querySelector('main').scrollTop = 0`);
  }
  check('Layar 1366×768: isi kartu tidak keluar batas', Object.values(hdBad).every((x) => !x.length), hdBad);
  win.setContentSize(1920, 1080);
  await sleep(400);
  await js(`applyTheme('bento')`);
  check('Tema Neon & Bento bisa dipasang', await js(`document.body.classList.contains('theme-bento') && !document.body.classList.contains('theme-neon')`));
  store.set('settings', { ...store.get().settings, appTheme: 'gelap' });
  await js(`applyTheme('gelap')`);
  win.setBounds(oldBounds);
  store.set('mosque', { ...store.get().mosque, theme: 'kaca' });
  const kacaPub = await shotL('kaca-biasa', '?mode=biasa', 1920, 1080);
  await shotL('kaca-jumat', '?mode=jumat', 1920, 1080);
  await shotL('kaca-iqamah', '?mode=iqamah', 1920, 1080);
  await shotL('kaca-samping', '?mode=biasa&layout=samping', 1920, 1080);
  for (const l of ['kisi', 'minimal', 'cincin']) await shotL('kaca-' + l, '?mode=biasa&layout=' + l, 1920, 1080);
  check('Layar publik: tema Kaca', /\bt-kaca\b/.test(kacaPub), kacaPub);
  for (const th of ['neon', 'bento']) {
    store.set('mosque', { ...store.get().mosque, theme: th });
    const c = await shotL(th + '-biasa', '?mode=biasa', 1920, 1080);
    for (const l of ['kisi', 'minimal', 'cincin']) await shotL(th + '-' + l, '?mode=biasa&layout=' + l, 1920, 1080);
    await shotL(th + '-jumat', '?mode=jumat', 1920, 1080);
    check('Layar publik: tema ' + th, new RegExp('\\bt-' + th + '\\b').test(c), c);
  }
  store.set('mosque', { ...store.get().mosque, theme: 'hijau' });

  // 13. Lisensi: aplikasi terkunci tanpa kode dari Sendora (memakai kunci & API tiruan)
  if (ctx.license && ctx.testKit) {
    const L = ctx.license, K = ctx.testKit;
    const now = Math.floor(Date.now() / 1000);
    const lockShown = () => js(`getComputedStyle(document.getElementById('lock')).display !== 'none' && document.body.classList.contains('locked')`);
    check('Lisensi: PC uji aktif & layanan jalan', L.status().active && ctx.services(), L.status());
    // Token palsu / milik PC lain / habis / terlalu lama offline ditolak
    const good = K.tokenFor(K.licenses['L-AKTIF'], K.machineId);
    const [pl, sig] = good.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(pl.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()), exp: now + 9e8 })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '.' + sig;
    const v = {
      good: L.verify(good).ok,
      forged: L.verify(forged).reason,
      other: L.verify(K.sign({ v: 1, lic: 'L-AKTIF', mid: 'x'.repeat(64), cus: 'X', iat: now, exp: now + 99999, chk: now })).reason,
      expired: L.verify(K.sign({ v: 1, lic: 'L-AKTIF', mid: K.machineId, cus: 'X', iat: now - 99999, exp: now - 60, chk: now })).reason,
      offline: L.verify(K.sign({ v: 1, lic: 'L-AKTIF', mid: K.machineId, cus: 'X', iat: now, exp: null, chk: now - 31 * 86400 })).reason,
      lifetime: L.verify(K.sign({ v: 1, lic: 'L-AKTIF', mid: K.machineId, cus: 'X', iat: now, exp: null, chk: now })).ok,
    };
    check('Lisensi: token palsu, PC lain, habis & offline >30 hari ditolak', v.good && v.forged === 'bad_token' && v.other === 'machine_mismatch' && v.expired === 'license_expired' && v.offline === 'offline_too_long' && v.lifetime, v);
    // Server gangguan tidak mengunci
    K.down = true;
    const soft = await js('api.licenseRefresh()');
    K.down = false;
    check('Lisensi: server gangguan tidak mengunci aplikasi', soft.active && !(await lockShown()), soft);
    // Lepas dari PC ini → terkunci, semua layanan berhenti
    await js('api.licenseDeactivate().then((r) => { LIC = r.status; renderLock(); })');
    await sleep(800);
    const pubDown = await fetch('http://127.0.0.1:' + store.get().settings.publicPort + '/api/data').then(() => 'jalan').catch(() => 'mati');
    check('Lisensi: dilepas → aplikasi terkunci & layar publik mati', (await lockShown()) && !ctx.services() && pubDown === 'mati', { services: ctx.services(), pubDown });
    // Aktivasi dengan kode salah / habis → pesan jelas
    const tryCode = async (code) => {
      await js(`document.getElementById('licCode').value = ${JSON.stringify(code)}; document.getElementById('licGo').click()`);
      await sleep(1500);
      return js(`(document.getElementById('lockMsg') || {}).textContent || ''`);
    };
    const wrong = await tryCode('MHRB-SALAH-0000-0000');
    const old = await tryCode('mhrb-habs-habs-habs');
    check('Lisensi: kode salah & kode habis ditolak dengan pesan', /tidak ditemukan|not found/i.test(wrong) && /habis|expired/i.test(old) && (await lockShown()), { wrong, old });
    fs.writeFileSync(path.join(out, 'lisensi-terkunci.png'), (await win.webContents.capturePage()).toPNG());
    // Kode benar (huruf kecil & spasi juga diterima) → terbuka, layanan jalan lagi
    await tryCode('  mhrb-test-2345-abcd ');
    await sleep(800);
    const st = await js('LIC');
    check('Lisensi: kode benar mengaktifkan & membuka aplikasi', st.active && st.customer === 'Masjid Baru' && st.daysLeft === 30 && !(await lockShown()) && ctx.services(), st);
    await js(`document.querySelector('[data-tab="setelan"]').click()`);
    await sleep(900);
    const card = await js(`(document.getElementById('licCard') || {}).textContent || ''`);
    check('Lisensi: kartu di Pengaturan', /Masjid Baru/.test(card) && /30/.test(card), card.slice(0, 160));
    await js(`(() => { const c = document.getElementById('licCard'); const m = document.querySelector('main'); m.scrollTop = c.getBoundingClientRect().top + m.scrollTop - 90; })()`);
    await sleep(300);
    fs.writeFileSync(path.join(out, 'lisensi-setelan.png'), (await win.webContents.capturePage()).toPNG());
    // Dicabut dari Sendora → terkunci saat cek berikutnya; perpanjangan ikut masuk
    K.licenses['L-BARU'].status = 'revoked';
    await js('api.licenseRefresh()');
    await sleep(800);
    const rev = L.status();
    check('Lisensi: dicabut di server → aplikasi terkunci', !rev.active && rev.reason === 'revoked' && (await lockShown()) && !ctx.services(), rev);
    K.licenses['L-BARU'].status = 'active';
    K.licenses['L-BARU'].exp = now + 400 * 86400;
    await tryCode('MHRB-TEST-2345-ABCD');
    await sleep(800);
    const back = L.status();
    check('Lisensi: diaktifkan lagi dengan masa aktif baru', back.active && back.daysLeft >= 399 && ctx.services() && !(await lockShown()), back);
  } else {
    check('Lisensi: perlengkapan uji tersedia', false, 'testKit tidak ada');
  }

  // Kembalikan
  store.set('kas', { ...store.get().kas, currency: 'IDR' });
  store.set('location', locBefore);
  await js('api.getData().then((d) => { D = d; })').catch(() => {});
  await js(`document.querySelector('[data-tab="home"]').click()`);
  await sleep(500);

  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  // 8. Penjaga: tampilan crash → dimuat ulang otomatis
  win.webContents.forcefullyCrashRenderer();
  await sleep(6000);
  let alive = false;
  try { alive = (await js('typeof player.state === "function" && !!D')) === true; } catch {}
  check('Setelah crash, tampilan pulih sendiri', alive);
  const hl = await js('api.healthLog(20)').catch(() => []);
  check('Crash tercatat di riwayat', hl.some((h) => /dimuat ulang otomatis/.test(h.msg)), hl.slice(0, 3));
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  return results;
};
