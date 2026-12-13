'use strict';
/**
 * Route autentikasi: daftar, masuk, keluar, sesi aktif, profil, ganti password.
 */
const cfg = require('../config');
const { all, get, run, nowIso, tx } = require('../lib/db');
const auth = require('../lib/auth');
const {
  badRequest, unauthorized, isEmail, isPhone, isBlank, text, str, clean
} = require('../lib/utils');
const { hashPassword, verifyPassword, passwordStrength } = require('../lib/security');

const store = require('../lib/store');
const finance = require('../lib/finance');

/** Validasi kombinasi email + password dengan rate limit */
function assertLoginAllowed(email, ip) {
  const left = auth.attemptsLeft(email, ip);
  if (left <= 0) {
    throw badRequest(`Terlalu banyak percobaan gagal. Coba lagi dalam ${cfg.LOGIN_WINDOW_MIN} menit.`);
  }
  return left;
}

async function register_(ctx) {
  const b = ctx.body || {};
  const name = clean(b.name, 80);
  const email = str(b.email).toLowerCase();
  const phone = str(b.phone);
  const password = String(b.password || '');
  const confirm = String(b.password2 || password);

  if (isBlank(name)) throw badRequest('Nama lengkap wajib diisi.');
  if (!isEmail(email)) throw badRequest('Format email tidak valid.');
  if (!isBlank(phone) && !isPhone(phone)) throw badRequest('Format nomor HP tidak valid.');
  if (password.length < 8) throw badRequest('Password minimal 8 karakter.');
  if (password !== confirm) throw badRequest('Konfirmasi password tidak sama.');
  if (auth.emailTaken(email)) throw badRequest('Email ini sudah terdaftar. Silakan masuk.');

  const user = tx(() => {
    const u = auth.createUser({ name, email, phone, password, role: 'member' });
    // Gabungkan keranjang tamu ke akun baru
    if (ctx.session && ctx.session.anon_key) store.mergeCart(ctx.session.anon_key, u.id);
    return u;
  });

  const sess = auth.createSession({ userId: user.id, anonKey: ctx.session ? ctx.session.anon_key : null, ip: ctx.ip, ua: ctx.ua });
  if (ctx.session) auth.destroySession(ctx.token);
  auth.setSessionCookies(ctx.res, sess);
  auth.log({ user, ip: ctx.ip }, 'register', 'user', user.id, `Anggota baru: ${email}`);

  return { ok: true, user: auth.publicUser(user), csrf: sess.csrf };
}
async function login(ctx) {
  const b = ctx.body || {};
  const email = str(b.email).toLowerCase();
  const password = String(b.password || '');

  if (isBlank(email) || isBlank(password)) throw badRequest('Email dan password wajib diisi.');
  assertLoginAllowed(email, ctx.ip);

  const user = get('SELECT * FROM users WHERE email = ? COLLATE NOCASE', email);
  const ok = user && user.status === 'active' && verifyPassword(password, user.password_hash);

  if (!ok) {
    auth.recordAttempt(email, ctx.ip, false);
    const left = auth.attemptsLeft(email, ctx.ip);
    throw unauthorized(left > 0
      ? `Email atau password salah. Sisa percobaan: ${left}.`
      : 'Terlalu banyak percobaan gagal. Akun dikunci sementara.');
  }

  auth.recordAttempt(email, ctx.ip, true);
  run('UPDATE users SET last_login_at = ? WHERE id = ?', nowIso(), user.id);

  // Sesi baru: ganti token lama (session fixation protection)
  if (ctx.token) auth.destroySession(ctx.token);
  const sess = auth.createSession({ userId: user.id, anonKey: ctx.session ? ctx.session.anon_key : null, ip: ctx.ip, ua: ctx.ua });
  if (ctx.session && ctx.session.anon_key) store.mergeCart(ctx.session.anon_key, user.id);
  auth.setSessionCookies(ctx.res, sess);
  auth.log({ user, ip: ctx.ip }, 'login', 'user', user.id, `${user.name} masuk`);

  return { ok: true, user: auth.publicUser(user), role: user.role, csrf: sess.csrf, redirect: user.role === 'admin' ? '/admin' : '/akun' };
}

async function logout(ctx) {
  if (ctx.token) auth.destroySession(ctx.token);
  auth.clearSessionCookies(ctx.res);
  if (ctx.user) auth.log(ctx, 'logout', 'user', ctx.user.id, `${ctx.user.name} keluar`);
  // Sesi baru untuk tamu agar keranjang tetap jalan
  const sess = auth.createSession({ anonKey: ctx.session ? ctx.session.anon_key : require('../lib/security').randomToken(12), ip: ctx.ip, ua: ctx.ua });
  auth.setSessionCookies(ctx.res, sess);
  return { ok: true, csrf: sess.csrf };
}
async function me(ctx) {
  return {
    ok: true,
    user: ctx.user ? auth.publicUser(ctx.user) : null,
    role: ctx.user ? ctx.user.role : 'guest',
    csrf: ctx.session ? ctx.session.csrf : null,
    cart_count: ctx.session || ctx.user ? store.cartSummary(ctx).qty : 0,
    settings: publicSettings()
  };
}

