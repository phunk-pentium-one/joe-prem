// Uji fungsional modul pembukuan: node tools/test-finance.js
process.chdir(require('path').join(__dirname, '..'));
require('../server/schema').migrate();
const f = require('../server/lib/finance');
const { all, get, run } = require('../server/lib/db');

// Bersihkan data uji lama
run("DELETE FROM transactions WHERE ref LIKE 'TRX-TEST%'");
run("DELETE FROM accounts WHERE name LIKE 'ZZ Test%'");

const acc = f.createAccount({ name: 'ZZ Test Kas', type: 'cash', opening: 500000 });
console.log('akun:', acc.name, 'saldo:', acc.balance);

f.addIncome({ type: 'sale', account_id: acc.id, description: 'Penjualan uji', amount: 250000, date: '2026-12-01' });
f.addExpense({ account_id: acc.id, description: 'Beli tinta', amount: 75000, date: '2026-12-02' });

const after = get('SELECT balance FROM accounts WHERE id = ?', acc.id).balance;
console.log('saldo setelah (harus 675000):', after, after === 675000 ? 'OK' : 'FAIL');

const pl = f.profitLoss({ from: '2026-12-01', to: '2026-12-31' });
console.log('laba rugi:', { revenue: pl.revenue, expenses: pl.expenses, net: pl.net_profit });

const cf = f.cashFlow({ from: '2026-12-01', to: '2026-12-31', accountId: acc.id });
console.log('cash flow:', { opening: cf.opening_balance, in: cf.total_in, out: cf.total_out, closing: cf.closing_balance });

const upd = f.updateTransaction(f.filterTx({ search: 'tinta', limit: 1 }).items[0].id, { amount: 100000 });
const bal2 = get('SELECT balance FROM accounts WHERE id = ?', acc.id).balance;
console.log('saldo setelah edit (harus 650000):', bal2, bal2 === 650000 ? 'OK' : 'FAIL');

f.deleteTransaction(upd.id);
const bal3 = get('SELECT balance FROM accounts WHERE id = ?', acc.id).balance;
console.log('saldo setelah hapus (harus 750000):', bal3, bal3 === 750000 ? 'OK' : 'FAIL');

console.log('csv:\n' + f.exportTransactionsCsv({ from: '2026-12-01', to: '2026-12-31' }).split('\n').slice(0, 3).join('\n'));

// cleanup
run('DELETE FROM transactions WHERE account_id = ?', acc.id);
run('DELETE FROM accounts WHERE id = ?', acc.id);
console.log('FINANCE TEST SELESAI');
