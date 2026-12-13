'use strict';
/* =========================================================================
 *  core.js — fondasi frontend: API client, state, format, DOM helper,
 *  toast, modal, dan utilitas bersama untuk toko & akun member.
 * ========================================================================= */

const API = {
  csrf: null,
  async get(path) { return this.send('GET', path); },
  async post(path, body) { return this.send('POST', path, body); },
  async put(path, body) { return this.send('PUT', path, body); },
  async patch(path, body) { return this.send('PATCH', path, body); },
  async del(path, body) { return this.send('DELETE', path, body); },

  async send(method, path, body) {
    const opt = { method, headers: {}, credentials: 'same-origin' };
    if (body instanceof FormData) {
      if (API.csrf && body.get('csrf') === null) body.append('csrf', API.csrf);
      opt.body = body;
    } else if (body !== undefined && body !== null) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    if (method !== 'GET' && API.csrf) opt.headers['X-CSRF-Token'] = API.csrf;

    let res;
    try { res = await fetch(path, opt); }
    catch (e) { throw new ApiError('Tidak dapat terhubung ke server. Periksa koneksi Anda.', 0); }

    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      if (!res.ok) throw new ApiError('Terjadi kesalahan pada server.', res.status);
      return { ok: true, raw: await res.text() };
    }
    const data = await res.json();
    if (data.csrf) API.csrf = data.csrf;
    if (!res.ok || data.ok === false) {
      throw new ApiError(data.error || 'Permintaan gagal.', res.status, data.details);
    }
    return data;
  }
};

class ApiError extends Error {
  constructor(message, status, details) { super(message); this.status = status; this.details = details; }
}

/* ------------------------------- State app ------------------------------- */

const State = {
  user: null,
  role: 'guest',
  settings: {},
  cart: { items: [], subtotal: 0, qty: 0, weight: 0, valid: false },
  set(user) {
    this.user = user;
    this.role = user ? user.role : 'guest';
    try { sessionStorage.setItem('sablon_user', JSON.stringify(user || null)); } catch (e) { /* penuh */ }
  },
  async refresh() {
    const d = await API.get('/api/auth/me');
    API.csrf = d.csrf || API.csrf;
    this.user = d.user;
    this.role = d.role;
    this.settings = d.settings || {};
    if (d.cart_count !== undefined) this.cart.qty = d.cart_count;
    return d;
  }
};

/* ------------------------------- Formatting ------------------------------ */

