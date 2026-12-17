'use strict';
// Admin Dashboard - PHUNK INK

// Initialize admin after state is loaded
document.addEventListener('DOMContentLoaded', async () => {
  try {
    await State.refresh();
    
    if (!State.user) {
      // Not logged in
      window.location.href = '/?redirect=/admin';
      return;
    }
    
    if (State.user.role !== 'admin') {
      // Not admin
      alert('Anda tidak memiliki akses ke dashboard admin.');
      window.location.href = '/';
      return;
    }
    
    // User is admin, render the page
    render();
  } catch (err) {
    console.error('Admin init error:', err);
    window.location.href = '/?redirect=/admin';
  }
});

function adminLayout(content, activeMenu = '') {
  return `<div class="admin-layout">
    <aside class="admin-sidebar">
      <div class="admin-logo"><h2>🖨️ PHUNK INK</h2><p>Admin Panel</p></div>
      <nav class="admin-nav">
        <a href="/admin" class="admin-nav-item ${activeMenu === 'dashboard' ? 'active' : ''}" data-link>📊 Dashboard</a>
        <a href="/admin/products" class="admin-nav-item ${activeMenu === 'products' ? 'active' : ''}" data-link>📦 Produk</a>
        <a href="/admin/orders" class="admin-nav-item ${activeMenu === 'orders' ? 'active' : ''}" data-link>🛒 Pesanan</a>
        <a href="/admin/users" class="admin-nav-item ${activeMenu === 'users' ? 'active' : ''}" data-link>👥 Pengguna</a>
        <a href="/admin/finance" class="admin-nav-item ${activeMenu === 'finance' ? 'active' : ''}" data-link>💰 Keuangan</a>
        <a href="/admin/settings" class="admin-nav-item ${activeMenu === 'settings' ? 'active' : ''}" data-link>⚙️ Pengaturan</a>
        <a href="/" class="admin-nav-item" data-link>🏠 Kembali ke Toko</a>
      </nav>
    </aside>
    <main class="admin-main">
      <header class="admin-header">
        <h1 id="admin-title">Dashboard</h1>
        <div class="admin-user">
          <span>${esc(State.user.name)}</span>
          <button class="btn btn-sm" onclick="doLogout()">Keluar</button>
        </div>
      </header>
      <div class="admin-content">${content}</div>
    </main>
  </div>`;
}

async function pageAdminDashboard() {
  $('#admin-root').innerHTML = adminLayout('<div class="loading">Memuat...</div>', 'dashboard');
  try {
    console.log('Fetching dashboard data...');
    console.log('Current user:', State.user);
    console.log('Current role:', State.role);
    
    const data = await API.get('/api/admin/dashboard');
    console.log('Dashboard data received:', data);
    
    if (!data.ok) {
      throw new Error(data.error || 'Gagal memuat dashboard');
    }
    
    const kpi = data.kpi;
    $('#admin-title').textContent = 'Dashboard';
    $('.admin-content').innerHTML = `<div class="stats-grid">
      <div class="stat-card"><div class="stat-icon">💰</div><div class="stat-info"><h3>${Fmt.rp(kpi.revenue_month)}</h3><p>Pendapatan Bulan Ini</p></div></div>
      <div class="stat-card"><div class="stat-icon">📦</div><div class="stat-info"><h3>${kpi.orders_today}</h3><p>Pesanan Hari Ini</p></div></div>
      <div class="stat-card"><div class="stat-icon">👥</div><div class="stat-info"><h3>${kpi.members}</h3><p>Total Member</p></div></div>
      <div class="stat-card"><div class="stat-icon">🛍️</div><div class="stat-info"><h3>${kpi.products}</h3><p>Total Produk</p></div></div>
    </div>
    <div class="card card-pad"><h3>Selamat datang di Dashboard Admin!</h3><p>Gunakan menu di samping untuk mengelola toko Anda.</p></div>`;
    bindInternalLinks();
  } catch (err) {
    console.error('Dashboard error:', err);
    console.error('Error details:', {
      message: err.message,
      status: err.status,
      stack: err.stack
    });
    
    const errorMsg = err.message || 'Gagal memuat dashboard';
    const errorDetails = err.status ? ` (Status: ${err.status})` : '';
    
    $('.admin-content').innerHTML = `
      <div class="alert alert-err">
        <h3>⚠️ Error</h3>
        <p>${esc(errorMsg)}${esc(errorDetails)}</p>
        <p style="margin-top: 0.5rem; font-size: 0.9rem; color: var(--ink-2);">
          Silakan coba refresh halaman atau login ulang.
        </p>
        <p style="margin-top: 1rem;">
          <button onclick="location.reload()" class="btn btn-ghost" style="margin-right: 0.5rem;">Refresh</button>
          <a href="/?redirect=/admin" class="btn btn-primary">Login Ulang</a>
        </p>
      </div>
    `;
  }
}

