'use strict';
/* app-pages.js — halaman toko lanjutan: custom, keranjang, checkout, lacak, akun */

/* -------------------------------- Custom order -------------------------------- */
function pageCustom() {
  const s = State.settings || {};
  view().innerHTML = `
  <div class="page-head"><div class="wrap">
    <h1>🎨 Custom Order</h1>
    <p>Punya desain sendiri? Kirim detail pesanan, tim kami bantu wujudkan. Bisa mulai dari 1 pcs.</p>
  </div></div>
  <div class="section" style="padding-top:26px"><div class="wrap"><div class="grid-2" style="gap:30px">
    <form id="custom-form" class="card card-pad" novalidate>
      <h3 style="margin-bottom:16px">Detail Pesanan</h3>
      <div class="field"><label class="label">Nama lengkap <span class="req">*</span></label>
        <input class="input" name="name" required value="${esc(State.user ? State.user.name : '')}"></div>
      <div class="field"><label class="label">No. HP / WhatsApp <span class="req">*</span></label>
        <input class="input" name="phone" required value="${esc(State.user ? State.user.phone : '')}"></div>
      <div class="field"><label class="label">Email</label>
        <input class="input" type="email" name="email" value="${esc(State.user ? State.user.email : '')}"></div>
      <div class="grid-2">
        <div class="field"><label class="label">Jenis produk</label>
          <select class="select" name="product_type">
            <option>Kaos</option><option>Hoodie</option><option>Crewneck</option>
            <option>Topi</option><option>Tote Bag</option><option>Stiker</option><option>Lainnya</option>
          </select></div>
        <div class="field"><label class="label">Jumlah (pcs)</label>
          <input class="input" type="number" name="quantity" value="1" min="1"></div>
      </div>
      <div class="grid-2">
        <div class="field"><label class="label">Ukuran</label><input class="input" name="size" placeholder="M, L, XL"></div>
        <div class="field"><label class="label">Warna</label><input class="input" name="color" placeholder="Hitam, Putih, …"></div>
      </div>
      <div class="field"><label class="label">Deskripsi desain <span class="req">*</span></label>
        <textarea class="textarea" name="description" required placeholder="Jelaskan desain, referensi, teks yang ingin dicetak, dll."></textarea></div>
      <div class="field"><label class="label">Upload desain (opsional)</label>
        <input type="file" name="design" accept=".ai,.pdf,.png,.jpg,.jpeg,.svg,.psd,.cdr" style="padding:9px"></div>
      <div class="field"><label class="label">Alamat pengiriman <span class="req">*</span></label>
        <textarea class="textarea" name="address" required placeholder="Alamat lengkap"></textarea></div>
      <div class="grid-2">
        <div class="field"><label class="label">Kota <span class="req">*</span></label><input class="input" name="city" required></div>
        <div class="field"><label class="label">Kurir</label>
          <select class="select" name="courier"><option>JNE</option><option>JNT</option><option>SiCepat</option><option>Antar jemput</option></select></div>
      </div>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Kirim Pesanan Custom →</button>
    </form>
    <div>
      <div class="card card-pad" style="margin-bottom:18px">
        <h3>💡 Tips Custom Order</h3>
        <ul style="padding-left:18px;color:var(--ink-2);line-height:1.8">
          <li>Kirim file resolusi tinggi (300 dpi): AI, PDF, PNG, atau SVG</li>
          <li>Sertakan referensi gambar bila belum punya desain final</li>
          <li>Sebutkan deadline bila ada tenggat waktu</li>
          <li>Untuk partai besar (≥24 pcs), ada harga khusus</li>
        </ul>
      </div>
      <div class="card card-pad">
        <h3>📞 Butuh bantuan?</h3>
        <p class="muted">Tim kami siap membantu konsultasi desain & harga.</p>
        <a href="${esc(waLink(s.WHATSAPP, 'Halo, saya mau konsultasi custom order'))}" target="_blank" rel="noopener" class="btn btn-ok" style="margin-top:8px">💬 Chat WhatsApp</a>
      </div>
    </div>
  </div></div></div>`;
  $('#custom-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries());
    if (!data.name || !data.phone || !data.description || !data.address || !data.city) return toast('Lengkapi field wajib.', 'err');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Mengirim…';
    try {
      const fd = new FormData(form);
      const res = await API.post('/api/custom-order', fd);
      toast('Pesanan custom terkirim! 🎉', 'ok');
      const p = res.payment;
      view().innerHTML = `<div class="section"><div class="wrap"><div class="card card-pad" style="max-width:640px;margin:40px auto">
        <div class="center" style="margin-bottom:18px"><div style="font-size:3rem">✅</div><h2>Pesanan Diterima!</h2>
        <p class="muted">Kode: <b class="mono">${esc(res.order.code)}</b></p></div>
        <div class="pay-box">
          <p style="margin:0 0 10px"><b>Total:</b> ${Fmt.rp(p.total)}</p>
          <p style="margin:0 0 10px"><b>Rekening:</b> ${esc(p.account)}</p>
          <p style="margin:0" class="muted">Batas bayar: ${esc(p.deadline)}</p>
        </div>
        <div class="row" style="margin-top:18px;gap:10px;flex-wrap:wrap">
          <a href="/pesanan/${res.order.id}" class="btn btn-primary" data-link>Lihat Pesanan</a>
          <a href="/" class="btn btn-ghost" data-link>Kembali</a>
        </div></div></div></div>`;
      bindInternalLinks();
    } catch (err) { btn.disabled = false; btn.textContent = 'Kirim Pesanan Custom →'; toast(err.message, 'err'); }
  });
}