const Fmt = {
  rp(n) {
    const v = Math.round(Number(n) || 0);
    return (v < 0 ? '-' : '') + 'Rp' + Math.abs(v).toLocaleString('id-ID');
  },
  rpShort(n) {
    const v = Number(n) || 0, a = Math.abs(v), s = v < 0 ? '-' : '';
    if (a >= 1e9) return s + (Math.round(a / 1e8) / 10) + ' M';
    if (a >= 1e6) return s + (Math.round(a / 1e5) / 10) + ' jt';
    if (a >= 1e3) return s + Math.round(a / 1e3) + ' rb';
    return s + Math.round(a);
  },
  num(n, d = 0) { return (Number(n) || 0).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d }); },
  pct(n) { return (Number(n) || 0).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%'; },
  date(v, style = 'short') {
    const d = D(v);
    if (!d) return '-';
    const bln = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    if (style === 'full') return d.getDate() + ' ' + ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'][d.getMonth()] + ' ' + d.getFullYear();
    if (style === 'slash') return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    return d.getDate() + ' ' + bln[d.getMonth()] + ' ' + d.getFullYear();
  },
  dt(v) {
    const d = D(v);
    if (!d) return '-';
    return Fmt.date(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  },
  ago(v) {
    const d = D(v);
    if (!d) return '-';
    const s = Math.floor((Date.now() - d.getTime()) / 1000);
    if (s < 60) return 'baru saja';
    if (s < 3600) return Math.floor(s / 60) + ' menit lalu';
    if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
    if (s < 2592000) return Math.floor(s / 86400) + ' hari lalu';
    return Fmt.date(d);
  },
  /** Rupiah tanpa pemisah, untuk value input number */
  raw(n) { return String(Math.round(Number(n) || 0)); }
};

function D(value) {
  if (value instanceof Date) return isNaN(value) ? null : value;
  if (typeof value === 'number') return new Date(value);
  const s = String(value || '').trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  const d = new Date(s);
  return isNaN(d) ? null : d;
}

/* --------------------------------- DOM ---------------------------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function el(tag, attrs = {}, html = '') {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else n.setAttribute(k, v);
  }
  if (html !== '') n.innerHTML = html;
  return n;
}

function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function stars(rating) {
  const r = Math.round(Number(rating) || 0);
  return '★'.repeat(r) + '☆'.repeat(Math.max(0, 5 - r));
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p.charAt(0).toUpperCase()).join('') || '?';
}

function colorFor(str) {
  const pal = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#8b5cf6', '#ef4444', '#3b82f6', '#14b8a6'];
  let h = 0;
  for (const ch of String(str || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return pal[h % pal.length];
}

function avatarHtml(user, cls = '') {
  if (!user) return '';
  if (user.avatar) return `<img class="avatar ${cls}" src="/${esc(user.avatar)}" alt="">`;
  return `<span class="avatar ${cls}" style="background:${colorFor(user.email || user.name)}">${esc(initials(user.name))}</span>`;
}

function moneyInput(input) {
  input.addEventListener('input', () => {
    let v = input.value.replace(/[^\d]/g, '');
    if (v.length > 13) v = v.slice(0, 13);
    input.value = v ? Number(v).toLocaleString('id-ID') : '';
  });
  input.addEventListener('blur', () => { if (!input.value) input.dataset.raw = '0'; });
}
const moneyVal = (input) => Number(String(input.value).replace(/[^\d]/g, '') || 0);

/* -------------------------------- Toast --------------------------------- */

function toast(message, type = 'info', ms = 3400) {
  let host = $('#toasts');
  if (!host) { host = el('div', { id: 'toasts' }); document.body.appendChild(host); }
  const icon = type === 'ok' ? '✓' : type === 'err' ? '✕' : 'ℹ';
  const t = el('div', { class: 'toast ' + type }, `<span>${icon}</span><span>${esc(message)}</span>`);
  host.appendChild(t);
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 240);
  }, ms);
  return t;
}

/* -------------------------------- Modal --------------------------------- */

function openModal({ title, body, footer, size = '', onMount, onClose }) {
  closeModal();
  const overlay = el('div', { class: 'overlay', id: 'modal-overlay' });
  const modal = el('div', { class: 'modal' + (size ? ' ' + size : '') });
  modal.innerHTML = `
    <div class="modal-head">
      <h3>${esc(title || '')}</h3>
      <button class="x-btn" data-close aria-label="Tutup">×</button>
    </div>
    <div class="modal-body">${body || ''}</div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ''}`;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => overlay.classList.add('show'));
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('[data-close]')) closeModal();
  });
  document.addEventListener('keydown', modalEsc);
  modal.__onClose = onClose;
  if (typeof onMount === 'function') onMount(modal);
  return modal;
}

function modalEsc(e) { if (e.key === 'Escape') closeModal(); }

function closeModal() {
  const o = $('#modal-overlay');
  if (!o) return;
  if (o.firstElementChild && o.firstElementChild.__onClose) {
    try { o.firstElementChild.__onClose(); } catch (err) { /* abaikan */ }
  }
  o.classList.remove('show');
  document.removeEventListener('keydown', modalEsc);
  document.body.style.overflow = '';
  setTimeout(() => o.remove(), 180);
}

/** Konfirmasi sederhana berbasis modal */
function confirmModal(title, message, okLabel = 'Ya, lanjutkan') {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      body: `<p style="margin:0;color:var(--ink-2)">${esc(message)}</p>`,
      footer: `<button class="btn btn-ghost" data-no>Batal</button>
               <button class="btn btn-primary" data-yes>${esc(okLabel)}</button>`,
      onClose: () => resolve(false)
    });
    $('[data-yes]', m).addEventListener('click', () => { resolve(true); closeModal(); });
    $('[data-no]', m).addEventListener('click', () => { resolve(false); });
  });
}

