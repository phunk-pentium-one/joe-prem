'use strict';
/**
 * Route publik: katalog, detail produk, keranjang, checkout, bayar, lacak pesanan.
 */
const path = require('path');
const cfg = require('../config');
const { all, get, run, nowIso, setting } = require('../lib/db');
const store = require('../lib/store');
const auth = require('../lib/auth');
const uploads = require('../lib/uploads');
const {
  badRequest, notFound, money, str, text, clean, isBlank, isEmail, formatDate, formatRupiah
} = require('../lib/utils');

/* --------------------------------- Katalog --------------------------------- */

async function home(ctx) {
  const featured = store.listProducts({ featured: true, limit: 8 }).items;
  const newest = store.listProducts({ sort: 'new', limit: 8 }).items;
  const best = store.listProducts({ sort: 'popular', limit: 8 }).items;
  return {
    ok: true,
    banners: all('SELECT * FROM banners WHERE is_active = 1 ORDER BY sort ASC, id DESC'),
    categories: store.listCategories(),
    featured,
    newest,
    best_seller: best,
    testimonials: all("SELECT * FROM testimonials WHERE status = 'approved' ORDER BY id DESC LIMIT 6"),
    stats: {
      products: get('SELECT COUNT(*) AS c FROM products WHERE is_active = 1').c,
      sold: money(get('SELECT COALESCE(SUM(sold),0) AS s FROM products').s),
      members: get("SELECT COUNT(*) AS c FROM users WHERE role = 'member'").c,
      rating: money(get('SELECT COALESCE(AVG(rating),5) AS r FROM testimonials WHERE status = \'approved\'').r * 10) / 10
    },
    settings: authRoutes.publicSettings()
  };
}

async function products(ctx) {
  const q = ctx.query;
  const per = Math.min(60, Math.max(1, parseInt(q.per, 10) || 12));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const res = store.listProducts({
    search: q.search, category: q.category, sort: q.sort, min: q.min, max: q.max,
    inStock: q.stock === '1', featured: q.featured === '1',
    limit: per, offset: (page - 1) * per
  });
  return { ok: true, ...res, page, per, pages: Math.max(1, Math.ceil(res.total / per)) };
}

async function productDetail(ctx) {
  const p = store.getProduct(ctx.params.slug);
  if (!p || (!p.is_active && (!ctx.user || ctx.user.role !== 'admin'))) throw notFound('Produk tidak ditemukan.');
  store.bumpViews(p.id);
  const related = store.listProducts({ category: p.category_slug, limit: 4 }).items.filter((x) => x.id !== p.id);
  const reviews = all(
    "SELECT name, rating, message, created_at FROM testimonials WHERE status = 'approved' AND (product = ? OR product = '') ORDER BY id DESC LIMIT 5",
    p.name
  );
  return { ok: true, product: { ...p, views: p.views + 1 }, related, reviews };
}

async function categories(ctx) {
  return { ok: true, items: store.listCategories() };
}

async function publicSettings(ctx) {
  return { ok: true, settings: authRoutes.publicSettings() };
}

const authRoutes = require('./auth');
/* -------------------------------- Keranjang -------------------------------- */

async function cartView(ctx) {
  const summary = store.cartSummary(ctx);
  return { ok: true, ...summary, free_ship_min: money(setting('FREE_SHIP_MIN', 0)), member_discount_pct: money(setting('DISKON_MEMBER', 0)) };
}

async function cartAdd(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || ctx.body.csrf);
  const b = ctx.body || {};
  let designFile = '';
  const file = (ctx.files || []).find((f) => f.field === 'design');
  if (file) designFile = uploads.saveUpload(file, 'designs', cfg.ALLOWED_DESIGN_EXT).path;
  const summary = store.addToCart(ctx, { ...b, design_file: designFile });
  return { ok: true, ...summary };
}

async function cartUpdate(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || ctx.body.csrf);
  return { ok: true, ...store.updateCartItem(ctx, Number(ctx.params.id), ctx.body.qty) };
}

