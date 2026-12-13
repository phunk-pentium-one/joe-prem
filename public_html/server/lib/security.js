'use strict';
/**
 * Utilitas keamanan: hashing password (scrypt), token acak, CSRF, sanitasi.
 */
const crypto = require('crypto');

const SCRYPT_KEYLEN = 64;
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** Hash password menjadi format "scrypt$<saltHex>$<hashHex>" */
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN, SCRYPT_OPTS);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

/** Verifikasi password dengan perbandingan konstan */
function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (!salt.length || !expected.length) return false;
  const actual = crypto.scryptSync(String(password), salt, expected.length, SCRYPT_OPTS);
  return crypto.timingSafeEqual(actual, expected);
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** SHA-256 hex dari token (untuk menyimpan session di DB, bukan token mentah) */
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

const STRENGTH_LABELS = ['Sangat lemah', 'Lemah', 'Cukup', 'Kuat', 'Sangat kuat'];
/** Skor 0..4 + label untuk indikator kekuatan password */
function passwordStrength(pw) {
  let score = 0;
  const s = String(pw || '');
  if (s.length >= 8) score++;
  if (s.length >= 12) score++;
  if (/[a-z]/.test(s) && /[A-Z]/.test(s)) score++;
  if (/\d/.test(s)) score++;
  if (/[^A-Za-z0-9]/.test(s)) score++;
  score = Math.min(4, score);
  return { score, label: STRENGTH_LABELS[score], ok: s.length >= 8 };
}

/** Escape HTML untuk mencegah XSS saat menyisipkan teks user ke DOM */
function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Normalisasi string untuk pencocokan pencarian */
function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

module.exports = {
  hashPassword,
  verifyPassword,
  randomToken,
  hashToken,
  passwordStrength,
  escapeHtml,
  slugify
};
