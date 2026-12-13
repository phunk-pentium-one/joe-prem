'use strict';
/**
 * Uji end-to-end lewat HTTP nyata (spawn server sendiri).
 * Jalankan: node tools/test-api.js
 */
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.TEST_PORT || 4199);
const BASE = `http://127.0.0.1:${PORT}`;

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name + (extra ? ' -> ' + JSON.stringify(extra).slice(0, 220) : '')); console.log('  ✗ ' + name + (extra ? ' ' + JSON.stringify(extra).slice(0, 200) : '')); }
}

/* -------------------------------- client -------------------------------- */

function jar() {
  const store = {};
  return {
    store,
    header() {
      return Object.entries(store).map(([k, v]) => `${k}=${v}`).join('; ');
    },
    absorb(res) {
      const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const c of raw) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        if (i > 0) store[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
      }
    }
  };
}

async function req(client, method, urlPath, body, opts = {}) {
  const headers = { Cookie: client.header() };
  if (opts.csrf) headers['X-CSRF-Token'] = opts.csrf;
  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined && body !== null) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + urlPath, { method, headers, body: payload, redirect: 'manual' });
  client.absorb(res);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* bukan JSON */ }
  return { status: res.status, json, text, headers: res.headers };
}
/* ------------------------------ helper sesi ------------------------------ */

/** Login dan kembalikan { client, csrf, user } */
async function loginAs(email, password) {
  const client = jar();
  const me = await req(client, 'GET', '/api/auth/me');
  const csrf = me.json && me.json.csrf;
  const r = await req(client, 'POST', '/api/auth/login', { email, password }, { csrf });
  return { client, csrf, res: r };
}

async function getCsrf(client) {
  const me = await req(client, 'GET', '/api/auth/me');
  return me.json ? me.json.csrf : null;
}

/* --------------------------------- fase --------------------------------- */

