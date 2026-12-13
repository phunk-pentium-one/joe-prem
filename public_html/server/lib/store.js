'use strict';
/**
 * Layanan bisnis toko: katalog, keranjang, pesanan + jurnal keuangan otomatis.
 * Semua nilai uang memakai integer rupiah.
 */
const { all, get, run, tx, nowIso, setting, scalar } = require('./db');
const {
  badRequest, notFound, money, num, text, str, isBlank, orderCode, invoiceNumber,
  roundDownRibu, parseJsonSafe, ymd, addDays
} = require('./utils');

/* --------------------------------- Katalog --------------------------------- */

function effectivePrice(p) {
  const disc = p && p.discount_price ? money(p.discount_price) : 0;
  return disc > 0 && disc < money(p.price) ? disc : money(p.price);
}

function mapProduct(p) {
  if (!p) return null;
  return {
    ...p,
    price: money(p.price),
    discount_price: p.discount_price ? money(p.discount_price) : null,
    effective_price: effectivePrice(p),
    cost: money(p.cost),
    sizes: parseJsonSafe(p.sizes, []),
    colors: parseJsonSafe(p.colors, []),
    images: parseJsonSafe(p.images, []),
    is_on_sale: !!p.discount_price && money(p.discount_price) > 0 && money(p.discount_price) < money(p.price)
  };
}

const PRODUCT_SELECT = `SELECT p.*, c.name AS category_name, c.slug AS category_slug, c.icon AS category_icon
  FROM products p LEFT JOIN categories c ON c.id = p.category_id`;