/* -------------------------------- Router -------------------------------- */

const Router = {
  routes: [],
  fallback: null,
  add(pattern, handler) {
    const keys = [];
    const re = new RegExp('^' + pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    this.routes.push({ re, keys, handler });
    return this;
  },
  notFound(h) { this.fallback = h; return this; },
  resolve(pathname) {
    const clean = pathname.replace(/\/{2,}/g, '/');
    for (const r of this.routes) {
      const m = r.re.exec(clean);
      if (m) {
        const params = {};
        r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        return { handler: r.handler, params };
      }
    }
    return null;
  },
  go(path, replace = false) {
    if (replace) history.replaceState({}, '', path);
    else history.pushState({}, '', path);
    this.render();
    window.scrollTo({ top: 0, behavior: 'instant' in document.documentElement.style ? 'instant' : 'auto' });
  },
  async render() {
    const match = this.resolve(location.pathname) || (this.fallback && { handler: this.fallback, params: {} });
    if (!match) return;
    document.body.dataset.route = location.pathname;
    try { await match.handler(match.params); }
    catch (err) { console.error('[route error]', err); renderError(err); }
    syncNav();
  }
};

function syncNav() {
  $$('.nav-link').forEach((a) => {
    const href = a.getAttribute('href') || '';
    const on = href === location.pathname || (href !== '/' && location.pathname.startsWith(href));
    a.classList.toggle('is-active', !!on);
  });
}

function renderError(err) {
  const main = $('#view');
  if (!main) return;
  main.innerHTML = `<div class="section"><div class="wrap"><div class="card card-pad empty">
    <div class="big">⚠️</div><h2>Terjadi kesalahan</h2>
    <p class="muted">${esc(err && err.message ? err.message : 'Tidak dapat memuat halaman ini.')}</p>
    <button class="btn btn-primary" onclick="location.reload()">Muat ulang</button>
  </div></div></div>`;
}

/* ------------------------------- Skeleton -------------------------------- */

function skeletonGrid(count = 8, cls = 'pgrid') {
  return `<div class="${cls}">` + Array.from({ length: count }, () => `
    <div class="card" style="overflow:hidden">
      <div class="sk" style="aspect-ratio:1/1;border-radius:0"></div>
      <div style="padding:14px;display:grid;gap:9px">
        <div class="sk" style="height:11px;width:38%"></div>
        <div class="sk" style="height:15px;width:86%"></div>
        <div class="sk" style="height:19px;width:52%"></div>
      </div>
    </div>`).join('') + '</div>';
}

function skeletonRows(count = 6) {
  return Array.from({ length: count }, () => `
    <div class="card card-pad" style="display:flex;gap:14px;align-items:center;margin-bottom:10px">
      <div class="sk" style="width:46px;height:46px;border-radius:11px"></div>
      <div style="flex:1"><div class="sk" style="height:13px;width:46%;margin-bottom:8px"></div>
      <div class="sk" style="height:11px;width:26%"></div></div>
      <div class="sk" style="height:15px;width:84px"></div>
    </div>`).join('');
}

/* ---------------------------- Kartu produk ------------------------------ */

function productCard(p) {
  const img = (p.images && p.images[0]) || '';
  const price = p.effective_price !== undefined ? p.effective_price : p.price;
  const hasDisc = p.discount_price && p.discount_price > 0 && p.discount_price < p.price;
  const discPct = hasDisc ? Math.round((1 - p.discount_price / p.price) * 100) : 0;
  const out = !p.is_custom && Number(p.stock) <= 0;
  return `<article class="card card-hover pcard ${out ? 'sold-out' : ''}">
    ${p.badge ? `<span class="badge badge-primary pbadge">${esc(p.badge)}</span>` : ''}
    ${discPct ? `<span class="badge badge-bad psave">-${discPct}%</span>` : ''}
    <a href="/produk/${esc(p.slug)}" class="pthumb" aria-label="${esc(p.name)}">
      <img src="/${esc(img)}" alt="${esc(p.name)}" loading="lazy"
           onerror="this.src='/img/placeholder.svg'">
    </a>
    <div class="pbody">
      <span class="pcat">${esc(p.category_name || 'Produk')}</span>
      <a href="/produk/${esc(p.slug)}"><h3 class="pname">${esc(p.name)}</h3></a>
      <div class="pmeta">
        <span class="stars">${stars(p.rating)} <span class="muted tiny">${Fmt.num(p.rating, 1)}</span></span>
        <span>${Number(p.sold) > 0 ? Fmt.num(p.sold) + ' terjual' : 'Baru'}</span>
      </div>
      <div class="pprice-row">
        <span class="pprice">${Fmt.rp(price)}</span>
        ${hasDisc ? `<span class="pstrike">${Fmt.rp(p.price)}</span>` : ''}
      </div>
      <div class="pactions">
        <a class="btn btn-ghost btn-sm" href="/produk/${esc(p.slug)}">Detail</a>
        <button class="btn btn-primary btn-sm" data-add="${p.id}" ${out ? 'disabled' : ''}>
          ${out ? 'Habis' : '+ Keranjang'}
        </button>
      </div>
    </div>
  </article>`;
}

function bindAddToCart(root = document) {
  $$('[data-add]', root).forEach((btn) => {
    if (btn.__bound) return;
    btn.__bound = true;
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const id = Number(btn.dataset.add);
      btn.disabled = true;
      const old = btn.textContent;
      btn.innerHTML = '<span class="spinner"></span>';
      try {
        const res = await API.post('/api/cart', { product_id: id, qty: 1 });
        State.cart = res;
        updateCartBadge();
        toast('Ditambahkan ke keranjang 🛒', 'ok');
      } catch (err) {
        toast(err.message, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = old;
      }
    });
  });
}

