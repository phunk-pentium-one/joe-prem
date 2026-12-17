'use strict';
/**
 * Server utama UMKM Sablon.
 * node:http + node:sqlite saja, tanpa dependency eksternal.
 * Jalankan: npm start   (atau)  node server/index.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const cfg = require('./config');

/* --reset: hapus data SEBELUM database dibuka (Windows mengunci file aktif) */
if (process.argv.includes('--reset')) {
  console.log('[reset] menghapus database & file upload...');
  try {
    if (fs.existsSync(cfg.DIRS.DATA)) {
      for (const f of fs.readdirSync(cfg.DIRS.DATA)) {
        if (f.startsWith('app.db')) fs.unlinkSync(path.join(cfg.DIRS.DATA, f));
      }
    }
    for (const dir of ['products', 'payments', 'designs']) {
      const p = path.join(cfg.DIRS.UPLOADS, dir);
      if (fs.existsSync(p)) for (const f of fs.readdirSync(p)) fs.unlinkSync(path.join(p, f));
    }
    console.log('[reset] selesai.');
  } catch (err) {
    console.error('[reset] gagal:', err.message);
    process.exit(1);
  }
}

const { run, get, all, nowIso, setting, setSetting, allSettings } = require('./lib/db');
require('./schema').migrate();
const { Router, parseCookies, parseBody, makeResult, serveStatic, safeJoin } = require('./lib/http');
const auth = require('./lib/auth');
const { randomToken } = require('./lib/security');
const { HttpError, notFound, unauthorized } = require('./lib/utils');

const router = new Router();
require('./routes/auth').register(router);
require('./routes/shop').register(router);
require('./routes/admin').register(router);
require('./routes/finance').register(router);

/* --------------------------- Halaman (SPA shell) --------------------------- */

const PAGES = {
  '/': 'index.html',
  '/katalog': 'index.html',
  '/produk': 'index.html',
  '/custom': 'index.html',
  '/keranjang': 'index.html',
  '/checkout': 'index.html',
  '/lacak': 'index.html',
  '/masuk': 'user-login.html',
  '/daftar': 'index.html',
  '/akun': 'index.html',
  '/pesanan': 'index.html',
  '/admin': 'admin.html',
  '/admin/': 'admin.html',
  '/admin/login': 'admin-login.html'
};

function sendPage(res, file) {
  const full = path.join(cfg.DIRS.PUBLIC, file);
  if (!fs.existsSync(full)) return res.status(500).text('Halaman tidak ditemukan: ' + file);
  serveStatic(res, cfg.DIRS.PUBLIC, file, { cache: 'no-cache' });
}
/* ----------------------------- Penanganan request ----------------------------- */

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];
const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket.remoteAddress || '';
}

function buildContext(req, res) {
  const host = req.headers.host || 'localhost';
  const url = new URL(req.url, `http://${host}`);
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[cfg.SESSION_COOKIE] || null;
  const session = auth.findSession(token);
  if (session) auth.attachUser(session);

  const ctx = {
    req, res: makeResult(res), url,
    path: url.pathname.replace(/\/{2,}/g, '/'),
    query: Object.fromEntries(url.searchParams.entries()),
    headers: req.headers,
    cookies,
    ip: clientIp(req),
    ua: req.headers['user-agent'] || '',
    token,
    session,
    user: session ? session.user : null,
    body: {},
    fields: {},
    files: [],
    params: {}
  };
  return ctx;
}

/** Buat sesi anonim baru untuk tamu (keranjang & CSRF tetap jalan) */
function ensureSession(ctx) {
  if (ctx.session) return ctx.session;
  const anonKey = randomToken(12);
  const sess = auth.createSession({ anonKey, ip: ctx.ip, ua: ctx.ua });
  auth.setSessionCookies(ctx.res, sess);
  ctx.token = sess.token;
  ctx.session = { anon_key: anonKey, csrf: sess.csrf, user_id: null };
  ctx.user = null;
  return ctx.session;
}

