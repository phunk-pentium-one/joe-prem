'use strict';
/**
 * Data awal (seed) agar aplikasi langsung bisa dicoba:
 * admin, anggota, kategori, produk, rekening, kategori pengeluaran,
 * promo, banner, testimoni, request desain, pesanan + jurnal keuangan.
 * Idempotent: hanya diisi bila tabel masih kosong.
 */
const fs = require('fs');
const path = require('path');
const cfg = require('../config');
const { get, run, all, tx, nowIso, setting, setSetting, scalar } = require('../lib/db');
const { hashPassword } = require('../lib/security');
const { ymd, money, addDays, monthKey } = require('../lib/utils');

const ACCOUNTS = [
  { name: 'Kas Toko (Tunai)', type: 'cash', opening: 1500000, sort: 1 },
  { name: 'Bank BCA', type: 'bank', opening: 4250000, sort: 2 },
  { name: 'Dompet Digital (DANA/OVO)', type: 'wallet', opening: 750000, sort: 3 }
];

const EXPENSE_CATEGORIES = [
  { name: 'Bahan Baku', icon: '🎨' },
  { name: 'Plastik & Packing', icon: '📦' },
  { name: 'Listrik & Air', icon: '💡' },
  { name: 'Sewa Tempat', icon: '🏠' },
  { name: 'Gaji Karyawan', icon: '👕' },
  { name: 'Transport & Kurir', icon: '🛵' },
  { name: 'Internet & pulsa', icon: '📶' },
  { name: 'Pemasaran & Iklan', icon: '📣' },
  { name: 'Perawatan Mesin', icon: '🔧' },
  { name: 'Lainnya', icon: '🧾' }
];