/* ------------------------------ Badge & navbar ---------------------------- */

function updateCartBadge(count) {
  if (count !== undefined) State.cart.qty = count;
  const n = Number(State.cart.qty) || 0;
  $$('.cart-count').forEach((b) => {
    b.textContent = n > 99 ? '99+' : String(n);
    b.style.display = n > 0 ? 'grid' : 'none';
  });
}

function renderAuthArea() {
  const slot = $('#auth-slot');
  if (!slot) return;
  if (!State.user) {
    slot.innerHTML = `
      <button class="btn btn-ghost btn-sm" data-login>Masuk</button>
      <button class="btn btn-primary btn-sm" data-register>Daftar</button>`;
    $('[data-login]', slot).addEventListener('click', () => openAuthModal('login'));
    $('[data-register]', slot).addEventListener('click', () => openAuthModal('register'));
    return;
  }
  const u = State.user;
  slot.innerHTML = `
    <a class="btn btn-ghost btn-sm cart-btn" href="/keranjang" aria-label="Keranjang">🛒<span class="cart-count" style="display:none">0</span></a>
    <div class="menu-wrap">
      <button class="btn btn-ghost btn-sm" id="user-menu-btn" style="gap:8px">
        ${avatarHtml(u)}<span class="hide-sm">${esc(String(u.name).split(' ')[0])}</span> ▾
      </button>
      <div class="menu" id="user-menu">
        <div style="padding:10px 12px">
          <b style="display:block;font-size:.9rem">${esc(u.name)}</b>
          <span class="tiny muted">${esc(u.email)}</span>
        </div>
        <div class="menu-sep"></div>
        ${u.role === 'admin' ? '<a class="menu-item" href="/admin">📊 Dashboard Admin</a>' : ''}
        <a class="menu-item" href="/akun">👤 Akun Saya</a>
        <a class="menu-item" href="/akun?tab=pesanan">📦 Pesanan Saya</a>
        <a class="menu-item" href="/custom">🎨 Custom Order</a>
        <div class="menu-sep"></div>
        <button class="menu-item" id="logout-btn">🚪 Keluar</button>
      </div>
    </div>`;
  const btn = $('#user-menu-btn'), menu = $('#user-menu');
  btn.addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('open'); });
  document.addEventListener('click', () => menu.classList.remove('open'));
  $('#logout-btn').addEventListener('click', doLogout);
  updateCartBadge();
}

