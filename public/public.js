// Layar publik jadwal sholat. Ditulis dengan JavaScript sederhana agar jalan di browser TV lama.
(function () {
  var KEYS = ['imsak', 'fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
  var PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  var MINOR = { imsak: 1, sunrise: 1 };
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var PHASE_MODES = { iqamah: 1, khotbah: 1, sholat: 1 };
  var mode = (location.search.match(/mode=(\w+)/) || [])[1]; // ?mode=jumat / ?mode=biasa untuk pratinjau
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

  function isFridayView() {
    if (mode === 'jumat' || mode === 'khotbah') return true;
    if (mode === 'biasa') return false;
    return D && D.isFriday;
  }

  function fmtDate(ymd) {
    var p = ymd.split('-');
    return +p[2] + ' ' + BULAN[+p[1] - 1] + ' ' + p[0];
  }

  function draw() {
    document.body.className = 't-' + (D.mosque.theme || 'hijau');
    document.title = 'Jadwal Sholat — ' + D.mosque.name;
    $('mName').textContent = D.mosque.name;
    $('mAddr').textContent = [D.mosque.address, D.city].filter(Boolean).join(' · ');
    $('masehi').textContent = D.masehi;
    $('hijri').textContent = D.hijri;
    var t = D.mosque.runningText || '';
    $('ticker').textContent = t;
    $('ticker').parentNode.style.display = t ? '' : 'none';
    $('ticker').style.animationDuration = Math.max(20, t.length / 4) + 's';

    $('times').innerHTML = KEYS.map(function (k) {
      return '<div class="tile' + (MINOR[k] ? ' minor' : '') + '" id="tile-' + k + '"><small>' + esc(D.names[k]) + '</small><b>' + D.today[k] + '</b></div>';
    }).join('');

    var fri = isFridayView();
    $('jumat').hidden = !fri;
    $('normal').hidden = fri;
    var nf = D.nextFriday;
    if (fri) {
      $('jDate').textContent = fmtDate(nf.date);
      $('jKhatib').textContent = nf.khatib || 'Belum ditentukan';
      $('jImam').textContent = nf.imam || '–';
      $('jMuadzin').textContent = nf.muadzin || '–';
      $('jTema').textContent = nf.tema || '';
      var m = nf.date.split('-');
      $('jMonth').textContent = 'Jadwal Khotbah ' + BULAN[+m[1] - 1] + ' ' + m[0];
      $('jList').innerHTML = D.monthFridays.map(function (f) {
        var cls = f.date === nf.date ? 'today' : f.date < nf.date ? 'past' : '';
        return '<li class="' + cls + '">' + fmtDate(f.date) + ' — ' + esc(f.khatib || 'belum ditentukan') +
          (f.tema ? '<small>' + esc(f.tema) + '</small>' : '') + '</li>';
      }).join('');
    } else {
      var mini = $('fridayMini');
      if (nf.khatib || nf.tema) {
        mini.hidden = false;
        mini.innerHTML = '<small>Jumat, ' + fmtDate(nf.date) + '</small>Khatib: <b>' + esc(nf.khatib || '–') + '</b>' +
          (nf.imam ? '<br>Imam: ' + esc(nf.imam) : '') + (nf.tema ? '<br><i>' + esc(nf.tema) + '</i>' : '');
      } else mini.hidden = true;
    }
    tick();
  }

  function tick() {
    if (!D) return;
    var w = wall();
    $('clock').firstChild.nodeValue = pad(w.getUTCHours()) + ':' + pad(w.getUTCMinutes());
    $('sec').textContent = ':' + pad(w.getUTCSeconds());
    var day = wallYmd(w);
    if (lastDay && day !== lastDay) { lastDay = day; return load(); }
    lastDay = day;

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
    $('nextAt').textContent = (next.besok ? 'Besok ' : 'Pukul ') + next.t;
    $('jNextName').textContent = name;
    $('jCount').textContent = cd;

    drawPhase(w, nowS, cd);

    for (var j = 0; j < KEYS.length; j++) {
      var el = $('tile-' + KEYS[j]);
      if (!el) continue;
      el.className = 'tile' + (MINOR[KEYS[j]] ? ' minor' : '') + (KEYS[j] === next.k && !next.besok ? ' next' : '') + (KEYS[j] === cur ? ' now' : '');
    }
  }

  // Fase jeda sholat dihitung dari jam (sama dengan aplikasi). ?mode=iqamah|khotbah|sholat untuk pratinjau.
  function currentPhase(nowS) {
    if (PHASE_MODES[mode]) {
      var fake = { name: mode === 'khotbah' ? 'Jumat' : D.names.dhuhr, jumat: mode === 'khotbah' };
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
    $('phClock').textContent = pad(w.getUTCHours()) + ':' + pad(w.getUTCMinutes());
    var left = Math.max(0, p.left);
    var mmss = pad(Math.floor(left / 60)) + ':' + pad(left % 60);
    if (p.phase === 'iqamah') {
      $('phTitle').textContent = 'Menuju Iqamah ' + p.w.name;
      $('phCount').textContent = mmss;
      $('phSub').innerHTML = 'Luruskan dan rapatkan shaf &middot; Matikan atau senyapkan HP';
    } else if (p.phase === 'khotbah') {
      var nf = D.nextFriday || {};
      $('phTitle').textContent = 'Khotbah Jumat sedang berlangsung';
      $('phCount').textContent = mmss;
      $('phSub').innerHTML = (nf.khatib ? 'Khatib: <b>' + esc(nf.khatib) + '</b><br>' : '') + 'Mohon tenang dan tidak berbicara &middot; iqamah pukul ' + p.iqamah;
    } else {
      $('phTitle').textContent = 'Sholat ' + p.w.name + ' sedang berlangsung';
      $('phCount').textContent = '';
      $('phSub').textContent = 'Mohon tenang';
    }
  }

  load();
  setInterval(tick, 1000);
  setInterval(load, 60000);
})();