/** true bila nilai berisi angka yang benar-benar diisi user */
function isMoney(v) {
  if (v === null || v === undefined || v === '') return false;
  const cleaned = String(v).replace(/[^\d.\-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.' || cleaned === '-.') return false;
  return Number.isFinite(Number(cleaned));
}


/** Filter + sortir + paging katalog produk */
function listProducts(opts = {}) {
  const {
    search = '', category = '', sort = 'new', min = null, max = null,
    onlyActive = true, featured = false, inStock = false,
    limit = 60, offset = 0
  } = opts;

  const where = [];
  const params = [];
  if (onlyActive) where.push('p.is_active = 1');
  if (featured) where.push('p.is_featured = 1');
  if (inStock) where.push('p.stock > 0');
  if (!isBlank(search)) {
    where.push('(p.name LIKE ? OR p.description LIKE ? OR p.material LIKE ? OR c.name LIKE ?)');
    const q = `%${String(search).trim()}%`;
    params.push(q, q, q, q);
  }
  if (!isBlank(category)) { where.push('c.slug = ?'); params.push(String(category)); }
  if (isMoney(min)) { where.push('COALESCE(NULLIF(p.discount_price,0), p.price) >= ?'); params.push(money(min)); }
  if (isMoney(max)) { where.push('COALESCE(NULLIF(p.discount_price,0), p.price) <= ?'); params.push(money(max)); }

  const orderMap = {
    new: 'p.created_at DESC',
    popular: 'p.sold DESC, p.views DESC',
    price_low: 'COALESCE(NULLIF(p.discount_price,0), p.price) ASC',
    price_high: 'COALESCE(NULLIF(p.discount_price,0), p.price) DESC',
    rating: 'p.rating DESC, p.rating_count DESC',
    name: 'p.name COLLATE NOCASE ASC'
  };
  const order = orderMap[sort] || orderMap.new;
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const countRow = get(`SELECT COUNT(*) AS c FROM products p LEFT JOIN categories c ON c.id = p.category_id ${whereSql}`, ...params);
  const total = countRow ? Number(countRow.c) : 0;
  const rows = all(`${PRODUCT_SELECT} ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params, Math.max(1, Math.min(200, limit)), Math.max(0, offset));

  return { items: rows.map(mapProduct), total, limit, offset };
}

function getProduct(idOrSlug) {
  const byId = /^\d+$/.test(String(idOrSlug));
  const row = get(`${PRODUCT_SELECT} WHERE p.${byId ? 'id' : 'slug'} = ?`,
    byId ? Number(idOrSlug) : String(idOrSlug));
  return mapProduct(row);
}

function listCategories({ onlyActive = true } = {}) {
  const rows = all(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id ${onlyActive ? 'AND p.is_active = 1' : ''}) AS product_count
     FROM categories c ${onlyActive ? 'WHERE c.is_active = 1' : ''}
     ORDER BY c.sort ASC, c.name ASC`
  );
  return rows;
}

function bumpViews(productId) {
  run('UPDATE products SET views = views + 1 WHERE id = ?', productId);
}

/* -------------------------------- Keranjang -------------------------------- */

/** Identitas pemegang keranjang: user login menang, selain itu anon_key */
function cartOwner(ctx) {
  if (ctx.user) return { user_id: ctx.user.id, anon_key: null };
  if (!ctx.session) throw badRequest('Sesi tidak tersedia.');
  return { user_id: null, anon_key: ctx.session.anon_key };
}

/** Pindahkan isi keranjang tamu ke akun setelah login */
function mergeCart(anonKey, userId) {
  if (!anonKey || !userId) return 0;
  let merged = 0;
  const guestItems = all('SELECT * FROM carts WHERE anon_key = ?', anonKey);
  for (const g of guestItems) {
    const mine = get('SELECT * FROM carts WHERE user_id = ? AND product_id = ? AND size = ? AND color = ?',
      userId, g.product_id, g.size || '', g.color || '');
    if (mine) {
      run('UPDATE carts SET qty = qty + ?, updated_at = ? WHERE id = ?', g.qty, nowIso(), mine.id);
      run('DELETE FROM carts WHERE id = ?', g.id);
    } else {
      run('UPDATE carts SET user_id = ?, anon_key = NULL WHERE id = ?', userId, g.id);
    }
    merged++;
  }
  return merged;
}

const CART_SELECT = `SELECT ct.id, ct.qty, ct.size, ct.color, ct.design_note, ct.design_file,
       ct.unit_price, ct.created_at, ct.updated_at, ct.product_id,
       p.name, p.slug, p.images, p.stock, p.is_active, p.weight, p.cost,
       p.price, p.discount_price, p.is_custom,
       c.name AS category_name
  FROM carts ct
  JOIN products p ON p.id = ct.product_id
  LEFT JOIN categories c ON c.id = p.category_id`;

/** Baris keranjang milik user login atau tamu (anon_key) */
function cartRows(ctx) {
  const { user_id, anon_key } = cartOwner(ctx);
  if (user_id) {
    return all(`${CART_SELECT} WHERE ct.user_id = ? ORDER BY ct.id ASC`, user_id);
  }
  return all(`${CART_SELECT} WHERE ct.anon_key = ? ORDER BY ct.id ASC`, anon_key);
}

/** Harga satuan yang berlaku untuk item keranjang (harga live, bukan tersimpan) */
function cartItemView(row) {
  const product = { price: row.price, discount_price: row.discount_price };
  const unit = effectivePrice(product);
  return {
    id: row.id,
    product_id: row.product_id,
    name: row.name,
    slug: row.slug,
    category_name: row.category_name,
    image: (parseJsonSafe(row.images, [])[0]) || '',
    size: row.size || '',
    color: row.color || '',
    qty: money(row.qty),
    weight: money(row.weight) || 250,
    unit_cost: money(row.cost),
    unit_price: unit,
    design_note: row.design_note || '',
    design_file: row.design_file || '',
    is_custom: !!row.is_custom,
    is_active: !!row.is_active,
    stock: money(row.stock),
    out_of_stock: !row.is_active || (!row.is_custom && money(row.stock) < money(row.qty)),
    total: unit * money(row.qty)
  };
}

/** Hitung subtotal + ringkasan keranjang */
function cartSummary(ctx) {
  const items = cartRows(ctx).map(cartItemView);
  const subtotal = items.reduce((s, i) => s + i.total, 0);
  const qty = items.reduce((s, i) => s + i.qty, 0);
  const weight = items.reduce((s, i) => s + i.weight * i.qty, 0);
  return { items, subtotal: money(subtotal), qty, weight: money(weight), valid: items.length > 0 && items.every((i) => !i.out_of_stock) };
}

/** Tambah item ke keranjang (gabungkan bila produk+varian sama) */
function addToCart(ctx, { product_id, size = '', color = '', qty = 1, design_note = '', design_file = '' }) {
  const { user_id, anon_key } = cartOwner(ctx);
  const pid = parseInt(product_id, 10);
  if (!pid) throw badRequest('Produk tidak valid.');
  const product = getProduct(pid);
  if (!product) throw notFound('Produk tidak ditemukan.');
  if (!product.is_active) throw badRequest('Produk sedang tidak tersedia.');

  const q = Math.max(1, Math.min(999, parseInt(qty, 10) || 1));
  if (!product.is_custom && product.stock <= 0) throw badRequest(`Stok "${product.name}" habis.`);
  if (!product.is_custom && q > product.stock) throw badRequest(`Stok "${product.name}" tinggal ${product.stock} pcs.`);

  const sizeVal = text(size, 24);
  const colorVal = text(color, 40);
  const unit = effectivePrice(product);

  const existing = user_id
    ? get('SELECT * FROM carts WHERE user_id = ? AND product_id = ? AND size = ? AND color = ?', user_id, pid, sizeVal, colorVal)
    : get('SELECT * FROM carts WHERE anon_key = ? AND product_id = ? AND size = ? AND color = ?', anon_key, pid, sizeVal, colorVal);

  if (existing) {
    const max = product.is_custom ? 9999 : Math.max(1, money(product.stock));
    run('UPDATE carts SET qty = ?, unit_price = ?, design_note = ?, design_file = ?, updated_at = ? WHERE id = ?',
      Math.min(max, money(existing.qty) + q), unit,
      text(design_note, 500, existing.design_note || ''),
      design_file || existing.design_file || '', nowIso(), existing.id);
  } else {
    run('INSERT INTO carts(user_id, anon_key, product_id, size, color, qty, design_note, design_file, unit_price, created_at, updated_at) ' +
      'VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      user_id, anon_key, pid, sizeVal, colorVal, q, text(design_note, 500), design_file || '', unit, nowIso(), nowIso());
  }
  return cartSummary(ctx);
}
/** Ubah jumlah item; qty <= 0 berarti hapus */
function updateCartItem(ctx, id, qty) {
  const { user_id, anon_key } = cartOwner(ctx);
  const item = user_id
    ? get('SELECT * FROM carts WHERE id = ? AND user_id = ?', id, user_id)
    : get('SELECT * FROM carts WHERE id = ? AND anon_key = ?', id, anon_key);
  if (!item) throw notFound('Item keranjang tidak ditemukan.');

  const q = parseInt(qty, 10);
  if (!Number.isFinite(q) || q <= 0) {
    run('DELETE FROM carts WHERE id = ?', id);
    return cartSummary(ctx);
  }
  const product = getProduct(item.product_id);
  if (!product) { run('DELETE FROM carts WHERE id = ?', id); return cartSummary(ctx); }
  const maxQty = product.is_custom ? 9999 : Math.max(0, money(product.stock));
  if (maxQty <= 0) throw badRequest(`Stok "${product.name}" habis.`);
  if (q > maxQty) throw badRequest(`Maksimal ${maxQty} pcs untuk "${product.name}".`);
  run('UPDATE carts SET qty = ?, unit_price = ?, updated_at = ? WHERE id = ?',
    q, effectivePrice(product), nowIso(), id);
  return cartSummary(ctx);
}

function removeCartItem(ctx, id) {
  const { user_id, anon_key } = cartOwner(ctx);
  if (user_id) run('DELETE FROM carts WHERE id = ? AND user_id = ?', id, user_id);
  else run('DELETE FROM carts WHERE id = ? AND anon_key = ?', id, anon_key);
  return cartSummary(ctx);
}

function clearCart(ctx) {
  const { user_id, anon_key } = cartOwner(ctx);
  if (user_id) run('DELETE FROM carts WHERE user_id = ?', user_id);
  else run('DELETE FROM carts WHERE anon_key = ?', anon_key);
  return cartSummary(ctx);
}
/* -------------------------------- Ongkir -------------------------------- */

const SHIPPING_ZONES = [
  { zone: 'Jabodetabek', rate: 9000 },
  { zone: 'Jawa Barat', rate: 11000 },
  { zone: 'Jawa Tengah & DIY', rate: 14000 },
  { zone: 'Jawa Timur', rate: 15000 },
  { zone: 'Bali & NTB', rate: 22000 },
  { zone: 'Sumatera', rate: 24000 },
  { zone: 'Kalimantan', rate: 28000 },
  { zone: 'Sulawesi', rate: 30000 },
  { zone: 'Indonesia Timur', rate: 38000 }
];

/** Estimasi ongkir: tarif dasar zona + kelebihan berat (per kg) */
function estimateShipping(city = '', weight = 0, courier = 'JNE') {
  const base = money(setting('ONGKIR_RATA', 15000));
  const normalized = String(city || '').toLowerCase();
  let zone = 'Jawa Barat';
  if (/jakarta|bogor|depok|tangerang|bekasi|jabodetabek/.test(normalized)) zone = 'Jabodetabek';
  else if (/bandung|cimahi|sukabumi|cirebon|garut|tasik|jawa barat/.test(normalized)) zone = 'Jawa Barat';
  else if (/yogyakarta|solo|semarang|magelang|purwokerto|klaten|jawa tengah/.test(normalized)) zone = 'Jawa Tengah & DIY';
  else if (/surabaya|malang|sidoarjo|kediri|jember|mojokerto|jawa timur/.test(normalized)) zone = 'Jawa Timur';
  else if (/bali|denpasar|lombok|mataram|ntb/.test(normalized)) zone = 'Bali & NTB';
  else if (/medan|palembang|padang|pekanbaru|bandar lampung|palembang|sumatra|sumatera/.test(normalized)) zone = 'Sumatera';
  else if (/balikpapan|samarinda|pontianak|banjarmasin|kalimantan/.test(normalized)) zone = 'Kalimantan';
  else if (/makassar|manado|palu|kendari|gorontalo|sulawesi/.test(normalized)) zone = 'Sulawesi';
  else if (/papua|jayapura|maluku|ambon|ntt|kupang/.test(normalized)) zone = 'Indonesia Timur';

  const perKg = SHIPPING_ZONES.find((z) => z.zone === zone)?.rate ?? base;
  const kg = Math.max(1, Math.ceil(Math.max(0, money(weight)) / 1000));
  const multiplier = courier === 'JNT' ? 0.9 : courier === 'SiCepat' ? 0.95 : courier === 'TIKI' ? 1.15 : 1;
  const cost = roundDownRibu(Math.max(perKg, perKg * kg * 0.75) * multiplier, setting('POTONGAN_RIBU', '1') === '1');
  return { zone, courier, weight: kg * 1000, cost: money(cost), free: money(cost) === 0 };
}
/* -------------------------------- Promo -------------------------------- */

/** Cari promo aktif berdasarkan kode */
function findPromo(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return null;
  const today = ymd();
  const row = get(
    'SELECT * FROM promos WHERE UPPER(code) = ? AND is_active = 1 AND start_date <= ? AND end_date >= ?',
    c, today, today
  );
  return row;
}

/** Hitung potongan promo (percent / flat), dengan batas max_discount */
function promoDiscount(promo, subtotal) {
  if (!promo) return 0;
  if (promo.quota !== null && promo.quota !== undefined && Number(promo.quota) > 0 && Number(promo.used) >= Number(promo.quota)) return 0;
  if (money(subtotal) < money(promo.min_purchase)) return 0;
  let cut = promo.type === 'flat' ? money(promo.value) : money(subtotal) * money(promo.value) / 100;
  if (promo.max_discount) cut = Math.min(cut, money(promo.max_discount));
  return money(Math.min(cut, subtotal));
}

/* --------------------------- Hitungan pesanan --------------------------- */

/** Potongan member (persentase dari pengaturan) */
function memberDiscount(user, subtotal) {
  if (!user) return 0;
  const pct = Number(setting('DISKON_MEMBER', 0)) || 0;
  if (pct <= 0) return 0;
  return money(subtotal * pct / 100);
}

/** Tukar poin: 100 poin = Rp1.000 (1 poin = Rp10), maksimal maxPct dari subtotal */
function pointsDiscount(availablePoints, subtotal, maxPct = 30) {
  const p = Math.max(0, money(availablePoints));
  if (p < 100) return { points_used: 0, amount: 0 };
  const cap = money(subtotal * maxPct / 100);
  const byPoints = p * 10;
  const amount = Math.min(cap, byPoints);
  const pointsUsed = Math.ceil(amount / 10);
  return { points_used: money(pointsUsed), amount: money(amount) };
}

/** Poin yang didapat dari pesanan selesai */
function pointsEarned(total) {
  const rate = Number(setting('POINT_RATE', 1)) || 0; // 1 poin per Rp1.000
  return money(Math.floor(money(total) / 1000) * rate);
}
/* ------------------------------ Quote / total ------------------------------ */

/**
 * Hitung rincian biaya (preview checkout). Tidak menulis apa pun ke DB.
 * items: hasil cartItemView[] | custom[]  -> { name, unit_price, unit_cost, qty, ... }
 */
function quoteOrder({ items = [], user = null, promoCode = '', usePoints = false, city = '', weight = 0, courier = 'JNE', freeShipOverride = null }) {
  const cleanItems = items.filter((i) => i && i.qty > 0);
  if (!cleanItems.length) throw badRequest('Keranjang masih kosong.');

  const subtotal = money(cleanItems.reduce((s, i) => s + money(i.unit_price) * money(i.qty), 0));
  const costTotal = money(cleanItems.reduce((s, i) => s + money(i.unit_cost || 0) * money(i.qty), 0));

  const memberCut = memberDiscount(user, subtotal);
  const promo = promoCode ? findPromo(promoCode) : null;
  if (promoCode && !promo) throw badRequest(`Kode promo "${promoCode}" tidak ditemukan atau sudah kedaluwarsa.`);
  const promoCut = promoDiscount(promo, subtotal - memberCut);

  let ship = freeShipOverride !== null
    ? { zone: 'Gratis Ongkir', courier, weight: money(weight), cost: 0, free: true }
    : estimateShipping(city, weight, courier);

  const afterDiscount = Math.max(0, subtotal - memberCut - promoCut);
  const threshold = money(setting('FREE_SHIP_MIN', 0));
  if (threshold > 0 && afterDiscount >= threshold) {
    ship = { ...ship, cost: 0, free: true, zone: 'Gratis Ongkir' };
  }

  let pt = { points_used: 0, amount: 0 };
  if (usePoints && user) {
    pt = pointsDiscount(user.points, afterDiscount + ship.cost);
    if (pt.points_used > money(user.points)) throw badRequest('Poin tidak cukup.');
  }

  const discount = money(memberCut + promoCut + pt.amount);
  const total = Math.max(0, money(afterDiscount - pt.amount + ship.cost));

  return {
    items: cleanItems,
    subtotal,
    cost_total: costTotal,
    member_discount: memberCut,
    promo_discount: promoCut,
    promo,
    points_used: pt.points_used,
    points_discount: pt.amount,
    discount,
    shipping_cost: money(ship.cost),
    shipping: ship,
    total,
    points_earned: pointsEarned(total)
  };
}

/** Buat pesanan dari keranjang (transaksi utuh + kunci stok) */
function createOrder(ctx, payload = {}) {
  const summary = cartSummary(ctx);
  if (!summary.items.length) throw badRequest('Keranjang masih kosong.');
  const invalid = summary.items.find((i) => i.out_of_stock);
  if (invalid) throw badRequest(`"${invalid.name}" stoknya tidak mencukupi.`);

  const city = text(payload.city, 80);
  if (isBlank(city)) throw badRequest('Kota tujuan wajib diisi.');

  const q = quoteOrder({
    items: summary.items,
    user: ctx.user,
    promoCode: payload.promo_code,
    usePoints: !!payload.use_points,
    city,
    weight: summary.weight,
    courier: text(payload.courier, 24, 'JNE'),
    freeShipOverride: payload.pickup ? { cost: 0 } : null
  });

  return persistOrder(ctx, payload, q, summary);
}
/**
 * Simpan pesanan ke DB dalam satu transaksi:
 * order + items + kurangi stok + pakai promo/poin + kosongkan keranjang + riwayat.
 */
function persistOrder(ctx, payload, q, summary) {
  const now = nowIso();
  const code = orderCode();
  const pickup = !!payload.pickup;

  return tx(() => {
    const res = run(
      `INSERT INTO orders(code, user_id, guest_email, guest_name, status, payment_method, payment_status,
        receiver_name, receiver_phone, address, city, province, postal, courier, service,
        shipping_cost, subtotal, discount, promo_code, total, cost_total,
        points_earned, points_used, note, is_custom, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      code,
      ctx.user ? ctx.user.id : null,
      ctx.user ? '' : text(payload.email, 120),
      ctx.user ? ctx.user.name : text(payload.name, 80),
      'pending',
      text(payload.payment_method, 24, 'transfer'),
      'unpaid',
      text(payload.name, 80),
      text(payload.phone, 24),
      text(payload.address, 240),
      text(payload.city, 80),
      text(payload.province, 60),
      text(payload.postal, 12),
      pickup ? 'Ambil di tempat' : text(payload.courier, 24, 'JNE'),
      text(payload.service, 24, 'REG'),
      q.shipping_cost,
      q.subtotal,
      q.discount,
      q.promo ? q.promo.code : '',
      q.total,
      q.cost_total,
      q.points_earned,
      q.points_used,
      text(payload.note, 500),
      summary.items.some((i) => i.is_custom) ? 1 : 0,
      now, now
    );
    const orderId = res.lastInsertRowid;

    for (const it of summary.items) {
      run(
        `INSERT INTO order_items(order_id, product_id, name, variant, qty, unit_price, unit_cost, image, design_note, design_file, total)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        orderId, it.product_id, it.name,
        [it.size, it.color].filter(Boolean).join(' / '),
        it.qty, it.unit_price, it.unit_cost, it.image, it.design_note, it.design_file,
        money(it.unit_price) * money(it.qty)
      );
      if (!it.is_custom) {
        run('UPDATE products SET stock = MAX(0, stock - ?), updated_at = ? WHERE id = ?', it.qty, now, it.product_id);
      }
    }

    if (q.promo) run('UPDATE promos SET used = used + 1 WHERE id = ?', q.promo.id);
    if (ctx.user && q.points_used > 0) {
      run('UPDATE users SET points = MAX(0, points - ?), updated_at = ? WHERE id = ?', q.points_used, now, ctx.user.id);
    }

    addHistory(orderId, 'pending', 'Pesanan dibuat, menunggu pembayaran.');
    if (ctx.user) run('DELETE FROM carts WHERE user_id = ?', ctx.user.id);
    else if (ctx.session) run('DELETE FROM carts WHERE anon_key = ?', ctx.session.anon_key);

    return getOrder(orderId);
  });
}

/** Riwayat status pesanan */
function addHistory(orderId, status, message, actor = 'sistem') {
  run('INSERT INTO order_history(order_id, status, message, actor, created_at) VALUES(?,?,?,?,?)',
    orderId, status, text(message, 300), actor, nowIso());
}
/* ------------------------------ Baca pesanan ------------------------------ */

const ORDER_STATUSES = {
  pending: { label: 'Menunggu Pembayaran', color: 'amber', step: 1 },
  paid: { label: 'Dibayar / Diproses', color: 'blue', step: 2 },
  printing: { label: 'Dalam Pengerjaan', color: 'indigo', step: 3 },
  shipped: { label: 'Dikirim', color: 'violet', step: 4 },
  completed: { label: 'Selesai', color: 'green', step: 5 },
  cancelled: { label: 'Dibatalkan', color: 'red', step: 0 },
  refunded: { label: 'Dana Dikembalikan', color: 'grey', step: 0 }
};

function mapOrder(row) {
  if (!row) return null;
  const items = all('SELECT * FROM order_items WHERE order_id = ?', row.id);
  const st = ORDER_STATUSES[row.status] || { label: row.status, color: 'grey', step: 0 };
  return {
    ...row,
    items,
    status_label: st.label,
    status_color: st.color,
    step: st.step,
    total: money(row.total),
    paid_amount: money(row.payment_status === 'paid' ? row.total : 0),
    created_at: row.created_at
  };
}

function getOrder(idOrCode, { userId = null } = {}) {
  const byId = /^\d+$/.test(String(idOrCode));
  const row = get(`SELECT o.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone
                   FROM orders o LEFT JOIN users u ON u.id = o.user_id
                   WHERE o.${byId ? 'id' : 'code'} = ?`, byId ? Number(idOrCode) : String(idOrCode));
  if (!row) return null;
  if (userId && row.user_id !== userId && row.guest_email === '') return null;
  return mapOrder(row);
}

/** Daftar pesanan dengan filter (admin & halaman member) */
function listOrders({ userId = null, status = '', search = '', from = '', to = '', limit = 30, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (userId) { where.push('o.user_id = ?'); params.push(userId); }
  if (status === 'unpaid') where.push("o.payment_status = 'unpaid' AND o.status NOT IN ('cancelled','refunded')");
  else if (status) { where.push('o.status = ?'); params.push(status); }
  if (!isBlank(search)) {
    where.push('(o.code LIKE ? OR o.receiver_name LIKE ? OR o.receiver_phone LIKE ? OR o.invoice_no LIKE ?)');
    const q = `%${String(search).trim()}%`;
    params.push(q, q, q, q);
  }
  if (!isBlank(from)) { where.push('date(o.created_at) >= ?'); params.push(ymd(from)); }
  if (!isBlank(to)) { where.push('date(o.created_at) <= ?'); params.push(ymd(to)); }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const countRow = get(`SELECT COUNT(*) AS c FROM orders o ${whereSql}`, ...params);
  const rows = all(
    `SELECT o.*, u.name AS user_name, u.email AS user_email,
            (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
            (SELECT SUM(oi.qty) FROM order_items oi WHERE oi.order_id = o.id) AS total_qty
     FROM orders o LEFT JOIN users u ON u.id = o.user_id
     ${whereSql} ORDER BY o.id DESC LIMIT ? OFFSET ?`,
    ...params, Math.max(1, Math.min(200, limit)), Math.max(0, offset)
  );
  return { items: rows.map(mapOrder), total: countRow ? Number(countRow.c) : 0 };
}
/* --------------------- Transisi status + efek keuangan --------------------- */

/** Dimuat saat dibutuhkan agar tidak ada circular require saat boot */
function finance() { return require('./finance'); }

/** Alur status yang boleh dituju dari status tertentu */
const ORDER_FLOW = {
  pending: ['paid', 'printing', 'cancelled'],
  paid: ['printing', 'shipped', 'completed', 'cancelled', 'refunded'],
  printing: ['shipped', 'completed', 'cancelled', 'refunded'],
  shipped: ['completed', 'refunded'],
  completed: ['refunded'],
  cancelled: [],
  refunded: []
};

/** Nomor invoice berurutan per hari: INV-20261213-0007 */
function nextInvoiceNo(date = new Date()) {
  const prefix = (str(setting('INVOICE_PREFIX', 'INV')).toUpperCase().replace(/[^A-Z0-9]/g, '')) || 'INV';
  const day = ymd(date).replace(/-/g, '');
  const used = scalar('SELECT COUNT(*) FROM orders WHERE invoice_no LIKE ?', `${prefix}-${day}-%`);
  return `${prefix}-${day}-${String(used + 1).padStart(4, '0')}`;
}

/** Kembalikan stok + kurangi angka terjual */
function restock(order) {
  for (const it of order.items || []) {
    if (it.product_id) {
      run('UPDATE products SET stock = stock + ?, sold = MAX(0, sold - ?), updated_at = ? WHERE id = ?',
        money(it.qty), money(it.qty), nowIso(), it.product_id);
    }
  }
}

/** Tandai pesanan LUNAS: jurnal penjualan + HPP, poin, angka terjual */
function markPaid(orderId, { method = 'transfer', reference = '', actor = 'admin', proof = null } = {}) {
  const order = getOrder(orderId);
  if (!order) throw notFound('Pesanan tidak ditemukan.');
  if (order.payment_status === 'paid') return order;
  const now = nowIso();

  return tx(() => {
    run(`UPDATE orders SET payment_status = 'paid', paid_at = ?,
          status = CASE WHEN status = 'pending' THEN 'paid' ELSE status END,
          payment_method = ?,
          payment_proof = COALESCE(NULLIF(?, ''), payment_proof),
          updated_at = ? WHERE id = ?`,
      now, text(method, 24), proof || '', now, orderId);

    const fresh = getOrder(orderId);
    finance().recordSale(fresh, { method, reference, actor });

    if (fresh.user_id && money(fresh.points_earned) > 0) {
      run('UPDATE users SET points = points + ?, updated_at = ? WHERE id = ?',
        money(fresh.points_earned), now, fresh.user_id);
    }
    for (const it of fresh.items) {
      if (it.product_id) {
        run('UPDATE products SET sold = sold + ?, updated_at = ? WHERE id = ?', it.qty, now, it.product_id);
      }
    }
    if (!fresh.invoice_no) {
      run('UPDATE orders SET invoice_no = ? WHERE id = ?', nextInvoiceNo(new Date(fresh.created_at)), orderId);
    }
    addHistory(orderId, 'paid',
      `Pembayaran dikonfirmasi${reference ? ` (ref: ${reference})` : ''}.`, actor);
    return getOrder(orderId);
  });
}
// __SVC13__

/** Ubah status pesanan (validasi alur) + efek samping per status */
function updateOrderStatus(orderId, newStatus, { actor = 'admin', message = '', tracking = '' } = {}) {
  const order = getOrder(orderId);
  if (!order) throw notFound('Pesanan tidak ditemukan.');
  if (!ORDER_STATUSES[newStatus]) throw badRequest('Status tidak dikenal.');
  if (order.status === newStatus) return order;

  const allowed = ORDER_FLOW[order.status] || [];
  if (!allowed.includes(newStatus)) {
    throw badRequest(`Status "${ORDER_STATUSES[order.status].label}" tidak bisa diubah langsung ke "${ORDER_STATUSES[newStatus].label}".`);
  }
  const now = nowIso();

  return tx(() => {
    const resi = text(tracking, 60);
    run('UPDATE orders SET status = ?, updated_at = ?, tracking_number = CASE WHEN ? <> \'\' THEN ? ELSE tracking_number END WHERE id = ?',
      newStatus, now, resi, resi, orderId);

    if (newStatus === 'shipped' && resi) {
      addHistory(orderId, 'shipped', `Paket dikirim via ${order.courier}. Resi: ${resi}`, actor);
    } else {
      addHistory(orderId, newStatus, message || ORDER_STATUSES[newStatus].label, actor);
    }

    if (newStatus === 'completed') {
      if (order.payment_status !== 'paid') markPaid(orderId, { method: order.payment_method, actor });
      const cur = get('SELECT invoice_no FROM orders WHERE id = ?', orderId);
      if (cur && !cur.invoice_no) {
        run('UPDATE orders SET invoice_no = ? WHERE id = ?', nextInvoiceNo(new Date(order.created_at)), orderId);
      }
    }

    if (newStatus === 'cancelled') {
      restock(order);
      if (order.user_id && money(order.points_used) > 0) {
        run('UPDATE users SET points = points + ?, updated_at = ? WHERE id = ?',
          money(order.points_used), now, order.user_id);
      }
      if (order.promo_code) run('UPDATE promos SET used = MAX(0, used - 1) WHERE code = ?', order.promo_code);
      if (order.payment_status === 'paid') finance().reverseSale(order, { actor, reason: 'Pesanan dibatalkan' });
    }

    if (newStatus === 'refunded') {
      if (order.payment_status === 'paid') finance().reverseSale(order, { actor, reason: 'Pengembalian dana' });
      else finance().removeOrderEntries(order.id);
      restock(order);
      run('UPDATE orders SET payment_status = ? WHERE id = ?', 'refunded', orderId);
    }

    return getOrder(orderId);
  });
}
/**
 * Buat pesanan dari form custom design (tidak melewati keranjang).
 * item: { name, unit_price, unit_cost, qty, size, color, design_note, design_file, image }
 */
function createCustomOrder(ctx, payload, items) {
  if (!Array.isArray(items) || !items.length) throw badRequest('Detail pesanan custom belum lengkap.');
  const city = text(payload.city, 80);
  if (isBlank(city)) throw badRequest('Kota tujuan wajib diisi.');
  if (isBlank(payload.name) || isBlank(payload.phone) || isBlank(payload.address)) {
    throw badRequest('Nama, nomor HP, dan alamat wajib diisi.');
  }
  const normalized = items.map((i) => ({
    product_id: i.product_id || null,
    name: text(i.name, 120, 'Custom Sablon'),
    image: i.image || '',
    size: text(i.size, 24),
    color: text(i.color, 40),
    qty: Math.max(1, Math.min(9999, parseInt(i.qty, 10) || 1)),
    unit_price: money(i.unit_price),
    unit_cost: money(i.unit_cost),
    design_note: text(i.design_note, 500),
    design_file: i.design_file || '',
    is_custom: 1,
    is_active: 1,
    stock: 0,
    weight: money(i.weight) || 250,
    out_of_stock: false,
    total: money(i.unit_price) * Math.max(1, parseInt(i.qty, 10) || 1)
  }));

  const summary = {
    items: normalized,
    subtotal: money(normalized.reduce((s, i) => s + i.total, 0)),
    qty: normalized.reduce((s, i) => s + i.qty, 0),
    weight: money(normalized.reduce((s, i) => s + i.weight * i.qty, 0))
  };
  if (summary.subtotal <= 0) throw badRequest('Total harga tidak valid.');

  const q = quoteOrder({
    items: normalized,
    user: ctx.user,
    promoCode: payload.promo_code,
    usePoints: !!payload.use_points,
    city,
    weight: summary.weight,
    courier: text(payload.courier, 24, 'JNE'),
    freeShipOverride: payload.pickup ? { cost: 0 } : null
  });
  return persistOrder(ctx, { ...payload, note: text(payload.note, 500) }, q, summary);
}

/** Ambil data untuk invoice/pengiriman faktur */
function invoiceFor(orderId, { userId = null } = {}) {
  const order = getOrder(orderId, { userId });
  if (!order) throw notFound('Pesanan tidak ditemukan.');
  const shop = {
    name: str(setting('NAMA_TOKO', 'Kaos Ink')),
    address: str(setting('ALAMAT', '')),
    phone: str(setting('TELEPON', '')),
    email: str(setting('EMAIL', '')),
    account: str(setting('REKENING_BANK', ''))
  };
  return { order, shop };
}

module.exports = {
  ORDER_STATUSES, ORDER_FLOW, SHIPPING_ZONES,
  effectivePrice, mapProduct, listProducts, getProduct, listCategories, bumpViews,
  cartOwner, cartRows, cartItemView, cartSummary, mergeCart,
  addToCart, updateCartItem, removeCartItem, clearCart,
  estimateShipping, findPromo, promoDiscount, memberDiscount, pointsDiscount, pointsEarned,
  quoteOrder, createOrder, createCustomOrder, persistOrder, addHistory,
  getOrder, listOrders, mapOrder, markPaid, updateOrderStatus, restock, nextInvoiceNo, invoiceFor
};