async function cartRemove(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || (ctx.body && ctx.body.csrf));
  return { ok: true, ...store.removeCartItem(ctx, Number(ctx.params.id)) };
}

async function cartClear(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || (ctx.body && ctx.body.csrf));
  return { ok: true, ...store.clearCart(ctx) };
}

/* ------------------------- Estimasi ongkir & promo ------------------------- */

async function shipping(ctx) {
  const { city, courier, weight } = ctx.query;
  const w = money(weight) || (ctx.session ? store.cartSummary(ctx).weight : 0);
  const est = store.estimateShipping(city, w, courier || 'JNE');
  const total = ctx.session ? store.cartSummary(ctx).subtotal : 0;
  const threshold = money(setting('FREE_SHIP_MIN', 0));
  if (threshold > 0 && total >= threshold) est.cost = 0, est.free = true, est.zone = 'Gratis Ongkir';
  return { ok: true, estimate: est, cart_subtotal: total };
}

async function promoCheck(ctx) {
  const code = str(ctx.query.code || ctx.body.code);
  const promo = store.findPromo(code);
  if (!promo) throw badRequest('Kode promo tidak ditemukan atau sudah kedaluwarsa.');
  const subtotal = store.cartSummary(ctx).subtotal;
  const cut = store.promoDiscount(promo, subtotal);
  if (cut <= 0) throw badRequest(`Minimal belanja ${formatRupiah(promo.min_purchase)} untuk kode ini.`);
  return {
    ok: true,
    code: promo.code,
    title: promo.title,
    discount: cut,
    type: promo.type,
    value: money(promo.value)
  };
}
/* -------------------------------- Checkout -------------------------------- */

/** Preview total sebelum user menekan "Buat Pesanan" */
async function checkoutPreview(ctx) {
  const b = ctx.body || ctx.query || {};
  const summary = store.cartSummary(ctx);
  if (!summary.items.length) throw badRequest('Keranjang masih kosong.');
  const city = str(b.city, ctx.user ? ctx.user.city : '');
  const q = store.quoteOrder({
    items: summary.items,
    user: ctx.user,
    promoCode: b.promo_code,
    usePoints: !!b.use_points && !!ctx.user,
    city,
    weight: summary.weight,
    courier: str(b.courier, 'JNE'),
    freeShipOverride: b.pickup ? { cost: 0 } : null
  });
  return { ok: true, quote: stripPromo(q), subtotal: summary.subtotal, qty: summary.qty, weight: summary.weight };
}

/** Hilangkan objek promo mentah dari respons (hemat payload) */
function stripPromo(q) {
  const { promo, ...rest } = q;
  return rest;
}

/** Buat pesanan dari keranjang */
async function checkout(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || (ctx.body && ctx.body.csrf));
  const b = ctx.body || {};
  if (!ctx.user && !isEmail(b.email)) throw badRequest('Email wajib diisi & valid untuk pesanan tamu.');
  if (isBlank(b.name)) throw badRequest('Nama penerima wajib diisi.');
  if (isBlank(b.phone)) throw badRequest('Nomor HP wajib diisi.');
  if (isBlank(b.address)) throw badRequest('Alamat lengkap wajib diisi.');

  const order = store.createOrder(ctx, b);
  auth.log(ctx, 'order_create', 'order', order.code, `Pesanan ${order.code} - ${formatRupiah(order.total)}`);
  return { ok: true, order, payment: paymentInstructions(order) };
}

/** Instruksi transfer/QRIS yang ditampilkan ke pembeli */
function paymentInstructions(order) {
  return {
    total: money(order.total),
    code: order.code,
    account: str(setting('REKENING_BANK', 'BCA 1234567890 a.n. Kaos Ink')),
    whatsapp: str(setting('WHATSAPP', '')),
    deadline: formatDate(new Date(new Date(order.created_at).getTime() + 24 * 3600000), 'full'),
    note: 'Transfer sesuai nominal, lalu unggah bukti pembayaran agar pesanan segera diproses.'
  };
}

/* -------------------------------- Pesanan -------------------------------- */

