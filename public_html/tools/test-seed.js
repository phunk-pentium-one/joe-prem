// Uji seed end-to-end: node tools/test-seed.js
process.chdir(require('path').join(__dirname, '..'));
require('../server/schema').migrate();
const seed = require('../server/data/seed');
const summary = seed.run();
console.log('SEED SUMMARY:', JSON.stringify(summary));

const { all, get, scalar } = require('../server/lib/db');
const f = require('../server/lib/finance');
const store = require('../server/lib/store');

console.log('\n--- counts ---');
for (const t of ['users', 'products', 'categories', 'orders', 'order_items', 'transactions', 'promos', 'testimonials', 'banners', 'design_requests', 'accounts']) {
  console.log(t.padEnd(18), scalar(`SELECT COUNT(*) FROM ${t}`));
}

console.log('\n--- order statuses ---');
console.log(all('SELECT status, payment_status, COUNT(*) c, SUM(total) t FROM orders GROUP BY status, payment_status')
  .map((r) => `${r.status}/${r.payment_status}=${r.c}`).join(', '));

console.log('\n--- invoice uniqueness ---');
const dup = get('SELECT invoice_no, COUNT(*) c FROM orders WHERE invoice_no IS NOT NULL GROUP BY invoice_no HAVING c > 1 LIMIT 1');
console.log(dup ? 'DUPLICATE! ' + JSON.stringify(dup) : 'OK (semua invoice unik)');

console.log('\n--- laba rugi setahun ---');
const pl = f.profitLoss({ from: new Date(Date.now() - 370 * 86400000), to: new Date() });
console.log(JSON.stringify({ rev: pl.revenue, cogs: pl.cogs, exp: pl.expenses, net: pl.net_profit, margin: pl.margin }));

console.log('\n--- cash vs jurnal ---');
const sum = scalar('SELECT COALESCE(SUM(direction * amount),0) FROM transactions WHERE is_cash = 1');
const acc = scalar('SELECT COALESCE(SUM(balance),0) FROM accounts WHERE is_active = 1');
const opening = scalar('SELECT COALESCE(SUM(opening),0) FROM accounts WHERE is_active = 1');
console.log('saldo akun:', acc, '| opening + jurnal:', opening + sum, opening + sum === acc ? 'MATCH' : 'MISMATCH!');

console.log('\n--- produk terlaris ---');
console.log(all('SELECT name, sold, stock FROM products ORDER BY sold DESC LIMIT 3').map((p) => `${p.name} sold=${p.sold}`).join(' | '));

console.log('\n--- cart/katalog API ---');
const list = store.listProducts({ limit: 3 });
console.log('listProducts total:', list.total, 'first:', list.items[0].name, 'price:', list.items[0].effective_price);
console.log('getProduct by slug:', store.getProduct(list.items[0].slug)?.name);
console.log('orders sample:', store.listOrders({ limit: 2 }).items.map((o) => `${o.code} ${o.status_label} ${o.total}`).join(' | '));
console.log('\nSEED TEST SELESAI');
