'use strict';
/* =========================================================================
 *  app.js — halaman toko: beranda, katalog, detail, custom, keranjang,
 *  checkout, lacak, login/daftar, dan akun member.
 * ========================================================================= */

const view = () => $('#view');

/* -------------------------------- Layout -------------------------------- */

function renderFooter() {
  const s = State.settings || {};
  const f = $('#site-footer');
  if (!f) return;
  f.innerHTML = `
  <div class="wrap">
    <div class="fgrid">
      <div>
        <div class="fbrand"><span class="brand-mark">🖨</span> ${esc(s.NAMA_TOKO || 'Kaos Ink')}</div>
        <p style="font-size:.9rem;line-height:1.7">${esc(s.TAGLINE || '')}</p>
        <div class="socials">
          ${s.SOCIAL_IG ? `<a href="https://instagram.com/${esc(String(s.SOCIAL_IG).replace(/^@/, ''))}" target="_blank" rel="noopener" title="Instagram">📸</a>` : ''}
          ${s.SOCIAL_TIKTOK ? `<a href="https://tiktok.com/@${esc(String(s.SOCIAL_TIKTOK).replace(/^@/, ''))}" target="_blank" rel="noopener" title="TikTok">🎵</a>` : ''}
          ${s.WHATSAPP ? `<a href="${esc(waLink(s.WHATSAPP, 'Halo admin!'))}" target="_blank" rel="noopener" title="WhatsApp">💬</a>` : ''}
        </div>
      </div>
      <div>
        <h4>Layanan</h4>
        <a href="/katalog" data-link>Semua Produk</a>
        <a href="/custom" data-link>Custom Sablon</a>
        <a href="/katalog?category=merch" data-link>Merch Usaha</a>
        <a href="/lacak" data-link>Lacak Pesanan</a>
      </div>
      <div>
        <h4>Bantuan</h4>
        <a href="/akun" data-link>Pesanan Saya</a>
        <a href="#" id="f-size">Panduan Ukuran</a>
        <a href="#" id="f-faq">Pertanyaan Umum</a>
        <a href="${esc(waLink(s.WHATSAPP))}" target="_blank" rel="noopener">Hubungi Admin</a>
      </div>
      <div>
        <h4>Kontak & Jam Buka</h4>
        <p style="font-size:.88rem;line-height:1.85;color:#a9b0c6">
          📍 ${esc(s.ALAMAT || '')}<br>
          📞 ${esc(s.TELEPON || '')}<br>
          ✉️ ${esc(s.EMAIL || '')}<br>
          🕘 ${esc(s.OPEN_HOURS || '')}
        </p>
      </div>
    </div>
    <div class="fbottom">
      <span>© ${new Date().getFullYear()} ${esc(s.NAMA_TOKO || 'Kaos Ink')}. Semua hak dilindungi.</span>
      <span>Dibuat untuk UMKM Indonesia 🇮🇩</span>
    </div>
  </div>`;
  const size = $('#f-size'), faq = $('#f-faq');
  if (size) size.addEventListener('click', (e) => { e.preventDefault(); openModal({ title: '📏 Panduan Ukuran', body: sizeGuideHtml() }); });
  if (faq) faq.addEventListener('click', (e) => { e.preventDefault(); openModal({ title: '❓ Pertanyaan Umum', body: faqHtml() }); });
}

function sizeGuideHtml() {
  return `<table class="tbl" style="min-width:0">
    <thead><tr><th>Ukuran</th><th>Lebar dada</th><th>Panjang</th><th>Berat badan ideal</th></tr></thead>
    <tbody>
      <tr><td><b>S</b></td><td>46 cm</td><td>68 cm</td><td>40–50 kg</td></tr>
      <tr><td><b>M</b></td><td>49 cm</td><td>71 cm</td><td>50–62 kg</td></tr>
      <tr><td><b>L</b></td><td>52 cm</td><td>74 cm</td><td>62–75 kg</td></tr>
      <tr><td><b>XL</b></td><td>55 cm</td><td>76 cm</td><td>75–88 kg</td></tr>
      <tr><td><b>XXL</b></td><td>58 cm</td><td>78 cm</td><td>88+ kg</td></tr>
    </tbody></table>
    <p class="hint">Model oversize ± 4 cm lebih lebar dari reguler. Toleransi jahit 1–2 cm.</p>`;
}

function faqHtml() {
  const rows = [
    ['Berapa minimal order custom?', 'Bisa mulai dari 1 pcs. Untuk harga grosir, mulai 24 pcs sudah dapat potongan khusus.'],
    ['Metode sablon apa yang dipakai?', 'UTAMA DTF (Direct to Film) untuk full color & gradasi, plastisol untuk desain 1–2 warna, dan bordir untuk topi/apron.'],
    ['Berapa lama prosesnya?', 'Normal 1–3 hari kerja. Express 1 hari tersedia dengan biaya tambahan, tergantung antrian produksi.'],
    ['Bagaimana cara kirim desain?', 'Upload file AI/PDF/PNG/SVG resolusi tinggi (300 dpi) lewat form Custom Order. Kalau belum punya, tim kami bantu buatkan.'],
    ['Apakah sablon cepat rusak?', 'DTF kami tahan 50x cuci, tidak retak, dan tidak luntur bila disetrika dari sisi dalam.'],
    ['Bisa bayar apa saja?', 'Transfer bank, QRIS, e-wallet, atau COD untuk area tertentu. Bukti transfer diunggah lewat halaman pesanan.']
  ];
  return rows.map(([q, a]) => `
    <details style="border:1px solid var(--line);border-radius:11px;padding:13px 15px;margin-bottom:9px">
      <summary style="font-weight:700;cursor:pointer;font-size:.92rem">${esc(q)}</summary>
      <p class="muted" style="margin:9px 0 0;font-size:.88rem">${esc(a)}</p>
    </details>`).join('');
}