/** Pesanan milik anggota yang sedang login */
async function myOrders(ctx) {
  auth.requireAuth(ctx);
  const { status, page } = ctx.query;
  const per = 10;
  const p = Math.max(1, parseInt(page, 10) || 1);
  const res = store.listOrders({ userId: ctx.user.id, status, limit: per, offset: (p - 1) * per });
  return { ok: true, ...res, page: p, per, pages: Math.max(1, Math.ceil(res.total / per)) };
}

/** Detail satu pesanan (milik sendiri, atau tamu dengan email) */
async function orderDetail(ctx) {
  const order = store.getOrder(ctx.params.id);
  if (!order) throw notFound('Pesanan tidak ditemukan.');
  const isAdmin = ctx.user && ctx.user.role === 'admin';
  const isOwner = ctx.user && order.user_id === ctx.user.id;
  const isGuest = !order.user_id && order.guest_email && ctx.session
    && String(ctx.query.email || '').toLowerCase() === String(order.guest_email).toLowerCase();
  if (!isAdmin && !isOwner && !isGuest) throw notFound('Pesanan tidak ditemukan.');

  const history = all('SELECT * FROM order_history WHERE order_id = ? ORDER BY id ASC', order.id);
  return { ok: true, order, history, payment: order.payment_status === 'paid' ? null : paymentInstructions(order) };
}
/** Unggah bukti pembayaran oleh pembeli */
async function uploadPayment(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || (ctx.body && ctx.body.csrf));
  const order = store.getOrder(Number(ctx.params.id));
  if (!order) throw notFound('Pesanan tidak ditemukan.');
  const isOwner = ctx.user && order.user_id === ctx.user.id;
  const isGuest = !order.user_id && order.guest_email && String(ctx.body.email || '').toLowerCase() === String(order.guest_email).toLowerCase();
  if (!isOwner && !isGuest) throw badRequest('Anda tidak dapat mengubah pesanan ini.');
  if (order.payment_status === 'paid') throw badRequest('Pesanan ini sudah lunas.');

  const file = (ctx.files || []).find((f) => f.field === 'proof' || f.field === 'bukti');
  if (!file) throw badRequest('File bukti pembayaran tidak ditemukan.');
  const saved = uploads.saveUpload(file, 'payments', cfg.ALLOWED_IMAGE_EXT.concat(['pdf']), cfg.MAX_UPLOAD_BYTES);

  run("UPDATE orders SET payment_proof = ?, payment_status = 'verify', payment_method = ?, updated_at = ? WHERE id = ?",
    saved.path, text(ctx.body.method, 24, order.payment_method), nowIso(), order.id);
  store.addHistory(order.id, order.status, 'Bukti pembayaran diunggah, menunggu verifikasi admin.', 'pembeli');
  auth.log(ctx, 'payment_upload', 'order', order.code, `Bukti bayar ${order.code}`);

  return { ok: true, proof: saved.url, message: 'Bukti pembayaran terkirim. Admin akan memverifikasi.' };
}

/** Lacak pesanan publik dengan kode + email/HP */
async function track(ctx) {
  const code = String(ctx.query.code || '').trim().toUpperCase();
  if (isBlank(code)) throw badRequest('Masukkan nomor pesanan.');
  const order = store.getOrder(code);
  if (!order) throw notFound('Pesanan tidak ditemukan. Periksa kembali kode Anda.');
  const ident = String(ctx.query.email || ctx.query.phone || '').trim().toLowerCase();
  const match = (order.guest_email && order.guest_email.toLowerCase() === ident)
    || String(order.receiver_phone).replace(/\D/g, '') === ident.replace(/\D/g, '')
    || (ctx.user && order.user_id === ctx.user.id);
  if (ident && !match) throw notFound('Data tidak cocok dengan pesanan tersebut.');

  const history = all('SELECT status, message, created_at FROM order_history WHERE order_id = ? ORDER BY id ASC', order.id);
  return {
    ok: true,
    order: {
      code: order.code, status: order.status, status_label: order.status_label, step: order.step,
      receiver_name: order.receiver_name, courier: order.courier, tracking_number: order.tracking_number,
      total: money(order.total), created_at: order.created_at, is_paid: order.payment_status === 'paid',
      items: order.items.map((i) => ({ name: i.name, qty: i.qty, variant: i.variant, image: i.image }))
    },
    history
  };
}

