'use strict';
/**
 * Autentikasi berbasis sesi database + cookie HttpOnly, CSRF token,
 * rate-limit login, dan audit log.
 */
const cfg = require('../config');
const { all, get, run, nowIso } = require('./db');
const { randomToken, hashToken, verifyPassword, hashPassword } = require('./security');
const { unauthorized, forbidden, badRequest, conflict, isEmail, str, text, ymd, addDays } = require('./utils');

const COOKIE_OPTS = '; Path=/; SameSite=Lax';

/** Buang kolom sensitif sebelum dikirim ke client */
function publicUser(u) {
  if (!u) return null;
  const { password_hash, ...rest } = u;
  return rest;
}

/* ------------------------------ Sesi ------------------------------ */

function createSession({ userId = null, anonKey = null, ip = '', ua = '' } = {}) {
  const token = randomToken(32);
  const csrf = randomToken(24);
  const now = nowIso();
  const expires = addDays(new Date(), cfg.SESSION_TTL_DAYS).toISOString();
  run(
    'INSERT INTO sessions(token_hash, user_id, csrf, anon_key, ip, ua, created_at, last_seen_at, expires_at) ' +
    'VALUES(?,?,?,?,?,?,?,?,?)',
    hashToken(token), userId, csrf, anonKey, ip, String(ua).slice(0, 180), now, now, expires
  );
  return { token, csrf, expires };
}

/** Ambil sesi valid (belum kedaluwarsa); perpanjang last_seen secara berkala */
function findSession(token) {
  if (!token) return null;
  const row = get(
    'SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?',
    hashToken(token), nowIso()
  );
  if (!row) return null;
  // Update last_seen maksimal 1x per 60 detik agar hemat write
  const last = new Date(row.last_seen_at).getTime();
  if (!Number.isFinite(last) || Date.now() - last > 60000) {
    run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', nowIso(), row.token_hash);
  }
  return row;
}

function attachUser(session) {
  if (!session || !session.user_id) return session;
  const user = get('SELECT * FROM users WHERE id = ?', session.user_id);
  session.user = user && user.status === 'active' ? user : null;
  return session;
}

function destroySession(token) {
  if (!token) return;
  run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
}

function destroyUserSessions(userId, exceptTokenHash = null) {
  if (exceptTokenHash) {
    run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', userId, exceptTokenHash);
  } else {
    run('DELETE FROM sessions WHERE user_id = ?', userId);
  }
}

/** Bersihkan sesi kedaluwarsa + anon yang terlalu lama */
function purgeSessions() {
  const r = run('DELETE FROM sessions WHERE expires_at <= ?', nowIso());
  return r.changes;
}

function setSessionCookies(res, { token, csrf }) {
  const maxAge = cfg.SESSION_TTL_DAYS * 86400;
  res.setHeader('Set-Cookie', [
    `${cfg.SESSION_COOKIE}=${token}; HttpOnly${COOKIE_OPTS}; Max-Age=${maxAge}`,
    `${cfg.CSRF_COOKIE}=${csrf}${COOKIE_OPTS}; Max-Age=${maxAge}`
  ]);
}

function clearSessionCookies(res) {
  res.setHeader('Set-Cookie', [
    `${cfg.SESSION_COOKIE}=; HttpOnly${COOKIE_OPTS}; Max-Age=0`,
    `${cfg.CSRF_COOKIE}=;${COOKIE_OPTS} Max-Age=0`
  ]);
}

/* --------------------------- Rate limit login --------------------------- */

function recordAttempt(email, ip, success) {
  run('INSERT INTO login_attempts(email, ip, success, created_at) VALUES(?,?,?,?)',
    String(email).toLowerCase().slice(0, 120), ip, success ? 1 : 0, nowIso());
}

/** Sisa percobaan login dalam jendela waktu (per email ATAU per IP) */
function attemptsLeft(email, ip) {
  const since = new Date(Date.now() - cfg.LOGIN_WINDOW_MIN * 60000).toISOString();
  const row = get(
    'SELECT COUNT(*) AS c FROM login_attempts WHERE success = 0 AND created_at > ? AND (email = ? OR ip = ?)',
    since, String(email).toLowerCase().trim(), ip || ''
  );
  return Math.max(0, cfg.LOGIN_MAX_ATTEMPTS - (row ? Number(row.c) : 0));
}

/** Hapus percobaan login lama (dipanggil berkala dari scheduler) */
function purgeAttempts() {
  return run('DELETE FROM login_attempts WHERE created_at < ?',
    new Date(Date.now() - 2 * 86400000).toISOString()).changes;
}


/* ------------------------------ Guard akses ------------------------------ */

/** Middlewave: wajib login */
function requireAuth(ctx) {
  if (!ctx.user) throw unauthorized();
  return ctx.user;
}
/** Middlewave: wajib admin */
function requireAdmin(ctx) {
  requireAuth(ctx);
  if (ctx.user.role !== 'admin') throw forbidden('Halaman ini khusus admin.');
  return ctx.user;
}

/** Verifikasi CSRF: header X-CSRF-Token harus sama dengan sesi/anon */
function assertCsrf(ctx, token) {
  const expected = ctx.session && ctx.session.csrf;
  if (!expected) throw forbidden('Sesi tidak valid, muat ulang halaman.');
  if (!token || String(token) !== String(expected)) {
    throw forbidden('Token keamanan tidak cocok (CSRF). Muat ulang halaman lalu coba lagi.');
  }
}

/* ------------------------------- Registrasi ------------------------------- */

function createUser({ name, email, phone, password, role = 'member', status = 'active', address = '', city = '', province = '', postal = '' }) {
  const now = nowIso();
  const res = run(
    'INSERT INTO users(name, email, phone, password_hash, role, status, address, city, province, postal, points, created_at, updated_at) ' +
    'VALUES(?,?,?,?,?,?,?,?,?,?,0,?,?)',
    text(name, 80), String(email).toLowerCase().trim(), text(phone, 24), hashPassword(password),
    role, status, text(address, 220), text(city, 80), text(province, 60), text(postal, 12), now, now
  );
  return get('SELECT * FROM users WHERE id = ?', res.lastInsertRowid);
}

function emailTaken(email) {
  return !!get('SELECT id FROM users WHERE email = ? COLLATE NOCASE', String(email).toLowerCase().trim());
}

/* -------------------------------- Audit log -------------------------------- */

function log(ctx, action, entity = '', entityId = '', detail = '') {
  try {
    run('INSERT INTO audit_logs(user_id, user_name, action, entity, entity_id, detail, ip, created_at) VALUES(?,?,?,?,?,?,?,?)',
      ctx.user ? ctx.user.id : null, ctx.user ? ctx.user.name : (ctx.anonLabel || 'tamu'),
      action, entity, String(entityId), text(detail, 480), ctx.ip || '', nowIso());
  } catch (_) { /* audit tidak boleh menggagalkan request */ }
}

/** Ringkasan aktivitas untuk halaman Log admin */
function recentLogs(limit = 100) {
  return all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?', Math.min(500, limit));
}

module.exports = {
  publicUser, createSession, findSession, attachUser, destroySession, destroyUserSessions,
  purgeSessions, setSessionCookies, clearSessionCookies, COOKIE_OPTS,
  recordAttempt, attemptsLeft, purgeAttempts, requireAuth, requireAdmin, assertCsrf,
  createUser, emailTaken, log, recentLogs
};

