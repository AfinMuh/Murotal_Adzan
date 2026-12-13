// Mesin pemutar 3 level. Level lebih tinggi menyela level lebih rendah;
// setelah selesai, level lebih rendah dilanjutkan dari posisi terakhir.
//   1 = Murotal (paling rendah) · 2 = Jadwal · 3 = Adzan (paling tinggi)
const LEVEL_NAME = { get 1() { return I18N.t('Murotal'); }, get 2() { return I18N.t('Jadwal'); }, get 3() { return I18N.t('Adzan'); } };

function toFileUrl(p) {
  if (/^(https?|file):/i.test(p)) return p;
  let s = p.replace(/\\/g, '/');
  if (!s.startsWith('/')) s = '/' + s; // C:/... -> /C:/...
  return 'file://' + s.split('/').map((seg, i) => (i === 1 && /^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg))).join('/');
}

function baseName(p) {
  return String(p).split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
}

class Channel {
  constructor(level, el) {
    this.level = level;
    this.el = el;
    this.queue = [];
    this.idx = 0;
    this.active = false;
    this.held = false; // dijeda oleh pengguna
    this.loaded = false;
    this.title = '';
    this.errors = 0;
    this.fadeTimer = null;
  }
  get item() { return this.queue[this.idx]; }
  get playing() { return !this.el.paused && !this.el.ended; }
}

class Player {
  constructor(elements, { getFadeMs, getMasterVolume, onChange, onLog }) {
    this.ch = { 1: new Channel(1, elements[1]), 2: new Channel(2, elements[2]), 3: new Channel(3, elements[3]) };
    this.getFadeMs = getFadeMs;
    this.getMasterVolume = getMasterVolume || (() => 1);
    this.onChange = onChange || (() => {});
    this.onLog = onLog || (() => {});
    this.murotalOpts = { loop: true, shuffle: false, volume: 80, resumeAfterInterrupt: true };
    this.top = 0;
    this.quiet = false; // jeda sholat: hanya level 3 (adzan/bel iqamah) yang boleh berbunyi
    for (const c of Object.values(this.ch)) {
      c.el.addEventListener('ended', () => this.next(c.level, true));
      c.el.addEventListener('error', () => this.handleError(c));
      c.el.addEventListener('timeupdate', () => this.onChange(this.state()));
      c.el.addEventListener('loadedmetadata', () => this.onChange(this.state()));
      c.el.preload = 'auto';
    }
  }

  // ---------- API publik ----------
  trigger(level, payload) {
    const c = this.ch[level];
    const items = (payload.items || []).filter((x) => x && x.path);
    if (!items.length) return;
    if (c.active && level > 1) {
      c.queue.push(...items); // antre setelah yang sedang diputar
      this.onLog(I18N.t('{level} "{title}" masuk antrean', { level: LEVEL_NAME[level], title: payload.title }));
    } else {
      this.pauseEl(c, 0);
      c.queue = items;
      c.idx = 0;
      c.loaded = false;
      c.title = payload.title || LEVEL_NAME[level];
      c.active = true;
      c.held = false;
      c.errors = 0;
      this.onLog(I18N.t('Mulai {level}: {title}', { level: LEVEL_NAME[level], title: c.title }));
    }
    this.arbitrate();
  }

  startMurotal(playlist, opts, startIndex = 0) {
    this.murotalOpts = { ...this.murotalOpts, ...opts };
    let items = playlist.map((p) => ({ path: p.path, title: p.title || baseName(p.path), volume: this.murotalOpts.volume }));
    if (this.murotalOpts.shuffle) items = shuffle(items);
    const c = this.ch[1];
    this.pauseEl(c, 0);
    c.queue = items;
    c.idx = Math.min(startIndex, Math.max(items.length - 1, 0));
    c.loaded = false;
    c.title = LEVEL_NAME[1];
    c.active = items.length > 0;
    c.held = false;
    c.errors = 0;
    this.arbitrate();
  }

  updateMurotalOpts(opts) {
    this.murotalOpts = { ...this.murotalOpts, ...opts };
    const c = this.ch[1];
    c.queue.forEach((it) => (it.volume = this.murotalOpts.volume));
    if (c.playing && this.top === 1) c.el.volume = this.targetVolume(c);
  }

  /** Jeda sholat aktif/nonaktif. Saat aktif murotal & jadwal ditahan, lalu lanjut setelahnya. */
  setQuiet(on) {
    on = !!on;
    if (on === this.quiet) return;
    this.quiet = on;
    this.onLog(I18N.t(on ? 'Jeda sholat dimulai — murotal & jadwal ditahan' : 'Jeda sholat selesai'));
    this.arbitrate();
  }

  togglePause(level) {
    const c = this.ch[level];
    if (!c.active) return;
    c.held = !c.held;
    this.arbitrate();
  }

  next(level, natural = false) {
    const c = this.ch[level];
    if (!c.active) return;
    if (natural) c.errors = 0;
    c.idx++;
    c.loaded = false;
    if (c.idx >= c.queue.length) {
      if (level === 1 && this.murotalOpts.loop && c.queue.length) {
        c.idx = 0;
        if (this.murotalOpts.shuffle) c.queue = shuffle(c.queue);
      } else {
        this.onLog(I18N.t('Selesai {level}: {title}', { level: LEVEL_NAME[level], title: c.title }));
        this.clear(c);
      }
    }
    this.arbitrate();
  }

