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
        <div class="fbrand"><span class="brand-mark">🖨</span> ${esc(s.NAMA_TOKO || 'PHUNK INK')}</div>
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
      <span>© ${new Date().getFullYear()} ${esc(s.NAMA_TOKO || 'PHUNK INK')}. Semua hak dilindungi.</span>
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

/* -------------------------------- Beranda -------------------------------- */

async function pageHome() {
  view().innerHTML = `<div class="section" style="padding-top:26px"><div class="wrap">${skeletonGrid(4)}</div></div>`;
  let d;
  try { d = await API.get('/api/home'); }
  catch (e) { return renderError(e); }

  const s = d.settings || State.settings || {};
  const stats = d.stats || {};
  const heroImg = (d.banners && d.banners[0] && d.banners[0].image) || (d.featured[0] && d.featured[0].images[0]) || '';

  view().innerHTML = `
  <section class="hero">
    <div class="wrap hero-inner">
      <div class="fade-in">
        <span class="eyebrow">⚡ ${esc(s.TAGLINE || 'Sablon DTF Premium')}</span>
        <h1>Wujudkan desain <span>apa pun</span> jadi produk nyata.</h1>
        <p class="hero-lead">Kaos, hoodie, tote bag, topi, stiker sampai merchandise usaha. Cetak mulai <b>1 pcs</b>,
        warna tajam tahan 50x cuci, proses 1–3 hari, dan gratis konsultasi desain.</p>
        <div class="hero-cta">
          <a href="/katalog" class="btn btn-primary btn-lg" data-link>Belanja Produk →</a>
          <a href="/custom" class="btn btn-ghost btn-lg" data-link>🎨 Order Custom</a>
        </div>
        <div class="hero-stats">
          <div><div class="stat-num">${Fmt.num(stats.products || 0)}+</div><div class="stat-lbl">Varian produk</div></div>
          <div><div class="stat-num">${Fmt.num(stats.sold || 0)}+</div><div class="stat-lbl">Pcs tercetak</div></div>
          <div><div class="stat-num">${Fmt.num(stats.members || 0)}+</div><div class="stat-lbl">Pelanggan puas</div></div>
          <div><div class="stat-num">${Fmt.num(stats.rating || 4.9, 1)} ★</div><div class="stat-lbl">Rating ulasan</div></div>
        </div>
      </div>
      <div class="hero-art">
        <div class="hero-card"><img src="/${esc(heroImg)}" alt="Produk sablon" onerror="this.src='/img/placeholder.svg'"></div>
        <div class="float-chip chip-1"><span class="ico" style="background:rgba(22,163,74,.13)">✓</span> Gratis konsultasi desain</div>
        <div class="float-chip chip-2"><span class="ico" style="background:rgba(91,91,240,.13)">🚚</span> Kirim seluruh Indonesia</div>
        <div class="float-chip chip-3"><span class="ico" style="background:rgba(245,158,11,.15)">⏱️</span> Proses 1–3 hari</div>
      </div>
    </div>
  </section>

  <div class="wrap">
    <div class="strip">
      ${stripItem('🎨', 'DTF Full Color', 'Gradasi & foto pun bisa')}
      ${stripItem('🧵', 'Bahan Premium', 'Cotton combed 24s/30s')}
      ${stripItem('💬', 'Fast Respon', 'Admin siaga 09.00–20.00')}
      ${stripItem('🛡️', 'Garansi Cetak', 'Ulang gratis bila cacat')}
    </div>
  </div>`;

  view().insertAdjacentHTML('beforeend', `
  <section class="section">
    <div class="wrap">
      <div class="sec-head">
        <div><h2>Jelajahi kategori</h2><p>Temukan media cetak yang cocok untuk kebutuhan Anda.</p></div>
        <a href="/katalog" class="link-more" data-link>Semua kategori →</a>
      </div>
      <div class="cat-strip">
        ${(d.categories || []).map((c) => `
          <a class="cat-pill card card-hover" href="/katalog?category=${esc(c.slug)}" data-link>
            <span class="cat-ico">${esc(c.icon || '🏷️')}</span>
            <b>${esc(c.name)}</b>
            <span class="tiny muted">${Fmt.num(c.product_count || 0)} produk</span>
          </a>`).join('')}
      </div>
    </div>
  </section>

  ${(d.featured || []).length ? `
  <section class="section" style="padding-top:12px">
    <div class="wrap">
      <div class="sec-head">
        <div><h2>⭐ Produk unggulan</h2><p>Paling banyak dipilih pelanggan kami bulan ini.</p></div>
        <a href="/katalog?sort=popular" class="link-more" data-link>Lihat semua →</a>
      </div>
      <div class="pgrid" id="featured-grid">${d.featured.map(productCard).join('')}</div>
    </div>
  </section>` : ''}

  ${(d.newest || []).length ? `
  <section class="section" style="padding-top:0">
    <div class="wrap">
      <div class="sec-head">
        <div><h2>🆕 Terbaru masuk</h2><p>Koleksi dan layanan terbaru dari workshop kami.</p></div>
      </div>
      <div class="pgrid">${d.newest.slice(0, 4).map(productCard).join('')}</div>
      <div class="center" style="margin-top:26px">
        <a href="/katalog" class="btn btn-ghost" data-link>Lihat seluruh katalog →</a>
      </div>
    </div>
  </section>` : ''}`);

  view().insertAdjacentHTML('beforeend', `
  ${(d.testimonials || []).length ? `
  <section class="section" style="background:var(--surface)">
    <div class="wrap">
      <div class="sec-head">
        <div><h2>💬 Kata mereka</h2><p>Ulasan asli dari pelanggan yang sudah Order.</p></div>
      </div>
      <div class="tgrid">
        ${d.testimonials.slice(0, 6).map((t) => `
          <div class="card tcard">
            <div class="stars">${stars(t.rating)}</div>
            <p class="tquote">“${esc(t.message)}”</p>
            <div class="twho">
              <span class="avatar" style="background:${colorFor(t.name)}">${esc(initials(t.name))}</span>
              <div><b>${esc(t.name)}</b><span>${esc(t.product || 'Pelanggan')}</span></div>
            </div>
          </div>`).join('')}
      </div>
    </div>
  </section>` : ''}

  <section class="section">
    <div class="wrap">
      <div class="sec-head"><div><h2>🛠️ Cara Order</h2><p>Cuma 4 langkah, pesanan Anda sampai dengan aman.</p></div></div>
      <div class="steps-grid">
        ${[['1', 'Pilih & kirim desain', 'Lewat katalog atau form custom order.'],
           ['2', 'Konfirmasi & bayar', 'Kami kirim rincian harga, transfer/QRIS.'],
           ['3', 'Kami cetak', 'DTF, press, quality control, packing.'],
           ['4', 'Paket dikirim', 'Resi dikirim, lacak dari halaman Lacak.']]
          .map(([n, t, s]) => `<div class="card card-pad step-card">
            <span class="step-n">${n}</span><b>${esc(t)}</b><p class="muted tiny" style="margin:0">${esc(s)}</p></div>`).join('')}
      </div>
    </div>
  </section>

  <section class="section" style="padding-top:0">
    <div class="wrap">
      <div class="cta">
        <div>
          <h2>Punya ide desain? Wujudkan bareng kami.</h2>
          <p>Kirim referensi, tim kami bantu sesuaikan dengan media cetak terbaik & budget Anda.</p>
        </div>
        <div class="col">
          <a href="/custom" class="btn btn-lg" data-link>🎨 Mulai Custom Order</a>
          <a href="${esc(waLink(s.WHATSAPP, 'Halo admin, saya mau tanya soal sablon custom.'))}" target="_blank" rel="noopener" class="btn btn-lg btn-dark">💬 Konsultasi WhatsApp</a>
        </div>
      </div>
    </div>
  </section>`);

  bindInternalLinks();
  bindAddToCart();
}