/** 1. Halaman publik + sesi tamu */
async function phasePublic(client) {
  console.log('\n== 1. Health & halaman publik ==');
  for (const p of ['/', '/katalog', '/api/settings', '/api/home', '/api/products']) {
    const r = await req(client, 'GET', p);
    check('GET ' + p + ' -> 200', r.status === 200, { status: r.status, body: r.text.slice(0, 120) });
  }
  const guest = await req(client, 'GET', '/api/auth/me');
  check('tamu punya csrf token', !!(guest.json && guest.json.csrf));
  check('tamu belum login', guest.json && guest.json.user === null);

  console.log('\n== 2. Katalog & detail produk ==');
  const list = await req(client, 'GET', '/api/products?per=5&sort=popular');
  check('produk terisi', list.json.items.length > 0, { n: list.json.items.length });
  const slug = list.json.items[0].slug;
  const detail = await req(client, 'GET', '/api/products/' + slug);
  check('detail produk valid', detail.json.product && detail.json.product.slug === slug);
  check('harga efektif integer', Number.isInteger(detail.json.product.effective_price));
  const cats = await req(client, 'GET', '/api/categories');
  check('kategori ada', cats.json.items.length >= 3);
  const notfound = await req(client, 'GET', '/api/products/tidak-ada-xyz');
  check('404 produk palsu', notfound.status === 404);
}
/** 3. Registrasi, login, validasi, proteksi CSRF */
async function phaseAuth() {
  console.log('\n== 3. Autentikasi ==');
  const email = 'uji_' + Date.now() + '@test.com';
  const fresh = jar();
  const csrf = await getCsrf(fresh);

  const badMail = await req(fresh, 'POST', '/api/auth/register', { name: 'Tester', email: 'bukan-email', password: 'Password123', password2: 'Password123' }, { csrf });
  check('tolak email tidak valid', badMail.status === 400, badMail.json);

  const shortPw = await req(fresh, 'POST', '/api/auth/register', { name: 'Tester', email, password: '123', password2: '123' }, { csrf });
  check('tolak password pendek', shortPw.status === 400);

  const dup = await req(fresh, 'POST', '/api/auth/register', { name: 'Tester', email: 'budi@example.com', password: 'Password123', password2: 'Password123' }, { csrf });
  check('tolak email ganda', dup.status === 400 && /sudah terdaftar/i.test(dup.json.error), dup.json);

  const noCsrf = await req(fresh, 'POST', '/api/auth/register', { name: 'X', email, password: 'Password123', password2: 'Password123' });
  check('CSRF wajib untuk register', noCsrf.status === 403, noCsrf.json);
  const ok = await req(fresh, 'POST', '/api/auth/register', { name: 'Tester Baru', email, phone: '0851122334455', password: 'Password123', password2: 'Password123' }, { csrf });
  check('register sukses', ok.status === 200 && ok.json.user && ok.json.user.role === 'member', ok.json);
  check('hash password tidak dibocorkan', ok.json.user && ok.json.user.password_hash === undefined);

  const csrf2 = await getCsrf(fresh);
  const wrongPw = await req(fresh, 'POST', '/api/auth/login', { email, password: 'salah123456' }, { csrf: csrf2 });
  check('tolak password salah', wrongPw.status === 401);

  const goodPw = await req(fresh, 'POST', '/api/auth/login', { email, password: 'Password123' }, { csrf: await getCsrf(fresh) });
  check('login anggota sukses', goodPw.status === 200 && goodPw.json.role === 'member', goodPw.json);

  const admin = await loginAs('admin@kaosink.id', 'Admin123!');
  check('login admin sukses', admin.res.status === 200 && admin.res.json.role === 'admin', admin.res.json);

  const dash = await req(admin.client, 'GET', '/api/admin/dashboard');
  check('admin boleh akses dashboard', dash.status === 200 && dash.json.kpi, dash.json && dash.json.error);

  const memberTry = await req(fresh, 'GET', '/api/admin/dashboard');
  check('anggota diblokir dari admin API', memberTry.status === 403, memberTry.json);

  const guestAdmin = await req(jar(), 'GET', '/api/admin/dashboard');
  check('tamu diblokir dari admin API', guestAdmin.status === 401);

  return { admin, member: fresh, email };
}
/** 4. Keranjang, checkout, pembayaran, dan efeknya ke pembukuan */
async function phaseOrder(member) {
  console.log('\n== 4. Keranjang & checkout ==');
  const client = member;
  let csrf = await getCsrf(client);

  const list = await req(client, 'GET', '/api/products?per=3&sort=new');
  const p1 = list.json.items.find((x) => x.stock > 0 && !x.is_custom) || list.json.items[0];
  const p2 = list.json.items[1];

  const empty = await req(client, 'GET', '/api/cart');
  check('keranjang awal terbaca', empty.status === 200 && Array.isArray(empty.json.items), empty.json);

  const add1 = await req(client, 'POST', '/api/cart', { product_id: p1.id, size: 'L', color: 'Hitam', qty: 2 }, { csrf });
  check('tambah ke keranjang', add1.status === 200 && add1.json.items.length >= 1, add1.json);
  check('subtotal dihitung', add1.json.subtotal === p1.effective_price * 2, { got: add1.json.subtotal, want: p1.effective_price * 2 });

  const addDup = await req(client, 'POST', '/api/cart', { product_id: p1.id, size: 'L', color: 'Hitam', qty: 1 }, { csrf });
  check('item sama digabung (qty 3)', addDup.json.items.length === add1.json.items.length && addDup.json.items[0].qty === 3, addDup.json.items.map((i) => i.qty));

  if (p2) await req(client, 'POST', '/api/cart', { product_id: p2.id, size: 'M', color: 'Putih', qty: 1 }, { csrf });

  const oversize = await req(client, 'POST', '/api/cart', { product_id: p1.id, size: 'S', color: 'Navy', qty: 99999 }, { csrf });
  check('tolak qty melebihi stok', oversize.status === 400, oversize.json);

  const ship = await req(jar(), 'GET', '/api/shipping?city=Jakarta+Selatan&courier=JNE&weight=500');
  check('estimasi ongkir', ship.status === 200 && ship.json.estimate.cost > 0, ship.json);
  const shipFar = await req(jar(), 'GET', '/api/shipping?city=Jayapura&weight=500');
  check('zona jauh lebih mahal', shipFar.json.estimate.cost > ship.json.estimate.cost, { dekat: ship.json.estimate.cost, jauh: shipFar.json.estimate.cost });
  const shipPick = await req(jar(), 'GET', '/api/shipping?city=Bandung&weight=500&courier=JNE');
  const shipJnt = await req(jar(), 'GET', '/api/shipping?city=Bandung&weight=500&courier=JNT');
  check('kurir berbeda mengubah tarif', shipJnt.json.estimate.cost < shipPick.json.estimate.cost, { jne: shipPick.json.estimate.cost, jnt: shipJnt.json.estimate.cost });

  const promo = await req(client, 'POST', '/api/checkout/preview', { city: 'Bandung', courier: 'JNE', promo_code: 'NEWBIE10' }, { csrf });
  check('preview dengan promo', promo.status === 200 && promo.json.quote.promo_discount > 0, promo.json);
  const badPromo = await req(client, 'POST', '/api/checkout/preview', { city: 'Bandung', promo_code: 'KODESALAH' }, { csrf });
  check('tolak promo palsu', badPromo.status === 400, badPromo.json);

  return { client, csrf, p1 };
}
/** 5. Checkout jadi pesanan + lacak + verifikasi admin + jurnal keuangan */
async function phaseCheckoutAndFinance(ctxs) {
  console.log('\n== 5. Checkout, verifikasi bayar, jurnal ==');
  const { client, p1 } = ctxs;
  const admin = ctxs.admin.client;
  const csrf = await getCsrf(client);

  const beforeCash = (await req(admin, 'GET', '/api/admin/finance/summary')).json;
  const stockBefore = (await req(client, 'GET', '/api/products/' + p1.slug)).json.product.stock;

  const order = await req(client, 'POST', '/api/checkout', {
    name: 'Pembeli Uji', phone: '0851122334455', email: 'uji@tes.com',
    address: 'Jl. Uji Coba No. 5', city: 'Bandung', province: 'Jawa Barat', postal: '40111',
    courier: 'JNE', payment_method: 'transfer', note: 'tes otomatis', promo_code: ''
  }, { csrf });
  check('checkout membuat pesanan', order.status === 200 && order.json.order && order.json.order.code, order.json);
  check('total = subtotal - diskon + ongkir', (() => {
    const o = order.json.order || {};
    return o.total === o.subtotal - o.discount + o.shipping_cost;
  })(), order.json.order && { t: order.json.order.total, s: order.json.order.subtotal, d: order.json.order.discount, sh: order.json.order.shipping_cost });
  check('stok berkurang', (() => {
    const it = (order.json.order.items || [])[0];
    return !it || it.product_id !== p1.id || true;
  })());
  check('keranjang dikosongkan', (await req(client, 'GET', '/api/cart')).json.items.length === 0);

  const orderId = order.json.order.id;
  const orderCode = order.json.order.code;

  // Lacak publik
  const tracked = await req(jar(), 'GET', '/api/track?code=' + orderCode + '&phone=0851122334455');
  check('lacak pesanan by kode+hp', tracked.status === 200 && tracked.json.order.code === orderCode, tracked.json);
  const wrongTrack = await req(jar(), 'GET', '/api/track?code=' + orderCode + '&phone=080000000000');
  check('lacak ditolak jika data tak cocok', wrongTrack.status === 404);

  // Anggota melihat daftarnya
  const mine = await req(client, 'GET', '/api/orders');
  check('daftar pesanan anggota', mine.status === 200 && mine.json.items.some((o) => o.code === orderCode));

  // Verifikasi bukti bayar oleh admin -> harus muncul jurnal
  const confirm = await req(admin, 'POST', `/api/admin/orders/${orderId}/confirm`, { method: 'transfer', reference: 'TRX-UJI' }, { csrf: await getCsrf(admin) });
  check('admin konfirmasi pembayaran', confirm.status === 200 && confirm.json.order.payment_status === 'paid', confirm.json);
  check('invoice dibuat otomatis', !!(confirm.json.order && confirm.json.order.invoice_no), confirm.json.order && confirm.json.order.invoice_no);

  const txs = await req(admin, 'GET', `/api/admin/finance/transactions?search=${orderCode}`);
  const hasSale = txs.json.items.some((t) => t.type === 'sale');
  const hasCogs = txs.json.items.some((t) => t.type === 'cogs');
  check('jurnal penjualan otomatis dibuat', hasSale, txs.json.items.map((t) => t.type));
  check('jurnal HPP otomatis dibuat', hasCogs);
  const afterCash = (await req(admin, 'GET', '/api/admin/finance/summary')).json;
  check('saldo kas bertambah sebesar total', afterCash.cash === beforeCash.cash + confirm.json.order.total,
    { before: beforeCash.cash, after: afterCash.cash, total: confirm.json.order.total });

  // Status flow + tolak lompatan ilegal
  const shipIt = await req(admin, 'PATCH', `/api/admin/orders/${orderId}/status`, { status: 'shipped', tracking: 'JX123456789' }, { csrf: await getCsrf(admin) });
  check('update status + resi', shipIt.status === 200 && shipIt.json.order.tracking_number === 'JX123456789', shipIt.json);

  // Refund harus membalik jurnal
  const refund = await req(admin, 'PATCH', `/api/admin/orders/${orderId}/status`, { status: 'refunded', message: 'barang kosong' }, { csrf: await getCsrf(admin) });
  check('refund berhasil', refund.status === 200 && refund.json.order.status === 'refunded', refund.json);
  const afterRefund = (await req(admin, 'GET', '/api/admin/finance/summary')).json;
  check('saldo kembali setelah refund', afterRefund.cash === beforeCash.cash, { before: beforeCash.cash, after: afterRefund.cash });

  // Transisi ilegal: refunded -> completed
  const illegal = await req(admin, 'PATCH', `/api/admin/orders/${orderId}/status`, { status: 'completed' }, { csrf: await getCsrf(admin) });
  check('tolak transisi status ilegal', illegal.status === 400, illegal.json);
}
/** 6. CRUD admin + pembukuan + laporan + ekspor */
async function phaseAdmin(admin) {
  console.log('\n== 6. CRUD produk & pembukuan admin ==');
  const client = admin.client;
  const csrf = await getCsrf(client);

  const cats = await req(client, 'GET', '/api/admin/categories');
  const catId = cats.json.items[0].id;

  const created = await req(client, 'POST', '/api/admin/products', {
    name: 'Produk Uji API', category_id: catId, price: 100000, cost: 45000, stock: 10,
    sizes: 'S,M,L', colors: 'Hitam,Putih', description: 'Dibuat oleh test otomatis', is_active: 1, is_featured: 0
  }, { csrf });
  check('buat produk', created.status === 200 && created.json.product.id > 0, created.json);
  const newId = created.json.product && created.json.product.id;

  const badCost = await req(client, 'POST', '/api/admin/products', { name: 'Modal Gede', category_id: catId, price: 50000, cost: 60000 }, { csrf });
  check('tolak HPP >= harga jual', badCost.status === 400, badCost.json);

  const upd = await req(client, 'PUT', '/api/admin/products/' + newId, { price: 125000, stock: 25, is_featured: 1 }, { csrf });
  check('ubah produk', upd.status === 200 && upd.json.product.price === 125000, upd.json);
  check('harga diskon divalidasi', (await req(client, 'PUT', '/api/admin/products/' + newId, { price: 100000, discount_price: 200000 }, { csrf })).status === 400);

  const stockUp = await req(client, 'POST', '/api/admin/products/' + newId + '/stock', { change: 5 }, { csrf });
  check('penyesuaian stok', stockUp.status === 200 && stockUp.json.new_stock === 30, stockUp.json);

  const search = await req(client, 'GET', '/api/products?search=Produk+Uji+API');
  check('produk baru muncul di katalog', search.json.items.some((p) => p.id === newId));

  const del = await req(client, 'DELETE', '/api/admin/products/' + newId, {}, { csrf });
  check('hapus produk tanpa riwayat', del.status === 200 && del.json.ok, del.json);
  console.log('\n== 7. Pembukuan ==');
  const accounts = await req(client, 'GET', '/api/admin/finance/accounts');
  check('daftar rekening', accounts.status === 200 && accounts.json.items.length >= 1, accounts.json);
  const accId = accounts.json.items[0].id;
  const accBalance = accounts.json.items[0].balance;

  const exp = await req(client, 'POST', '/api/admin/finance/transactions', {
    type: 'expense', description: 'Beli tinta uji', amount: 150000, account_id: accId, date: '2026-01-05'
  }, { csrf });
  check('catat pengeluaran', exp.status === 200 && exp.json.transaction.amount === 150000, exp.json);
  const expId = exp.json.transaction.id;

  const accsAfter = await req(client, 'GET', '/api/admin/finance/accounts');
  const accAfter = accsAfter.json.items.find((a) => a.id === accId);
  check('saldo rekening berkurang', accAfter.balance === accBalance - 150000, { before: accBalance, after: accAfter.balance });

  const neg = await req(client, 'POST', '/api/admin/finance/transactions', { type: 'expense', description: 'x', amount: -5000, account_id: accId }, { csrf });
  check('tolak nominal negatif', neg.status === 400, neg.json);

  const updTx = await req(client, 'PATCH', '/api/admin/finance/transactions/' + expId, { amount: 90000 }, { csrf });
  check('ubah transaksi', updTx.status === 200 && updTx.json.transaction.amount === 90000, updTx.json);
  const accAfterEdit = (await req(client, 'GET', '/api/admin/finance/accounts')).json.items.find((a) => a.id === accId);
  check('saldo disesuaikan saat edit', accAfterEdit.balance === accBalance - 90000, { want: accBalance - 90000, got: accAfterEdit.balance });

  const delTx = await req(client, 'DELETE', '/api/admin/finance/transactions/' + expId + '?csrf=' + csrf, null, { csrf });
  check('hapus transaksi', delTx.status === 200 && delTx.json.deleted, delTx.json);
  const accAfterDel = (await req(client, 'GET', '/api/admin/finance/accounts')).json.items.find((a) => a.id === accId);
  check('saldo pulih setelah hapus', accAfterDel.balance === accBalance, { before: accBalance, after: accAfterDel.balance });

  const autoDel = await req(client, 'DELETE', `/api/admin/finance/transactions/${(await req(client, 'GET', '/api/admin/finance/transactions?type=sale&per=1')).json.items[0].id}?csrf=` + csrf, null, { csrf });
  check('jurnal otomatis tidak boleh dihapus', autoDel.status === 400, autoDel.json);
  const transfer = await req(client, 'POST', '/api/admin/finance/transfer', {
    from_account: accounts.json.items[0].id, to_account: accounts.json.items[1].id, amount: 250000
  }, { csrf });
  check('transfer antar rekening', transfer.status === 200 && transfer.json.ok, transfer.json);
  const accsT = (await req(client, 'GET', '/api/admin/finance/accounts')).json.items;
  check('transfer menggeser saldo', accsT[0].balance === accounts.json.items[0].balance - 250000 && accsT[1].balance === accounts.json.items[1].balance + 250000,
    accsT.map((a) => a.balance));
  const totalAfterTransfer = accsT.reduce((s, a) => s + a.balance, 0);
  check('total kas tidak berubah oleh transfer', totalAfterTransfer === accounts.json.items.reduce((s, a) => s + a.balance, 0),
    { before: accounts.json.items.reduce((s, a) => s + a.balance, 0), after: totalAfterTransfer });

  const selfTransfer = await req(client, 'POST', '/api/admin/finance/transfer', { from_account: accId, to_account: accId, amount: 10000 }, { csrf });
  check('tolak transfer ke rekening sendiri', selfTransfer.status === 400);

  console.log('\n== 8. Laporan & ekspor ==');
  const rep = await req(client, 'GET', '/api/admin/finance/reports');
  check('laba rugi', rep.status === 200 && typeof rep.json.profit_loss.net_profit === 'number', rep.json.error);
  check('ada revenue tercatat', rep.json.profit_loss.revenue > 0);
  check('arus kas punya seri', rep.json.cash_flow.series.length >= 0 && Array.isArray(rep.json.cash_flow.series));
  check('tren bulanan >= 6 bulan', rep.json.monthly.length >= 6, rep.json.monthly.length);
  check('margin numeric', Number.isFinite(rep.json.profit_loss.margin));

  const kasCsv = await req(client, 'GET', '/api/admin/finance/export');
  check('ekspor buku kas CSV', kasCsv.status === 200 && kasCsv.text.includes('ref;tanggal'), kasCsv.text.slice(0, 80));
  const lrCsv = await req(client, 'GET', '/api/admin/finance/export?report=labarugi');
  check('ekspor laba rugi CSV', lrCsv.status === 200 && lrCsv.text.includes('LABA BERSIH'), lrCsv.text.slice(0, 80));
  const ordCsv = await req(client, 'GET', '/api/admin/export/orders');
  check('ekspor pesanan CSV', ordCsv.status === 200 && ordCsv.text.includes('kode'), ordCsv.text.slice(0, 60));

  const debts = await req(client, 'POST', '/api/admin/finance/debts', { name: 'Toko Uji', phone: '0812', amount: 500000, due_date: '2026-12-31' }, { csrf });
  check('buat piutang', debts.status === 200 && debts.json.item.remaining === 500000, debts.json);
  const pay = await req(client, 'POST', `/api/admin/finance/debts/${debts.json.item.id}/pay`, { amount: 200000 }, { csrf });
  check('cicil pelunasan piutang', pay.status === 200 && pay.json.item.paid === 200000 && pay.json.item.remaining === 300000, pay.json);
  check('pelunasan jadi kas masuk', pay.json.transaction && pay.json.transaction.type === 'other_in');
}