const CATEGORIES = [
  { name: 'Kaos Polos', slug: 'kaos-polos', icon: '👕', description: 'Bahan cotton combed 24s & 30s, siap disablon.' },
  { name: 'Kaos DTF Premium', slug: 'kaos-dtf', icon: '🎨', description: 'Sablon DTF full color, tahan cuci 50x.' },
  { name: 'Hoodie & Crewneck', slug: 'hoodie', icon: '🧥', description: 'Fleece premium, cocok untuk merch komunitas.' },
  { name: 'Tas & Tote Bag', slug: 'tas', icon: '👜', description: 'Tote canvas & spin bag dengan printing.' },
  { name: 'Topi & Snapback', slug: 'topi', icon: '🧢', description: ' bordir dan sablon vinyl.' },
  { name: 'Merch Usaha', slug: 'merch', icon: '🛍️', description: 'Sticker, apron, tumbler, dan paket branding.' }
];
/** Gambar produk dibuat sebagai SVG lokal agar tampil tanpa internet */
function svgThumb(label, bg, fg = '#ffffff') {
  const esc = String(label).replace(/[<>&]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${shade(bg, -22)}"/>
  </linearGradient></defs>
  <rect width="600" height="600" fill="url(#g)"/>
  <g opacity="0.14" fill="${fg}">
    <circle cx="90" cy="90" r="60"/><circle cx="520" cy="510" r="90"/>
  </g>
  <text x="300" y="292" font-family="Arial,Helvetica,sans-serif" font-size="62" font-weight="700"
        fill="${fg}" text-anchor="middle">${esc}</text>
  <text x="300" y="356" font-family="Arial,Helvetica,sans-serif" font-size="26"
        fill="${fg}" opacity="0.8" text-anchor="middle">PHUNK INK · DTF PREMIUM</text>
</svg>`;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, (n >> 16) + amt));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 0xff) + amt));
  const b = Math.min(255, Math.max(0, (n & 0xff) + amt));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

/** Tulis file SVG thumbnail, kembalikan path relatif */
function writeThumb(filename, label, color) {
  const dir = path.join(cfg.DIRS.UPLOADS, 'products');
  fs.mkdirSync(dir, { recursive: true });
  const abs = path.join(dir, filename);
  if (!fs.existsSync(abs)) fs.writeFileSync(abs, svgThumb(label, color), 'utf8');
  return `uploads/products/${filename}`;
}
/* ------------------------------- Pengaturan ------------------------------- */

function seedSettings() {
  const defaults = {
    NAMA_TOKO: 'PHUNK INK',
    TAGLINE: 'Sablon DTF Premium, Cetak Apa Saja',
    ALAMAT: 'Jl. Kreatif No. 27, Bandung, Jawa Barat 40123',
    TELEPON: '0812-3456-7890',
    WHATSAPP: '6281234567890',
    EMAIL: 'halo@phunkink.id',
    REKENING_BANK: 'BCA 1234567890 a.n. PHUNK INK',
    ONGKIR_RATA: '15000',
    DISKON_MEMBER: '5',
    FREE_SHIP_MIN: '500000',
    POINT_RATE: '1',
    MIN_ORDER_CUSTOM: '1',
    POTONGAN_RIBU: '1',
    HARGA_CUSTOM_DEFAULT: '75000',
    HPP_CUSTOM_DEFAULT: '40000',
    INVOICE_PREFIX: 'INV',
    OPEN_HOURS: 'Senin-Sabtu, 09.00 - 20.00 WIB',
    CURRENCY: 'IDR',
    SOCIAL_IG: 'phunkink.id',
    SOCIAL_TIKTOK: '@phunkink.id',
    SOCIAL_FB: 'PHUNK INK sablon',
    META_DESC: 'Sablon kaos DTF premium, custom kaos komunitas, merchandise usaha. Cetak 1 pcs pun bisa.',
    ANNOUNCEMENT: '🔥 Gratis ongkir se-Indonesia untuk belanja Rp500.000+ | Proses cepat 1-3 hari'
  };
  let created = 0;
  for (const [k, v] of Object.entries(defaults)) {
    if (setting(k) === null) { setSetting(k, v); created++; }
  }
  return created;
}

function seedAccounts() {
  if (scalar('SELECT COUNT(*) FROM accounts') > 0) return 0;
  for (const a of ACCOUNTS) {
    run('INSERT INTO accounts(name, type, balance, opening, is_active, sort, created_at) VALUES(?,?,?,?,1,?,?)',
      a.name, a.type, a.opening, a.opening, a.sort, nowIso());
  }
  return ACCOUNTS.length;
}

function seedExpenseCategories() {
  if (scalar('SELECT COUNT(*) FROM expense_categories') > 0) return 0;
  for (const c of EXPENSE_CATEGORIES) {
    run('INSERT INTO expense_categories(name, icon, is_active, created_at) VALUES(?,?,1,?)', c.name, c.icon, nowIso());
  }
  return EXPENSE_CATEGORIES.length;
}
/* --------------------------------- Produk --------------------------------- */

const PRODUCTS = [
  { cat: 'kaos-dtf', name: 'Kaos DTF Oversize Street', price: 129000, cost: 62000, stock: 42, badge: 'Terlaris', featured: 1, color: '#6366f1', material: 'Cotton Combed 24s', weight: 220 },
  { cat: 'kaos-dtf', name: 'Kaos DTF Full Color Premium', price: 115000, cost: 55000, stock: 36, badge: '', featured: 1, color: '#ec4899', material: 'Cotton Combed 30s', weight: 200 },
  { cat: 'kaos-polos', name: 'Kaos Polos Putih Basic', price: 65000, cost: 32000, stock: 80, badge: '', featured: 0, color: '#0ea5e9', material: 'Cotton Combed 24s', weight: 180 },
  { cat: 'kaos-polos', name: 'Kaos Polos Black Premium', price: 72000, cost: 36000, stock: 64, badge: '', featured: 0, color: '#111827', material: 'Cotton Combed 24s', weight: 185 },
  { cat: 'hoodie', name: 'Hoodie Fleece Custom', price: 215000, cost: 118000, stock: 18, badge: 'Premium', featured: 1, color: '#8b5cf6', material: 'Fleece Cotton 320gsm', weight: 520 },
  { cat: 'hoodie', name: 'Crewneck Sweatbreaker', price: 189000, cost: 102000, stock: 14, badge: '', featured: 0, color: '#f59e0b', material: 'Cotton Fleece', weight: 460 },
  { cat: 'tas', name: 'Tote Bag Canvas Printing', price: 58000, cost: 26000, stock: 90, badge: '', featured: 0, color: '#10b981', material: 'Canvas 12oz', weight: 160 },
  { cat: 'tas', name: 'Spin Bag Sablon DTF', price: 45000, cost: 21000, stock: 55, badge: 'Hemat', featured: 0, color: '#14b8a6', material: 'D600 Waterproof', weight: 130 },
  { cat: 'topi', name: 'Topi Snapback Bordir', price: 78000, cost: 38000, stock: 30, badge: '', featured: 0, color: '#ef4444', material: 'Twill Drill', weight: 120 },
  { cat: 'topi', name: 'Topi Baseball Adjustable', price: 62000, cost: 29000, stock: 4, badge: '', featured: 0, color: '#f97316', material: 'Twill Drill', weight: 110 },
  { cat: 'merch', name: 'Paket Stiker Branding 100pcs', price: 95000, cost: 42000, stock: 40, badge: 'Paket', featured: 1, color: '#a855f7', material: 'Vinyl Chromo', weight: 300 },
  { cat: 'merch', name: 'Apron Sablon untuk Kafo', price: 88000, cost: 44000, stock: 22, badge: '', featured: 0, color: '#3b82f6', material: 'Drill Katun', weight: 340 },
  { cat: 'merch', name: 'Tumbler Custom Print', price: 92000, cost: 47000, stock: 0, badge: 'Pre-order', featured: 0, color: '#0891b2', material: 'Stainless 500ml', weight: 380 },
  { cat: 'kaos-dtf', name: 'Custom Sablon Satuan (1 pcs)', price: 75000, cost: 34000, stock: 999, badge: 'Custom', featured: 1, color: '#22c55e', material: 'Pilih bahan sendiri', weight: 230, custom: 1 }
];
function seedCategories() {
  if (scalar('SELECT COUNT(*) FROM categories') > 0) return 0;
  CATEGORIES.forEach((c, i) => {
    run('INSERT INTO categories(name, slug, icon, description, sort, is_active, created_at) VALUES(?,?,?,?,?,1,?)',
      c.name, c.slug, c.icon, c.description, i + 1, nowIso());
  });
  return CATEGORIES.length;
}

function slugOf(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function seedProducts() {
  if (scalar('SELECT COUNT(*) FROM products') > 0) return 0;
  const catMap = new Map(all('SELECT id, slug FROM categories').map((c) => [c.slug, c.id]));
  const sizes = ['S', 'M', 'L', 'XL', 'XXL'];
  const colors = ['Hitam', 'Putih', 'Navy', 'Hijau Army', 'Maroon'];

  PRODUCTS.forEach((p, idx) => {
    const short = slugOf(p.name);
    const thumb = writeThumb(`seed-${idx + 1}-${short}.svg`, p.name.split(' ').slice(0, 2).join(' '), p.color);
    const thumb2 = writeThumb(`seed-${idx + 1}-${short}-alt.svg`, 'DETAIL', shade(p.color, -35));
    run(
      `INSERT INTO products(category_id, name, slug, description, price, discount_price, cost, stock, sizes, colors,
          images, material, badge, weight, is_active, is_featured, is_custom, views, sold, rating, rating_count, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      catMap.get(p.cat) || null, p.name, short,
      `${p.name} — bahan ${p.material}. Cetak sablon DTF full color, bisa satuan maupun partai. ` +
      `Hasil warna tajam, tidak retak, tahan cuci 50x. Tersedia ukuran ${sizes.join(', ')}.`,
      p.price, idx % 3 === 1 ? Math.round(p.price * 0.88 / 1000) * 1000 : null, p.cost, p.stock,
      JSON.stringify(p.cat === 'topi' ? ['All Size'] : sizes),
      JSON.stringify(p.cat === 'merch' ? ['Custom'] : colors),
      JSON.stringify([thumb, thumb2]),
      p.material, p.badge, p.weight, 1, p.featured, p.custom ? 1 : 0,
      40 + Math.floor(Math.random() * 400), Math.floor(Math.random() * 60),
      Math.round((4 + Math.random()) * 10) / 10, 3 + Math.floor(Math.random() * 12), nowIso(), nowIso()
    );
  });
  return PRODUCTS.length;
}
/* --------------------------------- Users --------------------------------- */