async function pageAdminProducts() {
  $('#admin-root').innerHTML = adminLayout('<div class="loading">Memuat...</div>', 'products');
  try {
    const data = await API.get('/api/admin/products');
    $('#admin-title').textContent = 'Manajemen Produk';
    $('.admin-content').innerHTML = `<div class="card card-pad"><h3>Daftar Produk (${data.total})</h3>
      <div class="table-responsive"><table class="table"><thead><tr><th>Gambar</th><th>Nama</th><th>Kategori</th><th>Harga</th><th>Stok</th><th>Status</th></tr></thead><tbody>
      ${data.items.map(p => `<tr><td><img src="/${esc(p.images[0] || 'img/placeholder.svg')}" class="product-thumb"></td><td><b>${esc(p.name)}</b></td><td>${esc(p.category_name || '-')}</td><td class="mono">${Fmt.rp(p.effective_price)}</td><td class="mono">${p.stock}</td><td><span class="badge badge-${p.is_active ? 'ok' : 'inactive'}">${p.is_active ? 'Aktif' : 'Nonaktif'}</span></td></tr>`).join('')}
      </tbody></table></div></div>`;
    bindInternalLinks();
  } catch (err) { $('.admin-content').innerHTML = `<div class="alert alert-err">⚠️ ${esc(err.message)}</div>`; }
}

async function pageAdminOrders() {
  $('#admin-root').innerHTML = adminLayout('<div class="loading">Memuat...</div>', 'orders');
  try {
    const data = await API.get('/api/admin/orders');
    $('#admin-title').textContent = 'Manajemen Pesanan';
    $('.admin-content').innerHTML = `<div class="card card-pad"><h3>Daftar Pesanan (${data.total})</h3>
      <div class="table-responsive"><table class="table"><thead><tr><th>Kode</th><th>Pelanggan</th><th>Tanggal</th><th>Total</th><th>Status</th><th>Pembayaran</th></tr></thead><tbody>
      ${data.items.map(o => `<tr><td><a href="/pesanan/${o.id}" data-link class="mono">${esc(o.code)}</a></td><td>${esc(o.receiver_name)}</td><td class="tiny">${Fmt.date(o.created_at)}</td><td class="mono">${Fmt.rp(o.total)}</td><td><span class="badge badge-${o.status}">${esc(o.status_label)}</span></td><td><span class="badge badge-${o.payment_status === 'paid' ? 'ok' : 'warn'}">${esc(o.payment_status)}</span></td></tr>`).join('')}
      </tbody></table></div></div>`;
    bindInternalLinks();
  } catch (err) { $('.admin-content').innerHTML = `<div class="alert alert-err">⚠️ ${esc(err.message)}</div>`; }
}

