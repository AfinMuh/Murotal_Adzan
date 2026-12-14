# Mihrab

<img src="assets/logo.svg" width="96" alt="Mihrab" />

*(sebelumnya bernama Suara Masjid — data dan pengaturan lama tetap dipakai setelah update)*

Aplikasi PC (Windows & Linux) untuk memutar audio masjid secara otomatis, dengan 3 level prioritas:

| Level | Fitur | Perilaku |
|---|---|---|
| 1 (terendah) | **Murotal** — playlist .mp3/.wav/.mp4 | Berulang/acak; dijeda otomatis saat level lebih tinggi bunyi, lalu dilanjutkan dari posisi terakhir |
| 2 | **Jadwal audio** | Jam tetap atau relatif waktu sholat (mis. tarhim 15 menit sebelum Subuh); setiap hari / tanggal tertentu / rentang tanggal; bisa dibatasi hari (mis. Senin & Jumat 05:00) |
| 3 (tertinggi) | **Adzan** otomatis | Waktu sholat dihitung offline dari lokasi masjid di mana pun di dunia; file adzan bisa dipasang sendiri per waktu |

**Jeda iqamah & mode sholat**: setelah adzan, murotal & jadwal ditahan sampai sholat selesai, lalu dilanjutkan otomatis. Jadwal yang jatuh di dalam jeda ditunda. Menit adzan→iqamah dan lama sholat diatur per waktu (Jumat: adzan→khotbah→iqamah). Ada bel iqamah opsional, dan tombol "Akhiri jeda" kalau sholat selesai lebih cepat.

**Keandalan**:
- Kartu *Kesehatan sistem* di Beranda. Pemeriksaan berjalan saat aplikasi dibuka, tiap 6 jam, dan setelah PC bangun dari tidur. Yang dicek:
  - file adzan hilang atau rusak (dicoba diputar sungguhan)
  - file murotal/jadwal/poster yang hilang
  - jam PC dibanding jam internet (NTP)
  - speaker pilihan terlepas
  - PC sempat tidur, beserta adzan yang terlewat
  - server mati
  - disk hampir penuh
- Masalah baru memunculkan notifikasi Windows dan juga tampil di panel HP.
- Pilih speaker/output suara di Pengaturan, dilengkapi tombol tes. Bila speaker itu dicabut, suara otomatis pindah ke speaker bawaan.
- *Riwayat* kejadian tersimpan di disk (`riwayat.log` di folder data): adzan/jadwal yang diputar, file gagal, tidur/bangun, crash.
- Bila tampilan aplikasi crash atau macet, aplikasi memuat ulang sendiri.

**Panel admin lewat HP**: Pengaturan → Panel admin lewat HP → buat PIN (6–12 angka) lalu pindai kode QR dengan HP yang tersambung ke Wi-Fi masjid. Dari HP pengurus bisa memutar/menjeda murotal, menghentikan suara, mengakhiri jeda sholat, menyalakan/mematikan & memutar jadwal, mengubah teks berjalan, mengisi jadwal khotbah, mencatat kas, dan mengunggah poster dari galeri/kamera. Panel berjalan di port 8788, hanya menerima jaringan lokal/Tailscale (tidak lewat URL publik internet), dan terkunci 5 menit setelah 5 kali salah PIN.

**Slide poster & kas masjid**: layar publik bergantian menampilkan jadwal → laporan kas (pekanan Jumat–Kamis atau bulanan) → poster (gambar dengan rentang tanggal tampil). Slide berhenti beberapa menit menjelang adzan. Kas dicatat di menu Kas Masjid dan bisa diekspor ke CSV.

**Pilihan bahasa (English / Indonesia / العربية)**: Pengaturan → Umum. Bahasa bawaan instalasi baru adalah **English**; data lama yang sudah dipakai tetap memakai bahasanya.
- *Bahasa aplikasi* mengatur aplikasi PC, menu tray, notifikasi, dan pesan kesehatan. Panel HP mengikuti bahasa ini, tapi tiap HP bisa memilih bahasanya sendiri dari menu di pojok atas.
- *Bahasa layar publik* diatur terpisah (juga ada di menu Layar Publik), misalnya aplikasi berbahasa Indonesia sementara TV menampilkan bahasa Arab.
- Bahasa Arab memakai tata letak kanan-ke-kiri. Nama hari, bulan, dan tanggal Hijriah ikut bahasa yang dipilih; angka jam tetap 0–9.

**Dipakai di negara mana saja**:
- *Lokasi*: menu Adzan & Lokasi → **Cari kota** (seluruh dunia, butuh internet sekali saja; yang dikirim hanya nama kota ke layanan gratis Open-Meteo). Setelah itu semua perhitungan berjalan offline. Tanpa internet: pilih kota Indonesia dari daftar, atau isi lintang/bujur manual.
- *Metode perhitungan* dipilih otomatis sesuai negara dan bisa diganti: Kemenag RI, JAKIM, MUIS, Umm al-Qura, Dubai, Kuwait, Qatar, Diyanet (Turki), Teheran, Mesir, Karachi, ISNA, Moonsighting Committee, UOIF (Prancis), Rusia, Aljazair, Maroko, Tunisia, Muslim World League. Koreksi menit (ihtiyath) mengikuti bawaan metode; tombol *Kembalikan ke bawaan metode* tersedia.
- *Lintang tinggi* (Inggris, Skandinavia, Kanada, dll.): aturan Subuh/Isya saat malam pendek bisa dipilih (otomatis / tengah malam / sepertujuh malam / sudut fajar). Di wilayah kutub dipakai lintang aman terdekat; bandingkan dengan jadwal otoritas setempat.
- *Zona waktu*: aplikasi memperingatkan di Beranda bila zona waktu PC tidak sama dengan zona waktu lokasi masjid.
- *Format jam* 24 jam atau 12 jam (AM/PM) — Pengaturan → Umum; berlaku di aplikasi, layar publik, dan panel HP.
- *Mata uang kas*: Kas Masjid → Mata uang (IDR, MYR, SGD, USD, EUR, GBP, SAR, AED, TRY, PKR, INR, EGP, NGN, dan lainnya). Otomatis mengikuti negara saat kota dipilih, selama belum ada transaksi.
- *Instalasi baru* berbahasa English. Di luar Indonesia (menurut negara Windows/Linux), lokasi awal hanya contoh (Makkah) dan Beranda mengingatkan untuk mencari kota masjid.
- Data yang diketik pengurus (nama masjid, teks berjalan, nama khatib, nama jadwal) tidak diterjemahkan.