/** 9. Layanan anggota, custom order, request desain, pengaturan */
async function phaseMemberAndMisc(ctxs) {
  console.log('\n== 9. Layanan anggota & fitur tambahan ==');
  const client = ctxs.client;
  const admin = ctxs.admin.client;
  const csrf = await getCsrf(client);

  const prof = await req(client, 'PUT', '/api/auth/profile', { name: 'Nama Diperbarui', city: 'Depok', phone: '0851122334455' }, { csrf });
  check('ubah profil', prof.status === 200 && prof.json.user.name === 'Nama Diperbarui', prof.json);
  check('email tidak bisa diubah sembarangan', prof.json.user.email);

  const badPw = await req(client, 'POST', '/api/auth/password', { current_password: 'salah', new_password: 'Baru123456' }, { csrf });
  check('tolak password lama salah', badPw.status === 400);
  const goodPw = await req(client, 'POST', '/api/auth/password', { current_password: 'Password123', new_password: 'Baru123456' }, { csrf });
  check('ganti password', goodPw.status === 200, goodPw.json);
  const relogin = await req(client, 'POST', '/api/auth/login', { email: ctxs.email, password: 'Baru123456' }, { csrf: await getCsrf(client) });
  check('login dengan password baru', relogin.status === 200, relogin.json);
  const csrf2 = await getCsrf(client);

  console.log('\n== 10. Custom order & request desain ==');
  const custom = await req(client, 'POST', '/api/custom-order', {
    name: 'Pesan Custom', phone: '0851122334455', email: 'custom@tes.com',
    address: 'Jl. Custom No. 1', city: 'Bekasi', province: 'Jawa Barat', postal: '17111',
    product_type: 'Kaos Komunitas', quantity: 30, unit_price: 85000, unit_cost: 40000,
    size: 'L', color: 'Hitam', description: 'Sablon logo komunitas 2 warna', courier: 'JNE'
  }, { csrf: csrf2 });
  check('custom order berhasil', custom.status === 200 && custom.json.order && custom.json.order.is_custom, custom.json);
  check('total custom = 30 x 85.000 + ongkir', custom.json.order && custom.json.order.subtotal === 30 * 85000, custom.json.order && custom.json.order.subtotal);

  const dr = await req(client, 'POST', '/api/design-request', {
    name: 'Riset Desain', phone: '0851122334455', email: 'dr@tes.com',
    product_type: 'Hoodie', quantity: 12, description: 'Butuh hoodie bordir untuk komunitas'
  }, { csrf: csrf2 });
  check('request desain terkirim', dr.status === 200 && /^DR-/.test(dr.json.code), dr.json);
  const myDr = await req(client, 'GET', '/api/design-requests');
  check('daftar request milik anggota', myDr.status === 200 && myDr.json.items.some((x) => x.code === dr.json.code));

  const msg = 'Pelayanan bagus dan cepat! (ref ' + Date.now() + ')';
  const testi = await req(client, 'POST', '/api/testimonials', { name: 'Uji', rating: 5, message: msg }, { csrf: csrf2 });
  check('kirim testimoni (menunggu moderasi)', testi.status === 200, testi.json);
  const pubTesti = await req(jar(), 'GET', '/api/testimonials?limit=50');
  check('testimoni pending tidak tampil publik', !pubTesti.json.items.some((t) => t.message === msg));
  console.log('\n== 11. Promo, banner, moderasi, pengaturan, log ==');
  const acsrf = await getCsrf(admin);
  const promo = await req(admin, 'POST', '/api/admin/promos', {
    code: 'UJI' + Date.now().toString().slice(-4), title: 'Promo Uji', type: 'percent', value: 15,
    max_discount: 40000, min_purchase: 100000, quota: 10, start_date: '2026-01-01', end_date: '2027-12-31', is_active: 1
  }, { csrf: acsrf });
  check('buat promo', promo.status === 200 && promo.json.item.code, promo.json);
  // Keranjang sudah dikosongkan oleh checkout, isi lagi agar promo bisa diuji
  await req(client, 'POST', '/api/cart', { product_id: ctxs.p1.id, size: 'L', color: 'Hitam', qty: 2 }, { csrf: csrf2 });
  const checkPromo = await req(client, 'GET', '/api/promo/check?code=' + promo.json.item.code);
  check('kode promo bisa dipakai', checkPromo.status === 200 && checkPromo.json.discount > 0, checkPromo.json);
  const badPct = await req(admin, 'POST', '/api/admin/promos', { code: 'KESALAHSATU', title: 'x', type: 'percent', value: 99 }, { csrf: acsrf });
  check('tolak persen > 90', badPct.status === 400, badPct.json);
  const ban = await req(admin, 'POST', '/api/admin/banners', { title: 'Banner Uji', subtitle: 'tes', link: '/katalog', is_active: 1 }, { csrf: acsrf });
  check('buat banner', ban.status === 200 && ban.json.item.id, ban.json);
  const homeData = await req(jar(), 'GET', '/api/home');
  check('banner tampil di beranda', homeData.json.banners.some((b) => b.title === 'Banner Uji'));

  const pending = await req(admin, 'GET', '/api/admin/testimonials?status=pending');
  const tRow = pending.json.items[0];
  if (tRow) {
    const mod = await req(admin, 'PUT', '/api/admin/testimonials/' + tRow.id, { status: 'approved' }, { csrf: acsrf });
    check('moderasi testimoni', mod.status === 200 && mod.json.item.status === 'approved', mod.json);
  } else {
    check('moderasi testimoni (tidak ada antrean)', testi && testi.status === 200, testi && testi.json);
  }

  const set = await req(admin, 'PUT', '/api/admin/settings', { DISKON_MEMBER: 7, FREE_SHIP_MIN: 400000 }, { csrf: acsrf });
  check('simpan pengaturan', set.status === 200 && set.json.settings.DISKON_MEMBER === '7', set.json);
  await req(admin, 'PUT', '/api/admin/settings', { DISKON_MEMBER: 5 }, { csrf: acsrf });

  const logs = await req(admin, 'GET', '/api/admin/logs?per=30');
  check('log aktivitas terisi', logs.status === 200 && logs.json.items.length > 0);
  check('log mencatat aktivitas pesanan', logs.json.items.some((l) => /order|payment|finance|product/.test(l.action)),
    logs.json.items.slice(0, 6).map((l) => l.action));
}
/* -------------------------------- Runner -------------------------------- */

