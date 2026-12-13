'use strict';
/**
 * Route PEMBUKUAN untuk dashboard admin.
 * Kas masuk/keluar, rekening, kategori, laba rugi, arus kas, piutang, ekspor.
 */
const { get, run, nowIso, all, tx } = require('../lib/db');
const finance = require('../lib/finance');
const auth = require('../lib/auth');
const {
  badRequest, notFound, money, str, text, isBlank, ymd, toCsv, formatRupiah
} = require('../lib/utils');

const adminOnly = (ctx) => auth.requireAdmin(ctx);

/** Tambah field turunan (remaining) pada baris piutang */
function decorateDebt(d) {
  if (!d) return d;
  return { ...d, amount: money(d.amount), paid: money(d.paid), remaining: money(d.amount - d.paid) };
}

/* -------------------------------- Transaksi -------------------------------- */

async function listTransactions(ctx) {
  adminOnly(ctx);
  const q = ctx.query;
  const per = Math.min(200, Math.max(1, parseInt(q.per, 10) || 20));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const res = finance.filterTx({
    type: q.type, from: q.from, to: q.to, accountId: q.account_id,
    categoryId: q.category_id, search: q.search, source: q.source,
    limit: per, offset: (page - 1) * per
  });
  return { ok: true, ...res, page, per, pages: Math.max(1, Math.ceil(res.total / per)), types: finance.TX_TYPES };
}

/** Buat transaksi kas masuk/keluar manual */
async function createTransaction(ctx) {
  adminOnly(ctx);
  const b = ctx.body || {};
  if (isBlank(b.description)) throw badRequest('Keterangan transaksi wajib diisi.');
  const row = finance.post({
    type: str(b.type, 'expense'),
    date: b.date,
    account_id: b.account_id ? Number(b.account_id) : undefined,
    category: b.category,
    category_id: b.category_id ? Number(b.category_id) : null,
    description: b.description,
    amount: b.amount,
    method: b.method,
    reference_no: b.reference_no,
    is_cash: b.is_cash === undefined ? true : !!Number(b.is_cash),
    note: b.note,
    source: 'manual'
  });
  auth.log(ctx, 'finance_create', 'transaction', row.ref, `${row.type} ${formatRupiah(row.amount)}`);
  return { ok: true, transaction: finance.getTransaction(row.id), summary: finance.financeSummary() };
}
async function editTransaction(ctx) {
  adminOnly(ctx);
  const row = finance.updateTransaction(Number(ctx.params.id), ctx.body || {});
  auth.log(ctx, 'finance_update', 'transaction', row.ref, ` diubah ke ${formatRupiah(row.amount)}`);
  return { ok: true, transaction: row, summary: finance.financeSummary() };
}

async function removeTransaction(ctx) {
  adminOnly(ctx);
  const r = finance.deleteTransaction(Number(ctx.params.id));
  auth.log(ctx, 'finance_delete', 'transaction', r.ref, 'dihapus');
  return { ok: true, ...r, summary: finance.financeSummary() };
}

/* ------------------------------- Laporan ------------------------------- */

async function reports(ctx) {
  adminOnly(ctx);
  const { from, to } = ctx.query;
  return {
    ok: true,
    profit_loss: finance.profitLoss({ from, to }),
    cash_flow: finance.cashFlow({ from, to, accountId: ctx.query.account_id || null }),
    monthly: finance.monthlyTrend(parseInt(ctx.query.months, 10) || 12),
    summary: finance.financeSummary()
  };
}

async function accounts(ctx) {
  adminOnly(ctx);
  return { ok: true, items: finance.listAccounts({ includeInactive: true }) };
}

async function saveAccount(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id || 0);
  const item = id
    ? finance.updateAccount(id, ctx.body || {})
    : finance.createAccount(ctx.body || {});
  auth.log(ctx, id ? 'account_update' : 'account_create', 'account', item.id, item.name);
  return { ok: true, item, items: finance.listAccounts({ includeInactive: true }) };
}

async function removeAccount(ctx) {
  adminOnly(ctx);
  const r = finance.deleteAccount(Number(ctx.params.id));
  auth.log(ctx, 'account_delete', 'account', ctx.params.id, '');
  return { ok: true, ...r };
}

