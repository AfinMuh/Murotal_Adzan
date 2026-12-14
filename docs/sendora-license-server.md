# Perintah untuk Claude Code: Menu "Lisensi Mihrab" di Sendora

> Dokumen ini ditujukan untuk **Claude Code** yang membuka project **Sendora**
> (`https://sendora.smartiv.tv`). Tugasnya: membuat menu admin untuk menerbitkan
> lisensi aplikasi desktop **Mihrab**, dan API aktivasi di
> `https://sendora.smartiv.tv/mihrab/api/`.
>
> Aplikasi Mihrab (Electron, repo `AfinMuh/Murotal_Adzan`) **sudah** dibuat untuk
> memakai API ini, persis sesuai kontrak di bawah. Jangan ubah nama field, format
> token, atau kode error tanpa mengubah aplikasinya juga.

---

## 1. Tujuan

- Aplikasi Mihrab **tidak bisa dipakai** sebelum diaktifkan dengan kode lisensi
  yang diterbitkan pemilik (admin Sendora).
- Setiap lisensi punya **masa aktif**. Setelah habis, aplikasi terkunci lagi sampai
  diperpanjang.
- Admin bisa **memperpanjang**, **mencabut**, dan **melepas PC** dari sebuah lisensi.
  Perubahan sampai ke aplikasi saat aplikasi mengecek ke server (otomatis tiap
  12 jam, atau tombol "Cek sekarang").

## 2. Sebelum mulai

1. Pelajari dulu struktur project Sendora: framework, cara login admin, database/ORM,
   layout & komponen menu yang sudah ada. **Ikuti konvensi yang sudah ada.**
2. Fitur ini berada di bawah path **`/mihrab/`**:
   - Halaman admin: `/mihrab/` (atau `/mihrab/licenses`). Harus login sebagai admin Sendora.
   - API publik untuk aplikasi: `/mihrab/api/activate`, `/mihrab/api/validate`,
     `/mihrab/api/deactivate`. **Tanpa login** (aplikasi memanggilnya langsung),
     tetapi dengan rate limit.
3. Tambahkan item **"Lisensi Mihrab"** di menu/sidebar admin yang sudah ada.

## 3. Kunci tanda tangan (Ed25519)

Server menandatangani token lisensi dengan **Ed25519**. Aplikasi hanya menyimpan
**public key**, jadi token tidak bisa dipalsukan walau aplikasinya dibongkar.

1. Buat satu pasang kunci **sekali saja**:
   ```bash
   node -e "const c=require('crypto');const k=c.generateKeyPairSync('ed25519');const raw=k.publicKey.export({format:'der',type:'spki'}).subarray(12);console.log('PUBLIC (untuk aplikasi):',raw.toString('base64'));console.log('PRIVATE (simpan di server):',k.privateKey.export({format:'der',type:'pkcs8'}).toString('base64'))"
   ```
   Kalau server memakai PHP, `sodium_crypto_sign_keypair()` juga boleh. Yang penting
   public key dikirim ke aplikasi sebagai **32 byte mentah, base64 standar**
   (44 karakter, diakhiri `=`).
2. Simpan **private key** hanya di environment/secret server, misalnya
   `MIHRAB_LICENSE_PRIVATE_KEY`. **Jangan** di-commit, jangan dikirim ke browser,
   jangan dicetak di log.
3. **Tampilkan public key** di akhir pekerjaan dan juga di halaman admin
   (bagian "Pengaturan"), supaya pemilik bisa menempelkannya ke aplikasi Mihrab
   di `src/license-key.js` → `PUBLIC_KEY`.
   Rilis Mihrab sengaja **gagal** di GitHub Actions selama `PUBLIC_KEY` masih kosong.

> Jika private key bocor: buat pasangan baru, perbarui `PUBLIC_KEY` di aplikasi,
> lalu rilis versi baru. Semua PC perlu aktivasi ulang.

## 4. Data

Sesuaikan dengan ORM/DB Sendora. Minimal:

**`mihrab_licenses`**
| kolom | tipe | keterangan |
|---|---|---|
| `id` | string/uuid | ID lisensi, dikirim di token sebagai `lic` |
| `code` | string unik | Kode yang diketik di aplikasi, format `MHRB-XXXX-XXXX-XXXX` |
| `customer` | string | Nama masjid/pelanggan, tampil di aplikasi |
| `note` | text, nullable | Catatan internal (no. HP, kota, dll.) |
| `duration_days` | int, nullable | Masa aktif dihitung **sejak aktivasi pertama** |
| `expires_at` | datetime, nullable | Terisi saat aktivasi pertama (atau diisi manual / diperpanjang). `null` + `duration_days` `null` = seumur hidup |
| `activate_before` | datetime, nullable | Batas waktu kode boleh dipakai pertama kali (opsional) |
| `max_devices` | int, default 1 | Jumlah PC yang boleh memakai lisensi ini |
| `status` | enum `active` \| `revoked` | |
| `created_at`, `updated_at` | datetime | |