/** Pengaturan yang boleh dibaca publik (tanpa data sensitif) */
function publicSettings() {
  const s = require('../lib/db').allSettings();
  const keys = ['NAMA_TOKO', 'TAGLINE', 'ALAMAT', 'TELEPON', 'WHATSAPP', 'EMAIL', 'REKENING_BANK',
    'ONGKIR_RATA', 'DISKON_MEMBER', 'FREE_SHIP_MIN', 'POINT_RATE', 'CURRENCY', 'SOCIAL_IG', 'SOCIAL_TIKTOK', 'SOCIAL_FB', 'OPEN_HOURS'];
  const out = {};
  for (const k of keys) if (s[k] !== undefined) out[k] = s[k];
  return out;
}

async function updateProfile(ctx) {
  auth.requireAuth(ctx);
  const b = ctx.body || {};
  const u = ctx.user;
  const name = clean(b.name, 80, u.name);
  const phone = clean(b.phone, 24, u.phone);
  if (isBlank(name)) throw badRequest('Nama tidak boleh kosong.');
  if (!isBlank(phone) && !isPhone(phone)) throw badRequest('Format nomor HP tidak valid.');

  run(`UPDATE users SET name = ?, phone = ?, address = ?, city = ?, province = ?, postal = ?,
        birthday = ?, updated_at = ? WHERE id = ?`,
    name, phone, clean(b.address, 220, u.address), clean(b.city, 80, u.city),
    clean(b.province, 60, u.province), clean(b.postal, 12, u.postal),
    clean(b.birthday, 12, u.birthday), nowIso(), u.id);

  let avatar = u.avatar;
  const file = (ctx.files || []).find((x) => x.field === 'avatar');
  if (file) {
    const saved = require('../lib/uploads').saveUpload(file, 'products', cfg.ALLOWED_IMAGE_EXT);
    if (u.avatar) require('../lib/uploads').deleteUpload(u.avatar);
    avatar = saved.path;
    run('UPDATE users SET avatar = ? WHERE id = ?', avatar, u.id);
  }

  auth.log(ctx, 'profile_update', 'user', u.id, 'Memperbarui profil');
  return { ok: true, user: auth.publicUser(get('SELECT * FROM users WHERE id = ?', u.id)) };
}

async function changePassword(ctx) {
  auth.requireAuth(ctx);
  const b = ctx.body || {};
  const current = String(b.current_password || '');
  const next = String(b.new_password || '');
  if (!verifyPassword(current, ctx.user.password_hash)) throw badRequest('Password lama tidak sesuai.');
  if (next.length < 8) throw badRequest('Password baru minimal 8 karakter.');
  if (passwordStrength(next).score < 2) throw badRequest('Password baru terlalu lemah, campurkan huruf & angka.');

  run('UPDATE users SET password_hash = ?, updated_at = ?, last_login_at = ? WHERE id = ?',
    hashPassword(next), nowIso(), nowIso(), ctx.user.id);
  // Putuskan sesi lain, tahan sesi ini
  auth.destroyUserSessions(ctx.user.id, require('../lib/security').hashToken(ctx.token));
  auth.log(ctx, 'password_change', 'user', ctx.user.id, 'Ganti password');
  return { ok: true, message: 'Password berhasil diubah. Sesi lain telah dihapus.' };
}
/** Daftarkan rute autentikasi ke router */
function register(router) {
  router.post('/api/auth/register', register_, { csrf: true });
  router.post('/api/auth/login', login, { csrf: true });
  router.post('/api/auth/logout', logout, { csrf: true });
  router.get('/api/auth/me', me);
  router.put('/api/auth/profile', updateProfile, { csrf: true, auth: true });
  router.post('/api/auth/password', changePassword, { csrf: true, auth: true });
  router.post('/api/auth/newsletter', subscribeNewsletter, { csrf: true });
}

async function subscribeNewsletter(ctx) {
  const email = str(ctx.body.email).toLowerCase();
  if (!isEmail(email)) throw badRequest('Format email tidak valid.');
  const exists = get('SELECT id FROM newsletter_subscribers WHERE email = ? COLLATE NOCASE', email);
  if (!exists) {
    run('INSERT INTO newsletter_subscribers(email, created_at) VALUES(?,?)', email, nowIso());
    auth.log(ctx, 'newsletter', 'subscriber', email, email);
  }
  return { ok: true, message: exists ? 'Email sudah terdaftar.' : 'Terima kasih, Anda berhasil berlangganan!' };
}

module.exports = { register, login, logout, me, updateProfile, changePassword, publicSettings, subscribeNewsletter };
