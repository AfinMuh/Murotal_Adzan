// Penyimpanan data aplikasi dalam satu file JSON (ditulis atomik).
const fs = require('fs');
const path = require('path');

const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

function defaults() {
  const adzan = {};
  for (const p of PRAYERS) adzan[p] = { enabled: true, file: '', volume: 100 };
  return {
    mosque: {
      name: 'Masjid Al-Ikhlas',
      address: 'Jl. Contoh No. 1',
      runningText: 'Mohon matikan atau senyapkan HP saat sholat berjamaah. Jagalah kebersihan masjid.',
      theme: 'hijau',
    },
    location: {
      city: 'Jakarta',
      country: 'ID', // kode negara ISO (dari pencarian kota)
      timezone: 'Asia/Jakarta', // zona waktu lokasi (untuk peringatan bila jam PC beda zona)
      configured: false, // true setelah lokasi diatur pengguna
      lat: -6.2088,
      lon: 106.8456,
      method: 'KEMENAG',
      madhab: 'shafi',
      highLat: 'auto', // aturan lintang tinggi: auto | middle | seventh | angle
      adjustments: { fajr: 2, sunrise: -2, dhuhr: 2, asr: 2, maghrib: 2, isha: 2 },
      imsakMinutes: 10,
      hijriOffset: 0,
    },
    adzan: {
      defaultFile: '',
      prayers: adzan,
      jumatDhuhr: true, // putar adzan dzuhur juga pada hari Jumat
    },
    murotal: {
      playlist: [], // [{path, title}]
      loop: true,
      shuffle: false,
      volume: 80,
      autoStart: false,
      resumeAfterInterrupt: true,
    },
    iqamah: {
      enabled: true,
      bellFile: '', // bel/penanda iqamah (opsional)
      bellVolume: 100,
      showOnScreen: true,
      prayers: {
        fajr: { enabled: true, iqamah: 15, sholat: 10 }, dhuhr: { enabled: true, iqamah: 10, sholat: 10 }, asr: { enabled: true, iqamah: 10, sholat: 10 },
        maghrib: { enabled: true, iqamah: 7, sholat: 10 }, isha: { enabled: true, iqamah: 10, sholat: 10 }, jumat: { enabled: true, iqamah: 30, sholat: 15 },
      },
    },
    schedules: [],
    // Slide di layar publik: jadwal -> laporan kas -> poster -> kembali ke jadwal
    slides: {
      enabled: true,
      mainSeconds: 30,
      kasSeconds: 15,
      posterSeconds: 12,
      pauseBeforeMin: 10, // menjelang adzan: slide berhenti, tampil hitung mundur
      posterFull: false, // poster memenuhi layar (jam & waktu sholat disembunyikan selama poster tampil)
      posters: [], // [{id, file (disalin ke folder data/posters), title, from, to, enabled, added}]
    },
    kas: {
      enabled: false,
      showOnScreen: true,
      period: 'pekan', // 'pekan' (Jumat-Kamis) | 'bulan'
      currency: 'IDR', // kode mata uang ISO 4217
      openingBalance: 0,
      openingDate: '',
      items: [], // [{id, date, desc, type: 'in'|'out', amount}]
    },
    khotbah: {}, // { 'YYYY-MM-DD': {khatib, imam, muadzin, tema, catatan} }
    settings: {
      publicPort: 8787,
      language: 'en', // bahasa aplikasi & panel HP: en | id | ar (bawaan English)
      publicLanguage: 'en', // bahasa layar publik (TV)
      timeFormat: '24', // '24' (16:05) | '12' (4:05 PM)
      appTheme: 'gelap', // tampilan aplikasi PC: gelap | kaca | neon | bento
      publicLayout: 'klasik', // tata letak layar publik: klasik | samping | potret | besar | kisi | minimal | cincin
      audioDeviceId: '', // '' = speaker bawaan sistem
      audioDeviceLabel: '',
      adminEnabled: false, // panel admin lewat HP (jaringan lokal saja)
      adminPort: 8788,
      publicBgEnabled: false, // gambar latar layar publik (opsional)
      publicBgFile: '', // disalin ke folder data/background
      publicBgMode: 'samar', // samar = samar di atas latar tema | penuh = mengganti latar tema
      publicBgOpacity: 25, // kepekatan gambar 5–100 %
      publicBgAdded: 0,
      customHosts: '', // alamat PC tambahan yang ditampilkan (mis. IP publik jaringan hotel), dipisah koma
      adminAllowNets: '', // IP/rentang (CIDR) lain yang boleh membuka panel HP, dipisah koma
      adminPin: null, // {salt, hash} — tidak pernah disimpan dalam bentuk asli
      closeToTray: true,
      autoLaunch: false,
      tunnelEnabled: false,
      cloudflaredPath: '',
      fadeMs: 800,
      autoUpdate: true,
      updateUrl: '', // kosong = pakai sumber bawaan (package.json "suaraUpdate")
    },
  };
}

function deepMerge(base, over) {
  if (Array.isArray(base) || Array.isArray(over)) return over === undefined ? base : over;
  if (base && typeof base === 'object' && over && typeof over === 'object') {
    const out = { ...base };
    for (const k of Object.keys(over)) out[k] = deepMerge(base[k], over[k]);
    return out;
  }
  return over === undefined ? base : over;
}

/** Data lama (bawaannya dulu bahasa Indonesia) yang belum menyimpan pilihan bahasa tetap berbahasa Indonesia. */
function keepOldLanguage(saved) {
  if (!saved || !Object.keys(saved).length) return;
  saved.settings = saved.settings || {};
  if (!saved.settings.language) saved.settings.language = 'id';
  if (!saved.settings.publicLanguage) saved.settings.publicLanguage = saved.settings.language;
}

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'data.json');
    fs.mkdirSync(dir, { recursive: true });
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      if (fs.existsSync(this.file)) {
        // Simpan salinan file rusak, jangan dihapus.
        try { fs.copyFileSync(this.file, this.file + '.rusak-' + Date.now()); } catch {}
      }
    }
    this.isNew = !Object.keys(saved).length;
    // Data lama (sebelum ada penanda): lokasinya memang sudah diatur pengguna.
    if (saved.location && saved.location.configured === undefined) saved.location.configured = true;
    keepOldLanguage(saved);
    this.data = deepMerge(defaults(), saved);
    this.listeners = [];
    this.save();
  }
  get() { return this.data; }
  set(key, value) {
    this.data[key] = value;
    this.save();
    this.listeners.forEach((fn) => fn(key));
  }
  /** Ganti semua data (impor). Kunci yang hilang diisi nilai bawaan. Salinan lama disimpan dulu. */
  replaceAll(obj) {
    try { fs.copyFileSync(this.file, this.file.replace(/\.json$/, '') + '.sebelum-impor-' + Date.now() + '.json'); } catch {}
    if (obj && obj.location && obj.location.configured === undefined) obj.location.configured = true;
    keepOldLanguage(obj);
    this.data = deepMerge(defaults(), obj);
    this.save();
    Object.keys(this.data).forEach((k) => this.listeners.forEach((fn) => fn(k)));
  }
  onChange(fn) { this.listeners.push(fn); }
  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store, PRAYERS, defaults };