async function doLogout() {
  try {
    await API.post('/api/auth/logout', {});
    State.set(null);
    State.cart = { items: [], qty: 0, subtotal: 0, valid: false };
    renderAuthArea();
    updateCartBadge(0);
    toast('Anda telah keluar. Sampai jumpa! 👋', 'ok');
    if (location.pathname.startsWith('/akun') || location.pathname.startsWith('/admin')) Router.go('/');
  } catch (e) { toast(e.message, 'err'); }
}

/* --------------------------- Modal login/daftar --------------------------- */

function openAuthModal(mode = 'login', prefillEmail = '') {
  const isLogin = mode === 'login';
  const body = `
    <form id="auth-form" novalidate>
      ${isLogin ? '' : `<div class="field">
        <label class="label">Nama lengkap <span class="req">*</span></label>
        <input class="input" name="name" placeholder="Contoh: Budi Santoso" maxlength="80" required>
        <span class="err-msg hide" data-err="name"></span>
      </div>`}
      <div class="field">
        <label class="label">Email <span class="req">*</span></label>
        <input class="input" type="email" name="email" placeholder="nama@email.com" value="${esc(prefillEmail)}" required>
        <span class="err-msg hide" data-err="email"></span>
      </div>
      ${isLogin ? '' : `<div class="field">
        <label class="label">No. HP / WhatsApp</label>
        <input class="input" name="phone" placeholder="08xxxxxxxxxx" maxlength="16">
      </div>`}
      <div class="field">
        <label class="label">Password <span class="req">*</span></label>
        <div class="input-group">
          <input class="input" type="password" name="password" placeholder="${isLogin ? 'Password akun Anda' : 'Minimal 8 karakter'}" required style="padding-right:44px">
          <button type="button" id="pw-toggle" class="btn btn-ghost btn-sm" style="position:absolute;right:5px;top:50%;transform:translateY(-50%);box-shadow:none;padding:5px 8px">👁</button>
        </div>
        ${isLogin ? '' : `<div class="strength"><i></i></div><span class="hint" id="pw-hint">Gunakan minimal 8 karakter, campurkan huruf & angka.</span>`}
        <span class="err-msg hide" data-err="password"></span>
      </div>
      ${isLogin ? '' : `<div class="field">
        <label class="label">Ulangi password <span class="req">*</span></label>
        <input class="input" type="password" name="password2" placeholder="Ketik ulang password" required>
        <span class="err-msg hide" data-err="password2"></span>
      </div>`}
      <button class="btn btn-primary btn-block btn-lg" type="submit" id="auth-submit">
        ${isLogin ? 'Masuk Sekarang' : 'Buat Akun Gratis'}
      </button>
    </form>
    ${isLogin ? `<div class="divider">atau</div>
    <p class="center tiny muted">Belum punya akun? <a href="#" id="switch-auth" style="color:var(--brand);font-weight:700">Daftar dulu</a></p>`
    : `<div class="divider">atau</div>
    <p class="center tiny muted">Sudah punya akun? <a href="#" id="switch-auth" style="color:var(--brand);font-weight:700">Masuk</a></p>`}`;

  openModal({
    title: isLogin ? '👋 Selamat datang kembali' : '✨ Buat akun member',
    body,
    onMount: (m) => {
      const form = $('#auth-form', m);
      const pw = $('[name="password"]', form);
      const pw2 = $('[name="password2"]', form);

      $('#pw-toggle', m).addEventListener('click', () => {
        pw.type = pw.type === 'password' ? 'text' : 'password';
      });

      if (!isLogin) {
        const bar = $('.strength i', m), hint = $('#pw-hint', m);
        pw.addEventListener('input', () => {
          const s = pwStrength(pw.value);
          bar.style.width = (s.score * 25) + '%';
          bar.style.background = ['#dc2626', '#f59e0b', '#eab308', '#22c55e', '#16a34a'][s.score];
          hint.textContent = pw.value ? 'Kekuatan: ' + s.label : 'Gunakan minimal 8 karakter, campurkan huruf & angka.';
        });
      }

      const sw = $('#switch-auth', m);
      if (sw) sw.addEventListener('click', (e) => { e.preventDefault(); openAuthModal(isLogin ? 'register' : 'login', form.email.value); });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearFormErrors(form);
        const data = Object.fromEntries(new FormData(form).entries());
        const errs = {};
        if (!isLogin && !data.name.trim()) errs.name = 'Nama wajib diisi.';
        if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(data.email)) errs.email = 'Format email tidak valid.';
        if ((data.password || '').length < 8) errs.password = 'Password minimal 8 karakter.';
        if (!isLogin && data.password !== data.password2) errs.password2 = 'Konfirmasi password tidak sama.';
        if (Object.keys(errs).length) return showFormErrors(form, errs);

        const btn = $('#auth-submit', m);
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span> Memproses…';
        try {
          const res = isLogin
            ? await API.post('/api/auth/login', data)
            : await API.post('/api/auth/register', data);
          await State.refresh();
          renderAuthArea();
          closeModal();
          toast(isLogin ? `Halo ${res.user.name.split(' ')[0]}! 👋` : 'Akun berhasil dibuat. Selamat datang! 🎉', 'ok');
          try { const c = await API.get('/api/cart'); State.cart = c; updateCartBadge(); } catch (err) { /* tamu */ }
          if (res.redirect && location.pathname !== '/') Router.go(res.redirect);
          else Router.render();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = isLogin ? 'Masuk Sekarang' : 'Buat Akun Gratis';
          showFormErrors(form, errFields(err));
          toast(err.message, 'err');
        }
      });
    }
  });
}