function stripItem(ico, title, sub) {
  return `<div class="card strip-item"><span class="strip-ico">${ico}</span>
    <div><b>${esc(title)}</b><span>${esc(sub)}</span></div></div>`;
}

/* -------------------------------- Katalog -------------------------------- */

const CatState = { search: '', category: '', sort: 'new', min: '', max: '', stock: false, page: 1, per: 12 };

/** Baca query string halaman aktif menjadi objek sederhana */
function queryParams() {
  const out = {};
  try {
    new URLSearchParams(location.search).forEach((v, k) => { out[k] = v; });
  } catch (e) { /* abaikan */ }
  return out;
}

async function pageKatalog(query) {
  if (!query || !Object.keys(query).length) query = queryParams();
  CatState.search = query.search || '';
  CatState.category = query.category || '';
  CatState.sort = query.sort || 'new';
  CatState.min = query.min || '';
  CatState.max = query.max || '';
  CatState.stock = query.stock === '1';
  CatState.page = Math.max(1, parseInt(query.page, 10) || 1);

  view().innerHTML = `
    <div class="page-head"><div class="wrap">
      <h1>Katalog Produk</h1>
      <p>Semua produk siap cetak. Pakai filter untuk mempersempit pencarian.</p>
    </div></div>
    <div class="section" style="padding-top:26px"><div class="wrap">
      <div class="cat-layout">
        <aside class="card filters" id="filters">${skeletonRows(5)}</aside>
        <div>
          <div class="toolbar">
            <div class="search-box">
              <span class="sic">🔍</span>
              <input class="input" id="k-search" placeholder="Cari kaos, hoodie, tote bag…" value="${esc(CatState.search)}">
            </div>
            <select class="select" id="k-sort" style="width:auto">
              ${[['new', 'Terbaru'], ['popular', 'Terlaris'], ['price_low', 'Harga terendah'],
                 ['price_high', 'Harga tertinggi'], ['rating', 'Rating tertinggi'], ['name', 'Nama A-Z']]
                .map(([v, l]) => `<option value="${v}" ${CatState.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
            <button class="btn btn-ghost btn-sm" id="k-mobile-filter" style="display:none">⚙ Filter</button>
          </div>
          <div id="k-results">${skeletonGrid(8)}</div>
        </div>
      </div>
    </div></div>`;

  await loadFilters();
  await loadResults();
  bindCatalogControls();
}

async function loadFilters() {
  let cats = [];
  try { cats = (await API.get('/api/categories')).items; } catch (e) { /* abaikan */ }
  $('#filters').innerHTML = `
    <div class="filter-group">
      <div class="filter-title">Kategori</div>
      <div class="chip-list">
        <button class="chip ${!CatState.category ? 'is-on' : ''}" data-cat="">🏷️ Semua Produk</button>
        ${cats.map((c) => `
          <button class="chip ${CatState.category === c.slug ? 'is-on' : ''}" data-cat="${esc(c.slug)}">
            <span>${esc(c.icon || '🏷️')}</span> ${esc(c.name)}
            <span class="cnt">${Fmt.num(c.product_count || 0)}</span>
          </button>`).join('')}
      </div>
    </div>
    <div class="filter-group">
      <div class="filter-title">Rentang Harga</div>
      <div class="price-range">
        <input class="input" type="number" id="f-min" placeholder="Min" min="0" step="5000" value="${esc(CatState.min)}">
        <span class="muted">–</span>
        <input class="input" type="number" id="f-max" placeholder="Max" min="0" step="5000" value="${esc(CatState.max)}">
      </div>
      <label class="check" style="margin-top:11px">
        <input type="checkbox" id="f-stock" ${CatState.stock ? 'checked' : ''}> <span>Hanya yang tersedia</span>
      </label>
      <button class="btn btn-soft btn-sm btn-block" id="f-apply" style="margin-top:12px">Terapkan</button>
    </div>
    <div class="filter-group">
      <div class="filter-title">Penawaran</div>
      <button class="chip ${CatState.sort === 'price_low' ? 'is-on' : ''}" data-sort="price_low">💸 Paling murah dulu</button>
      <button class="chip ${CatState.sort === 'popular' ? 'is-on' : ''}" data-sort="popular">🔥 Paling laris</button>
      <button class="chip" id="f-reset">↺ Reset semua filter</button>
    </div>`;

  $$('#filters [data-cat]').forEach((b) => b.addEventListener('click', () => {
    CatState.category = b.dataset.cat;
    CatState.page = 1;
    $$('#filters [data-cat]').forEach((x) => x.classList.toggle('is-on', x === b));
    pushCatalogUrl();
    loadResults();
  }));
  $$('#filters [data-sort]').forEach((b) => b.addEventListener('click', () => {
    CatState.sort = b.dataset.sort; CatState.page = 1;
    const sel = $('#k-sort'); if (sel) sel.value = CatState.sort;
    pushCatalogUrl(); loadResults();
  }));
  $('#f-apply').addEventListener('click', () => {
    CatState.min = $('#f-min').value; CatState.max = $('#f-max').value;
    CatState.stock = $('#f-stock').checked; CatState.page = 1;
    pushCatalogUrl(); loadResults();
  });
  $('#f-reset').addEventListener('click', () => {
    Object.assign(CatState, { search: '', category: '', sort: 'new', min: '', max: '', stock: false, page: 1 });
    const s = $('#k-search'); if (s) s.value = '';
    pushCatalogUrl(); pageKatalog({});
  });
}

/** Update URL tanpa reload agar bisa di-bookmark / share */
function pushCatalogUrl() {
  const q = new URLSearchParams();
  if (CatState.search) q.set('search', CatState.search);
  if (CatState.category) q.set('category', CatState.category);
  if (CatState.sort && CatState.sort !== 'new') q.set('sort', CatState.sort);
  if (CatState.min) q.set('min', CatState.min);
  if (CatState.max) q.set('max', CatState.max);
  if (CatState.stock) q.set('stock', '1');
  if (CatState.page > 1) q.set('page', CatState.page);
  const qs = q.toString();
  const url = '/katalog' + (qs ? '?' + qs : '');
  history.replaceState({}, '', url);
}

/** Ambil produk dari API + render grid + pagination */
async function loadResults() {
  const host = $('#k-results');
  if (!host) return;
  host.innerHTML = skeletonGrid(8);
  const q = new URLSearchParams();
  if (CatState.search) q.set('search', CatState.search);
  if (CatState.category) q.set('category', CatState.category);
  if (CatState.sort) q.set('sort', CatState.sort);
  if (CatState.min) q.set('min', CatState.min);
  if (CatState.max) q.set('max', CatState.max);
  if (CatState.stock) q.set('stock', '1');
  q.set('page', CatState.page); q.set('per', CatState.per);
  let data;
  try { data = await API.get('/api/products?' + q.toString()); }
  catch (e) { host.innerHTML = `<div class="card card-pad empty"><div class="big">⚠️</div><p>${esc(e.message)}</p></div>`; return; }
  if (!data.items.length) {
    host.innerHTML = `<div class="card card-pad empty"><div class="big">📭</div><h3>Tidak ada produk</h3><p class="muted">Coba ubah filter atau kata kunci pencarian.</p></div>`;
    return;
  }
  host.innerHTML = `<div class="pgrid">${data.items.map(productCard).join('')}</div>${renderPagination(data.page, data.pages)}`;
  bindAddToCart(host);
  bindInternalLinks(host);
  host.querySelectorAll('.page-btn').forEach((b) => b.addEventListener('click', () => {
    CatState.page = Number(b.dataset.page); pushCatalogUrl(); loadResults();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
}

function renderPagination(current, total) {
  if (total <= 1) return '';
  let html = '<div class="pagination">';
  if (current > 1) html += `<button class="page-btn" data-page="${current - 1}">‹</button>`;
  const start = Math.max(1, current - 2), end = Math.min(total, current + 2);
  if (start > 1) html += `<button class="page-btn" data-page="1">1</button>${start > 2 ? '<span class="muted" style="padding:0 4px">…</span>' : ''}`;
  for (let i = start; i <= end; i++) html += `<button class="page-btn ${i === current ? 'is-on' : ''}" data-page="${i}">${i}</button>`;
  if (end < total) html += `${end < total - 1 ? '<span class="muted" style="padding:0 4px">…</span>' : ''}<button class="page-btn" data-page="${total}">${total}</button>`;
  if (current < total) html += `<button class="page-btn" data-page="${current + 1}">›</button>`;
  return html + '</div>';
}

/** Bind search & sort di toolbar katalog */
function bindCatalogControls() {
  const s = $('#k-search'), sort = $('#k-sort');
  let timer;
  if (s) s.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { CatState.search = s.value; CatState.page = 1; pushCatalogUrl(); loadResults(); }, 320);
  });
  if (sort) sort.addEventListener('change', () => {
    CatState.sort = sort.value; CatState.page = 1; pushCatalogUrl(); loadResults();
  });
  const mf = $('#k-mobile-filter');
  if (mf) {
    mf.style.display = window.innerWidth <= 860 ? '' : 'none';
    mf.addEventListener('click', () => {
      const f = $('#filters');
      f.scrollIntoView({ behavior: 'smooth' });
    });
  }
}