const USERS = [
  {
    name: 'Admin PHUNK INK', email: 'admin@phunkink.id', phone: '081234567890',
    password: 'Admin123!', role: 'admin', city: 'Bandung',
    address: 'Jl. Kreatif No. 27, Bandung', points: 0
  },
  {
    name: 'Budi Santoso', email: 'budi@example.com', phone: '085711223344',
    password: 'Member123!', role: 'member', city: 'Bandung', province: 'Jawa Barat',
    address: 'Jl. Merdeka No. 12, Coblong', postal: '40111', points: 320
  },
  {
    name: 'Siti Rahmawati', email: 'siti@example.com', phone: '082233445566',
    password: 'Member123!', role: 'member', city: 'Jakarta Selatan', province: 'DKI Jakarta',
    address: 'Jl. Kemang Raya No. 8', postal: '12730', points: 150
  },
  {
    name: 'Andi Pratama', email: 'andi@example.com', phone: '083844556677',
    password: 'Member123!', role: 'member', city: 'Surabaya', province: 'Jawa Timur',
    address: 'Perum Graha Natura B7/12', postal: '60227', points: 80
  },
  {
    name: 'Dewi Lestari', email: 'dewi@example.com', phone: '081299887766',
    password: 'Member123!', role: 'member', city: 'Yogyakarta', province: 'DI Yogyakarta',
    address: 'Jl. Kaliurang KM 6, Sleman', postal: '55581', points: 410
  }
];

