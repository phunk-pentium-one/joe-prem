'use strict';
/**
 * Layanan PEMBUKUAN / KEUANGAN UMKM.
 * - Kas masuk & keluar (manual + otomatis dari pesanan)
 * - Jurnal penjualan, HPP, potongan ongkir, refund
 * - Saldo rekening/kas, laba rugi, arus kas, tren bulanan
 * Semua nominal integer rupiah; perubahan saldo selalu lewat satu fungsi.
 */
const { all, get, run, tx, nowIso, setting, scalar } = require('./db');
const {
  badRequest, notFound, money, str, text, isBlank, ymd, monthKey,
  lastMonths, lastDays, formatRupiah, toCsv, paginate
} = require('./utils');

const TX_TYPES = {
  sale: { label: 'Penjualan', direction: 1 },
  expense: { label: 'Pengeluaran', direction: -1 },
  purchase: { label: 'Pembelian Bahan', direction: -1 },
  capital: { label: 'Modal Awal', direction: 1 },
  refund: { label: 'Pengembalian Dana', direction: -1 },
  transfer_in: { label: 'Setoran Kas', direction: 1 },
  transfer_out: { label: 'Penarikan Kas', direction: -1 },
  other_in: { label: 'Pendapatan Lain', direction: 1 },
  cogs: { label: 'HPP / Modal Barang', direction: -1 }
};

/** Nomor referensi transaksi unik: TRX-20261213-0042 */
function nextRef(date = new Date()) {
  const day = ymd(date).replace(/-/g, '');
  const used = scalar('SELECT COUNT(*) FROM transactions WHERE ref LIKE ?', `TRX-${day}-%`);
  return `TRX-${day}-${String(used + 1).padStart(4, '0')}`;
}

function defaultAccount(type = 'cash') {
  const row = get('SELECT * FROM accounts WHERE is_active = 1 AND type = ? ORDER BY sort ASC, id ASC LIMIT 1', type)
    || get('SELECT * FROM accounts WHERE is_active = 1 ORDER BY sort ASC, id ASC LIMIT 1');
  if (!row) throw badRequest('Belum ada rekening/kas. Tambahkan lewat menu Pembukuan > Rekening.');
  return row;
}

/**
 * Inti pencatatan: buat transaksi + update saldo rekening terkait.
 * @param {object} t - { type, date, account_id, category, category_id, description,
 *                       amount, method, source, order_id, user_id, is_cash, note, reference_no }
 * @returns row transaksi
 */