async function categories(ctx) {
  adminOnly(ctx);
  return { ok: true, items: finance.listExpenseCategories({ includeInactive: true }) };
}
async function saveExpenseCategory(ctx) {
  adminOnly(ctx);
  const b = ctx.body || {};
  const id = Number(ctx.params.id || 0);
  if (id) {
    const row = get('SELECT * FROM expense_categories WHERE id = ?', id);
    if (!row) throw notFound('Kategori tidak ditemukan.');
    run('UPDATE expense_categories SET name = ?, icon = ?, is_active = ? WHERE id = ?',
      text(b.name, 60, row.name), text(b.icon, 8, row.icon),
      b.is_active === undefined ? row.is_active : (Number(b.is_active) ? 1 : 0), id);
    return { ok: true, item: get('SELECT * FROM expense_categories WHERE id = ?', id) };
  }
  const item = finance.createExpenseCategory(b);
  return { ok: true, item };
}

/** Pindahkan saldo antar rekening (tidak memengaruhi laba) */
async function transfer(ctx) {
  adminOnly(ctx);
  const b = ctx.body || {};
  const from = Number(b.from_account);
  const to = Number(b.to_account);
  const amount = money(b.amount);
  if (!from || !to) throw badRequest('Pilih rekening asal dan tujuan.');
  if (from === to) throw badRequest('Rekening asal dan tujuan tidak boleh sama.');
  if (amount <= 0) throw badRequest('Nominal harus lebih besar dari nol.');
  const src = get('SELECT * FROM accounts WHERE id = ?', from);
  if (!src) throw notFound('Rekening asal tidak ditemukan.');
  if (money(src.balance) < amount) throw badRequest(`Saldo ${src.name} tidak cukup (tersisa ${formatRupiah(src.balance)}).`);

  const date = b.date ? ymd(b.date) : ymd();
  return tx(() => {
    const out = finance.post({
      type: 'transfer_out', date, account_id: from, amount,
      description: text(b.description, 200, 'Transfer antar rekening'),
      category: 'Transfer', method: 'transfer', is_cash: true
    });
    finance.post({
      type: 'transfer_in', date, account_id: to, amount,
      description: text(b.description, 200, 'Transfer antar rekening'),
      category: 'Transfer', method: 'transfer', reference_no: out.ref, is_cash: true
    });
    auth.log(ctx, 'finance_transfer', 'account', `${from}->${to}`, formatRupiah(amount));
    return { ok: true, message: `Transfer ${formatRupiah(amount)} berhasil.`, items: finance.listAccounts({ includeInactive: true }) };
  });
}
/* -------------------------------- Piutang -------------------------------- */

async function debts(ctx) {
  adminOnly(ctx);
  return { ok: true, items: finance.listDebts({ status: ctx.query.status || '' }) };
}

async function saveDebt(ctx) {
  adminOnly(ctx);
  const b = ctx.body || {};
  const name = text(b.name, 80);
  if (isBlank(name)) throw badRequest('Nama pelanggan wajib diisi.');
  const amount = money(b.amount);
  if (amount <= 0) throw badRequest('Nominal piutang harus lebih besar dari nol.');
  const id = Number(ctx.params.id || 0);

  if (id) {
    const row = get('SELECT * FROM customer_debts WHERE id = ?', id);
    if (!row) throw notFound('Data piutang tidak ditemukan.');
    run('UPDATE customer_debts SET name = ?, phone = ?, amount = ?, paid = ?, due_date = ?, status = ?, note = ?, updated_at = ? WHERE id = ?',
      name, text(b.phone, 24), amount, Math.min(amount, money(b.paid ?? row.paid)),
      b.due_date ? ymd(b.due_date) : null,
      text(b.status, 16, row.status), text(b.note, 300), nowIso(), id);
    return { ok: true, item: decorateDebt(get('SELECT * FROM customer_debts WHERE id = ?', id)) };
  }

  const res = run(
    `INSERT INTO customer_debts(user_id, name, phone, amount, paid, due_date, order_id, status, note, created_at, updated_at)
     VALUES(?,?,?,?,0,?,?, 'open', ?, ?, ?)`,
    b.user_id ? Number(b.user_id) : null, name, text(b.phone, 24), amount,
    b.due_date ? ymd(b.due_date) : null, b.order_id ? Number(b.order_id) : null,
    text(b.note, 300), nowIso(), nowIso()
  );
  auth.log(ctx, 'debt_create', 'debt', res.lastInsertRowid, `${name} ${formatRupiah(amount)}`);
  return { ok: true, item: decorateDebt(get('SELECT * FROM customer_debts WHERE id = ?', res.lastInsertRowid)) };
}

