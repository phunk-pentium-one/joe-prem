'use strict';
/**
 * Route DASHBOARD ADMIN: statistik, produk, pesanan, member, pembukuan,
 * promo, testimoni, request desain, banner, pengaturan, log.
 * Seluruh rute di modul ini wajib login dengan role admin.
 */
const cfg = require('../config');
const { all, get, run, tx, nowIso, setting, setSetting, allSettings, scalar } = require('../lib/db');
const store = require('../lib/store');
const finance = require('../lib/finance');
const auth = require('../lib/auth');
const uploads = require('../lib/uploads');
const { slugify } = require('../lib/security');
const {
  badRequest, notFound, money, str, text, clean, isBlank, isEmail, ymd, monthKey,
  formatRupiah, lastMonths, addDays, parseJsonSafe
} = require('../lib/utils');

const adminOnly = (ctx) => auth.requireAdmin(ctx);

/** Omzet & jumlah pesanan per hari (untuk grafik dashboard) */
function salesByDay(days = 14) {
  const keys = [];
  for (let i = days - 1; i >= 0; i--) keys.push(ymd(addDays(new Date(), -i)));
  const rows = all(`SELECT date(created_at) AS d,
        COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','refunded') THEN total END),0) AS revenue,
        COUNT(*) AS orders
      FROM orders WHERE date(created_at) >= ? GROUP BY d`, keys[0]);
  const map = new Map(rows.map((r) => [r.d, r]));
  return keys.map((k) => ({
    date: k,
    revenue: money(map.get(k)?.revenue),
    orders: money(map.get(k)?.orders)
  }));
}
/* ------------------------------ Statistik ------------------------------ */

async function dashboard(ctx) {
  adminOnly(ctx);
  const today = ymd();
  const month = monthKey();
  const prevMonth = lastMonths(2)[0];

  const revMonth = money(scalar("SELECT COALESCE(SUM(total),0) FROM orders WHERE status NOT IN ('cancelled','refunded') AND substr(created_at,1,7) = ?", month));
  const revPrev = money(scalar("SELECT COALESCE(SUM(total),0) FROM orders WHERE status NOT IN ('cancelled','refunded') AND substr(created_at,1,7) = ?", prevMonth));
  const growth = revPrev > 0 ? Math.round(((revMonth - revPrev) / revPrev) * 1000) / 10 : (revMonth > 0 ? 100 : 0);

  return {
    ok: true,
    kpi: {
      revenue_today: money(scalar("SELECT COALESCE(SUM(total),0) FROM orders WHERE status NOT IN ('cancelled','refunded') AND date(created_at) = ?", today)),
      revenue_month: revMonth,
      growth_pct: growth,
      orders_today: scalar('SELECT COUNT(*) FROM orders WHERE date(created_at) = ?', today),
      orders_pending: scalar("SELECT COUNT(*) FROM orders WHERE status = 'pending'"),
      orders_process: scalar("SELECT COUNT(*) FROM orders WHERE status IN ('paid','printing','shipped')"),
      waiting_payment: scalar("SELECT COUNT(*) FROM orders WHERE payment_status = 'unpaid' AND status = 'pending'"),
      proof_verify: scalar("SELECT COUNT(*) FROM orders WHERE payment_status = 'verify'"),
      members: scalar("SELECT COUNT(*) FROM users WHERE role = 'member'"),
      members_new_month: scalar("SELECT COUNT(*) FROM users WHERE role = 'member' AND substr(created_at,1,7) = ?", month),
      products: scalar('SELECT COUNT(*) FROM products'),
      low_stock: scalar('SELECT COUNT(*) FROM products WHERE is_active = 1 AND stock <= 5'),
      cash: finance.cashTotal(),
      month_profit: finance.profitLoss({ from: `${month}-01`, to: today }).net_profit,
      new_design_requests: scalar("SELECT COUNT(*) FROM design_requests WHERE status = 'baru'"),
      pending_testimonials: scalar("SELECT COUNT(*) FROM testimonials WHERE status = 'pending'")
    },
    sales_chart: salesByDay(14),
    monthly: finance.monthlyTrend(6),
    recent_orders: store.listOrders({ limit: 8 }).items,
    low_stock_list: all('SELECT id, name, slug, stock, images FROM products WHERE is_active = 1 AND stock <= 5 ORDER BY stock ASC LIMIT 6')
  };
}
/* --------------------------- Manajemen produk --------------------------- */

async function productsList(ctx) {
  adminOnly(ctx);
  const q = ctx.query;
  const per = Math.min(100, Math.max(1, parseInt(q.per, 10) || 15));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const res = store.listProducts({
    search: q.search, category: q.category, sort: q.sort || 'new',
    onlyActive: false, limit: per, offset: (page - 1) * per
  });
  return { ok: true, ...res, page, per, pages: Math.max(1, Math.ceil(res.total / per)), categories: store.listCategories({ onlyActive: false }) };
}