function seedUsers() {
  const made = { admin: 0, member: 0 };
  for (const u of USERS) {
    if (get('SELECT id FROM users WHERE email = ? COLLATE NOCASE', u.email)) continue;
    run(
      `INSERT INTO users(name, email, phone, password_hash, role, status, address, city, province, postal,
          points, created_at, updated_at, last_login_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      u.name, u.email, u.phone, hashPassword(u.password), u.role, 'active',
      u.address || '', u.city || '', u.province || '', u.postal || '',
      u.points || 0, nowIso(), nowIso(), nowIso()
    );
    made[u.role] = (made[u.role] || 0) + 1;
  }
  return made;
}
/* -------------------------- Promo, banner, testimoni -------------------------- */

function seedPromos() {
  if (scalar('SELECT COUNT(*) FROM promos') > 0) return 0;
  const today = new Date();
  const rows = [
    { code: 'NEWBIE10', title: 'Potongan 10% Member Baru', type: 'percent', value: 10, max: 50000, min: 100000, quota: 200, days: 60 },
    { code: 'ONGKIRGRATIS', title: 'Gratis ongkir seluruh Indonesia', type: 'flat', value: 20000, max: 20000, min: 300000, quota: 100, days: 30 },
    { code: 'PARTAI20', title: 'Diskon 20% order partai (min 24 pcs)', type: 'percent', value: 20, max: 200000, min: 1500000, quota: 50, days: 45 },
    { code: 'SPESIAL25', title: 'Potongan Rp25.000 akhir bulan', type: 'flat', value: 25000, max: 25000, min: 200000, quota: 0, days: 21 }
  ];
  for (const p of rows) {
    run('INSERT INTO promos(code, title, type, value, max_discount, min_purchase, quota, used, start_date, end_date, is_active, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,?)',
      p.code, p.title, p.type, p.value, p.max, p.min,
      p.quota || null, 0, ymd(today), ymd(addDays(today, p.days)), nowIso());
  }
  return rows.length;
}

function seedBanners() {
  if (scalar('SELECT COUNT(*) FROM banners') > 0) return 0;
  const rows = [
    { title: 'Sablon DTF Premium, Cetak 1 pcs Bisa', sub: 'Warna tajam, tahan cuci 50x, proses 1-3 hari. Gratis konsultasi desain.', img: 'hero-dtf', link: '/katalog', sort: 1 },
    { title: 'Paket Merch Usaha & Komunitas', sub: 'Kaos, tote bag, stiker, topi — one stop printing untuk branding Anda.', img: 'hero-merch', link: '/katalog?category=merch', sort: 2 },
    { title: 'Order Partai Harga Grosir', sub: 'Mulai 24 pcs dapat potongan sampai 20% + gratis ongkir.', img: 'hero-party', link: '/custom', sort: 3 }
  ];
  for (const b of rows) {
    const img = writeThumb(`banner-${b.img}.svg`, 'PHUNK INK', b.img === 'hero-dtf' ? '#4f46e5' : b.img === 'hero-merch' ? '#db2777' : '#ea580c');
    run('INSERT INTO banners(title, subtitle, image, link, cta_label, sort, is_active, created_at) VALUES(?,?,?,?,?,?,1,?)',
      b.title, b.sub, img, b.link, 'Lihat Koleksi', b.sort, nowIso());
  }
  return rows.length;
}
function seedTestimonials() {
  if (scalar('SELECT COUNT(*) FROM testimonials') > 0) return 0;
  const rows = [
    { name: 'Rangga - Komunitas Lari', p: 'Kaos DTF Oversize Street', r: 5, m: 'Warna tajam banget, sablon tidak pecah setelah dicuci 10x. Dikirim cepat, packing rapi.' },
    { name: 'Nadia - Coffee Shop', p: 'Apron Sablon untuk Kafo', r: 5, m: 'Apron buat barista kami hasilnya rapi, jahitan kuat. Admin fast respon, desain dibantu.' },
    { name: 'Fajar - Sekolah', p: 'Kaos DTF Full Color Premium', r: 4, m: 'Order 60 pcs untuk ekstrakurikuler. Harga bersaing, hasil sesuai ekspektasi.' },
    { name: 'Mbak Yuni - Reseller', p: 'Tote Bag Canvas Printing', r: 5, m: 'Langganan sini sejak 2023. Konsisten kualitasnya, pelanggan saya pada puas.' },
    { name: 'Bagas - Event', p: 'Paket Stiker Branding 100pcs', r: 5, m: 'Stiker vinylnya bagus, anti air. Cocok untuk merchandise event kampus.' },
    { name: 'Trio Band', p: 'Hoodie Fleece Custom', r: 5, m: 'Hoodie merch band kami jadi rebutan fans. Bahan tebal, sablon detail.' }
  ];
  for (const t of rows) {
    run('INSERT INTO testimonials(name, product, rating, message, status, created_at) VALUES(?,?,?,?,?,?)',
      t.name, t.p, t.r, t.m, 'approved', new Date(Date.now() - Math.random() * 40 * 86400000).toISOString());
  }
  return rows.length;
}
function seedDesignRequests() {
  if (scalar('SELECT COUNT(*) FROM design_requests') > 0) return 0;
  const rows = [
    { code: 'DR-9F2K7Q', name: 'Panitia Karang Taruna', phone: '081234000111', type: 'Kaos Kegiatan', qty: 45, mat: 'Cotton Combed 24s', desc: 'Butuh kaos kegiatan dengan logo desa + daftar nama peserta di punggung. Warna dasar putih, sablon 2 warna depan-belakang.', status: 'penawaran', est: 3375000 },
    { code: 'DR-4T8M2X', name: 'Studio Kopi Senja', phone: '085712339900', type: 'Apron & Tumbler', qty: 12, mat: 'Drill Katun', desc: 'Branding lengkap: 8 apron barista + 4 tumbler stainless dengan logo warna gold.', status: 'baru', est: null },
    { code: 'DR-7Q1W6E', name: 'Futsal Team Garuda', phone: '083811223344', type: 'Jersey Futsal', qty: 20, mat: 'Dryfit', desc: 'Jersey futsal sublim full color, ukuran bervariasi, ingin selesai sebelum turnamen tanggal 20.', status: 'diproses', est: 2600000 },
    { code: 'DR-2H5R9T', name: 'Himpunan Mahasiswa', phone: '082199887711', type: 'Hoodie Angkatan', qty: 60, mat: 'Fleece', desc: 'Hoodie angkatan dengan bordir nama di dada kiri dan sablon besar di punggung.', status: 'selesai', est: 9600000 }
  ];
  for (const r of rows) {
    run(`INSERT INTO design_requests(code, name, phone, product_type, quantity, material, description,
        status, estimate, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      r.code, r.name, r.phone, r.type, r.qty, r.mat, r.desc, r.status, r.est,
      new Date(Date.now() - Math.random() * 20 * 86400000).toISOString(), nowIso());
  }
  return rows.length;
}
/* -------------------- Pesanan historis + jurnal keuangan -------------------- */

const FINANCE = require('../lib/finance');
const STORE = require('../lib/store');

const ORDER_PLAN = [
  // status, pembayaran, jumlah pesanan, rentang hari lalu
  { status: 'completed', payment: 'paid', count: 48, min: 4, max: 115 },
  { status: 'shipped', payment: 'paid', count: 6, min: 3, max: 14 },
  { status: 'printing', payment: 'paid', count: 4, min: 1, max: 5 },
  { status: 'paid', payment: 'paid', count: 3, min: 0, max: 3 },
  { status: 'pending', payment: 'unpaid', count: 3, min: 0, max: 2 },
  { status: 'cancelled', payment: 'unpaid', count: 2, min: 8, max: 60 }
];

const CITY_POOL = [
  ['Bandung', 'Jawa Barat', '40111'], ['Jakarta Selatan', 'DKI Jakarta', '12730'],
  ['Surabaya', 'Jawa Timur', '60227'], ['Yogyakarta', 'DI Yogyakarta', '55581'],
  ['Depok', 'Jawa Barat', '16411'], ['Semarang', 'Jawa Tengah', '50134'],
  ['Bekasi', 'Jawa Barat', '17111'], ['Malang', 'Jawa Timur', '65111']
];

function rand(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function pick(arr) { return arr[rand(0, arr.length - 1)]; }

/** Susun item pesanan acak dari katalog */
function randomItems() {
  const products = all('SELECT * FROM products WHERE is_active = 1 ORDER BY RANDOM() LIMIT 3');
  if (!products.length) return [];
  const chosen = products.slice(0, rand(1, Math.min(3, products.length)));
  return chosen.map((p) => {
    const qty = p.is_custom ? rand(24, 90) : rand(2, 6);
    const price = p.discount_price && p.discount_price > 0 ? money(p.discount_price) : money(p.price);
    return {
      product_id: p.id, name: p.name,
      variant: pick(p.is_custom ? ['Custom'] : ['M / Hitam', 'L / Putih', 'XL / Navy', 'L / Hitam']),
      qty, unit_price: price, unit_cost: money(p.cost),
      image: (JSON.parse(p.images || '[]')[0]) || '',
      design_note: p.is_custom ? 'Sablon logo komunitas, 2 warna' : '',
      design_file: '', total: price * qty
    };
  });
}
/** Nomor invoice unik per hari untuk data historis */
const invoiceCounter = new Map();
function invNo(dayStr) {
  const day = dayStr.replace(/-/g, '');
  const n = (invoiceCounter.get(day) || 0) + 1;
  invoiceCounter.set(day, n);
  return `INV-${day}-${String(n).padStart(4, '0')}`;
}

/** Tanggal ISO (dengan jam) n hari lalu agar urutan wajar */
function pastDate(daysAgo, hour = 10) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, rand(0, 59), 0, 0);
  return d.toISOString();
}