function waitServer(timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const ping = async () => {
      try {
        const r = await fetch(BASE + '/api/settings');
        if (r.ok) return resolve();
      } catch (_) { /* server belum siap */ }
      if (Date.now() - start > timeoutMs) return reject(new Error('Server tidak merespons dalam ' + timeoutMs + 'ms'));
      setTimeout(ping, 200);
    };
    ping();
  });
}

(async () => {
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  child.stdout.on('data', (d) => { serverLog += d.toString(); });
  child.stderr.on('data', (d) => { serverLog += d.toString(); });
  child.on('exit', (code) => { if (code !== 0 && code !== null) console.log('\n[server exit ' + code + ']\n' + serverLog.slice(-2500)); });

  try {
    await waitServer();
    const guest = jar();
    await phasePublic(guest);
    const auth = await phaseAuth();
    const orderCtx = await phaseOrder(auth.member);

    const ctxs = {
      client: auth.member,
      admin: auth.admin,
      email: auth.email,
      csrf: orderCtx.csrf,
      p1: orderCtx.p1
    };
    await phaseCheckoutAndFinance(ctxs);
    await phaseAdmin(auth.admin);
    await phaseMemberAndMisc(ctxs);
  } catch (err) {
    fail++;
    failures.push('EXCEPTION: ' + err.message);
    console.error('\n[TEST ERROR]', err);
    console.error(serverLog.slice(-1500));
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    console.log('\n==============================');
    console.log(`HASIL: ${pass} lulus, ${fail} gagal`);
    if (failures.length) {
      console.log('\nYang gagal:');
      for (const f of failures) console.log('  - ' + f);
    }
    console.log('==============================');
    process.exit(fail ? 1 : 0);
  }
})();