/* --------------------------- Helper validasi form -------------------------- */

function pwStrength(pw) {
  let score = 0;
  const s = String(pw || '');
  if (s.length >= 8) score++;
  if (s.length >= 12) score++;
  if (/[a-z]/.test(s) && /[A-Z]/.test(s)) score++;
  if (/\d/.test(s)) score++;
  if (/[^A-Za-z0-9]/.test(s)) score++;
  return { score: Math.min(4, score), label: ['Sangat lemah', 'Lemah', 'Cukup', 'Kuat', 'Sangat kuat'][Math.min(4, score)] };
}

function clearFormErrors(form) {
  $$('.err-msg', form).forEach((e) => { e.classList.add('hide'); e.textContent = ''; });
  $$('.is-bad', form).forEach((e) => e.classList.remove('is-bad'));
  const top = $('.form-error', form.parentElement || form);
  if (top) top.remove();
}

function showFormErrors(form, errs) {
  for (const [field, msg] of Object.entries(errs || {})) {
    const input = form.querySelector(`[name="${field}"]`);
    const slot = form.querySelector(`[data-err="${field}"]`);
    if (input) input.classList.add('is-bad');
    if (slot) { slot.textContent = msg; slot.classList.remove('hide'); }
  }
}

/** Petakan pesan error server ke field bila polanya dikenal */
function errFields(err) {
  const out = {};
  const m = String(err && err.message || '');
  if (/email/i.test(m)) out.email = m;
  else if (/password/i.test(m)) out.password = m;
  return out;
}

/** Format input rupiah saat diketik (untuk input teks biasa) */
function bindMoneyInputs(root = document) {
  $$('[data-money]', root).forEach((i) => {
    if (i.__money) return;
    i.__money = true;
    i.addEventListener('input', () => {
      const v = i.value.replace(/[^\d]/g, '').slice(0, 13);
      i.value = v ? Number(v).toLocaleString('id-ID') : '';
    });
  });
}
const moneyOf = (el) => Number(String(el.value || '').replace(/[^\d]/g, '') || 0);

/* ------------------------------- Grafik SVG ------------------------------ */

function emptyChart() {
  return '<div class="center muted tiny" style="padding:44px 0">Belum ada data untuk ditampilkan.</div>';
}