/** Ajukan pembatalan (anggota) */
async function cancelRequest(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || (ctx.body && ctx.body.csrf));
  auth.requireAuth(ctx);
  const order = store.getOrder(Number(ctx.params.id));
  if (!order || order.user_id !== ctx.user.id) throw notFound('Pesanan tidak ditemukan.');
  if (!['pending'].includes(order.status)) throw badRequest('Pesanan yang sudah dibayar/diproses tidak bisa dibatalkan sendiri. Hubungi admin.');
  store.updateOrderStatus(order.id, 'cancelled', {
    actor: 'pembeli',
    message: text(ctx.body.reason, 200, 'Dibatalkan oleh pembeli')
  });
  auth.log(ctx, 'order_cancel', 'order', order.code, ctx.body.reason || '');
  return { ok: true, order: store.getOrder(order.id) };
}
/* --------------------------- Custom order & design --------------------------- */

/** Kirim form custom design (langsung jadi pesanan) */
async function customOrder(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || (ctx.body && ctx.body.csrf));
  const b = ctx.body || {};
  if (isBlank(b.name) || isBlank(b.phone)) throw badRequest('Nama & nomor HP wajib diisi.');
  if (isBlank(b.description)) throw badRequest('Jelaskan kebutuhan sablon Anda.');

  const qty = Math.max(1, Math.min(5000, parseInt(b.quantity, 10) || 1));
  const min = money(setting('MIN_ORDER_CUSTOM', 1));
  if (qty < min) throw badRequest(`Minimal order custom ${min} pcs.`);

  const file = (ctx.files || []).find((f) => f.field === 'design' || f.field === 'file');
  const saved = file ? uploads.saveUpload(file, 'designs', cfg.ALLOWED_DESIGN_EXT).path : '';

  const item = {
    product_id: b.product_id ? Number(b.product_id) : null,
    name: text(b.product_type, 120, 'Custom Sablon'),
    unit_price: money(b.unit_price || setting('HARGA_CUSTOM_DEFAULT', 75000)),
    unit_cost: money(b.unit_cost || setting('HPP_CUSTOM_DEFAULT', 40000)),
    qty,
    size: text(b.size, 24),
    color: text(b.color, 40),
    image: saved || '',
    design_note: text(b.description, 500),
    design_file: saved,
    weight: money(b.weight || 300)
  };

  const order = store.createCustomOrder(ctx, b, [item]);
  run('UPDATE orders SET is_custom = 1 WHERE id = ?', order.id);
  auth.log(ctx, 'custom_order', 'order', order.code, `${qty} pcs - ${text(b.product_type, 60, 'custom')}`);
  return { ok: true, order: store.getOrder(order.id), payment: paymentInstructions(order) };
}
/** Request desain/konsultasi (belum menjadi pesanan) */
async function designRequest(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || (ctx.body && ctx.body.csrf));
  const b = ctx.body || {};
  if (isBlank(b.name) || isBlank(b.phone) || isBlank(b.description)) {
    throw badRequest('Nama, nomor HP, dan deskripsi wajib diisi.');
  }
  const file = (ctx.files || []).find((f) => f.field === 'design' || f.field === 'file');
  const saved = file ? uploads.saveUpload(file, 'designs', cfg.ALLOWED_DESIGN_EXT).path : '';
  const code = 'DR-' + Math.random().toString(36).slice(2, 8).toUpperCase();

  const res = run(
    `INSERT INTO design_requests(code, user_id, name, phone, email, product_type, quantity, size, color,
       material, deadline, budget, description, file, filename, status, created_at, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'baru',?,?)`,
    code, ctx.user ? ctx.user.id : null, clean(b.name, 80), text(b.phone, 24),
    text(b.email, 120), text(b.product_type, 60, 'Kaos'),
    Math.max(1, parseInt(b.quantity, 10) || 1), text(b.size, 24), text(b.color, 40),
    text(b.material, 60), b.deadline ? text(b.deadline, 12) : null,
    isBlank(b.budget) ? null : money(b.budget), text(b.description, 1000),
    saved, file ? file.filename : '', nowIso(), nowIso()
  );
  auth.log(ctx, 'design_request', 'design_request', code, text(b.description, 120));
  return { ok: true, id: Number(res.lastInsertRowid), code, message: 'Permintaan terkirim! Kami akan menghubungi via WhatsApp.' };
}

