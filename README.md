# Suara Masjid

Aplikasi PC (Windows & Linux) untuk memutar audio masjid secara otomatis, dengan 3 level prioritas:

| Level | Fitur | Perilaku |
|---|---|---|
| 1 (terendah) | **Murotal** — playlist .mp3/.wav/.mp4 | Berulang/acak; dijeda otomatis saat level lebih tinggi bunyi, lalu dilanjutkan dari posisi terakhir |
| 2 | **Jadwal audio** | Jam tetap atau relatif waktu sholat (mis. tarhim 15 menit sebelum Subuh); setiap hari / tanggal tertentu / rentang tanggal; bisa dibatasi hari (mis. Senin & Jumat 05:00) |
| 3 (tertinggi) | **Adzan** otomatis | Waktu sholat dihitung offline dari lokasi (default Kemenag RI); file adzan bisa dipasang sendiri per waktu |

Ada juga **layar jadwal sholat publik** (`http://IP-PC:8787`) untuk TV/HP di jaringan yang sama. Halaman ini hanya bisa dibaca dan otomatis berganti ke **tampilan khusus Jumat** (khatib, imam, muadzin, tema, dan jadwal khotbah sebulan). Jadwal khotbah bisa diisi untuk bulan-bulan ke depan. URL internet bisa dibuat lewat Cloudflare Quick Tunnel (opsional, perlu `cloudflared`).

## Instal
- **Windows**: `Suara-Masjid-Setup-1.0.0.exe` (installer) atau `Suara-Masjid-Portable-1.0.0.exe` (tanpa instal).
- **Linux**: `Suara-Masjid-1.0.0-x86_64.AppImage` (`chmod +x` lalu jalankan), `Suara-Masjid-1.0.0-amd64.deb` (`sudo apt install ./…deb`), atau `.tar.gz`.

Installer belum ditandatangani, jadi Windows SmartScreen mungkin memberi peringatan ("More info → Run anyway"). Izinkan juga akses jaringan di firewall agar TV/HP bisa membuka layar publik.

## Catatan
- Zona waktu mengikuti jam komputer, jadi pastikan jam & zona waktu PC benar.
- File audio diputar dari lokasi aslinya (tidak disalin).
- Tombol ✕ menyembunyikan aplikasi ke tray; aplikasi tetap berjalan. Keluar lewat menu tray.

## Pengembangan
```
npm install
npm start              # jalankan
npm run dist:win       # build .exe (di Windows)
npm run dist:linux     # build Linux (di Linux, atau via Docker electronuserland/builder:20)
```
Uji otomatis: set `SUARA_SELFTEST=1`, `SUARA_SELFTEST_DIR`, `SUARA_MEDIA`, `SUARA_OUT` lalu jalankan `npx electron .`.