/**
 * Buat satu pesanan historis lengkap: header + items + riwayat + jurnal keuangan.
 * Ditulis manual (bukan lewat keranjang) karena tanggalnya harus di masa lalu.
 */
function buildHistoricalOrder(plan, userId) {
  const daysAgo = rand(plan.min, plan.max);
  const createdAt = pastDate(daysAgo, rand(9, 20));
  const createdDate = ymd(createdAt);
  const items = randomItems();
  if (!items.length) return null;

  const subtotal = money(items.reduce((s, i) => s + i.total, 0));
  const costTotal = money(items.reduce((s, i) => s + i.unit_cost * i.qty, 0));
  const city = pick(CITY_POOL);
  const ship = STORE.estimateShipping(city[0], items.reduce((s, i) => s + 250 * i.qty, 0), 'JNE');
  const discount = subtotal >= 1000000 ? money(subtotal * 0.05) : 0;
  const total = money(subtotal - discount + ship.cost);
  const isCustom = items.some((i) => i.design_note);
  const code = `SKT-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const paid = plan.payment === 'paid';
  const method = pick(['transfer', 'qris', 'cod']);
  const invoiceNo = paid ? invNo(createdDate) : null;
  const paidAt = paid ? new Date(new Date(createdAt).getTime() + rand(1, 12) * 3600000).toISOString() : null;
  const buyer = get('SELECT name, phone, email, address FROM users WHERE id = ?', userId);

  const res = run(
    `INSERT INTO orders(code, invoice_no, user_id, guest_email, guest_name, status, payment_method, payment_status,
        payment_proof, paid_at, receiver_name, receiver_phone, address, city, province, postal, courier, service,
        shipping_cost, subtotal, discount, promo_code, total, cost_total, points_earned, points_used, note, admin_note,
        tracking_number, is_custom, created_at, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    code, invoiceNo, userId, buyer?.email || '', buyer?.name || 'Pelanggan',
    plan.status, method, plan.payment, '', paidAt,
    buyer?.name || 'Pelanggan', buyer?.phone || '08' + rand(1000000000, 1999999999),
    buyer?.address || 'Jl. Contoh No. 1', city[0], city[1], city[2],
    'JNE', 'REG', ship.cost, subtotal, discount, '', total, costTotal,
    paid ? Math.floor(total / 1000) : 0, 0, '', '',
    ['shipped', 'completed'].includes(plan.status) ? 'JX' + rand(10000000, 99999999) : '',
    isCustom ? 1 : 0, createdAt, paidAt || createdAt
  );
  const orderId = Number(res.lastInsertRowid);
  for (const it of items) {
    run(`INSERT INTO order_items(order_id, product_id, name, variant, qty, unit_price, unit_cost, image, design_note, design_file, total)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      orderId, it.product_id, it.name, it.variant, it.qty, it.unit_price, it.unit_cost, it.image,
      it.design_note, it.design_file, it.total);
  }

  const steps = [['pending', 'Pesanan dibuat.']];
  if (paid) steps.push(['paid', 'Pembayaran dikonfirmasi admin.']);
  if (['printing', 'shipped', 'completed'].includes(plan.status)) steps.push(['printing', 'Desain diproses, mulai cetak.']);
  if (['shipped', 'completed'].includes(plan.status)) steps.push(['shipped', 'Paket diserahkan ke kurir.']);
  if (plan.status === 'completed') steps.push(['completed', 'Pesanan diterima pelanggan.']);
  if (plan.status === 'cancelled') steps.push(['cancelled', 'Pesanan dibatalkan pembeli.']);
  for (const [st, msg] of steps) {
    run('INSERT INTO order_history(order_id, status, message, actor, created_at) VALUES(?,?,?,?,?)',
      orderId, st, msg, st === 'pending' ? 'pembeli' : 'admin', createdAt);
  }

  // Jurnal pembukuan otomatis (hanya untuk pesanan lunas)
  if (paid) {
    const order = {
      id: orderId, code, invoice_no: invoiceNo, user_id: userId,
      receiver_name: buyer?.name || 'Pelanggan', total, cost_total: costTotal,
      points_earned: money(Math.floor(total / 1000)), created_at: createdAt, paid_at: paidAt,
      payment_method: method, items
    };
    FINANCE.recordSale(order, { method, actor: 'seed' });
  }
  return { id: orderId, code, total, paid };
}
/** Buat pesanan historis + pengeluaran rutin agar pembukuan realistis */
function seedOrdersAndExpenses() {
  if (scalar('SELECT COUNT(*) FROM orders') > 0) return { orders: 0, expenses: 0 };
  const members = all("SELECT id FROM users WHERE role = 'member'");
  if (!members.length) return { orders: 0, expenses: 0 };

  let created = 0;
  for (const plan of ORDER_PLAN) {
    for (let i = 0; i < plan.count; i++) {
      const uid = pick(members).id;
      if (buildHistoricalOrder(plan, uid)) created++;
    }
  }

  // Pengeluaran operasional bulanan (listrik, sewa, gaji, bahan, iklan)
  const cats = new Map(all('SELECT id, name FROM expense_categories').map((c) => [c.name, c.id]));
  const accounts = all('SELECT id FROM accounts WHERE is_active = 1');
  const monthly = [
    { desc: 'Sewa tempat usaha', amount: 850000, cat: 'Sewa Tempat' },
    { desc: 'Gaji 2 karyawan part-time', amount: 1750000, cat: 'Gaji Karyawan' },
    { desc: 'Listrik & air', amount: 365000, cat: 'Listrik & Air' },
    { desc: 'Beli tinta & consumable printer', amount: 650000, cat: 'Bahan Baku' },
    { desc: 'Plastik packing & lakban', amount: 215000, cat: 'Plastik & Packing' },
    { desc: 'Iklan Instagram & TikTok', amount: 400000, cat: 'Pemasaran & Iklan' },
    { desc: 'Paket data & telepon', amount: 150000, cat: 'Internet & pulsa' },
    { desc: 'Servis printer & heat press', amount: 275000, cat: 'Perawatan Mesin' }
  ];
  let expenses = 0;
  for (let back = 0; back < 4; back++) {
    const ref = addDays(new Date(), -back * 30);
    for (const m of monthly) {
      const jitter = Math.round((Math.random() - 0.5) * m.amount * 0.12);
      FINANCE.post({
        type: back === 0 && m.cat === 'Bahan Baku' ? 'purchase' : 'expense',
        date: ymd(new Date(ref.getFullYear(), ref.getMonth(), Math.min(27, rand(2, 27)))),
        account_id: pick(accounts).id,
        category: m.cat,
        category_id: cats.get(m.cat) || null,
        description: m.desc,
        amount: Math.max(10000, m.amount + jitter),
        method: m.amount > 1000000 ? 'transfer' : 'cash',
        source: 'manual'
      });
      expenses++;
    }
  }
  return { orders: created, expenses };
}
/* --------------------------------- Runner --------------------------------- */

function seedAll() {
  const summary = {};
  tx(() => {
    summary.settings = seedSettings();
    summary.accounts = seedAccounts();
    summary.expense_categories = seedExpenseCategories();
    summary.categories = seedCategories();
    summary.products = seedProducts();
    summary.users = seedUsers();
    summary.promos = seedPromos();
    summary.banners = seedBanners();
    summary.testimonials = seedTestimonials();
    summary.design_requests = seedDesignRequests();
  });
  // Pesanan & jurnal dibuat terpisah agar transaksi besar tidak menaruh
  // seluruh seed pada satu savepoint (lebih mudah jika ada error).
  const hist = seedOrdersAndExpenses();
  summary.orders = hist.orders;
  summary.expenses = hist.expenses;

  const total = Object.values(summary).reduce((s, n) => s + (Number(n) || 0), 0);
  if (total > 0) {
    console.log('[seed] data awal diisi:', JSON.stringify(summary));
    console.log('[seed] akun admin  -> admin@phunkink.id / Admin123!');
    console.log('[seed] akun member -> budi@example.com / Member123!');
  }
  return summary;
}

module.exports = { run: seedAll, seedSettings, seedAccounts, seedExpenseCategories, seedCategories, seedProducts, seedUsers, seedPromos, seedBanners, seedTestimonials, seedDesignRequests, seedOrdersAndExpenses };