async function createProduct(ctx) {
  adminOnly(ctx);
  const b = normalizeProduct(ctx);
  const images = newImagePaths(ctx.files);
  const now = nowIso();
  const res = tx(() => {
    const r = run(
      `INSERT INTO products(category_id, name, slug, description, price, discount_price, cost, stock, sizes, colors,
          images, material, badge, weight, is_active, is_featured, is_custom, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      b.category_id, b.name, uniqueSlug(b.name), b.description, b.price, b.discount_price, b.cost, b.stock,
      JSON.stringify(b.sizes), JSON.stringify(b.colors), JSON.stringify(images), b.material, b.badge,
      b.weight, b.is_active, b.is_featured, b.is_custom, now, now
    );
    return store.getProduct(Number(r.lastInsertRowid));
  });
  auth.log(ctx, 'product_create', 'product', res.id, res.name);
  return { ok: true, product: res };
}

async function updateProduct(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const old = store.getProduct(id);
  if (!old) throw notFound('Produk tidak ditemukan.');
  const b = normalizeProduct(ctx, old);
  const removeImgs = parseJsonSafe(ctx.body.remove_images, []);

  const updated = tx(() => {
    run(`UPDATE products SET category_id = ?, name = ?, description = ?, price = ?, discount_price = ?,
          cost = ?, stock = ?, sizes = ?, colors = ?, material = ?, badge = ?, weight = ?,
          is_active = ?, is_featured = ?, is_custom = ?, updated_at = ? WHERE id = ?`,
      b.category_id, b.name, b.description, b.price, b.discount_price, b.cost, b.stock,
      JSON.stringify(b.sizes), JSON.stringify(b.colors), b.material, b.badge, b.weight,
      b.is_active, b.is_featured, b.is_custom, nowIso(), id);

    const images = old.images.filter((im) => !removeImgs.includes(im));
    removeImgs.forEach((p) => uploads.deleteUpload(p));
    run('UPDATE products SET images = ? WHERE id = ?', JSON.stringify(images.concat(newImagePaths(ctx.files))), id);

    if (b.slug && b.slug !== old.slug) {
      run('UPDATE products SET slug = ? WHERE id = ?', uniqueSlug(b.slug, id), id);
    }
    return store.getProduct(id);
  });
  auth.log(ctx, 'product_update', 'product', id, updated.name);
  return { ok: true, product: updated };
}
/* -------- helper input produk -------- */

/** Ubah nilai checkbox/string menjadi 0/1 */
function flag(value, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback ? 1 : 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return ['1', 'true', 'on', 'yes'].includes(String(value).toLowerCase()) ? 1 : 0;
}

/** Ambil nilai array dari body (JSON string atau nilai multipart ganda) */
function arrayField(value) {
  if (Array.isArray(value)) return value.map((v) => text(v, 40)).filter(Boolean);
  if (isBlank(value)) return [];
  const parsed = parseJsonSafe(value, null);
  if (Array.isArray(parsed)) return parsed.map((v) => text(v, 40)).filter(Boolean);
  return String(value).split(',').map((v) => text(v, 40)).filter(Boolean);
}

/** Bangkitkan slug unik (hindari tabrakan) */
function uniqueSlug(name, ignoreId = 0) {
  const base = slugify(name) || 'produk';
  let slug = base;
  let i = 2;
  while (get('SELECT id FROM products WHERE slug = ? AND id <> ?', slug, ignoreId)) {
    slug = `${base}-${i++}`;
  }
  return slug;
}

/** Simpan semua file field images[] -> array path relatif */
function newImagePaths(files) {
  const list = (files || []).filter((f) => f.field === 'images' || f.field === 'image');
  return list.map((f) => uploads.saveUpload(f, 'products', cfg.ALLOWED_IMAGE_EXT).path);
}
/** Validasi + normalisasi input produk dari form admin */
function normalizeProduct(ctx, old = null) {
  const b = ctx.body || {};
  const name = clean(b.name, 150, old ? old.name : '');
  if (isBlank(name)) throw badRequest('Nama produk wajib diisi.');

  const price = money(b.price !== undefined ? b.price : (old ? old.price : 0));
  if (price <= 0) throw badRequest('Harga jual harus lebih besar dari nol.');

  const discount = (b.discount_price !== undefined && !isBlank(b.discount_price)) ? money(b.discount_price) : null;
  if (discount !== null && (discount <= 0 || discount >= price)) {
    throw badRequest('Harga diskon harus berada di antara 0 dan harga jual.');
  }
  const cost = money(b.cost !== undefined ? b.cost : (old ? old.cost : 0));
  if (cost >= price) throw badRequest('Modal/HPP harus lebih kecil dari harga jual.');

  const category = b.category_id ? Number(b.category_id) : (old ? old.category_id : null);
  if (category && !get('SELECT id FROM categories WHERE id = ?', category)) throw badRequest('Kategori tidak ditemukan.');

  return {
    category_id: category,
    name,
    slug: b.slug ? slugify(b.slug) : (old ? old.slug : slugify(name)),
    description: text(b.description, 4000, old ? old.description : ''),
    price,
    discount_price: discount,
    cost,
    stock: Math.max(0, money(b.stock !== undefined ? b.stock : (old ? old.stock : 0))),
    sizes: arrayField(b.sizes !== undefined ? b.sizes : (old ? old.sizes : [])),
    colors: arrayField(b.colors !== undefined ? b.colors : (old ? old.colors : [])),
    material: text(b.material, 60, old ? old.material : ''),
    badge: text(b.badge, 30, old ? old.badge : ''),
    weight: Math.max(1, money(b.weight !== undefined ? b.weight : (old ? old.weight : 250))),
    is_active: flag(b.is_active, old ? old.is_active : 1),
    is_featured: flag(b.is_featured, old ? old.is_featured : 0),
    is_custom: flag(b.is_custom, old ? old.is_custom : 0)
  };
}
async function deleteProduct(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const p = store.getProduct(id);
  if (!p) throw notFound('Produk tidak ditemukan.');
  const used = scalar('SELECT COUNT(*) FROM order_items WHERE product_id = ?', id);
  if (used > 0) {
    run('UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?', nowIso(), id);
    auth.log(ctx, 'product_archive', 'product', id, p.name);
    return { ok: true, archived: true, message: 'Produk punya riwayat penjualan, dinonaktifkan (bukan dihapus).' };
  }
  tx(() => {
    p.images.forEach((im) => uploads.deleteUpload(im));
    run('DELETE FROM products WHERE id = ?', id);
  });
  auth.log(ctx, 'product_delete', 'product', id, p.name);
  return { ok: true, deleted: true };
}

/** Penyesuaian stok cepat + opsional catat pembelian bahan ke pembukuan */
async function adjustStock(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const b = ctx.body || {};
  const p = store.getProduct(id);
  if (!p) throw notFound('Produk tidak ditemukan.');
  const change = money(b.change);
  if (!change) throw badRequest('Nilai perubahan stok tidak valid.');
  const newStock = Math.max(0, money(p.stock) + change);

  return tx(() => {
    run('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?', newStock, nowIso(), id);
    if (change > 0 && money(b.buy_cost) > 0) {
      finance.post({
        type: 'purchase',
        date: b.date || ymd(),
        account_id: b.account_id || undefined,
        category: 'Bahan Baku',
        category_id: b.category_id || null,
        description: `Beli bahan untuk ${p.name} (+${change} pcs)`,
        amount: money(b.buy_cost),
        method: b.method || 'cash',
        note: text(b.note, 200)
      });
    }
    return { ok: true, product: store.getProduct(id), new_stock: newStock };
  });
}
/* ------------------------------ Kategori ------------------------------ */

async function categoriesList(ctx) {
  adminOnly(ctx);
  return { ok: true, items: store.listCategories({ onlyActive: false }) };
}

async function saveCategory(ctx) {
  adminOnly(ctx);
  const b = ctx.body || {};
  const name = clean(b.name, 60);
  if (isBlank(name)) throw badRequest('Nama kategori wajib diisi.');
  const id = Number(ctx.params.id || 0);
  const slug = b.slug ? slugify(b.slug) : slugify(name);
  const icon = text(b.icon, 8, '🏷️');
  const sort = money(b.sort);

  if (id) {
    const exists = get('SELECT id FROM categories WHERE id = ?', id);
    if (!exists) throw notFound('Kategori tidak ditemukan.');
    const clash = get('SELECT id FROM categories WHERE slug = ? AND id <> ?', slug, id);
    run('UPDATE categories SET name = ?, slug = ?, icon = ?, description = ?, sort = ?, is_active = ? WHERE id = ?',
      name, clash ? `${slug}-${id}` : slug, icon, text(b.description, 200), sort, flag(b.is_active, 1), id);
    auth.log(ctx, 'category_update', 'category', id, name);
    return { ok: true, item: get('SELECT * FROM categories WHERE id = ?', id) };
  }
  const clash = get('SELECT id FROM categories WHERE slug = ?', slug);
  const res = run('INSERT INTO categories(name, slug, icon, description, sort, is_active, created_at) VALUES(?,?,?,?,?,?,?)',
    name, clash ? `${slug}-${Date.now() % 1000}` : slug, icon, text(b.description, 200), sort, flag(b.is_active, 1), nowIso());
  auth.log(ctx, 'category_create', 'category', res.lastInsertRowid, name);
  return { ok: true, item: get('SELECT * FROM categories WHERE id = ?', res.lastInsertRowid) };
}

async function deleteCategory(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const used = scalar('SELECT COUNT(*) FROM products WHERE category_id = ?', id);
  if (used > 0) throw badRequest(`Kategori masih dipakai ${used} produk. Pindahkan dulu.`);
  const r = run('DELETE FROM categories WHERE id = ?', id);
  if (!r.changes) throw notFound('Kategori tidak ditemukan.');
  auth.log(ctx, 'category_delete', 'category', id, '');
  return { ok: true };
}
/* --------------------------- Manajemen pesanan --------------------------- */

async function ordersList(ctx) {
  adminOnly(ctx);
  const q = ctx.query;
  const per = Math.min(100, Math.max(1, parseInt(q.per, 10) || 15));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const res = store.listOrders({
    status: q.status, search: q.search, from: q.from, to: q.to,
    limit: per, offset: (page - 1) * per
  });
  return { ok: true, ...res, page, per, pages: Math.max(1, Math.ceil(res.total / per)), statuses: store.ORDER_STATUSES };
}

async function orderDetail(ctx) {
  adminOnly(ctx);
  const order = store.getOrder(ctx.params.id);
  if (!order) throw notFound('Pesanan tidak ditemukan.');
  const history = all('SELECT * FROM order_history WHERE order_id = ? ORDER BY id ASC', order.id);
  const txs = all('SELECT id, ref, type, amount, direction, date, description FROM transactions WHERE order_id = ? ORDER BY id ASC', order.id);
  return { ok: true, order, history, transactions: txs };
}

/** Inti konfirmasi pembayaran (dipakai confirmPayment & setOrderStatus) */
function doConfirmPayment(ctx, id) {
  const order = store.getOrder(id);
  if (!order) throw notFound('Pesanan tidak ditemukan.');
  if (order.payment_status === 'paid') return order;
  const body = ctx.body || {};
  const result = store.markPaid(id, {
    method: str(body.method, order.payment_method),
    reference: str(body.reference),
    actor: 'admin'
  });
  auth.log(ctx, 'payment_confirm', 'order', result.code, `${formatRupiah(result.total)} via ${result.payment_method}`);
  return result;
}

/** Konfirmasi pembayaran -> otomatis buat jurnal penjualan + HPP */
async function confirmPayment(ctx) {
  adminOnly(ctx);
  const result = doConfirmPayment(ctx, Number(ctx.params.id));
  return { ok: true, order: result, message: `Pembayaran ${result.code} dikonfirmasi. Jurnal keuangan otomatis dibuat.` };
}

/** Tolak bukti pembayaran */
async function rejectPayment(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const order = store.getOrder(id);
  if (!order) throw notFound('Pesanan tidak ditemukan.');
  run("UPDATE orders SET payment_status = 'unpaid', updated_at = ? WHERE id = ?", nowIso(), id);
  store.addHistory(id, order.status, text(ctx.body.reason, 200, 'Bukti pembayaran ditolak, unggah ulang.'), 'admin');
  auth.log(ctx, 'payment_reject', 'order', order.code, ctx.body.reason || '');
  return { ok: true, order: store.getOrder(id) };
}

/** Ganti status + resi */
async function setOrderStatus(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const status = str(ctx.body.status);
  if (!status) throw badRequest('Status tujuan wajib diisi.');
  // Pindah ke "paid" berarti pembayaran dikonfirmasi -> pastikan jurnal ikut dibuat
  if (status === 'paid') doConfirmPayment(ctx, id);
  const order = store.updateOrderStatus(id, status, {
    actor: 'admin',
    message: text(ctx.body.message, 300),
    tracking: text(ctx.body.tracking, 60)
  });
  auth.log(ctx, 'order_status', 'order', order.code, `${status} / resi ${order.tracking_number || '-'}`);
  return { ok: true, order, message: `Status diubah menjadi ${order.status_label}.` };
}

/** Catatan internal admin */
async function orderNote(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const order = store.getOrder(id);
  if (!order) throw notFound('Pesanan tidak ditemukan.');
  run('UPDATE orders SET admin_note = ?, updated_at = ? WHERE id = ?', text(ctx.body.admin_note, 1000), nowIso(), id);
  return { ok: true, order: store.getOrder(id) };
}
/* -------------------------------- Member -------------------------------- */

async function membersList(ctx) {
  adminOnly(ctx);
  const q = ctx.query;
  const per = Math.min(100, Math.max(1, parseInt(q.per, 10) || 15));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const where = [];
  const params = [];
  if (!isBlank(q.search)) {
    where.push('(name LIKE ? OR email LIKE ? OR phone LIKE ?)');
    const s = `%${String(q.search).trim()}%`;
    params.push(s, s, s);
  }
  if (q.role) { where.push('role = ?'); params.push(q.role); }
  if (q.status) { where.push('status = ?'); params.push(q.status); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const total = scalar(`SELECT COUNT(*) FROM users ${whereSql}`, ...params);
  const items = all(
    `SELECT id, name, email, phone, role, status, city, points, avatar, created_at, last_login_at,
            (SELECT COUNT(*) FROM orders o WHERE o.user_id = users.id) AS order_count,
            (SELECT COALESCE(SUM(o.total),0) FROM orders o WHERE o.user_id = users.id AND o.status NOT IN ('cancelled','refunded')) AS spent
     FROM users ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
    ...params, per, (page - 1) * per
  ).map((u) => ({ ...u, spent: money(u.spent) }));

  return { ok: true, items, total, page, per, pages: Math.max(1, Math.ceil(total / per)) };
}

async function memberDetail(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const u = get('SELECT id, name, email, phone, role, status, address, city, province, postal, birthday, points, notes, avatar, created_at, last_login_at FROM users WHERE id = ?', id);
  if (!u) throw notFound('Anggota tidak ditemukan.');
  const orderList = store.listOrders({ userId: id, limit: 20 });
  return {
    ok: true,
    member: u,
    orders: orderList.items,
    stats: {
      total_orders: orderList.total,
      spent: money(scalar("SELECT COALESCE(SUM(total),0) FROM orders WHERE user_id = ? AND status NOT IN ('cancelled','refunded')", id)),
      avg: money(scalar("SELECT COALESCE(AVG(total),0) FROM orders WHERE user_id = ? AND status NOT IN ('cancelled','refunded')", id)),
      last_order: get("SELECT code, total, created_at FROM orders WHERE user_id = ? AND status NOT IN ('cancelled','refunded') ORDER BY id DESC LIMIT 1", id) || null
    }
  };
}
/** Ubah status/role/catatan anggota */
async function updateMember(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const u = get('SELECT * FROM users WHERE id = ?', id);
  if (!u) throw notFound('Anggota tidak ditemukan.');
  if (u.id === ctx.user.id && ctx.body.role && ctx.body.role !== 'admin') {
    throw badRequest('Anda tidak bisa menurunkan hak akses sendiri.');
  }
  const role = ['admin', 'member'].includes(str(ctx.body.role)) ? ctx.body.role : u.role;
  const status = ['active', 'blocked'].includes(str(ctx.body.status)) ? ctx.body.status : u.status;
  const points = ctx.body.points !== undefined ? Math.max(0, money(ctx.body.points)) : u.points;

  run('UPDATE users SET role = ?, status = ?, points = ?, notes = ?, phone = ?, name = ?, updated_at = ? WHERE id = ?',
    role, status, points, text(ctx.body.notes, 500, u.notes),
    text(ctx.body.phone, 24, u.phone), clean(ctx.body.name, 80, u.name), nowIso(), id);

  if (status === 'blocked') auth.destroyUserSessions(id);
  auth.log(ctx, 'member_update', 'user', id, `${u.email} -> ${role}/${status}`);
  return { ok: true, member: get('SELECT id,name,email,phone,role,status,points,notes,updated_at FROM users WHERE id = ?', id) };
}

/** Tambah anggota manual dari dashboard */
async function createMember(ctx) {
  adminOnly(ctx);
  const b = ctx.body || {};
  const email = str(b.email).toLowerCase();
  if (!isEmail(email)) throw badRequest('Email tidak valid.');
  if (auth.emailTaken(email)) throw badRequest('Email sudah terdaftar.');
  const password = String(b.password || '');
  if (password.length < 8) throw badRequest('Password minimal 8 karakter.');
  const user = auth.createUser({
    name: clean(b.name, 80), email, phone: text(b.phone, 24), password,
    role: b.role === 'admin' ? 'admin' : 'member',
    city: text(b.city, 80), address: text(b.address, 220)
  });
  auth.log(ctx, 'member_create', 'user', user.id, email);
  return { ok: true, member: auth.publicUser(user) };
}

async function deleteMember(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  if (id === ctx.user.id) throw badRequest('Anda tidak bisa menghapus akun sendiri.');
  const u = get('SELECT * FROM users WHERE id = ?', id);
  if (!u) throw notFound('Anggota tidak ditemukan.');
  const orders = scalar('SELECT COUNT(*) FROM orders WHERE user_id = ?', id);
  if (orders > 0) {
    run("UPDATE users SET status = 'blocked', updated_at = ? WHERE id = ?", nowIso(), id);
    auth.destroyUserSessions(id);
    auth.log(ctx, 'member_block', 'user', id, `${u.email} (punya ${orders} pesanan)`);
    return { ok: true, blocked: true, message: 'Anggota punya riwayat pesanan, akun diblokir (bukan dihapus).' };
  }
  tx(() => {
    if (u.avatar) uploads.deleteUpload(u.avatar);
    run('DELETE FROM users WHERE id = ?', id);
  });
  auth.log(ctx, 'member_delete', 'user', id, u.email);
  return { ok: true, deleted: true };
}
/* --------------------------------- Promo --------------------------------- */

async function promos(ctx) {
  adminOnly(ctx);
  return { ok: true, items: all('SELECT * FROM promos ORDER BY is_active DESC, end_date DESC') };
}

async function savePromo(ctx) {
  adminOnly(ctx);
  const b = ctx.body || {};
  const code = String(b.code || '').trim().toUpperCase().replace(/[^A-Z0-9\-]/g, '');
  const title = clean(b.title, 80);
  if (!code || code.length < 3) throw badRequest('Kode promo minimal 3 karakter (A-Z, 0-9).');
  if (isBlank(title)) throw badRequest('Judul promo wajib diisi.');
  const type = b.type === 'flat' ? 'flat' : 'percent';
  const value = money(b.value);
  if (value <= 0) throw badRequest('Nilai potongan harus lebih besar dari nol.');
  if (type === 'percent' && value > 90) throw badRequest('Potongan persen maksimal 90%.');
  const start = b.start_date ? ymd(b.start_date) : ymd();
  const end = b.end_date ? ymd(b.end_date) : ymd(addDays(new Date(), 30));
  if (end < start) throw badRequest('Tanggal berakhir tidak boleh sebelum tanggal mulai.');

  const id = Number(ctx.params.id || 0);
  if (id) {
    const row = get('SELECT * FROM promos WHERE id = ?', id);
    if (!row) throw notFound('Promo tidak ditemukan.');
    if (get('SELECT id FROM promos WHERE code = ? AND id <> ?', code, id)) throw badRequest('Kode promo sudah dipakai.');
    run(`UPDATE promos SET code = ?, title = ?, type = ?, value = ?, max_discount = ?, min_purchase = ?,
          quota = ?, start_date = ?, end_date = ?, is_active = ? WHERE id = ?`,
      code, title, type, value, b.max_discount ? money(b.max_discount) : null, money(b.min_purchase),
      b.quota ? money(b.quota) : null, start, end, flag(b.is_active, row.is_active), id);
    auth.log(ctx, 'promo_update', 'promo', id, code);
    return { ok: true, item: get('SELECT * FROM promos WHERE id = ?', id) };
  }
  if (get('SELECT id FROM promos WHERE code = ?', code)) throw badRequest('Kode promo sudah dipakai.');
  const res = run(`INSERT INTO promos(code, title, type, value, max_discount, min_purchase, quota, used,
        start_date, end_date, is_active, created_at) VALUES(?,?,?,?,?,?,?,0,?,?,?,?)`,
    code, title, type, value, b.max_discount ? money(b.max_discount) : null, money(b.min_purchase),
    b.quota ? money(b.quota) : null, start, end, flag(b.is_active, 1), nowIso());
  auth.log(ctx, 'promo_create', 'promo', res.lastInsertRowid, code);
  return { ok: true, item: get('SELECT * FROM promos WHERE id = ?', res.lastInsertRowid) };
}

async function deletePromo(ctx) {
  adminOnly(ctx);
  const r = run('DELETE FROM promos WHERE id = ?', Number(ctx.params.id));
  if (!r.changes) throw notFound('Promo tidak ditemukan.');
  auth.log(ctx, 'promo_delete', 'promo', ctx.params.id, '');
  return { ok: true };
}
/* ------------------------------ Testimoni ------------------------------ */

async function testimonials(ctx) {
  adminOnly(ctx);
  const status = ctx.query.status || '';
  const items = all(
    `SELECT t.*, u.name AS member_name FROM testimonials t LEFT JOIN users u ON u.id = t.user_id
     ${status ? 'WHERE t.status = ?' : ''} ORDER BY CASE t.status WHEN 'pending' THEN 0 ELSE 1 END, t.id DESC LIMIT ?`,
    ...(status ? [status] : []), Math.min(100, parseInt(ctx.query.limit, 10) || 30)
  );
  return { ok: true, items };
}

async function moderateTestimonial(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const row = get('SELECT * FROM testimonials WHERE id = ?', id);
  if (!row) throw notFound('Testimoni tidak ditemukan.');
  const status = ['approved', 'pending', 'rejected'].includes(str(ctx.body.status)) ? ctx.body.status : 'approved';
  run('UPDATE testimonials SET status = ? WHERE id = ?', status, id);

  // Saat disetujui, hitung ulang rating produk terkait
  if (status === 'approved' && row.product) {
    const p = get('SELECT id FROM products WHERE name = ?', row.product);
    if (p) {
      const agg = get("SELECT AVG(rating) AS r, COUNT(*) AS c FROM testimonials WHERE status = 'approved' AND product = ?", row.product);
      run('UPDATE products SET rating = ?, rating_count = ? WHERE id = ?',
        Math.round((agg?.r || 0) * 10) / 10, money(agg?.c), p.id);
    }
  }
  auth.log(ctx, 'testimonial_moderate', 'testimonial', id, status);
  return { ok: true, item: get('SELECT * FROM testimonials WHERE id = ?', id) };
}

async function deleteTestimonial(ctx) {
  adminOnly(ctx);
  const r = run('DELETE FROM testimonials WHERE id = ?', Number(ctx.params.id));
  if (!r.changes) throw notFound('Testimoni tidak ditemukan.');
  return { ok: true };
}

/* --------------------------- Request desain custom --------------------------- */

async function designRequests(ctx) {
  adminOnly(ctx);
  const status = ctx.query.status || '';
  const items = all(
    `SELECT * FROM design_requests ${status ? 'WHERE status = ?' : ''} ORDER BY CASE status WHEN 'baru' THEN 0 ELSE 1 END, id DESC LIMIT ?`,
    ...(status ? [status] : []), Math.min(100, parseInt(ctx.query.limit, 10) || 40)
  );
  return { ok: true, items };
}
async function updateDesignRequest(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const row = get('SELECT * FROM design_requests WHERE id = ?', id);
  if (!row) throw notFound('Permintaan tidak ditemukan.');
  const b = ctx.body || {};
  const status = ['baru', 'diproses', 'penawaran', 'selesai', 'ditolak'].includes(str(b.status)) ? b.status : row.status;
  const estimate = b.estimate !== undefined && !isBlank(b.estimate) ? money(b.estimate) : row.estimate;

  run('UPDATE design_requests SET status = ?, estimate = ?, admin_note = ?, updated_at = ? WHERE id = ?',
    status, estimate, text(b.admin_note, 500, row.admin_note), nowIso(), id);
  auth.log(ctx, 'design_update', 'design_request', row.code, `${status} / ${formatRupiah(estimate || 0)}`);
  return { ok: true, item: get('SELECT * FROM design_requests WHERE id = ?', id) };
}

async function deleteDesignRequest(ctx) {
  adminOnly(ctx);
  const row = get('SELECT * FROM design_requests WHERE id = ?', Number(ctx.params.id));
  if (!row) throw notFound('Permintaan tidak ditemukan.');
  if (row.file) uploads.deleteUpload(row.file);
  run('DELETE FROM design_requests WHERE id = ?', row.id);
  return { ok: true };
}

/* -------------------------------- Banner -------------------------------- */

async function banners(ctx) {
  adminOnly(ctx);
  return { ok: true, items: all('SELECT * FROM banners ORDER BY sort ASC, id DESC') };
}

async function saveBanner(ctx) {
  adminOnly(ctx);
  const b = ctx.body || {};
  const title = clean(b.title, 120);
  if (isBlank(title)) throw badRequest('Judul banner wajib diisi.');
  const id = Number(ctx.params.id || 0);
  const images = newImagePaths(ctx.files);

  if (id) {
    const row = get('SELECT * FROM banners WHERE id = ?', id);
    if (!row) throw notFound('Banner tidak ditemukan.');
    run('UPDATE banners SET title = ?, subtitle = ?, link = ?, cta_label = ?, sort = ?, is_active = ?, image = COALESCE(NULLIF(?,\'\'), image) WHERE id = ?',
      title, text(b.subtitle, 200, row.subtitle), text(b.link, 200, row.link),
      text(b.cta_label, 40, row.cta_label), money(b.sort), flag(b.is_active, row.is_active),
      images[0] || '', id);
    if (images[0] && row.image) uploads.deleteUpload(row.image);
    return { ok: true, item: get('SELECT * FROM banners WHERE id = ?', id) };
  }
  const res = run('INSERT INTO banners(title, subtitle, image, link, cta_label, sort, is_active, created_at) VALUES(?,?,?,?,?,?,?,?)',
    title, text(b.subtitle, 200), images[0] || '', text(b.link, 200), text(b.cta_label, 40, 'Belanja Sekarang'),
    money(b.sort), flag(b.is_active, 1), nowIso());
  return { ok: true, item: get('SELECT * FROM banners WHERE id = ?', res.lastInsertRowid) };
}

async function deleteBanner(ctx) {
  adminOnly(ctx);
  const row = get('SELECT * FROM banners WHERE id = ?', Number(ctx.params.id));
  if (!row) throw notFound('Banner tidak ditemukan.');
  if (row.image) uploads.deleteUpload(row.image);
  run('DELETE FROM banners WHERE id = ?', row.id);
  return { ok: true };
}
/* ------------------------------ Pengaturan ------------------------------ */

const SETTING_KEYS = ['NAMA_TOKO', 'TAGLINE', 'ALAMAT', 'TELEPON', 'WHATSAPP', 'EMAIL', 'REKENING_BANK',
  'ONGKIR_RATA', 'DISKON_MEMBER', 'FREE_SHIP_MIN', 'POINT_RATE', 'MIN_ORDER_CUSTOM', 'POTONGAN_RIBU',
  'HARGA_CUSTOM_DEFAULT', 'HPP_CUSTOM_DEFAULT', 'INVOICE_PREFIX', 'OPEN_HOURS', 'CURRENCY',
  'SOCIAL_IG', 'SOCIAL_TIKTOK', 'SOCIAL_FB', 'META_DESC', 'ANNOUNCEMENT'];
const NUMERIC_KEYS = ['ONGKIR_RATA', 'DISKON_MEMBER', 'FREE_SHIP_MIN', 'POINT_RATE', 'MIN_ORDER_CUSTOM', 'HARGA_CUSTOM_DEFAULT', 'HPP_CUSTOM_DEFAULT'];

async function getSettings(ctx) {
  adminOnly(ctx);
  return { ok: true, settings: allSettings() };
}

async function saveSettings(ctx) {
  adminOnly(ctx);
  const b = ctx.body || {};
  const changed = [];
  tx(() => {
    for (const key of SETTING_KEYS) {
      if (b[key] === undefined) continue;
      const raw = key === 'WHATSAPP' ? String(b[key]).replace(/\D/g, '') : b[key];
      const value = NUMERIC_KEYS.includes(key) ? String(money(raw)) : text(raw, 400);
      if (setting(key) !== value) {
        setSetting(key, value);
        changed.push(key);
      }
    }
    if (b.POTONGAN_RIBU !== undefined) {
      setSetting('POTONGAN_RIBU', flag(b.POTONGAN_RIBU, 1) ? '1' : '0');
      changed.push('POTONGAN_RIBU');
    }
  });
  auth.log(ctx, 'settings_update', 'settings', '', changed.join(', '));
  return { ok: true, changed: changed.length, settings: allSettings(), message: 'Pengaturan disimpan.' };
}

/* --------------------------------- Log --------------------------------- */

async function logs(ctx) {
  adminOnly(ctx);
  const per = Math.min(200, Math.max(1, parseInt(ctx.query.per, 10) || 50));
  const page = Math.max(1, parseInt(ctx.query.page, 10) || 1);
  const total = scalar('SELECT COUNT(*) FROM audit_logs');
  const items = all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ? OFFSET ?', per, (page - 1) * per);
  return { ok: true, items, total, page, per, pages: Math.max(1, Math.ceil(total / per)) };
}

async function subscribers(ctx) {
  adminOnly(ctx);
  return { ok: true, items: all('SELECT * FROM newsletter_subscribers ORDER BY id DESC LIMIT 500') };
}

/** Penjualan produk sebagai CSV untuk laporan */
async function exportOrders(ctx) {
  adminOnly(ctx);
  const res = store.listOrders({ status: ctx.query.status, from: ctx.query.from, to: ctx.query.to, limit: 1000 });
  const rows = res.items.map((o) => ({
    kode: o.code, invoice: o.invoice_no || '', tanggal: ymd(o.created_at), pelanggan: o.receiver_name,
    telepon: o.receiver_phone, kota: o.city, status: o.status_label, pembayaran: o.payment_status,
    subtotal: money(o.subtotal), diskon: money(o.discount), ongkir: money(o.shipping_cost),
    total: money(o.total), modal: money(o.cost_total), laba: money(o.total) - money(o.cost_total) - money(o.shipping_cost),
    item: (o.items || []).map((i) => `${i.name} x${i.qty}`).join(' | ')
  }));
  ctx.res.csv(require('../lib/utils').toCsv(rows), `pesanan-${ymd()}.csv`);
  auth.log(ctx, 'orders_export', 'order', '', `${rows.length} baris`);
}
/* ------------------------------ Daftar rute ------------------------------ */

function register(router) {
  router.get('/api/admin/dashboard', dashboard);
  router.get('/api/admin/settings', getSettings);
  router.put('/api/admin/settings', saveSettings);
  router.get('/api/admin/logs', logs);
  router.get('/api/admin/subscribers', subscribers);
  router.get('/api/admin/export/orders', exportOrders);

  router.get('/api/admin/products', productsList);
  router.post('/api/admin/products', createProduct);
  router.put('/api/admin/products/:id', updateProduct);
  router.delete('/api/admin/products/:id', deleteProduct);
  router.post('/api/admin/products/:id/stock', adjustStock);

  router.get('/api/admin/categories', categoriesList);
  router.post('/api/admin/categories', saveCategory);
  router.put('/api/admin/categories/:id', saveCategory);
  router.delete('/api/admin/categories/:id', deleteCategory);

  router.get('/api/admin/orders', ordersList);
  router.get('/api/admin/orders/:id', orderDetail);
  router.post('/api/admin/orders/:id/confirm', confirmPayment);
  router.post('/api/admin/orders/:id/reject', rejectPayment);
  router.patch('/api/admin/orders/:id/status', setOrderStatus);
  router.put('/api/admin/orders/:id/note', orderNote);

  router.get('/api/admin/members', membersList);
  router.post('/api/admin/members', createMember);
  router.get('/api/admin/members/:id', memberDetail);
  router.put('/api/admin/members/:id', updateMember);
  router.delete('/api/admin/members/:id', deleteMember);

  router.get('/api/admin/promos', promos);
  router.post('/api/admin/promos', savePromo);
  router.put('/api/admin/promos/:id', savePromo);
  router.delete('/api/admin/promos/:id', deletePromo);

  router.get('/api/admin/testimonials', testimonials);
  router.put('/api/admin/testimonials/:id', moderateTestimonial);
  router.delete('/api/admin/testimonials/:id', deleteTestimonial);

  router.get('/api/admin/design-requests', designRequests);
  router.put('/api/admin/design-requests/:id', updateDesignRequest);
  router.delete('/api/admin/design-requests/:id', deleteDesignRequest);

  router.get('/api/admin/banners', banners);
  router.post('/api/admin/banners', saveBanner);
  router.put('/api/admin/banners/:id', saveBanner);
  router.delete('/api/admin/banners/:id', deleteBanner);
}

module.exports = {
  register, dashboard, salesByDay,
  productsList, createProduct, updateProduct, deleteProduct, adjustStock,
  categoriesList, saveCategory, deleteCategory,
  ordersList, orderDetail, confirmPayment, rejectPayment, setOrderStatus, orderNote,
  membersList, memberDetail, updateMember, createMember, deleteMember,
  promos, savePromo, deletePromo,
  testimonials, moderateTestimonial, deleteTestimonial,
  designRequests, updateDesignRequest, deleteDesignRequest,
  banners, saveBanner, deleteBanner,
  getSettings, saveSettings, logs, subscribers, exportOrders
};