/** Pencatatan pelunasan (sebagian) piutang -> jadi kas masuk */
async function payDebt(ctx) {
  adminOnly(ctx);
  const id = Number(ctx.params.id);
  const b = ctx.body || {};
  const debt = get('SELECT * FROM customer_debts WHERE id = ?', id);
  if (!debt) throw notFound('Data piutang tidak ditemukan.');
  const amount = money(b.amount);
  const remaining = money(debt.amount) - money(debt.paid);
  if (amount <= 0 || amount > remaining) throw badRequest(`Nominal harus antara 1 s/d ${formatRupiah(remaining)}.`);

  return tx(() => {
    const t = finance.post({
      type: 'other_in',
      date: b.date || ymd(),
      account_id: b.account_id ? Number(b.account_id) : undefined,
      category: 'Pelunasan Piutang',
      description: `Pelunasan piutang ${debt.name}`,
      amount,
      method: b.method || 'transfer',
      reference_no: b.reference_no || debt.order_id || ''
    });
    const newPaid = money(debt.paid) + amount;
    run('UPDATE customer_debts SET paid = ?, status = ?, updated_at = ? WHERE id = ?',
      newPaid, newPaid >= money(debt.amount) ? 'paid' : 'open', nowIso(), id);
    auth.log(ctx, 'debt_payment', 'debt', id, `${formatRupiah(amount)} (jurnal ${t.ref})`);
    return { ok: true, item: decorateDebt(get('SELECT * FROM customer_debts WHERE id = ?', id)), transaction: t };
  });
}
/* -------------------------------- Ekspor -------------------------------- */

/** Ekspor buku kas ke CSV (download langsung) */
async function exportCsv(ctx) {
  adminOnly(ctx);
  const q = ctx.query;
  const csv = q.report === 'labarugi'
    ? finance.exportProfitLossCsv({ from: q.from, to: q.to })
    : finance.exportTransactionsCsv({ from: q.from, to: q.to, type: q.type, accountId: q.account_id, search: q.search });
  const name = `${q.report === 'labarugi' ? 'laba-rugi' : 'buku-kas'}-${ymd()}.csv`;
  ctx.res.csv(csv, name);
  auth.log(ctx, 'finance_export', 'csv', name, `report=${q.report || 'kas'}`);
}

/** Ringkasan untuk kartu di halaman pembukuan */
async function summary(ctx) {
  adminOnly(ctx);
  return { ok: true, ...finance.financeSummary(), accounts: finance.listAccounts() };
}

/* ------------------------------ Daftar rute ------------------------------ */

function register(router) {
  router.get('/api/admin/finance/summary', summary);
  router.get('/api/admin/finance/transactions', listTransactions);
  router.post('/api/admin/finance/transactions', createTransaction);
  router.patch('/api/admin/finance/transactions/:id', editTransaction);
  router.delete('/api/admin/finance/transactions/:id', removeTransaction);
  router.post('/api/admin/finance/transfer', transfer);

  router.get('/api/admin/finance/accounts', accounts);
  router.post('/api/admin/finance/accounts', saveAccount);
  router.put('/api/admin/finance/accounts/:id', saveAccount);
  router.delete('/api/admin/finance/accounts/:id', removeAccount);

  router.get('/api/admin/finance/categories', categories);
  router.post('/api/admin/finance/categories', saveExpenseCategory);
  router.put('/api/admin/finance/categories/:id', saveExpenseCategory);

  router.get('/api/admin/finance/reports', reports);
  router.get('/api/admin/finance/export', exportCsv);

  router.get('/api/admin/finance/debts', debts);
  router.post('/api/admin/finance/debts', saveDebt);
  router.put('/api/admin/finance/debts/:id', saveDebt);
  router.post('/api/admin/finance/debts/:id/pay', payDebt);
}

module.exports = {
  register, listTransactions, createTransaction, editTransaction, removeTransaction,
  transfer, accounts, saveAccount, removeAccount, categories, saveExpenseCategory,
  reports, exportCsv, summary, debts, saveDebt, payDebt
};