  prev(level) {
    const c = this.ch[level];
    if (!c.active) return;
    if (c.el.currentTime > 3) { c.el.currentTime = 0; return; }
    c.idx = (c.idx - 1 + c.queue.length) % c.queue.length;
    c.loaded = false;
    this.arbitrate();
  }

  stop(level) {
    const c = this.ch[level];
    if (c.active) this.onLog(I18N.t('Dihentikan: {level} {title}', { level: LEVEL_NAME[level], title: c.title }));
    this.clear(c);
    this.arbitrate();
  }

  stopAll() { [3, 2, 1].forEach((l) => this.clear(this.ch[l])); this.arbitrate(); }

  seek(level, t) { const c = this.ch[level]; if (c.loaded) c.el.currentTime = t; }

  state() {
    const s = { top: this.top, quiet: this.quiet, channels: {} };
    for (const c of Object.values(this.ch)) {
      s.channels[c.level] = {
        active: c.active, held: c.held, title: c.title, idx: c.idx, count: c.queue.length,
        item: c.item ? c.item.title : '', current: c.el.currentTime || 0, duration: c.el.duration || 0,
        playing: c.playing, hasVideo: c.el.videoWidth > 0,
      };
    }
    const t = this.ch[this.top];
    s.title = t ? `${LEVEL_NAME[t.level]}: ${t.item ? t.item.title : ''}` : '';
    return s;
  }

  // ---------- internal ----------
  clear(c) {
    this.pauseEl(c, 0);
    c.active = false;
    c.held = false;
    c.queue = [];
    c.idx = 0;
    c.loaded = false;
    c.title = '';
    c.el.removeAttribute('src');
    c.el.load();
  }

  targetVolume(c) {
    const v = c.item && c.item.volume != null ? c.item.volume : 100;
    return Math.max(0, Math.min(1, (v / 100) * this.getMasterVolume()));
  }

  arbitrate() {
    const top = [3, 2, 1].find((l) => this.ch[l].active && !this.ch[l].held && (!this.quiet || l === 3)) || 0;
    const prevTop = this.top;
    this.top = top;
    for (const c of Object.values(this.ch)) {
      if (c.level === top) continue;
      if (c.playing) {
        // Murotal yang disela: lanjut nanti, atau berhenti jika opsi "lanjutkan" dimatikan.
        if (c.level === 1 && (top > 1 || this.quiet) && !this.murotalOpts.resumeAfterInterrupt && !c.held) {
          this.clear(c);
        } else {
          this.pauseEl(c, top > c.level || this.quiet ? this.getFadeMs() : 0);
        }
      }
    }
    if (top) {
      const c = this.ch[top];
      if (!c.loaded) {
        c.el.src = toFileUrl(c.item.path);
        c.loaded = true;
      }
      // kembali setelah disela / setelah jeda sholat -> naikkan volume perlahan
      const resumed = (prevTop !== top && prevTop > top) || (c.loaded && c.el.currentTime > 0 && !c.playing);
      this.playEl(c, resumed ? this.getFadeMs() : Math.min(300, this.getFadeMs()));
    }
    this.onChange(this.state());
  }

  playEl(c, fadeMs) {
    clearInterval(c.fadeTimer);
    const target = this.targetVolume(c);
    if (c.playing) { // sudah berbunyi (mis. sempat mulai fade-out): naikkan lagi tanpa jeda
      this.fade(c, target, Math.max(fadeMs, 200));
      return;
    }
    c.el.volume = fadeMs > 0 ? 0 : target;
    const p = c.el.play();
    if (p && p.catch) p.catch((e) => { if (e.name !== 'AbortError') this.handleError(c, e); });
    if (fadeMs > 0) this.fade(c, target, fadeMs);
  }

  pauseEl(c, fadeMs) {
    clearInterval(c.fadeTimer);
    if (!c.playing) return;
    if (!fadeMs) { c.el.pause(); return; }
    this.fade(c, 0, fadeMs, () => c.el.pause());
  }

  fade(c, target, ms, done) {
    clearInterval(c.fadeTimer);
    const start = c.el.volume;
    const t0 = performance.now();
    c.fadeTimer = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      c.el.volume = Math.max(0, Math.min(1, start + (target - start) * k));
      if (k >= 1) { clearInterval(c.fadeTimer); done && done(); }
    }, 30);
  }

  handleError(c, e) {
    if (!c.active || !c.loaded) return;
    const it = c.item;
    this.onLog(I18N.t('Gagal memutar "{file}"', { file: it ? it.path : '?' }) + (e && e.message ? ': ' + e.message : ''), true);
    c.errors++;
    if (c.errors >= c.queue.length) { this.onLog(I18N.t('Semua file {level} gagal diputar — dihentikan.', { level: LEVEL_NAME[c.level] }), true); this.clear(c); this.arbitrate(); return; }
    setTimeout(() => this.next(c.level), 300);
  }
}

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}

window.Player = Player;
window.LEVEL_NAME = LEVEL_NAME;
window.baseName = baseName;
