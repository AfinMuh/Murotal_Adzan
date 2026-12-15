// Layar publik jadwal sholat. Ditulis dengan JavaScript sederhana agar jalan di browser TV lama.
(function () {
  var KEYS = ['imsak', 'fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
  var PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  var MINOR = { imsak: 1, sunrise: 1 };
  var LANG = 'en', appliedLang = '';
  function T(k, v) { return I18N.tl(LANG, k, v); }
  function TM(hhmm) { return I18N.time(hhmm, D && D.timeFormat, LANG); }
  function clockText(w) {
    var s = pad(w.getUTCHours()) + ':' + pad(w.getUTCMinutes());
    return D && D.timeFormat === '12' ? TM(s).split(' ')[0] : s;
  }
  // Kotak jadwal: "1:30" + AM/PM kecil sebaris (tidak turun ke baris kedua)
  function tileTime(hhmm) {
    var t = TM(hhmm), i = t.indexOf(' ');
    return i < 0 ? esc(t) : esc(t.slice(0, i)) + '<small class="ap">' + esc(t.slice(i + 1)) + '</small>';
  }
  function ampm(w) { return D && D.timeFormat === '12' ? ' ' + TM(pad(w.getUTCHours()) + ':00').split(' ')[1] : ''; }
  var PHASE_MODES = { iqamah: 1, khotbah: 1, sholat: 1 };
  var slideIdx = 0, slideStart = Date.now(), slideKey = '';
  var mode = (location.search.match(/mode=(\w+)/) || [])[1]; // ?mode=jumat / ?mode=biasa untuk pratinjau
  // ?layout=samping dst.: tata letak khusus untuk TV ini (mengalahkan pilihan di aplikasi)
  var urlLayout = (location.search.match(/layout=(klasik|samping|potret|besar|kisi|minimal|cincin)/) || [])[1];
  var D = null;
  var clockOffset = 0; // selisih jam perangkat dengan jam komputer masjid
  var lastDay = '';

  function $(id) { return document.getElementById(id); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // Jam dinding komputer masjid, dibaca lewat getUTC* agar tidak terpengaruh zona waktu perangkat.
  function wall() { return new Date(Date.now() + clockOffset + (D ? D.tzOffsetMin : 0) * 60000); }
  function wallYmd(w) { return w.getUTCFullYear() + '-' + pad(w.getUTCMonth() + 1) + '-' + pad(w.getUTCDate()); }
  function toMin(hhmm) { var p = hhmm.split(':'); return +p[0] * 60 + +p[1]; }

  function load() {
    var x = new XMLHttpRequest();
    x.open('GET', '/api/public?_=' + Date.now());
    x.timeout = 10000;
    x.onload = function () {
      if (x.status !== 200) return fail();
      try { D = JSON.parse(x.responseText); } catch (e) { return fail(); }
      clockOffset = D.serverTime - Date.now();
      $('offline').hidden = true;
      draw();
    };
    x.onerror = x.ontimeout = fail;
    x.send();
  }
  function fail() { $('offline').hidden = false; }

  function hasKhotbah(f) { return !!(f && (f.khatib || f.imam || f.muadzin || f.tema)); }
  // Jam selesainya sholat Jumat (dari jendela iqamah; cadangan: Dzuhur + 90 menit), dalam detik sejak 00:00.
  function jumatEndS() {
    var list = D.iqamah || [];
    for (var i = 0; i < list.length; i++) if (list[i].jumat) return toMin(list[i].end) * 60;
    return toMin(D.today.dhuhr) * 60 + 90 * 60;
  }
  // Tampilan khusus Jumat: hari Jumat, ada data khotbah, sampai sholat Jumat selesai. Setelah itu kembali biasa.
  function isFridayView() {
    if (mode === 'jumat' || mode === 'khotbah') return true;
    if (mode === 'biasa') return false;
    if (!D || !D.isFriday || !hasKhotbah(D.nextFriday)) return false;
    var w = wall();
    return w.getUTCHours() * 3600 + w.getUTCMinutes() * 60 < jumatEndS();
  }
  var lastFri = null;
  // Baris khatib/imam/muadzin/tema — yang kosong tidak ditampilkan.
  function roleLines(f, sep) {
    var out = [];
    if (f.khatib) out.push('<span class="r">' + esc(T('Khatib')) + ': <b>' + esc(f.khatib) + '</b></span>');
    if (f.imam) out.push('<span class="r">' + esc(T('Imam')) + ': <b>' + esc(f.imam) + '</b></span>');
    if (f.muadzin) out.push('<span class="r">' + esc(T('Muadzin')) + ': <b>' + esc(f.muadzin) + '</b></span>');
    if (f.tema) out.push('<i>' + esc(f.tema) + '</i>');
    return out.join(sep);
  }

  function fmtDate(ymd) {
    var p = ymd.split('-');
    return +p[2] + ' ' + I18N.month(+p[1] - 1, LANG) + ' ' + p[0];
  }
  // Bahasa layar mengikuti setelan "Bahasa layar publik" di aplikasi.
  function applyLang() {
    LANG = I18N.norm(D.lang);
    if (LANG === appliedLang) return;
    appliedLang = LANG;
    document.documentElement.lang = LANG;
    document.documentElement.dir = I18N.dir(LANG);
    $('jTema').setAttribute('data-label', T('Tema'));
    var els = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < els.length; i++) els[i].textContent = T(els[i].getAttribute('data-i18n'));
  }

  function draw() {
    applyLang();
    document.body.className = 't-' + (D.mosque.theme || 'hijau') + ' l-' + (urlLayout || D.layout || 'klasik') + (LANG === 'ar' ? ' rtl' : '') + (D.bg ? ' bg-' + D.bg.mode : '');
    drawBg();
    document.title = T('Jadwal Sholat') + ' — ' + D.mosque.name;
    $('mName').textContent = D.mosque.name;
    $('mAddr').textContent = [D.mosque.address, D.city].filter(Boolean).join(' · ');
    $('masehi').textContent = D.masehi;
    $('hijri').textContent = D.hijri;
    var t = D.mosque.runningText || '';
    $('ticker').textContent = t;
    $('ticker').parentNode.style.display = t ? '' : 'none';
    $('ticker').style.animationDuration = Math.max(20, t.length / 4) + 's';

    $('times').innerHTML = KEYS.map(function (k) {
      return '<div class="tile' + (MINOR[k] ? ' minor' : '') + '" id="tile-' + k + '"><small>' + esc(D.names[k]) + '</small><b>' + tileTime(D.today[k]) + '</b></div>';
    }).join('');

    var fri = isFridayView();
    slideKey = ''; // tampilan dipilih ulang oleh showSlide() pada tick berikutnya
    var nf = D.nextFriday;
    if (fri) {
      $('jDate').textContent = fmtDate(nf.date);
      $('jKhatib').textContent = nf.khatib || '';
      $('jImam').textContent = nf.imam || '';
      $('jMuadzin').textContent = nf.muadzin || '';
      $('jKhatib').parentNode.style.display = nf.khatib ? '' : 'none';
      $('jImam').parentNode.style.display = nf.imam ? '' : 'none';
      $('jMuadzin').parentNode.style.display = nf.muadzin ? '' : 'none';
      $('jTema').textContent = nf.tema || '';
      var m = nf.date.split('-');
      $('jMonth').textContent = T('Jadwal Khotbah {month}', { month: I18N.month(+m[1] - 1, LANG) + ' ' + m[0] });
      var filled = [];
      for (var fi = 0; fi < D.monthFridays.length; fi++) if (hasKhotbah(D.monthFridays[fi])) filled.push(D.monthFridays[fi]);
      $('jList').innerHTML = filled.map(function (f) {
        var cls = f.date === nf.date ? 'today' : f.date < nf.date ? 'past' : '';
        return '<li class="' + cls + '">' + fmtDate(f.date) + (f.khatib ? ' — ' + esc(f.khatib) : '') +
          (f.tema ? '<small>' + esc(f.tema) + '</small>' : '') + '</li>';
      }).join('');
      // Daftar bulan ini hanya tampil bila ada Jumat lain yang sudah terisi
      $('jumat').className = 'jumat' + (filled.length > 1 ? '' : ' solo');
    } else {
      var mini = $('fridayMini');
      if (hasKhotbah(nf)) {
        mini.hidden = false;
        mini.innerHTML = '<small>' + esc(D.names.jumat) + (LANG === 'ar' ? '، ' : ', ') + fmtDate(nf.date) + '</small>' + roleLines(nf, '<br>');
      } else mini.hidden = true;
    }
    tick();
  }

  function tick() {
    if (!D) return;
    var w = wall();
    $('clock').firstChild.nodeValue = clockText(w);
    $('sec').textContent = ':' + pad(w.getUTCSeconds()) + ampm(w);
    var day = wallYmd(w);
    if (lastDay && day !== lastDay) { lastDay = day; return load(); }
    lastDay = day;
    // Selesai sholat Jumat -> kembali ke tampilan biasa (tanpa menunggu muat ulang)
    var fv = isFridayView();
    if (lastFri !== null && fv !== lastFri) { lastFri = fv; return draw(); }
    lastFri = fv;

    var nowS = w.getUTCHours() * 3600 + w.getUTCMinutes() * 60 + w.getUTCSeconds();
    var next = null, cur = null;
    for (var i = 0; i < PRAYERS.length; i++) {
      var s = toMin(D.today[PRAYERS[i]]) * 60;
      if (s > nowS) { next = { k: PRAYERS[i], s: s, t: D.today[PRAYERS[i]] }; break; }
      cur = PRAYERS[i];
    }
    if (!next) next = { k: 'fajr', s: toMin(D.tomorrow.fajr) * 60 + 86400, t: D.tomorrow.fajr, besok: true };
    var diff = next.s - nowS;
    var cd = pad(Math.floor(diff / 3600)) + ':' + pad(Math.floor(diff % 3600 / 60)) + ':' + pad(diff % 60);
    var name = D.names[next.k];
    $('nextName').textContent = name;
    $('count').textContent = cd;
    $('nextAt').textContent = T(next.besok ? 'Besok' : 'Pukul') + ' ' + TM(next.t);
    // Kemajuan dari waktu sholat sebelumnya ke berikutnya (dipakai tata letak "cincin")
    var prevS = cur ? toMin(D.today[cur]) * 60 : toMin(D.today.isha) * 60 - 86400;
    var p = Math.max(0, Math.min(100, (nowS - prevS) / Math.max(1, next.s - prevS) * 100));
    document.body.style.setProperty('--p', p.toFixed(2));
    $('jNextName').textContent = name;
    $('jCount').textContent = cd;

    drawPhase(w, nowS, cd);
    rotate(diff);

    for (var j = 0; j < KEYS.length; j++) {
      var el = $('tile-' + KEYS[j]);
      if (!el) continue;
      el.className = 'tile' + (MINOR[KEYS[j]] ? ' minor' : '') + (KEYS[j] === next.k && !next.besok ? ' next' : '') + (KEYS[j] === cur ? ' now' : '');
    }
  }

  // Fase jeda sholat dihitung dari jam (sama dengan aplikasi). ?mode=iqamah|khotbah|sholat untuk pratinjau.
  function currentPhase(nowS) {
    if (PHASE_MODES[mode]) {
      var fake = { key: 'dhuhr', jumat: mode === 'khotbah' };
      return { w: fake, phase: mode, left: mode === 'sholat' ? 0 : 754, iqamah: '12:03', end: '12:18' };
    }
    var list = D.iqamah || [];
    for (var i = 0; i < list.length; i++) {
      var w = list[i], a = toMin(w.adzan) * 60, q = toMin(w.iqamah) * 60, e = toMin(w.end) * 60;
      if (nowS >= a && nowS < e) {
        var ph = nowS < q ? (w.jumat ? 'khotbah' : 'iqamah') : 'sholat';
        return { w: w, phase: ph, left: (ph === 'sholat' ? e : q) - nowS, iqamah: w.iqamah, end: w.end };
      }
    }
    return null;
  }

  function drawPhase(w, nowS) {
    var p = currentPhase(nowS);
    var el = $('phase');
    if (!p) { el.hidden = true; return; }
    el.hidden = false;
    el.className = 'phase ' + p.phase;
    $('phClock').textContent = clockText(w) + ampm(w);
    var left = Math.max(0, p.left);
    var pn = p.w.jumat ? D.names.jumat : D.names[p.w.key];
    var mmss = pad(Math.floor(left / 60)) + ':' + pad(left % 60);
    if (p.phase === 'iqamah') {
      $('phTitle').textContent = T('Menuju Iqamah {prayer}', { prayer: pn });
      $('phCount').textContent = mmss;
      $('phSub').innerHTML = esc(T('Luruskan dan rapatkan shaf')) + ' &middot; ' + esc(T('Matikan atau senyapkan HP'));
    } else if (p.phase === 'khotbah') {
      var nf = D.nextFriday || {};
      $('phTitle').textContent = T('Khotbah Jumat sedang berlangsung');
      $('phCount').textContent = mmss;
      var roles = roleLines(nf, ' ');
      $('phSub').innerHTML = (roles ? '<div class="ph-roles">' + roles + '</div>' : '') + esc(T('Mohon tenang dan tidak berbicara')) + ' &middot; ' + esc(T('iqamah pukul {time}', { time: TM(p.iqamah) }));
    } else {
      $('phTitle').textContent = T('Sholat {prayer} sedang berlangsung', { prayer: pn });
      $('phCount').textContent = '';
      $('phSub').textContent = T('Mohon tenang');
    }
  }

  // ---------- Slide bergantian: jadwal -> kas -> poster ----------
  function rupiah(n) { return I18N.money(n, D.kas && D.kas.currency, LANG); }
  function slideList() {
    var sl = D.slides || {}, list = [{ t: 'main', s: sl.mainSeconds || 30 }];
    if (D.kas) list.push({ t: 'kas', s: sl.kasSeconds || 15 });
    var ps = sl.posters || [];
    for (var i = 0; i < ps.length; i++) list.push({ t: 'poster', s: sl.posterSeconds || 12, p: ps[i] });
    return list;
  }
  function rotate(secsToPrayer) {
    var sl = D.slides || {};
    var list = slideList();
    var forced = mode === 'poster' ? 'poster' : mode === 'kas' ? 'kas' : '';
    var pause = !sl.enabled || list.length < 2 || (sl.pauseBeforeMin && secsToPrayer <= sl.pauseBeforeMin * 60);
    var cur;
    if (forced) {
      for (var i = 0; i < list.length; i++) if (list[i].t === forced) { cur = list[i]; break; }
      cur = cur || list[0];
    } else if (pause) {
      cur = list[0]; slideIdx = 0; slideStart = Date.now();
    } else {
      if (slideIdx >= list.length) slideIdx = 0;
      if (Date.now() - slideStart >= list[slideIdx].s * 1000) { slideIdx = (slideIdx + 1) % list.length; slideStart = Date.now(); }
      cur = list[slideIdx];
    }
    showSlide(cur);
  }
  // Gambar latar pilihan pengurus: samar di atas latar tema, atau mengganti latar tema sepenuhnya.
  var bgUrl = '';
  function drawBg() {
    var el = $('bgLayer');
    if (!D.bg) { el.hidden = true; bgUrl = ''; return; }
    if (D.bg.url !== bgUrl) { bgUrl = D.bg.url; el.style.backgroundImage = 'url("' + bgUrl + '")'; }
    el.style.opacity = String(D.bg.opacity / 100);
    el.hidden = false;
  }
  function posterMode(on) {
    var h = document.documentElement;
    h.className = h.className.replace(/ ?poster-(on|full)/g, '') + (on ? ' poster-on' : '') + (on && D.slides && D.slides.posterFull ? ' poster-full' : '');
  }
  function showSlide(s) {
    posterMode(s.t === 'poster');
    var key = s.t + (s.p ? s.p.id : '');
    if (key === slideKey) return;
    slideKey = key;
    var fri = isFridayView();
    $('normal').hidden = !(s.t === 'main' && !fri);
    $('jumat').hidden = !(s.t === 'main' && fri);
    $('slidePoster').hidden = s.t !== 'poster';
    $('slideKas').hidden = s.t !== 'kas';
    var el = s.t === 'poster' ? $('slidePoster') : s.t === 'kas' ? $('slideKas') : $(fri ? 'jumat' : 'normal');
    el.className = el.className.replace(/ ?fade-in/g, '');
    void el.offsetWidth;
    el.className += ' fade-in';
    if (s.t === 'poster') {
      $('posterImg').src = s.p.url;
      $('posterBg').style.backgroundImage = 'url("' + s.p.url + '")';
    }
    if (s.t === 'kas') drawKas();
  }
  function drawKas() {
    var k = D.kas;
    if (!k) return;
    $('kasLabel').textContent = kasLabel(k);
    $('kasAwal').textContent = rupiah(k.saldoAwal);
    $('kasMasuk').textContent = '+ ' + rupiah(k.masuk);
    $('kasKeluar').textContent = '− ' + rupiah(k.keluar);
    $('kasAkhir').textContent = rupiah(k.saldoAkhir);
    $('kasList').innerHTML = k.recent.map(function (r) {
      var p = r.date.split('-');
      return '<li><span>' + (+p[2]) + ' ' + I18N.monthShort(+p[1] - 1, LANG) + '</span><span>' + esc(r.desc) + '</span><span class="v ' + (r.type === 'out' ? 'out' : '') + '">' +
        (r.type === 'out' ? '− ' : '+ ') + rupiah(r.amount) + '</span></li>';
    }).join('') || '<li><span></span><span>' + esc(T('Belum ada transaksi pada periode ini.')) + '</span></li>';
  }

  function kasLabel(k) {
    if (!k.start) return k.label;
    var a = k.start.split('-'), b = k.end.split('-');
    if (k.period === 'bulan') return I18N.month(+a[1] - 1, LANG) + ' ' + a[0];
    return T('Pekan') + ' ' + (+a[2]) + (a[1] !== b[1] ? ' ' + I18N.monthShort(+a[1] - 1, LANG) : '') + ' – ' + (+b[2]) + ' ' + I18N.monthShort(+b[1] - 1, LANG) + ' ' + b[0];
  }

  load();
  setInterval(tick, 1000);
  setInterval(load, 60000);
})();