async function handle(req, res) {
  const ctx = buildContext(req, res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  // Keamanan dasar untuk API JSON
  if (ctx.path.startsWith('/api/')) {
    if (ctx.req.headers['sec-fetch-site'] === 'cross-site') {
      return ctx.res.json({ ok: false, error: 'Permintaan lintas situs ditolak.' }, 403);
    }
    try {
      await dispatch(ctx);
    } catch (err) {
      sendError(ctx, err);
    }
    return;
  }
  await serveAssetOrPage(ctx);
}
/** Cocokkan rute, jalankan guard, parse body, panggil handler */
async function dispatch(ctx) {
  const match = router.match(ctx.req.method, ctx.path);
  if (!match) {
    if (router.pathExists(ctx.path)) {
      return ctx.res.json({ ok: false, error: 'Metode tidak diizinkan untuk endpoint ini.' }, 405);
    }
    return ctx.res.json({ ok: false, error: 'Endpoint tidak ditemukan.' }, 404);
  }

  ensureSession(ctx);
  const opts = match.route.options || {};

  // Guard login
  if (opts.auth || ctx.path.startsWith('/api/admin/')) auth.requireAuth(ctx);
  if (ctx.path.startsWith('/api/admin/')) {
    auth.requireAdmin(ctx);
  }

  await parseBody(ctx.req, ctx);

  // Verifikasi CSRF untuk semua request tulis
  if (WRITE_METHODS.includes(ctx.req.method) || opts.csrf) {
    const token = ctx.headers['x-csrf-token']
      || (ctx.body && ctx.body.csrf)
      || ctx.query.csrf;
    auth.assertCsrf(ctx, token);
  }

  ctx.params = match.params;
  const out = await match.route.handler(ctx);
  if (!ctx.res.headersSent() && out !== undefined) {
    ctx.res.json(out);
  }
}

/** Respons error JSON seragam (tidak membocorkan stack trace) */
function sendError(ctx, err) {
  if (ctx.res.headersSent()) return;
  if (err instanceof HttpError) {
    return ctx.res.json({ ok: false, error: err.message, details: err.details || undefined }, err.status);
  }
  const msg = String(err && err.message ? err.message : err);
  // Bunyi UNIQUE constraint -> pesan ramah
  if (/UNIQUE constraint failed/i.test(msg)) {
    return ctx.res.json({ ok: false, error: 'Data sudah ada (email/kode/slug duplikat).' }, 409);
  }
  if (/FOREIGN KEY constraint failed/i.test(msg)) {
    return ctx.res.json({ ok: false, error: 'Data terkait tidak ditemukan.' }, 400);
  }
  console.error('[ERROR]', ctx.req.method, ctx.path, msg);
  if (process.env.NODE_ENV !== 'production') console.error(err.stack);
  return ctx.res.json({ ok: false, error: 'Terjadi kesalahan pada server. Coba lagi.' }, 500);
}
/* ------------------------- Aset statis & halaman ------------------------- */

async function serveAssetOrPage(ctx) {
  const p = ctx.path;

  // Upload pengguna (gambar produk, bukti bayar, file desain)
  if (p.startsWith('/uploads/')) {
    const full = safeJoin(cfg.DIRS.UPLOADS, p.slice('/uploads/'.length));
    if (!full || !fs.existsSync(full)) return notFoundPage(ctx);
    return serveStatic(ctx.res, cfg.DIRS.UPLOADS, p.slice('/uploads/'.length), { cache: 'public, max-age=86400' });
  }

  // File statis (css/js/img/favicon)
  if (/\.(css|js|mjs|json|png|jpe?g|webp|gif|svg|ico|woff2?|txt|csv|pdf)$/i.test(p)) {
    const full = safeJoin(cfg.DIRS.PUBLIC, p);
    if (full && fs.existsSync(full) && !fs.statSync(full).isDirectory()) {
      return serveStatic(ctx.res, cfg.DIRS.PUBLIC, p, {});
    }
    return notFoundPage(ctx);
  }

  // Halaman admin butuh role admin (kecuali /admin/login)
  if (p === '/admin' || (p.startsWith('/admin/') && p !== '/admin/login')) {
    if (!ctx.user || ctx.user.role !== 'admin') {
      if (!ctx.user) return sendPage(ctx.res, 'admin-login.html');
      return redirect(ctx, '/admin/login');
    }
    return sendPage(ctx.res, 'admin.html');
  }
  if (PAGES[p]) return sendPage(ctx.res, PAGES[p]);
  if (p.startsWith('/produk/')) return sendPage(ctx.res, 'index.html');
  if (p.startsWith('/pesanan/')) return sendPage(ctx.res, 'index.html');
  if (p === '/favicon.ico') return sendPage(ctx.res, 'img/favicon.svg');

  return notFoundPage(ctx);
}

function redirect(ctx, to) {
  ctx.res.redirect(to);
}

function notFoundPage(ctx) {
  const full = path.join(cfg.DIRS.PUBLIC, '404.html');
  if (fs.existsSync(full)) {
    ctx.res.raw.statusCode = 404;
    return serveStatic(ctx.res, cfg.DIRS.PUBLIC, '404.html', { status: 404 });
  }
  return ctx.res.status(404).text('404 — Halaman tidak ditemukan');
}
/* ------------------------------ Server & boot ------------------------------ */

const server = http.createServer((req, res) => {
  // Header keamanan global
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  handle(req, res).catch((err) => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, error: 'Terjadi kesalahan pada server.' }));
    }
    console.error('[FATAL]', err);
  });
});

/** Bersihkan sesi kedaluwarsa & data lama setiap jam */
function startScheduler() {
  const tick = () => {
    try {
      const purged = auth.purgeSessions();
      const attempts = auth.purgeAttempts();
      if (purged || attempts) console.log(`[scheduler] sesi kedaluwarsa: ${purged}, percobaan login lama: ${attempts}`);
    } catch (err) {
      console.error('[scheduler] error:', err.message);
    }
  };
  tick();
  const timer = setInterval(tick, 3600 * 1000);
  timer.unref?.();
}

const args = process.argv.slice(2);

function start() {
  require('./data/seed').run();
  startScheduler();
  server.listen(cfg.PORT, cfg.HOST, () => {
    const url = `http://localhost:${cfg.PORT}`;
    const line = '-'.repeat(58);
    console.log('\n  +' + line + '+');
    console.log('  |  PHUNK INK - Website UMKM Sablon + Dashboard + Pembukuan');
    console.log('  +' + line + '+');
    console.log('  |  Toko     : ' + url);
    console.log('  |  Admin    : ' + url + '/admin');
    console.log('  |  Database : SQLite -> data/app.db');
    console.log('  |  Stop     : Ctrl + C');
    console.log('  +' + line + '+\n');
  });
}

if (require.main === module) start();

module.exports = { server, handle, router, start };


