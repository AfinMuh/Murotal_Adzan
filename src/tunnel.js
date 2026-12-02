// URL publik internet lewat Cloudflare Quick Tunnel (opsional, butuh program cloudflared).
// Tunnel diarahkan ke server publik yang hanya-baca, jadi pengaturan tidak bisa diubah dari internet.
const { spawn } = require('child_process');

class Tunnel {
  constructor(onUpdate) {
    this.proc = null;
    this.url = '';
    this.status = 'mati';
    this.error = '';
    this.onUpdate = onUpdate;
  }
  info() { return { url: this.url, status: this.status, error: this.error }; }
  emit() { this.onUpdate && this.onUpdate(this.info()); }

  start(port, binPath) {
    this.stop();
    const bin = binPath || 'cloudflared';
    this.status = 'menghubungkan';
    this.error = '';
    this.url = '';
    this.emit();
    try {
      this.proc = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { windowsHide: true });
    } catch (e) {
      return this.fail(e.message);
    }
    const scan = (buf) => {
      const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m && !this.url) {
        this.url = m[0];
        this.status = 'aktif';
        this.emit();
      }
    };
    this.proc.stdout.on('data', scan);
    this.proc.stderr.on('data', scan);
    this.proc.on('error', (e) => this.fail(e.code === 'ENOENT'
      ? 'Program cloudflared tidak ditemukan. Unduh dari https://github.com/cloudflare/cloudflared/releases lalu isi lokasinya.'
      : e.message));
    this.proc.on('exit', (code) => {
      if (this.status !== 'gagal' && this.proc) { this.status = 'mati'; this.url = ''; this.emit(); }
      this.proc = null;
    });
  }
  fail(msg) {
    this.status = 'gagal';
    this.error = msg;
    this.url = '';
    this.emit();
  }
  stop() {
    if (this.proc) { const p = this.proc; this.proc = null; try { p.kill(); } catch {} }
    this.status = 'mati';
    this.url = '';
  }
}

module.exports = { Tunnel };