function shortLabel(s) {
  const m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) return ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'][+m[2] - 1];
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (d) return d[3] + '/' + d[2];
  return s.length > 8 ? s.slice(0, 8) : s;
}

function gridLines(bottom) {
  let g = '';
  for (let i = 0; i <= 3; i++) {
    const y = 10 + i * ((bottom - 10) / 3);
    g += `<line x1="0" y1="${y}" x2="100" y2="${y}" stroke="#eef0f6" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  }
  return g;
}

/** Bar chart responsif (viewBox persen-based) */
function barChart(data, opts = {}) {
  const { height = 190, color = '#5b5bf0', valueKey = 'value', labelKey = 'label', format = Fmt.rpShort } = opts;
  if (!data || !data.length) return emptyChart();
  const max = Math.max(1, ...data.map((d) => Number(d[valueKey]) || 0));
  const n = data.length, slot = 100 / n, bw = Math.min(slot * 0.55, 7);
  let bars = '';
  data.forEach((d, i) => {
    const v = Number(d[valueKey]) || 0;
    const h = Math.max(0.8, (v / max) * 72);
    const x = i * slot + slot / 2;
    bars += `<g><title>${esc(String(d[labelKey]))}: ${esc(format(v))}</title>
      <rect x="${(x - bw / 2).toFixed(2)}" y="${(82 - h).toFixed(2)}" width="${bw.toFixed(2)}" height="${h.toFixed(2)}" rx="1.4" fill="${color}" opacity="${i === n - 1 ? 1 : .8}"/>
      <text x="${x.toFixed(2)}" y="91" font-size="3.2" fill="#8b93a9" text-anchor="middle">${esc(shortLabel(String(d[labelKey])))}</text>
    </g>`;
  });
  return `<svg viewBox="0 0 100 95" preserveAspectRatio="none" style="width:100%;height:${height}px">${gridLines(82)}${bars}</svg>`;
}

/** Line/area chart untuk tren kas */
function lineChart(series, opts = {}) {
  const { height = 190, color = '#5b5bf0', valueKey = 'value', labelKey = 'label', format = Fmt.rpShort } = opts;
  if (!series || series.length < 2) return emptyChart();
  const vals = series.map((d) => Number(d[valueKey]) || 0);
  const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
  const range = (max - min) || 1;
  const pts = vals.map((v, i) => [i * (100 / (vals.length - 1)), 80 - ((v - min) / range) * 66]);
  const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join(' ');
  const area = path + ' L100 82 L0 82 Z';
  const id = 'g' + Math.random().toString(36).slice(2, 8);
  let labels = '';
  const step = Math.max(1, Math.ceil(series.length / 7));
  series.forEach((d, i) => {
    if (i % step === 0 || i === series.length - 1) {
      labels += `<text x="${pts[i][0].toFixed(2)}" y="90" font-size="3.1" fill="#8b93a9" text-anchor="middle">${esc(shortLabel(String(d[labelKey])))}</text>`;
    }
  });
  return `<svg viewBox="0 0 100 95" preserveAspectRatio="none" style="width:100%;height:${height}px">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/>
    </linearGradient></defs>
    ${gridLines(82)}
    <path d="${area}" fill="url(#${id})"/>
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts.map((p, i) => `<circle cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" r="1.1" fill="#fff" stroke="${color}" stroke-width="1.4" vector-effect="non-scaling-stroke"><title>${esc(String(series[i][labelKey]))}: ${esc(format(vals[i]))}</title></circle>`).join('')}
    ${labels}
  </svg>`;
}

/** Donut chart untuk komposisi pengeluaran */
function donutChart(items, opts = {}) {
  const { size = 190, valueKey = 'total', labelKey = 'name', format = Fmt.rpShort, colors = ['#5b5bf0', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#8b5cf6', '#ef4444', '#3b82f6', '#14b8a6', '#a855f7'] } = opts;
  const data = (items || []).filter((d) => Number(d[valueKey]) > 0).slice(0, 10);
  if (!data.length) return emptyChart();
  const total = data.reduce((s, d) => s + Number(d[valueKey]), 0);
  const R = 15.9155;
  let offset = 25, segs = '';
  data.forEach((d, i) => {
    const pct = (Number(d[valueKey]) / total) * 100;
    segs += `<circle r="${R}" cx="21" cy="21" fill="none" stroke="${colors[i % colors.length]}" stroke-width="6.5"
      stroke-dasharray="${pct.toFixed(2)} ${(100 - pct).toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}">
      <title>${esc(String(d[labelKey]))}: ${esc(format(d[valueKey]))} (${pct.toFixed(1)}%)</title></circle>`;
    offset -= pct;
  });
  const legend = data.map((d, i) => {
    const pct = ((Number(d[valueKey]) / total) * 100).toFixed(1);
    return `<div class="row between" style="padding:5px 0;font-size:.85rem;border-bottom:1px solid var(--line)">
      <span class="row" style="gap:8px"><i style="width:10px;height:10px;border-radius:3px;background:${colors[i % colors.length]};flex:none"></i>${esc(String(d[labelKey]))}</span>
      <b class="mono">${esc(format(d[valueKey]))} <span class="muted tiny">${pct}%</span></b></div>`;
  }).join('');
  return `<div class="row" style="gap:20px;flex-wrap:wrap;align-items:center">
    <svg viewBox="0 0 42 42" style="width:${size}px;height:${size}px;flex:none">
      <circle r="${R}" cx="21" cy="21" fill="none" stroke="#eef0f6" stroke-width="6.5"/>
      ${segs}
      <text x="21" y="20" font-size="4.6" font-weight="800" fill="#101425" text-anchor="middle">${esc(Fmt.rpShort(total))}</text>
      <text x="21" y="25.5" font-size="2.6" fill="#8b93a9" text-anchor="middle">TOTAL</text>
    </svg>
    <div class="grow" style="min-width:210px">${legend}</div>
  </div>`;
}

/* ------------------------------ Helper umum ------------------------------ */

/** Delegasi klik untuk tautan internal agar SPA tidak reload */
function bindInternalLinks(root = document) {
  $$('a[data-link], .nav-link, .brand', root).forEach((a) => {
    if (a.__linked) return;
    a.__linked = true;
    const href = a.getAttribute('href') || '';
    if (!href.startsWith('/') || href.startsWith('//')) return;
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
      e.preventDefault();
      closeModal();
      Router.go(href);
    });
  });
}

function waLink(number, text) {
  const n = String(number || '').replace(/\D/g, '');
  if (!n) return 'https://wa.me/';
  return `https://wa.me/${n}${text ? '?text=' + encodeURIComponent(text) : ''}`;
}