function post(t) {
  const type = str(t.type, 'expense');
  const meta = TX_TYPES[type];
  if (!meta) throw badRequest(`Jenis transaksi tidak dikenal: ${type}`);

  const amount = money(t.amount);
  if (amount <= 0) throw badRequest('Nominal transaksi harus lebih besar dari nol.');

  const date = t.date && !isBlank(t.date) ? ymd(t.date) : ymd();
  const account = t.account_id
    ? get('SELECT * FROM accounts WHERE id = ?', t.account_id)
    : defaultAccount(type === 'sale' || type === 'capital' ? 'cash' : 'cash');
  if (!account) throw badRequest('Rekening/kas tidak ditemukan.');

  const isCash = t.is_cash === false || t.is_cash === 0 ? 0 : 1;
  const now = nowIso();

  let ref = str(t.ref) || nextRef(date);
  if (get('SELECT id FROM transactions WHERE ref = ?', ref)) ref = `${ref}-${String(Date.now()).slice(-4)}`;

  const res = run(
    `INSERT INTO transactions(ref, type, date, account_id, category, category_id, description, amount,
       method, reference_no, source, order_id, user_id, is_cash, note, direction, created_at, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ref, type, date, account.id, text(t.category, 60), t.category_id || null,
    text(t.description, 240, meta.label), amount, text(t.method, 24, 'cash'),
    text(t.reference_no, 60), text(t.source, 20, 'manual'), t.order_id || null, t.user_id || null,
    isCash, text(t.note, 300), meta.direction, now, now
  );

  if (isCash) {
    run('UPDATE accounts SET balance = balance + ? WHERE id = ?', meta.direction * amount, account.id);
  }
  return get('SELECT * FROM transactions WHERE id = ?', res.lastInsertRowid);
}
/* -------------------- Jurnal otomatis dari pesanan -------------------- */

/**
 * Catat pelunasan pesanan: 1 kas masuk (pendapatan) + HPP sebagai beban.
 * Dipanggil dari store.markPaid() di dalam transaksi yang sama.
 */
function recordSale(order, { method = 'transfer', reference = '', actor = 'admin' } = {}) {
  if (!order || !order.id) return [];
  const existing = get("SELECT id FROM transactions WHERE order_id = ? AND source = 'order' AND type = 'sale'", order.id);
  if (existing) return [existing];

  const accountId = defaultAccount('cash').id;
  const created = [];

  created.push(post({
    type: 'sale',
    date: ymd(order.paid_at || order.created_at),
    account_id: accountId,
    category: 'Penjualan',
    description: `Penjualan ${order.invoice_no || order.code} - ${order.receiver_name || 'Pelanggan'}`,
    amount: money(order.total),
    method,
    reference_no: reference,
    source: 'order',
    order_id: order.id,
    user_id: order.user_id,
    note: `${(order.items || []).length} item`
  }));

  const cogs = money(order.cost_total);
  if (cogs > 0) {
    created.push(post({
      type: 'cogs',
      date: ymd(order.paid_at || order.created_at),
      account_id: accountId,
      category: 'HPP',
      description: `HPP pesanan ${order.invoice_no || order.code}`,
      amount: cogs,
      method: 'non-cash',
      source: 'order',
      order_id: order.id,
      user_id: order.user_id,
      is_cash: false,
      note: 'Beban pokok penjualan, tidak menyentuh kas'
    }));
  }
  return created;
}

/** Pembalik untuk pembatalan/refund: kas keluar sebesar total, hapus HPP */
function reverseSale(order, { actor = 'admin', reason = 'Pembatalan' } = {}) {
  const sale = get("SELECT * FROM transactions WHERE order_id = ? AND type = 'sale' AND source = 'order'", order.id);
  if (!sale) return null;

  const refund = post({
    type: 'refund',
    date: ymd(),
    account_id: sale.account_id,
    category: 'Refund',
    description: `${reason} pesanan ${order.invoice_no || order.code}`,
    amount: money(sale.amount),
    method: 'transfer',
    source: 'order',
    order_id: order.id,
    user_id: order.user_id,
    note: `Membalikkan jurnal ${sale.ref}`
  });

  run("DELETE FROM transactions WHERE order_id = ? AND type = 'cogs' AND source = 'order'", order.id);
  run("UPDATE transactions SET note = COALESCE(note,'') || ' | dibalik: ' || ? WHERE id = ?", refund.ref, sale.id);
  return refund;
}

/** Hapus seluruh entri otomatis sebuah pesanan (untuk pesanan belum dibayar) */
function removeOrderEntries(orderId) {
  const rows = all("SELECT * FROM transactions WHERE order_id = ? AND source = 'order'", orderId);
  for (const r of rows) {
    if (r.is_cash) run('UPDATE accounts SET balance = balance - (?) WHERE id = ?', r.direction * money(r.amount), r.account_id);
    run('DELETE FROM transactions WHERE id = ?', r.id);
  }
  return rows.length;
}
/* ------------------------------ Query transaksi ------------------------------ */

const TX_SELECT = `SELECT t.*, a.name AS account_name, a.type AS account_type,
       ec.name AS category_label, ec.icon AS category_icon,
       o.code AS order_code, o.invoice_no, u.name AS user_name
   FROM transactions t
   LEFT JOIN accounts a ON a.id = t.account_id
   LEFT JOIN expense_categories ec ON ec.id = t.category_id
   LEFT JOIN orders o ON o.id = t.order_id
   LEFT JOIN users u ON u.id = t.user_id`;

/** Filter daftar transaksi: tipe, rentang tanggal, rekening, pencarian, kategori */
function filterTx({ type = '', from = '', to = '', accountId = '', search = '', categoryId = '', source = '', limit = 50, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (type === 'in') where.push('t.direction = 1');
  else if (type === 'out') where.push('t.direction = -1');
  else if (type) { where.push('t.type = ?'); params.push(type); }
  if (!isBlank(from)) { where.push('t.date >= ?'); params.push(ymd(from)); }
  if (!isBlank(to)) { where.push('t.date <= ?'); params.push(ymd(to)); }
  if (accountId) { where.push('t.account_id = ?'); params.push(Number(accountId)); }
  if (categoryId) { where.push('t.category_id = ?'); params.push(Number(categoryId)); }
  if (source) { where.push('t.source = ?'); params.push(source); }
  if (!isBlank(search)) {
    where.push('(t.description LIKE ? OR t.ref LIKE ? OR t.note LIKE ? OR t.reference_no LIKE ?)');
    const q = `%${String(search).trim()}%`;
    params.push(q, q, q, q);
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = all(`${TX_SELECT} ${whereSql} ORDER BY t.date DESC, t.id DESC LIMIT ? OFFSET ?`,
    ...params, Math.max(1, Math.min(1000, limit)), Math.max(0, offset));
  const agg = get(`SELECT
      COALESCE(SUM(CASE WHEN t.direction = 1 AND t.is_cash = 1 THEN t.amount ELSE 0 END), 0) AS cash_in,
      COALESCE(SUM(CASE WHEN t.direction = -1 AND t.is_cash = 1 THEN t.amount ELSE 0 END), 0) AS cash_out,
      COUNT(*) AS c FROM transactions t ${whereSql}`, ...params);
  return {
    items: rows.map((r) => ({ ...r, amount: money(r.amount), is_cash: !!r.is_cash, label: TX_TYPES[r.type]?.label || r.type })),
    total: agg ? Number(agg.c) : 0,
    cash_in: agg ? money(agg.cash_in) : 0,
    cash_out: agg ? money(agg.cash_out) : 0
  };
}

function getTransaction(id) {
  const row = get(`${TX_SELECT} WHERE t.id = ?`, id);
  if (!row) throw notFound('Transaksi tidak ditemukan.');
  return { ...row, amount: money(row.amount), label: TX_TYPES[row.type]?.label || row.type };
}
/** Ubah transaksi manual (saldo disesuaikan selisihnya) */
function updateTransaction(id, patch = {}) {
  const old = get('SELECT * FROM transactions WHERE id = ?', id);
  if (!old) throw notFound('Transaksi tidak ditemukan.');
  if (old.source === 'order') throw badRequest('Jurnal otomatis dari pesanan tidak bisa diubah manual. Ubah lewat menu Pesanan.');

  const dir = TX_TYPES[patch.type || old.type]?.direction ?? old.direction;
  const amount = money(patch.amount ?? old.amount);
  if (amount <= 0) throw badRequest('Nominal transaksi harus lebih besar dari nol.');
  const accountId = patch.account_id ? Number(patch.account_id) : old.account_id;
  const isCash = patch.is_cash === undefined ? !!old.is_cash : (patch.is_cash ? 1 : 0);
  const date = !isBlank(patch.date) ? ymd(patch.date) : old.date;

  return tx(() => {
    run(`UPDATE transactions SET type = ?, date = ?, account_id = ?, category = ?, category_id = ?,
          description = ?, amount = ?, method = ?, reference_no = ?, is_cash = ?, note = ?, direction = ?, updated_at = ?
         WHERE id = ?`,
      patch.type || old.type, date, accountId,
      patch.category !== undefined ? text(patch.category, 60) : old.category,
      patch.category_id !== undefined ? (patch.category_id || null) : old.category_id,
      patch.description !== undefined ? text(patch.description, 240) : old.description,
      amount,
      patch.method !== undefined ? text(patch.method, 24) : old.method,
      patch.reference_no !== undefined ? text(patch.reference_no, 60) : old.reference_no,
      isCash,
      patch.note !== undefined ? text(patch.note, 300) : old.note,
      dir, nowIso(), id);

    // Terapkan ulang efek saldo: lepas yang lama, pasang yang baru
    if (old.is_cash) run('UPDATE accounts SET balance = balance - ? WHERE id = ?', old.direction * money(old.amount), old.account_id);
    if (isCash) run('UPDATE accounts SET balance = balance + ? WHERE id = ?', dir * amount, accountId);

    return getTransaction(id);
  });
}

/** Hapus transaksi manual + kembalikan efeknya ke saldo */
function deleteTransaction(id) {
  const row = get('SELECT * FROM transactions WHERE id = ?', id);
  if (!row) throw notFound('Transaksi tidak ditemukan.');
  if (row.source === 'order') throw badRequest('Jurnal otomatis dari pesanan tidak bisa dihapus. Batalkan pesanannya.');
  return tx(() => {
    if (row.is_cash) run('UPDATE accounts SET balance = balance - ? WHERE id = ?', row.direction * money(row.amount), row.account_id);
    run('DELETE FROM transactions WHERE id = ?', id);
    return { deleted: true, ref: row.ref };
  });
}

/* ------------------------------ Rekening / kas ------------------------------ */

/** Daftar rekening. includeInactive = true untuk menampilkan yang nonaktif juga */
function listAccounts({ includeInactive = false } = {}) {
  const rows = all(`SELECT * FROM accounts ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY sort ASC, id ASC`);
  return rows.map((a) => {
    const stat = get(
      'SELECT COALESCE(SUM(CASE WHEN direction = 1 THEN amount ELSE 0 END),0) AS in_, COALESCE(SUM(CASE WHEN direction = -1 THEN amount ELSE 0 END),0) AS out_ FROM transactions WHERE account_id = ? AND is_cash = 1',
      a.id
    );
    return {
      ...a,
      balance: money(a.balance),
      opening: money(a.opening),
      total_in: money(stat?.in_),
      total_out: money(stat?.out_),
      tx_count: scalar('SELECT COUNT(*) FROM transactions WHERE account_id = ?', a.id)
    };
  });
}
/* -------------------------------- Laporan -------------------------------- */

/** Tanggal awal bulan berjalan (default periode laporan) */
function startOfMonth(ref = new Date()) {
  const d = new Date(ref.getFullYear(), ref.getMonth(), 1);
  return ymd(d);
}

/** Laba rugi periode tertentu (berbasis jurnal, bukan hanya pesanan) */
function profitLoss({ from, to } = {}) {
  const f = ymd(from || startOfMonth());
  const t = ymd(to || new Date());
  const row = get(`SELECT
      COALESCE(SUM(CASE WHEN direction = 1 AND type = 'sale' THEN amount END), 0) AS revenue,
      COALESCE(SUM(CASE WHEN direction = 1 AND type = 'other_in' THEN amount END), 0) AS other_revenue,
      COALESCE(SUM(CASE WHEN type = 'cogs' THEN amount END), 0) AS cogs,
      COALESCE(SUM(CASE WHEN direction = -1 AND type IN ('expense','purchase') THEN amount END), 0) AS expenses,
      COALESCE(SUM(CASE WHEN direction = -1 AND type = 'refund' THEN amount END), 0) AS refunds
    FROM transactions WHERE date BETWEEN ? AND ?`, f, t);

  const revenue = money(row?.revenue);
  const other = money(row?.other_revenue);
  const cogs = money(row?.cogs);
  const expenses = money(row?.expenses);
  const refunds = money(row?.refunds);
  const gross = revenue - cogs - refunds;
  const net = gross - expenses;

  return {
    from: f, to: t,
    revenue, other_revenue: other, cogs, expenses, refunds,
    gross_profit: gross,
    net_profit: net,
    total_income: revenue + other,
    margin: revenue > 0 ? Math.round((net / revenue) * 1000) / 10 : 0,
    orders_count: scalar(`SELECT COUNT(*) FROM transactions WHERE date BETWEEN ? AND ? AND type = 'sale'`, f, t),
    by_category: all(`SELECT COALESCE(NULLIF(ec.name,''), NULLIF(t.category,''), 'Lainnya') AS name,
              COALESCE(ec.icon,'📦') AS icon, SUM(t.amount) AS total, COUNT(*) AS count
            FROM transactions t LEFT JOIN expense_categories ec ON ec.id = t.category_id
            WHERE t.direction = -1 AND t.type IN ('expense','purchase') AND t.date BETWEEN ? AND ?
            GROUP BY name ORDER BY total DESC LIMIT 10`, f, t)
  };
}
/** Arus kas: saldo awal, mutasi harian, saldo berjalan */
function cashFlow({ from, to, accountId = null } = {}) {
  const f = ymd(from || startOfMonth());
  const t = ymd(to || new Date());
  const acc = accountId ? Number(accountId) : null;
  const where = acc ? 'AND account_id = ?' : '';
  const params = acc ? [f, t, acc] : [f, t];

  const prior = money(get(`SELECT COALESCE(SUM(direction * amount),0) AS s FROM transactions
      WHERE is_cash = 1 AND date < ? ${acc ? 'AND account_id = ?' : ''}`, acc ? [f, acc] : [f])?.s);
  const openingBalance = money(get(`SELECT COALESCE(SUM(opening),0) AS o FROM accounts WHERE is_active = 1${acc ? ' AND id = ?' : ''}`,
    acc ? [acc] : [])?.o) + prior;

  const days = all(`SELECT date,
        COALESCE(SUM(CASE WHEN direction = 1 AND type NOT IN ('transfer_in','transfer_out') THEN amount ELSE 0 END),0) AS masuk,
        COALESCE(SUM(CASE WHEN direction = -1 AND type NOT IN ('transfer_in','transfer_out') THEN amount ELSE 0 END),0) AS keluar,
        COALESCE(SUM(direction * amount),0) AS net, COUNT(*) AS count
      FROM transactions WHERE is_cash = 1 AND date BETWEEN ? AND ? ${where}
      GROUP BY date ORDER BY date ASC`, ...params);

  let running = openingBalance;
  const series = days.map((d) => {
    running += money(d.net);
    return { date: d.date, masuk: money(d.masuk), keluar: money(d.keluar), net: money(d.net), balance: running };
  });

  const totals = all(`SELECT COALESCE(SUM(CASE WHEN direction = 1 AND type NOT IN ('transfer_in','transfer_out') THEN amount ELSE 0 END),0) AS masuk,
        COALESCE(SUM(CASE WHEN direction = -1 AND type NOT IN ('transfer_in','transfer_out') THEN amount ELSE 0 END),0) AS keluar FROM transactions
      WHERE is_cash = 1 AND date BETWEEN ? AND ? ${where}`, ...params)[0] || {};

  return {
    from: f, to: t,
    opening_balance: openingBalance,
    total_in: money(totals.masuk),
    total_out: money(totals.keluar),
    net: money(totals.masuk) - money(totals.keluar),
    closing_balance: money(cashTotal(acc)),
    series
  };
}

/** Saldo awal seluruh rekening aktif */
function totalOpening() {
  return money(scalar('SELECT COALESCE(SUM(opening),0) FROM accounts WHERE is_active = 1'));
}

/** Total kas nyata saat ini */
function cashTotal(accountId = null) {
  if (accountId) return money(scalar('SELECT COALESCE(SUM(balance),0) FROM accounts WHERE id = ?', accountId));
  return money(scalar('SELECT COALESCE(SUM(balance),0) FROM accounts WHERE is_active = 1'));
}
/** Tren omzet vs laba per bulan (untuk grafik dashboard) */
function monthlyTrend(months = 6) {
  const keys = lastMonths(months);
  const rows = all(`SELECT substr(date,1,7) AS m,
        COALESCE(SUM(CASE WHEN direction = 1 AND type IN ('sale','other_in') THEN amount END),0) AS income,
        COALESCE(SUM(CASE WHEN type = 'cogs' THEN amount END),0) AS cogs,
        COALESCE(SUM(CASE WHEN direction = -1 AND type IN ('expense','purchase','refund') THEN amount END),0) AS cost,
        COALESCE(SUM(CASE WHEN type = 'sale' THEN 1 END),0) AS orders
      FROM transactions
      WHERE substr(date,1,7) >= ?
      GROUP BY m`, keys[0]);
  const map = new Map(rows.map((r) => [r.m, r]));
  return keys.map((k) => {
    const r = map.get(k) || {};
    const income = money(r.income);
    const cost = money(r.cogs) + money(r.cost);
    return {
      key: k,
      income,
      cogs: money(r.cogs),
      cost,
      profit: income - cost,
      orders: money(r.orders),
      margin: income > 0 ? Math.round(((income - cost) / income) * 1000) / 10 : 0
    };
  });
}

/** Angka-angka ringkas untuk kartu dashboard keuangan */
function financeSummary() {
  const today = ymd();
  const month = monthKey();
  const sum = (cond, params) => get(`SELECT COALESCE(SUM(amount),0) AS s FROM transactions WHERE type NOT IN ('transfer_in','transfer_out') AND ${cond}`, ...params)?.s;

  const cash = cashTotal();
  const receivable = money(scalar("SELECT COALESCE(SUM(total),0) FROM orders WHERE payment_status = 'unpaid' AND status NOT IN ('cancelled','refunded')"));
  const payable = money(scalar("SELECT COALESCE(SUM(amount - paid),0) FROM customer_debts WHERE status = 'open'"));

  return {
    cash,
    receivable,
    payable,
    net_worth: cash + receivable - payable,
    today_in: money(sum('is_cash = 1 AND direction = 1 AND date = ?', [today])),
    today_out: money(sum('is_cash = 1 AND direction = -1 AND date = ?', [today])),
    month_in: money(sum('is_cash = 1 AND direction = 1 AND substr(date,1,7) = ?', [month])),
    month_out: money(sum('is_cash = 1 AND direction = -1 AND substr(date,1,7) = ?', [month])),
    month_revenue: money(sum("type = 'sale' AND substr(date,1,7) = ?", [month])),
    month_profit: profitLoss({ from: `${month}-01`, to: today }).net_profit,
    tx_count: scalar('SELECT COUNT(*) FROM transactions'),
    accounts: listAccounts().length
  };
}

/** Piutang / utang pelanggan */
function listDebts({ status = '' } = {}) {
  const where = status ? 'WHERE d.status = ?' : '';
  const params = status ? [status] : [];
  return all(`SELECT d.*, o.code AS order_code, u.name AS member_name
      FROM customer_debts d
      LEFT JOIN orders o ON o.id = d.order_id
      LEFT JOIN users u ON u.id = d.user_id
      ${where} ORDER BY CASE d.status WHEN 'open' THEN 0 ELSE 1 END, d.due_date IS NULL, d.due_date ASC, d.id DESC`, ...params)
    .map((d) => ({ ...d, amount: money(d.amount), paid: money(d.paid), remaining: money(d.amount - d.paid) }));
}
/* --------------------------- Rekening & kategori --------------------------- */

function createAccount({ name, type = 'cash', opening = 0, sort = 0 }) {
  if (isBlank(name)) throw badRequest('Nama rekening wajib diisi.');
  const now = nowIso();
  const res = run(
    'INSERT INTO accounts(name, type, balance, opening, is_active, sort, created_at) VALUES(?,?,?,?,1,?,?)',
    text(name, 80), text(type, 20, 'cash'), money(opening), money(opening), money(sort), now
  );
  return get('SELECT * FROM accounts WHERE id = ?', res.lastInsertRowid);
}

function updateAccount(id, patch = {}) {
  const acc = get('SELECT * FROM accounts WHERE id = ?', id);
  if (!acc) throw notFound('Rekening tidak ditemukan.');
  const name = patch.name !== undefined ? text(patch.name, 80) : acc.name;
  if (isBlank(name)) throw badRequest('Nama rekening wajib diisi.');
  // Saldo = saldo tersimpan + penyesuaian manual terhadap saldo awal
  const newOpening = money(patch.opening !== undefined ? patch.opening : acc.opening);
  const delta = newOpening - money(acc.opening);
  run('UPDATE accounts SET name = ?, type = ?, opening = ?, balance = balance + ?, is_active = ?, sort = ? WHERE id = ?',
    name, patch.type !== undefined ? text(patch.type, 20) : acc.type, newOpening, delta,
    patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : acc.is_active,
    patch.sort !== undefined ? money(patch.sort) : acc.sort, id);
  return get('SELECT * FROM accounts WHERE id = ?', id);
}

function deleteAccount(id) {
  const used = scalar('SELECT COUNT(*) FROM transactions WHERE account_id = ?', id);
  if (used > 0) throw badRequest(`Rekening ini dipakai ${used} transaksi. Nonaktifkan saja, jangan hapus.`);
  const r = run('DELETE FROM accounts WHERE id = ?', id);
  if (!r.changes) throw notFound('Rekening tidak ditemukan.');
  return { deleted: true };
}

/** Daftar kategori pengeluaran. includeInactive = true menampilkan yang nonaktif */
function listExpenseCategories({ includeInactive = false } = {}) {
  return all(`SELECT ec.*, (SELECT COUNT(*) FROM transactions t WHERE t.category_id = ec.id) AS usage_count,
                     COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.category_id = ec.id),0) AS total
              FROM expense_categories ec ${includeInactive ? '' : 'WHERE ec.is_active = 1'} ORDER BY ec.name ASC`)
    .map((c) => ({ ...c, total: money(c.total) }));
}

function createExpenseCategory({ name, icon = '📦' }) {
  if (isBlank(name)) throw badRequest('Nama kategori wajib diisi.');
  const res = run('INSERT INTO expense_categories(name, icon, is_active, created_at) VALUES(?,?,1,?)',
    text(name, 60), text(icon, 8, '📦'), nowIso());
  return get('SELECT * FROM expense_categories WHERE id = ?', res.lastInsertRowid);
}
/** Kemudahan: catat pengeluaran cepat */
function addExpense(payload) {
  return post({
    type: 'expense',
    date: payload.date,
    account_id: payload.account_id,
    category_id: payload.category_id,
    category: payload.category,
    description: payload.description,
    amount: payload.amount,
    method: payload.method,
    reference_no: payload.reference_no,
    note: payload.note,
    source: 'manual'
  });
}

/** Kemudahan: catat pendapatan lain-lain */
function addIncome(payload) {
  return post({
    type: payload.type || 'other_in',
    date: payload.date,
    account_id: payload.account_id,
    category: payload.category || 'Pendapatan Lain',
    description: payload.description,
    amount: payload.amount,
    method: payload.method,
    reference_no: payload.reference_no,
    note: payload.note,
    source: 'manual'
  });
}

/* -------------------------------- Ekspor CSV -------------------------------- */

const TX_CSV_COLS = ['ref', 'tanggal', 'jenis', 'keterangan', 'kategori', 'masuk', 'keluar', 'rekening', 'sumber', 'nomor_ref', 'catatan'];

/** Transforms the filtered rows to CSV-ready rows */
function txRowsForCsv(filters) {
  const res = filterTx({ ...filters, limit: 1000, offset: 0 });
  return res.items.map((t) => ({
    ref: t.ref,
    tanggal: t.date,
    jenis: t.label,
    keterangan: t.description,
    kategori: t.category_label || t.category || '',
    masuk: t.direction === 1 ? t.amount : '',
    keluar: t.direction === -1 ? t.amount : '',
    rekening: t.account_name || '',
    sumber: t.source === 'order' ? `Pesanan ${t.order_code || ''}` : 'Manual',
    nomor_ref: t.reference_no || '',
    catatan: t.note || ''
  }));
}

function exportTransactionsCsv(filters) {
  return toCsv(txRowsForCsv(filters), TX_CSV_COLS);
}

/** Buku besar laba rugi siap cetak/ekspor */
function exportProfitLossCsv({ from, to } = {}) {
  const p = profitLoss({ from, to });
  const rows = [
    { keterangan: 'Periode', masuk: `${p.from} s/d ${p.to}`, keluar: '' },
    { keterangan: 'Pendapatan Penjualan', masuk: p.revenue, keluar: '' },
    { keterangan: 'Pendapatan Lain-lain', masuk: p.other_revenue, keluar: '' },
    { keterangan: 'Retur / Refund', masuk: '', keluar: p.refunds },
    { keterangan: 'HPP (Modal Barang)', masuk: '', keluar: p.cogs },
    { keterangan: 'Laba Kotor', masuk: p.gross_profit, keluar: '' },
    ...p.by_category.map((c) => ({ keterangan: `Beban: ${c.name}`, masuk: '', keluar: money(c.total) })),
    { keterangan: 'Total Beban Operasional', masuk: '', keluar: p.expenses },
    { keterangan: 'LABA BERSIH', masuk: p.net_profit > 0 ? p.net_profit : '', keluar: p.net_profit < 0 ? -p.net_profit : '' }
  ];
  return toCsv(rows, ['keterangan', 'masuk', 'keluar']);
}

module.exports = {
  TX_TYPES,
  nextRef, defaultAccount, post,
  recordSale, reverseSale, removeOrderEntries,
  filterTx, getTransaction, updateTransaction, deleteTransaction,
  listAccounts, createAccount, updateAccount, deleteAccount,
  listExpenseCategories, createExpenseCategory,
  addExpense, addIncome, listDebts,
  profitLoss, cashFlow, monthlyTrend, financeSummary,
  cashTotal, totalOpening, startOfMonth,
  txRowsForCsv, exportTransactionsCsv, exportProfitLossCsv
};