async function myDesignRequests(ctx) {
  auth.requireAuth(ctx);
  const items = all('SELECT * FROM design_requests WHERE user_id = ? ORDER BY id DESC', ctx.user.id);
  return { ok: true, items };
}

/* ------------------------------- Testimoni ------------------------------- */

async function testimonials(ctx) {
  const items = all("SELECT id, name, product, rating, message, photo, created_at FROM testimonials WHERE status = 'approved' ORDER BY id DESC LIMIT ?",
    Math.min(50, parseInt(ctx.query.limit, 10) || 12));
  return { ok: true, items };
}

async function addTestimonial(ctx) {
  auth.assertCsrf(ctx, ctx.headers['x-csrf-token'] || (ctx.body && ctx.body.csrf));
  const b = ctx.body || {};
  const name = clean(b.name, 80, ctx.user ? ctx.user.name : '');
  const message = text(b.message, 600);
  if (isBlank(name) || isBlank(message)) throw badRequest('Nama & pesan ulasan wajib diisi.');
  const rating = Math.min(5, Math.max(1, parseInt(b.rating, 10) || 5));

  const res = run(
    'INSERT INTO testimonials(user_id, name, product, rating, message, order_id, status, created_at) VALUES(?,?,?,?,?,?,?,?)',
    ctx.user ? ctx.user.id : null, name, text(b.product, 120), rating, message,
    b.order_id ? Number(b.order_id) : null, 'pending', nowIso()
  );
  auth.log(ctx, 'testimonial', 'testimonial', res.lastInsertRowid, message.slice(0, 80));
  return { ok: true, message: 'Terima kasih! Ulasan Anda akan tampil setelah disetujui admin.' };
}
/* ------------------------------ Daftar rute ------------------------------ */

function register(router) {
  router.get('/api/home', home);
  router.get('/api/products', products);
  router.get('/api/products/:slug', productDetail);
  router.get('/api/categories', categories);
  router.get('/api/settings', publicSettings);
  router.get('/api/testimonials', testimonials);
  router.post('/api/testimonials', addTestimonial, { csrf: true });
  router.get('/api/track', track);

  router.get('/api/cart', cartView);
  router.post('/api/cart', cartAdd, { csrf: true });
  router.patch('/api/cart/:id', cartUpdate, { csrf: true });
  router.delete('/api/cart/:id', cartRemove, { csrf: true });
  router.delete('/api/cart', cartClear, { csrf: true });

  router.get('/api/shipping', shipping);
  router.get('/api/promo/check', promoCheck);

  router.post('/api/checkout/preview', checkoutPreview);
  router.post('/api/checkout', checkout, { csrf: true });
  router.post('/api/custom-order', customOrder, { csrf: true });
  router.post('/api/design-request', designRequest, { csrf: true });

  router.get('/api/orders', myOrders, { auth: true });
  router.get('/api/orders/:id', orderDetail);
  router.post('/api/orders/:id/payment', uploadPayment, { csrf: true });
  router.post('/api/orders/:id/cancel', cancelRequest, { csrf: true, auth: true });
  router.get('/api/design-requests', myDesignRequests, { auth: true });
}

module.exports = {
  register, home, products, productDetail, categories, cartView, cartAdd, cartUpdate,
  cartRemove, cartClear, shipping, promoCheck, checkoutPreview, checkout, customOrder,
  designRequest, myOrders, orderDetail, uploadPayment, cancelRequest, track, testimonials,
  addTestimonial, paymentInstructions
};