/* -------------------------------- Detail Produk -------------------------------- */
async function pageProduk(params) {
  view().innerHTML = `<div class="section"><div class="wrap">${skeletonGrid(2, 'detail')}</div></div>`;
  try {
    const res = await API.get('/api/products/' + encodeURIComponent(params.slug));
    const p = res.product;
    const images = p.images || [];
    const hasDiscount = p.discount_price && p.discount_price < p.price;
    const outOfStock = p.stock <= 0;

    view().innerHTML = `
    <div class="page-head"><div class="wrap">
      <div class="breadcrumb"><a href="/" data-link>Beranda</a> <span>/</span> <a href="/katalog" data-link>Katalog</a> <span>/</span> <span>${esc(p.name)}</span></div>
      <h1>${esc(p.name)}</h1>
      <p>${esc(p.category_name || '')}</p>
    </div></div>
    <div class="section" style="padding-top:26px"><div class="wrap">
      <div class="detail">
        <div>
          <div class="gallery-main">
            <img id="main-image" src="/${esc(images[0] || 'img/placeholder.svg')}" alt="${esc(p.name)}" onerror="this.src='/img/placeholder.svg'">
          </div>
          ${images.length > 1 ? `<div class="gallery-thumbs">${images.map((img, i) => `
            <button class="gthumb ${i === 0 ? 'is-on' : ''}" data-img="/${esc(img)}">
              <img src="/${esc(img)}" onerror="this.src='/img/placeholder.svg'">
            </button>`).join('')}</div>` : ''}
        </div>
        <div>
          <div class="pprice-row">
            <span class="pprice">${Fmt.rp(p.effective_price)}</span>
            ${hasDiscount ? `<span class="pstrike">${Fmt.rp(p.price)}</span><span class="pdisc">-${Math.round((1 - p.discount_price / p.price) * 100)}%</span>` : ''}
          </div>
          <div class="pmeta">
            <span class="stars">${'★'.repeat(Math.round(p.rating))}${'☆'.repeat(5 - Math.round(p.rating))} ${Fmt.num(p.rating, 1)}</span>
            <span>${Fmt.num(p.sold)} terjual · ${Fmt.num(p.views)} dilihat</span>
          </div>
          <div style="margin:18px 0">
            <label class="label">Jumlah</label>
            <div class="qty-box">
              <button id="qty-minus">−</button>
              <input type="number" id="qty-input" value="1" min="1" max="${p.stock}" style="width:60px;text-align:center">
              <button id="qty-plus">+</button>
            </div>
            <span class="hint">Stok: ${p.stock} pcs</span>
          </div>
          ${p.sizes && p.sizes.length ? `<div style="margin-bottom:14px"><label class="label">Ukuran</label><div class="opt-row" id="size-options">${p.sizes.map((s, i) => `<button class="opt ${i === 0 ? 'is-on' : ''}" data-size="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>` : ''}
          ${p.colors && p.colors.length ? `<div style="margin-bottom:14px"><label class="label">Warna</label><div class="opt-row" id="color-options">${p.colors.map((c, i) => `<button class="opt ${i === 0 ? 'is-on' : ''}" data-color="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>` : ''}
          <button class="btn btn-primary btn-lg" id="add-to-cart" ${outOfStock ? 'disabled' : ''} style="width:100%;margin-top:18px">
            ${outOfStock ? 'Stok Habis' : '🛒 Tambah ke Keranjang'}
          </button>
          <div class="card card-pad" style="margin-top:18px">
            <h4>Deskripsi</h4>
            <p style="margin:10px 0 0;line-height:1.7">${esc(p.description || 'Belum ada deskripsi.')}</p>
          </div>
        </div>
      </div>
    </div></div>`;

    // Bind gallery thumbs
    $$('.gthumb').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.gthumb').forEach(b => b.classList.remove('is-on'));
        btn.classList.add('is-on');
        $('#main-image').src = btn.dataset.img;
      });
    });

    // Bind size/color options
    $$('#size-options .opt').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('#size-options .opt').forEach(b => b.classList.remove('is-on'));
        btn.classList.add('is-on');
      });
    });
    $$('#color-options .opt').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('#color-options .opt').forEach(b => b.classList.remove('is-on'));
        btn.classList.add('is-on');
      });
    });

    // Bind quantity controls
    const qtyInput = $('#qty-input');
    $('#qty-minus').addEventListener('click', () => {
      const val = parseInt(qtyInput.value) || 1;
      if (val > 1) qtyInput.value = val - 1;
    });
    $('#qty-plus').addEventListener('click', () => {
      const val = parseInt(qtyInput.value) || 1;
      if (val < p.stock) qtyInput.value = val + 1;
    });

    // Bind add to cart
    $('#add-to-cart').addEventListener('click', async () => {
      const size = $('#size-options .is-on')?.dataset.size || '';
      const color = $('#color-options .is-on')?.dataset.color || '';
      const qty = parseInt(qtyInput.value) || 1;

      try {
        const res = await API.post('/api/cart', { product_id: p.id, size, color, qty });
        State.cart = res;
        updateCartBadge();
        toast('Ditambahkan ke keranjang ✓', 'ok');
      } catch (err) {
        toast(err.message, 'err');
      }
    });

    bindInternalLinks();
  } catch (err) {
    renderError(err);
  }
}

/* -------------------------------- Keranjang -------------------------------- */
async function pageKeranjang() {
  view().innerHTML = `<div class="section"><div class="wrap">${skeletonGrid(3)}</div></div>`;
  try {
    const cart = await API.get('/api/cart');
    State.cart = cart;
    if (!cart.items.length) {
      view().innerHTML = `<div class="section"><div class="wrap"><div class="card card-pad empty">
        <div class="big">🛒</div><h2>Keranjang Kosong</h2>
        <p class="muted">Yuk, mulai belanja produk kami!</p>
        <a href="/katalog" class="btn btn-primary" data-link>Lihat Katalog</a>
      </div></div></div>`;
      bindInternalLinks();
      return;
    }
    const s = State.settings || {};
    view().innerHTML = `
    <div class="page-head"><div class="wrap"><h1>🛒 Keranjang Belanja</h1></div></div>
    <div class="section" style="padding-top:26px"><div class="wrap"><div class="grid-2" style="grid-template-columns:1fr 380px;gap:30px">
      <div class="card card-pad">
        ${cart.items.map((it) => `
        <div class="citem" data-id="${it.id}">
          <div class="cthumb"><img src="/${esc(it.image)}" alt="" onerror="this.src='/img/placeholder.svg'"></div>
          <div class="cinfo">
            <h4>${esc(it.name)}</h4>
            ${it.size || it.color ? `<div class="cvar">${esc([it.size, it.color].filter(Boolean).join(' / '))}</div>` : ''}
            <div class="row" style="gap:10px;margin-top:8px">
              <div class="qty-box" style="height:36px">
                <button data-act="min" style="width:32px">−</button>
                <input type="number" value="${it.qty}" min="1" style="width:48px;text-align:center">
                <button data-act="plus" style="width:32px">+</button>
              </div>
              <button class="btn btn-ghost btn-sm" data-act="del" style="color:var(--bad)">Hapus</button>
            </div>
          </div>
          <div class="cright">
            <div class="cprice">${Fmt.rp(it.unit_price * it.qty)}</div>
            ${it.qty > 1 ? `<div class="tiny muted">${Fmt.rp(it.unit_price)} × ${it.qty}</div>` : ''}
          </div>
        </div>`).join('')}
      </div>
      <div>
        <div class="card card-pad summary">
          <h3 style="margin-bottom:14px">Ringkasan</h3>
          <div class="sum-row"><span>Subtotal (${cart.qty} item)</span><b>${Fmt.rp(cart.subtotal)}</b></div>
          ${s.FREE_SHIP_MIN && cart.subtotal >= Number(s.FREE_SHIP_MIN) ? `<div class="sum-row"><span>Ongkir</span><b style="color:var(--ok)">GRATIS</b></div>` : `<div class="sum-row"><span>Ongkir</span><span class="muted">Dihitung saat checkout</span></div>`}
          <div class="sum-row total"><span>Total</span><b>${Fmt.rp(cart.subtotal)}</b></div>
          <a href="/checkout" class="btn btn-primary btn-lg btn-block" data-link style="margin-top:16px">Lanjut Checkout →</a>
          <a href="/katalog" class="btn btn-ghost btn-block" data-link style="margin-top:8px">Lanjut Belanja</a>
        </div>
      </div>
    </div></div></div>`;
    $$('.citem').forEach((el) => {
      const id = el.dataset.id;
      const inp = el.querySelector('input[type=number]');
      el.querySelector('[data-act=min]').onclick = () => { inp.value = Math.max(1, Number(inp.value) - 1); updateCart(id, inp.value); };
      el.querySelector('[data-act=plus]').onclick = () => { inp.value = Number(inp.value) + 1; updateCart(id, inp.value); };
      inp.onchange = () => updateCart(id, inp.value);
      el.querySelector('[data-act=del]').onclick = () => removeCart(id);
    });
    bindInternalLinks();
  } catch (err) { renderError(err); }
}
async function updateCart(id, qty) {
  try {
    const res = await API.patch('/api/cart/' + id, { qty: Number(qty) });
    State.cart = res; updateCartBadge();
    if (qty <= 0) pageKeranjang();
    else {
      const el = $(`.citem[data-id="${id}"] .cprice`);
      const it = res.items.find((x) => x.id == id);
      if (el && it) el.textContent = Fmt.rp(it.unit_price * it.qty);
    }
  } catch (err) { toast(err.message, 'err'); }
}
async function removeCart(id) {
  if (!await confirmModal('Hapus item?', 'Item akan dihapus dari keranjang.')) return;
  try {
    await API.del('/api/cart/' + id);
    toast('Item dihapus', 'ok');
    pageKeranjang();
  } catch (err) { toast(err.message, 'err'); }
}

/* -------------------------------- Checkout -------------------------------- */
async function pageCheckout() {
  if (!State.cart.items || !State.cart.items.length) {
    view().innerHTML = `<div class="section"><div class="wrap"><div class="card card-pad empty">
      <div class="big">🛒</div><h2>Keranjang Kosong</h2>
      <a href="/katalog" class="btn btn-primary" data-link>Lihat Katalog</a>
    </div></div></div>`;
    bindInternalLinks();
    return;
  }
  const u = State.user || {};
  const draft = Draft.load('checkout') || {};
  view().innerHTML = `
  <div class="page-head"><div class="wrap"><h1>💳 Checkout</h1></div></div>
  <div class="section" style="padding-top:26px"><div class="wrap"><div class="grid-2" style="grid-template-columns:1fr 420px;gap:30px">
    <form id="checkout-form" class="card card-pad" novalidate>
      <h3 style="margin-bottom:14px">Informasi Pengiriman</h3>
      <div class="grid-2">
        <div class="field"><label class="label">Nama penerima <span class="req">*</span></label>
          <input class="input" name="name" required value="${esc(draft.name || u.name || '')}"></div>
        <div class="field"><label class="label">No. HP <span class="req">*</span></label>
          <input class="input" name="phone" required value="${esc(draft.phone || u.phone || '')}"></div>
      </div>
      ${!State.user ? `<div class="field"><label class="label">Email <span class="req">*</span></label>
        <input class="input" type="email" name="email" required value="${esc(draft.email || '')}"></div>` : ''}
      <div class="field"><label class="label">Alamat lengkap <span class="req">*</span></label>
        <textarea class="textarea" name="address" required>${esc(draft.address || u.address || '')}</textarea></div>
      <div class="grid-2">
        <div class="field"><label class="label">Kota <span class="req">*</span></label>
          <input class="input" name="city" required value="${esc(draft.city || u.city || '')}"></div>
        <div class="field"><label class="label">Kode pos</label>
          <input class="input" name="postal" value="${esc(draft.postal || u.postal || '')}"></div>
      </div>
      <div class="grid-2">
        <div class="field"><label class="label">Kurir</label>
          <select class="select" name="courier">
            <option value="JNE">JNE</option><option value="JNT">J&T</option>
            <option value="SiCepat">SiCepat</option><option value="Antar jemput">Ambil di tempat</option>
          </select></div>
        <div class="field"><label class="label">Pembayaran</label>
          <select class="select" name="payment_method">
            <option value="transfer">Transfer Bank</option>
            <option value="qris">QRIS</option><option value="cod">COD</option>
          </select></div>
      </div>
      <div class="field"><label class="label">Catatan (opsional)</label>
        <input class="input" name="note" placeholder="Instruksi khusus"></div>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Buat Pesanan →</button>
    </form>
    <div>
      <div class="card card-pad summary">
        <h3 style="margin-bottom:14px">Ringkasan Pesanan</h3>
        ${State.cart.items.map((it) => `<div style="display:flex;gap:10px;margin-bottom:10px;font-size:.88rem">
          <div style="width:48px;height:48px;border-radius:8px;overflow:hidden;flex:none;background:var(--surface-2)">
            <img src="/${esc(it.image)}" style="width:100%;height:100%;object-fit:cover" onerror="this.src='/img/placeholder.svg'">
          </div>
          <div style="flex:1"><b>${esc(it.name)}</b><div class="tiny muted">${it.qty} × ${Fmt.rp(it.unit_price)}</div></div>
          <b>${Fmt.rp(it.unit_price * it.qty)}</b>
        </div>`).join('')}
        <div class="sum-row" style="margin-top:14px;border-top:1px solid var(--line);padding-top:14px">
          <span>Subtotal</span><b>${Fmt.rp(State.cart.subtotal)}</b>
        </div>
        <div class="sum-row"><span>Ongkir</span><span class="muted">Dihitung setelah alamat</span></div>
        <div class="sum-row total"><span>Total</span><b>${Fmt.rp(State.cart.subtotal)}</b></div>
      </div>
    </div>
  </div></div></div>`;
  const form = $('#checkout-form');
  form.addEventListener('input', () => Draft.save('checkout', Object.fromEntries(new FormData(form).entries())));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    if (!data.name || !data.phone || !data.address || !data.city) return toast('Lengkapi field wajib.', 'err');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Memproses…';
    try {
      const res = await API.post('/api/checkout', data);
      Draft.clear('checkout');
      toast('Pesanan berhasil dibuat! 🎉', 'ok');
      Router.go('/pesanan/' + res.order.id);
    } catch (err) { btn.disabled = false; btn.textContent = 'Buat Pesanan →'; toast(err.message, 'err'); }
  });
  bindInternalLinks();
}

/* -------------------------------- Lacak pesanan -------------------------------- */
function pageLacak() {
  view().innerHTML = `
  <div class="page-head"><div class="wrap"><h1>🔍 Lacak Pesanan</h1>
    <p>Masukkan kode pesanan dan email/no. HP yang dipakai saat order.</p></div></div>
  <div class="section" style="padding-top:26px"><div class="wrap">
    <div class="card card-pad" style="max-width:640px;margin:0 auto">
      <form id="track-form" novalidate>
        <div class="field"><label class="label">Kode Pesanan <span class="req">*</span></label>
          <input class="input" name="code" placeholder="Contoh: SKT-AB12CD" required style="text-transform:uppercase"></div>
        <div class="field"><label class="label">Email atau No. HP</label>
          <input class="input" name="email" placeholder="nama@email.com atau 08xxx"></div>
        <button class="btn btn-primary btn-block" type="submit">Cari Pesanan</button>
      </form>
      <div id="track-result" style="margin-top:22px"></div>
    </div>
  </div></div>`;
  $('#track-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget).entries());
    if (!data.code) return toast('Masukkan kode pesanan.', 'err');
    const btn = e.currentTarget.querySelector('button');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Mencari…';
    try {
      const q = new URLSearchParams({ code: data.code.toUpperCase() });
      if (data.email) q.set('email', data.email);
      const res = await API.get('/api/track?' + q.toString());
      renderTrackResult(res);
    } catch (err) {
      $('#track-result').innerHTML = `<div class="alert alert-err">⚠️ ${esc(err.message)}</div>`;
    } finally { btn.disabled = false; btn.textContent = 'Cari Pesanan'; }
  });
}
function renderTrackResult(res) {
  const o = res.order;
  const steps = ['pending', 'paid', 'printing', 'shipped', 'completed'];
  const labels = ['Menunggu Bayar', 'Dibayar', 'Diproses', 'Dikirim', 'Selesai'];
  const curStep = steps.indexOf(o.status);
  const cancelled = o.status === 'cancelled' || o.status === 'refunded';
  $('#track-result').innerHTML = `
    <div class="alert alert-ok">✅ Pesanan <b>${esc(o.code)}</b> ditemukan.</div>
    ${cancelled ? `<div class="alert alert-err">❌ Pesanan ${esc(o.status_label)}</div>` : `
    <div class="steps" style="margin:22px 0">
      ${steps.map((s, i) => `<div class="step ${i < curStep ? 'done' : ''} ${i === curStep ? 'current' : ''}">
        <div class="dot">${i < curStep ? '✓' : i + 1}</div><div class="slbl">${labels[i]}</div>
      </div>`).join('')}
    </div>`}
    <div class="card card-pad" style="margin-top:18px">
      <div class="row between" style="margin-bottom:12px">
        <b>Status: <span class="badge badge-${cancelled ? 'bad' : 'primary'}">${esc(o.status_label)}</span></b>
        <span class="tiny muted">${Fmt.dt(o.created_at)}</span>
      </div>
      ${o.items.map((it) => `<div style="display:flex;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)">
        <div style="width:44px;height:44px;border-radius:8px;overflow:hidden;flex:none;background:var(--surface-2)">
          <img src="/${esc(it.image || '')}" style="width:100%;height:100%;object-fit:cover" onerror="this.src='/img/placeholder.svg'">
        </div>
        <div style="flex:1"><b>${esc(it.name)}</b>${it.variant ? `<div class="tiny muted">${esc(it.variant)}</div>` : ''}</div>
        <b>×${it.qty}</b>
      </div>`).join('')}
      <div class="sum-row" style="margin-top:12px"><span>Total</span><b>${Fmt.rp(o.total)}</b></div>
      ${o.tracking_number ? `<div class="sum-row"><span>No. Resi</span><b class="mono">${esc(o.tracking_number)}</b></div>` : ''}
      ${o.is_paid ? '<div class="sum-row"><span>Pembayaran</span><b style="color:var(--ok)">✓ Lunas</b></div>' : '<div class="sum-row"><span>Pembayaran</span><b style="color:var(--warn)">Belum dibayar</b></div>'}
    </div>
    ${res.history && res.history.length ? `<div class="card card-pad" style="margin-top:14px"><h4 style="margin-bottom:12px">Riwayat</h4>
      <div class="timeline">${res.history.map((h) => `<div class="tl-item">
        <div class="tl-msg">${esc(h.message)}</div><div class="tl-time">${Fmt.dt(h.created_at)}</div>
      </div>`).join('')}</div></div>` : ''}`;
}

/* -------------------------------- Detail pesanan -------------------------------- */
async function pagePesanan(params) {
  view().innerHTML = `<div class="section"><div class="wrap">${skeletonRows(4)}</div></div>`;
  try {
    const res = await API.get('/api/orders/' + encodeURIComponent(params.id));
    const o = res.order;
    const paid = o.payment_status === 'paid';
    const cancelled = o.status === 'cancelled' || o.status === 'refunded';
    const steps = ['pending', 'paid', 'printing', 'shipped', 'completed'];
    const labels = ['Menunggu Bayar', 'Dibayar', 'Diproses', 'Dikirim', 'Selesai'];
    const curStep = steps.indexOf(o.status);

    view().innerHTML = `
    <div class="page-head"><div class="wrap">
      <div class="breadcrumb"><a href="/" data-link>Beranda</a> <span>/</span> <a href="/akun" data-link>Akun</a> <span>/</span> <span>${esc(o.code)}</span></div>
      <h1>Pesanan ${esc(o.code)}</h1>
      <p>Dibuat ${Fmt.dt(o.created_at)}</p>
    </div></div>
    <div class="section" style="padding-top:26px"><div class="wrap">
      ${cancelled ? `<div class="alert alert-err">❌ Pesanan ${esc(o.status_label)}</div>` : `
      <div class="card card-pad" style="margin-bottom:18px"><h4 style="margin-bottom:12px">Status</h4>
        <div class="steps">${steps.map((s, i) => `<div class="step ${i < curStep ? 'done' : ''} ${i === curStep ? 'current' : ''}">
          <div class="dot">${i < curStep ? '✓' : i + 1}</div><div class="slbl">${labels[i]}</div>
        </div>`).join('')}</div>
      </div>`}
      <div class="grid-2" style="grid-template-columns:1fr 380px;gap:30px">
        <div>
          <div class="card card-pad">
            <h4 style="margin-bottom:12px">Item Pesanan</h4>
            ${o.items.map((it) => `<div style="display:flex;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)">
              <div style="width:56px;height:56px;border-radius:10px;overflow:hidden;flex:none;background:var(--surface-2)">
                <img src="/${esc(it.image || '')}" style="width:100%;height:100%;object-fit:cover" onerror="this.src='/img/placeholder.svg'">
              </div>
              <div style="flex:1"><b>${esc(it.name)}</b>
                ${it.variant ? `<div class="tiny muted">${esc(it.variant)}</div>` : ''}
              </div>
              <div style="text-align:right"><b>${Fmt.rp(it.unit_price * it.qty)}</b>
                <div class="tiny muted">${it.qty} × ${Fmt.rp(it.unit_price)}</div>
              </div>
            </div>`).join('')}
          </div>
          ${res.history && res.history.length ? `<div class="card card-pad" style="margin-top:18px"><h4 style="margin-bottom:12px">Riwayat</h4>
            <div class="timeline">${res.history.map((h) => `<div class="tl-item">
              <div class="tl-msg">${esc(h.message)}</div><div class="tl-time">${Fmt.dt(h.created_at)}</div>
            </div>`).join('')}</div></div>` : ''}
        </div>
        <div>
          <div class="card card-pad summary">
            <h4 style="margin-bottom:12px">Ringkasan</h4>
            <div class="sum-row"><span>Subtotal</span><b>${Fmt.rp(o.subtotal)}</b></div>
            ${o.discount ? `<div class="sum-row"><span>Diskon</span><b class="neg">-${Fmt.rp(o.discount)}</b></div>` : ''}
            <div class="sum-row"><span>Ongkir</span><b>${Fmt.rp(o.shipping_cost)}</b></div>
            <div class="sum-row total"><span>Total</span><b>${Fmt.rp(o.total)}</b></div>
          </div>
          ${!paid && res.payment ? `<div class="card card-pad" style="margin-top:14px;border:1.5px dashed var(--warn)">
            <h4 style="color:var(--warn)">⏳ Menunggu Pembayaran</h4>
            <div class="pay-box" style="margin-top:10px">
              <div class="copy-row"><span>Total</span><span onclick="copyText('${o.total}')">${Fmt.rp(o.total)} 📋</span></div>
              <div class="copy-row"><span>Rekening</span><span onclick="copyText('${esc(res.payment.account)}')">${esc(res.payment.account)} 📋</span></div>
            </div>
            <form id="proof-form" style="margin-top:12px">
              <label class="label">Upload bukti transfer</label>
              <input type="file" name="proof" accept="image/*,.pdf" required style="padding:8px;margin-bottom:10px">
              <button class="btn btn-primary btn-block" type="submit">Kirim Bukti</button>
            </form>
          </div>` : ''}
          <div class="card card-pad" style="margin-top:14px">
            <h4>Alamat Pengiriman</h4>
            <p style="margin:8px 0 0;font-size:.9rem">
              <b>${esc(o.receiver_name)}</b><br>${esc(o.receiver_phone)}<br>
              ${esc(o.address)}<br>${esc(o.city)} ${o.postal ? esc(o.postal) : ''}
            </p>
          </div>
        </div>
      </div>
    </div></div>`;
    const proofForm = $('#proof-form');
    if (proofForm) proofForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const btn = e.currentTarget.querySelector('button');
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
      try {
        await API.post('/api/orders/' + o.id + '/payment', fd);
        toast('Bukti terkirim! ✓', 'ok');
        pagePesanan(params);
      } catch (err) { btn.disabled = false; btn.textContent = 'Kirim Bukti'; toast(err.message, 'err'); }
    });
    bindInternalLinks();
  } catch (err) { renderError(err); }
}

/* -------------------------------- Halaman Akun -------------------------------- */
async function pageAkun() {
  if (!State.user) {
    view().innerHTML = `<div class="section"><div class="wrap"><div class="card card-pad empty">
      <div class="big">🔒</div><h2>Anda belum login</h2>
      <p class="muted">Silakan masuk atau daftar untuk mengakses akun Anda.</p>
      <div class="row" style="justify-content:center;gap:10px">
        <button class="btn btn-primary" data-login>Masuk</button>
        <button class="btn btn-ghost" data-register>Daftar</button>
      </div>
    </div></div></div>`;
    $('[data-login]').addEventListener('click', () => openAuthModal('login'));
    $('[data-register]').addEventListener('click', () => openAuthModal('register'));
    return;
  }
  const tab = new URLSearchParams(location.search).get('tab') || 'pesanan';
  view().innerHTML = `
  <div class="page-head"><div class="wrap"><h1>👤 Akun Saya</h1></div></div>
  <div class="section" style="padding-top:26px"><div class="wrap">
    <div class="acct">
      <div class="card acct-nav">
        <button data-tab="pesanan" class="${tab === 'pesanan' ? 'is-on' : ''}">📦 Pesanan Saya</button>
        <button data-tab="profil" class="${tab === 'profil' ? 'is-on' : ''}">👤 Profil</button>
        <button data-tab="password" class="${tab === 'password' ? 'is-on' : ''}">🔒 Ganti Password</button>
      </div>
      <div id="acct-content">${skeletonRows(4)}</div>
    </div>
  </div></div>`;
  $$('.acct-nav button').forEach((b) => b.addEventListener('click', () => {
    $$('.acct-nav button').forEach((x) => x.classList.remove('is-on'));
    b.classList.add('is-on');
    const t = b.dataset.tab;
    history.replaceState({}, '', '/akun?tab=' + t);
    loadAccountTab(t);
  }));
  await loadAccountTab(tab);
}

async function loadAccountTab(tab) {
  const host = $('#acct-content');
  if (!host) return;

  if (tab === 'pesanan') {
    try {
      const res = await API.get('/api/orders');
      if (!res.items.length) {
        host.innerHTML = `<div class="card card-pad empty">
          <div class="big">📭</div><h3>Belum ada pesanan</h3>
          <p class="muted">Yuk, mulai belanja produk kami!</p>
          <a href="/katalog" class="btn btn-primary" data-link>Lihat Katalog</a>
        </div>`;
        bindInternalLinks();
        return;
      }
      host.innerHTML = `<div class="card">${res.items.map((o) => `
        <div class="ocard">
          <div class="oi"><img src="/${esc(o.items[0]?.image || '')}" onerror="this.src='/img/placeholder.svg'"></div>
          <div style="flex:1">
            <b>${esc(o.code)}</b>
            <div class="tiny muted">${Fmt.dt(o.created_at)} · ${o.items.length} item</div>
            <div style="margin-top:6px"><span class="badge badge-${o.payment_status === 'paid' ? 'ok' : 'warn'}">${esc(o.status_label)}</span></div>
          </div>
          <div style="text-align:right">
            <b>${Fmt.rp(o.total)}</b>
            <div><a href="/pesanan/${o.id}" class="btn btn-ghost btn-sm" data-link style="margin-top:6px">Detail</a></div>
          </div>
        </div>`).join('')}</div>`;
      bindInternalLinks();
    } catch (err) { host.innerHTML = `<div class="alert alert-err">⚠️ ${esc(err.message)}</div>`; }
  }

  else if (tab === 'profil') {
    const u = State.user;
    host.innerHTML = `<div class="card card-pad">
      <div class="profile-hero">
        ${avatarHtml(u, '')}
        <div><h3 style="margin:0">${esc(u.name)}</h3><div class="tiny muted">${esc(u.email)}</div></div>
      </div>
      <form id="profile-form" style="margin-top:20px">
        <div class="grid-2">
          <div class="field"><label class="label">Nama</label><input class="input" name="name" value="${esc(u.name)}"></div>
          <div class="field"><label class="label">No. HP</label><input class="input" name="phone" value="${esc(u.phone || '')}"></div>
        </div>
        <div class="field"><label class="label">Alamat</label><textarea class="textarea" name="address">${esc(u.address || '')}</textarea></div>
        <div class="grid-2">
          <div class="field"><label class="label">Kota</label><input class="input" name="city" value="${esc(u.city || '')}"></div>
          <div class="field"><label class="label">Kode Pos</label><input class="input" name="postal" value="${esc(u.postal || '')}"></div>
        </div>
        <button class="btn btn-primary" type="submit">Simpan Perubahan</button>
      </form>
    </div>`;
    $('#profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget).entries());
      const btn = e.currentTarget.querySelector('button');
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
      try {
        await API.put('/api/auth/profile', data);
        await State.refresh();
        renderAuthArea();
        toast('Profil diperbarui ✓', 'ok');
      } catch (err) { toast(err.message, 'err'); }
      finally { btn.disabled = false; btn.textContent = 'Simpan Perubahan'; }
    });
  }

  else if (tab === 'password') {
    host.innerHTML = `<div class="card card-pad" style="max-width:520px">
      <h3>Ganti Password</h3>
      <form id="pw-form">
        <div class="field"><label class="label">Password Lama</label>
          <input class="input" type="password" name="current_password" required></div>
        <div class="field"><label class="label">Password Baru</label>
          <input class="input" type="password" name="new_password" required minlength="8"></div>
        <div class="field"><label class="label">Konfirmasi Password Baru</label>
          <input class="input" type="password" name="confirm_password" required></div>
        <button class="btn btn-primary" type="submit">Ganti Password</button>
      </form>
    </div>`;
    $('#pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget).entries());
      if (data.new_password !== data.confirm_password) return toast('Konfirmasi password tidak cocok.', 'err');
      const btn = e.currentTarget.querySelector('button');
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
      try {
        await API.post('/api/auth/password', data);
        toast('Password berhasil diubah ✓', 'ok');
        e.currentTarget.reset();
      } catch (err) { toast(err.message, 'err'); }
      finally { btn.disabled = false; btn.textContent = 'Ganti Password'; }
    });
  }
}

/* -------------------------------- Router Boot -------------------------------- */
function boot() {
  // Register routes
  Router.add('/', pageHome);
  Router.add('/katalog', pageKatalog);
  Router.add('/produk/:slug', pageProduk);
  Router.add('/custom', pageCustom);
  Router.add('/keranjang', pageKeranjang);
  Router.add('/checkout', pageCheckout);
  Router.add('/lacak', pageLacak);
  Router.add('/pesanan/:id', pagePesanan);
  Router.add('/akun', pageAkun);

  // Load initial state
  State.refresh().then(() => {
    renderAuthArea();
    renderFooter();
  });

  // Initial render
  Router.render();

  // Bind mobile menu
  const burger = $('#burger');
  const mm = $('#mobile-menu');
  if (burger && mm) {
    burger.addEventListener('click', () => mm.classList.add('open'));
    $('#mm-close').addEventListener('click', () => mm.classList.remove('open'));
  }

  // Bind auth buttons
  const loginBtn = $('[data-login]');
  const registerBtn = $('[data-register]');
  if (loginBtn) loginBtn.addEventListener('click', () => openAuthModal('login'));
  if (registerBtn) registerBtn.addEventListener('click', () => openAuthModal('register'));

  // Bind internal links
  bindInternalLinks();
}

// Start app when DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