async function pageAdminUsers() {
  $('#admin-root').innerHTML = adminLayout('<div class="loading">Memuat...</div>', 'users');
  try {
    const data = await API.get('/api/admin/users');
    $('#admin-title').textContent = 'Manajemen Pengguna';
    $('.admin-content').innerHTML = `<div class="card card-pad"><h3>Daftar Pengguna (${data.total})</h3>
      <div class="table-responsive"><table class="table"><thead><tr><th>Nama</th><th>Email</th><th>Role</th><th>Status</th><th>Poin</th></tr></thead><tbody>
      ${data.items.map(u => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.email)}</td><td><span class="badge badge-${u.role}">${esc(u.role)}</span></td><td><span class="badge badge-${u.status === 'active' ? 'ok' : 'bad'}">${esc(u.status)}</span></td><td class="mono">${u.points}</td></tr>`).join('')}
      </tbody></table></div></div>`;
    bindInternalLinks();
  } catch (err) { $('.admin-content').innerHTML = `<div class="alert alert-err">⚠️ ${esc(err.message)}</div>`; }
}

async function pageAdminFinance() {
  $('#admin-root').innerHTML = adminLayout('<div class="loading">Memuat...</div>', 'finance');
  try {
    const data = await API.get('/api/admin/finance/summary');
    $('#admin-title').textContent = 'Laporan Keuangan';
    $('.admin-content').innerHTML = `<div class="stats-grid">
      <div class="stat-card"><div class="stat-icon">💰</div><div class="stat-info"><h3>${Fmt.rp(data.cash)}</h3><p>Saldo Kas</p></div></div>
      <div class="stat-card"><div class="stat-icon">📈</div><div class="stat-info"><h3>${Fmt.rp(data.month_revenue)}</h3><p>Pendapatan Bulan Ini</p></div></div>
      <div class="stat-card"><div class="stat-icon">💵</div><div class="stat-info"><h3>${Fmt.rp(data.month_profit)}</h3><p>Laba Bersih Bulan Ini</p></div></div>
    </div>
    <div class="card card-pad"><h3>Ringkasan Keuangan</h3>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:20px">
        <div><h4>Total Pendapatan</h4><p class="mono" style="font-size:1.5rem;color:var(--ok)">${Fmt.rp(data.total_income)}</p></div>
        <div><h4>Total Pengeluaran</h4><p class="mono" style="font-size:1.5rem;color:var(--bad)">${Fmt.rp(data.total_expense)}</p></div>
      </div></div>`;
    bindInternalLinks();
  } catch (err) { $('.admin-content').innerHTML = `<div class="alert alert-err">⚠️ ${esc(err.message)}</div>`; }
}

async function pageAdminSettings() {
  $('#admin-root').innerHTML = adminLayout('<div class="loading">Memuat...</div>', 'settings');
  try {
    const data = await API.get('/api/admin/settings');
    const s = data.settings;
    $('#admin-title').textContent = 'Pengaturan';
    $('.admin-content').innerHTML = `<div class="card card-pad"><h3>Pengaturan Toko</h3>
      <form id="settings-form" class="form">
        <div class="form-group"><label>Nama Toko</label><input type="text" name="NAMA_TOKO" value="${esc(s.NAMA_TOKO || '')}" class="form-control" required></div>
        <div class="form-group"><label>Tagline</label><input type="text" name="TAGLINE" value="${esc(s.TAGLINE || '')}" class="form-control"></div>
        <div class="form-group"><label>Alamat</label><textarea name="ALAMAT" class="form-control" rows="3">${esc(s.ALAMAT || '')}</textarea></div>
        <div class="grid-2">
          <div class="form-group"><label>Telepon</label><input type="text" name="TELEPON" value="${esc(s.TELEPON || '')}" class="form-control"></div>
          <div class="form-group"><label>WhatsApp</label><input type="text" name="WHATSAPP" value="${esc(s.WHATSAPP || '')}" class="form-control"></div>
        </div>
        <div class="form-group"><label>Email</label><input type="email" name="EMAIL" value="${esc(s.EMAIL || '')}" class="form-control"></div>
        <button type="submit" class="btn btn-primary">Simpan Pengaturan</button>
      </form></div>`;
    $('#settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const formData = Object.fromEntries(new FormData(e.target));
      try { await API.put('/api/admin/settings', formData); toast('Pengaturan disimpan ✓', 'ok'); }
      catch (err) { toast('Gagal menyimpan: ' + err.message, 'err'); }
    });
    bindInternalLinks();
  } catch (err) { $('.admin-content').innerHTML = `<div class="alert alert-err">⚠️ ${esc(err.message)}</div>`; }
}

const routes = [
  { path: '/admin', handler: pageAdminDashboard },
  { path: '/admin/products', handler: pageAdminProducts },
  { path: '/admin/orders', handler: pageAdminOrders },
  { path: '/admin/users', handler: pageAdminUsers },
  { path: '/admin/finance', handler: pageAdminFinance },
  { path: '/admin/settings', handler: pageAdminSettings }
];

function render() {
  const route = routes.find(r => r.path === location.pathname) || routes[0];
  route.handler();
}

window.addEventListener('popstate', render);