function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) {
    btn.dataset.html = btn.dataset.html || btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> ${esc(label || 'Memproses…')}`;
  } else {
    btn.disabled = false;
    btn.innerHTML = btn.dataset.html || label || btn.innerHTML;
  }
}

/** Salin teks ke clipboard dengan fallback */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text));
    toast('Disalin ke clipboard 📋', 'ok', 1800);
    return true;
  } catch (e) {
    const ta = el('textarea', { style: 'position:fixed;left:-9999px' });
    ta.value = String(text);
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('Disalin ke clipboard 📋', 'ok', 1800); }
    catch (_) { toast('Tidak bisa menyalin otomatis.', 'err'); }
    ta.remove();
    return false;
  }
}

/** Format nomor telepon untuk tampilan */
const prettyPhone = (p) => String(p || '').replace(/^(\d{3,4})(\d{3,4})(\d*)$/, '$1-$2-$3');

/** Simpan draf form checkout agar tidak hilang saat refresh */
const Draft = {
  save(key, obj) { try { localStorage.setItem('sablon_draft_' + key, JSON.stringify(obj)); } catch (e) {} },
  load(key) { try { return JSON.parse(localStorage.getItem('sablon_draft_' + key) || 'null'); } catch (e) { return null; } },
  clear(key) { try { localStorage.removeItem('sablon_draft_' + key); } catch (e) {} }
};














