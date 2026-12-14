// Kunci publik lisensi Mihrab (Ed25519, 32 byte mentah, base64 standar).
// Diambil dari halaman admin Sendora → Lisensi Mihrab → Pengaturan.
// Selama masih kosong, aplikasi tidak bisa diaktifkan dan rilis di GitHub Actions sengaja gagal.
// Lihat docs/sendora-license-server.md.
module.exports = {
  PUBLIC_KEY: 'B+0g5OGgqlQkH8EaWgGnrLG0SzD4AdQzKnOxnXoLfIg=',
  API_BASE: 'https://sendora.smartiv.tv/mihrab/api/',
};