Ada juga **layar jadwal sholat publik** (`http://IP-PC:8787`) untuk TV/HP di jaringan yang sama. **Satu alamat untuk semua tampilan** — berganti sendiri mengikuti jam:
- biasa: jadwal sholat + hitung mundur ke waktu berikutnya (dan slide kas/poster bila aktif);
- setelah adzan: **menuju iqamah** (hitung mundur besar);
- hari Jumat (bila data khotbah diisi) sampai sholat Jumat selesai: **tampilan Jumat** dengan khatib, imam, muadzin, dan tema — kolom yang kosong tidak ditampilkan; saat khotbah berlangsung semua data itu tampil di layar khotbah;
- **sholat berlangsung**: layar redup.

Jadwal khotbah bisa diisi untuk bulan-bulan ke depan. URL internet bisa dibuat lewat Cloudflare Quick Tunnel (opsional, perlu `cloudflared`).

**Tata letak layar publik** (Layar Publik → Tata letak): *Klasik* (jadwal di bawah), *Daftar di samping*, *TV berdiri (potret)*, dan *Jam besar*. Tiap TV bisa memakai tata letak sendiri dengan menambahkan `?layout=klasik|samping|potret|besar` di akhir alamat.

**Alamat yang dipakai**: menu Layar Publik memberi label tiap alamat — *Wi-Fi / kabel LAN* (pakai ini di TV & HP masjid), *VPN* (mis. Tailscale, untuk perangkat di luar masjid yang memasang VPN yang sama), *Komputer ini saja* (localhost), dan *adaptor virtual* (WSL/Hyper-V/Docker; disembunyikan karena tidak bisa dibuka perangkat lain).

## Instal
Unduh dari halaman **[Releases](https://github.com/AfinMuh/Murotal_Adzan/releases/latest)**:
- **Windows**: `Mihrab-Setup-x.y.z.exe` (installer, **bisa update otomatis**).
- **Linux**: `Mihrab-x.y.z-x86_64.AppImage` (`chmod +x` lalu jalankan) atau `Mihrab-x.y.z-amd64.deb` (`sudo apt install ./…deb`), keduanya bisa update otomatis.

Installer belum ditandatangani, jadi Windows SmartScreen mungkin memberi peringatan ("More info → Run anyway"). Izinkan juga akses jaringan di firewall agar TV/HP bisa membuka layar publik.

## Catatan
- Zona waktu mengikuti jam komputer, jadi pastikan jam & zona waktu PC benar.
- File audio diputar dari lokasi aslinya (tidak disalin).
- Tombol ✕ menyembunyikan aplikasi ke tray; aplikasi tetap berjalan. Keluar lewat menu tray.

## Update otomatis
Aplikasi memeriksa [GitHub Releases](https://github.com/AfinMuh/Murotal_Adzan/releases) tiap 6 jam (pertama kali 1 menit setelah dibuka). Update diunduh di latar belakang, lalu **dipasang saat senggang**: tidak ada audio yang diputar dan tidak ada adzan/jadwal dalam 20 menit ke depan. Aplikasi lalu terbuka lagi dengan sendirinya. Pengaturan & jadwal tidak hilang.
Bisa juga dicek atau dipasang manual di **Pengaturan → Pembaruan aplikasi**. Di sana ada juga kolom alamat server update sendiri, kalau suatu saat tidak memakai GitHub (folder di web yang berisi `latest.yml` + installer).

## Cara merilis versi baru
1. Ubah `"version"` di `package.json` (mis. `1.1.0` → `1.1.1`) lalu commit.
2. Buat & push tag yang sama dengan awalan `v`:
   ```
   git tag v1.1.1
   git push origin main --tags
   ```
3. GitHub Actions (`.github/workflows/release.yml`) otomatis membangun installer .exe + AppImage/.deb dan menerbitkannya di Releases (±10–15 menit). Semua PC yang terpasang akan memperbarui diri sendiri.

Versi tag harus selalu **lebih tinggi** dari versi sebelumnya, dan jangan menghapus file `latest.yml` / `latest-linux.yml` dari Release.

## Pengembangan
```
npm install
npm start              # jalankan
npm run dist:win       # build .exe (di Windows)
npm run dist:linux     # build Linux (di Linux, atau via Docker electronuserland/builder:20)
```
Uji otomatis: set `SUARA_SELFTEST=1`, `SUARA_SELFTEST_DIR`, `SUARA_MEDIA`, `SUARA_OUT` lalu jalankan `npx electron .`.

Terjemahan ada di `src/i18n.js` (satu file untuk aplikasi, layar publik, dan panel HP). Kuncinya adalah kalimat bahasa Indonesia; teks yang belum diterjemahkan tampil dalam bahasa Indonesia. Setelah menambah atau mengubah teks, jalankan `node tools/i18n-check.js` untuk melihat kalimat yang belum punya terjemahan English/Arab.