**`mihrab_activations`**
| kolom | tipe | keterangan |
|---|---|---|
| `id` | | |
| `license_id` | FK | |
| `machine_id` | string(64) | Hash ID PC dari aplikasi (hex). Unik per lisensi |
| `machine_name` | string | Nama komputer |
| `platform` | string | `win32` / `linux` |
| `app_version` | string | |
| `activated_at` | datetime | |
| `last_seen_at` | datetime | Diperbarui setiap `validate` |
| `last_ip` | string | |
| `released_at` | datetime, nullable | Terisi bila PC dilepas (deactivate). Activation yang dilepas **tidak** dihitung ke `max_devices` |

Kode lisensi: `MHRB-` + 3 blok × 4 karakter acak dari alfabet tanpa huruf mirip
(`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), dibuat dengan RNG kriptografis.
Saat mencocokkan, abaikan huruf besar/kecil, spasi, dan tanda `-`.

## 5. Token lisensi (yang disimpan aplikasi)

```
token = base64url(payload_json_utf8) + "." + base64url(ed25519_signature)
```
- Tanda tangan dibuat atas **byte `payload_json_utf8` persis** (bukan atas string base64-nya).
- `base64url` = base64 dengan `+`→`-`, `/`→`_`, tanpa `=`.

Payload (semua waktu dalam **detik Unix, UTC**):
```json
{
  "v": 1,
  "lic": "id-lisensi",
  "mid": "machine_id dari aplikasi",
  "cus": "Masjid Al-Ikhlas",
  "code": "MHRB-…-…-7Q2K",
  "iat": 1765700000,
  "exp": 1797236000,
  "chk": 1765700000
}
```
| field | arti |
|---|---|
| `v` | versi format, selalu `1` |
| `lic` | `mihrab_licenses.id` |
| `mid` | harus sama persis dengan `machine_id` yang dikirim aplikasi |
| `cus` | `customer` |
| `code` | kode yang disamarkan: tampilkan hanya 4 karakter terakhir, mis. `MHRB-••••-••••-7Q2K` |
| `iat` | waktu aktivasi PC ini |
| `exp` | `expires_at` lisensi; `null` bila seumur hidup |
| `chk` | waktu server saat token ini diterbitkan |

Aplikasi menolak token bila: tanda tangan salah, `mid` beda, `exp` sudah lewat,
atau `chk` lebih dari **30 hari** yang lalu (PC tidak pernah berhasil cek ke server
selama 30 hari). Karena itu `validate` harus selalu menerbitkan token baru dengan
`chk` = sekarang.

Contoh tanda tangan:

**Node**
```js
const crypto = require('crypto');
const key = crypto.createPrivateKey({ key: Buffer.from(process.env.MIHRAB_LICENSE_PRIVATE_KEY, 'base64'), format: 'der', type: 'pkcs8' });
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function makeToken(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  return b64u(body) + '.' + b64u(crypto.sign(null, body, key));
}
```

**PHP (sodium)**
```php
function b64u($s) { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function make_token(array $payload, string $secretKey64 /* 64 byte sodium secret key */) {
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return b64u($body) . '.' . b64u(sodium_crypto_sign_detached($body, $secretKey64));
}
```

## 6. API untuk aplikasi

Semua: `POST`, `Content-Type: application/json`, respons JSON, **HTTPS saja**.
Tidak perlu CORS (aplikasi memanggil dari proses Node, bukan dari browser).
Rate limit: maks. ±10 request/menit per IP untuk `activate`.

Respons gagal selalu berbentuk:
```json
{ "error": "kode_error", "message": "Penjelasan singkat untuk manusia" }
```

### `POST /mihrab/api/activate`
Body:
```json
{ "code": "MHRB-ABCD-EFGH-JKLM", "machine_id": "…64 hex…", "machine_name": "PC-MASJID", "platform": "win32", "app_version": "1.4.0" }
```
Langkah:
1. Cari lisensi dari `code` (normalisasi dulu). Tidak ada → `404 invalid_code`.
2. `status = revoked` → `403 revoked`.
3. `activate_before` sudah lewat **dan** belum pernah diaktifkan → `403 code_expired`.
4. Bila `expires_at` kosong dan `duration_days` terisi → `expires_at = now + duration_days`.
5. `expires_at` sudah lewat → `403 license_expired`.
6. Jika `machine_id` sudah punya activation aktif di lisensi ini → pakai yang itu (aktivasi ulang di PC yang sama selalu boleh).
   Jika belum: hitung activation yang belum dilepas; `>= max_devices` → `409 max_devices`. Selain itu buat activation baru.
7. Perbarui `last_seen_at`, `app_version`, `last_ip`.
8. `200 { "token": "…" }`.

### `POST /mihrab/api/validate`
Dipanggil aplikasi tiap ±12 jam dan saat tombol "Cek sekarang".
Body:
```json
{ "token": "…", "machine_id": "…", "app_version": "1.4.0" }
```
Langkah:
1. Verifikasi tanda tangan token dengan public key server sendiri. Gagal → `400 bad_token`.
2. `payload.mid !== machine_id` → `403 machine_mismatch`.
3. Ambil lisensi `payload.lic`. Tidak ada → `404 invalid_code`. `revoked` → `403 revoked`.
4. Activation untuk `machine_id` tidak ada / sudah dilepas → `403 released`.
5. `expires_at` lewat → `403 license_expired`.
6. Perbarui `last_seen_at`, `app_version`, `last_ip`.
7. `200 { "token": "…" }` — token **baru** dengan `exp` terkini (jadi perpanjangan dari admin langsung sampai) dan `chk` = sekarang.

> Penting: `validate` **tidak** boleh memperbarui token untuk lisensi yang dicabut/habis.
> Kode 4xx di atas membuat aplikasi langsung terkunci. Error 5xx / timeout **tidak**
> mengunci aplikasi (dianggap server sedang gangguan).

### `POST /mihrab/api/deactivate`
Dipakai tombol "Lepas lisensi dari PC ini" (misalnya saat pindah komputer).
Body: `{ "token": "…", "machine_id": "…" }` → verifikasi seperti `validate` langkah 1–3,
isi `released_at`, lalu `200 { "ok": true }`.

### Ringkasan kode error
| HTTP | `error` | Pesan yang disarankan |
|---|---|---|
| 400 | `bad_request` | Data tidak lengkap |
| 400 | `bad_token` | Token tidak sah |
| 404 | `invalid_code` | Kode lisensi tidak ditemukan |
| 403 | `revoked` | Lisensi dicabut |
| 403 | `code_expired` | Kode sudah melewati batas waktu aktivasi |
| 403 | `license_expired` | Masa aktif lisensi sudah habis |
| 403 | `machine_mismatch` | Token milik PC lain |
| 403 | `released` | Lisensi sudah dilepas dari PC ini |
| 409 | `max_devices` | Lisensi sudah dipakai di jumlah PC maksimum |
| 429 | `rate_limited` | Terlalu banyak percobaan |

Aplikasi sudah menerjemahkan semua kode di atas ke English/Indonesia/Arab.

## 7. Halaman admin "Lisensi Mihrab"

Hanya untuk admin yang sudah login (pakai middleware/guard Sendora yang ada, plus CSRF untuk form).

1. **Daftar lisensi**: pelanggan, kode (dengan tombol salin), status
   (Aktif / Belum diaktifkan / Habis / Dicabut), berlaku sampai, sisa hari,
   jumlah PC terpakai / maksimum, terakhir terlihat. Pencarian & filter status.
2. **Buat lisensi**: pelanggan, catatan, masa aktif (pilihan cepat 30 hari,
   90 hari, 1 tahun, seumur hidup, atau tanggal tertentu), maks. PC (bawaan 1),
   batas aktivasi (opsional). Setelah disimpan, tampilkan kode besar + tombol salin
   + teks siap kirim WhatsApp, misalnya:
   `Kode lisensi Mihrab untuk Masjid Al-Ikhlas: MHRB-ABCD-EFGH-JKLM (berlaku 1 tahun sejak diaktifkan)`.
3. **Detail lisensi**: data lisensi + daftar PC (nama PC, platform, versi aplikasi,
   diaktifkan, terakhir terlihat, IP) dengan tombol **Lepas PC**.
4. Aksi: **Perpanjang** (+30 hari / +1 tahun / atur tanggal), **Cabut**,
   **Aktifkan lagi** (batal cabut), **Ubah maks. PC**, **Hapus** (hanya bila belum pernah diaktifkan).
5. Bagian **Pengaturan**: tampilkan public key (base64) + tombol salin, dan
   alamat API `https://sendora.smartiv.tv/mihrab/api/`.

## 8. Uji sebelum selesai

1. Buat lisensi uji (1 PC, 30 hari).
2. `activate` dengan `curl`:
   ```bash
   curl -s https://sendora.smartiv.tv/mihrab/api/activate -H 'Content-Type: application/json' \
     -d '{"code":"MHRB-XXXX-XXXX-XXXX","machine_id":"'"$(printf 'a%.0s' {1..64})"'","machine_name":"uji","platform":"linux","app_version":"0.0.0"}'
   ```
   → mendapat `token`. Ulangi dengan `machine_id` lain → `409 max_devices`.
3. Verifikasi token dengan public key (harus mencetak `true` dan isi payload):
   ```bash
   node -e "const c=require('crypto');const [p,s]=process.argv[1].split('.');const d=x=>Buffer.from(x.replace(/-/g,'+').replace(/_/g,'/'),'base64');const pk=c.createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(process.argv[2],'base64')]),format:'der',type:'spki'});console.log(c.verify(null,d(p),pk,d(s)),d(p).toString())" "TOKEN" "PUBLIC_KEY_BASE64"
   ```
4. `validate` → token baru dengan `chk` baru. Cabut lisensi → `validate` memberi `403 revoked`.
   Perpanjang → `exp` di token baru ikut berubah.
5. `deactivate` → PC lain sekarang bisa `activate`.
6. Cek: private key tidak ada di repo, log, atau respons mana pun.

## 9. Laporan akhir yang diharapkan

- File yang dibuat/diubah dan cara deploy-nya.
- **Public key (base64)** untuk `src/license-key.js` di aplikasi Mihrab.
- Hasil uji langkah 8.
