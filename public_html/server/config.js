'use strict';
/**
 * Konfigurasi pusat aplikasi.
 * Semua nilai bisa dioverride lewat environment variable.
 */
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const env = (key, fallback) => {
  const v = process.env[key];
  return v === undefined || v === '' ? fallback : v;
};
const envInt = (key, fallback) => {
  const v = parseInt(env(key, ''), 10);
  return Number.isFinite(v) ? v : fallback;
};
const envBool = (key, fallback) => {
  const v = env(key, '');
  if (v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
};

module.exports = {
  ROOT,
  DIRS: {
    PUBLIC: path.join(ROOT, 'public'),
    DATA: path.join(ROOT, 'data'),
    UPLOADS: path.join(ROOT, 'uploads'),
    DB: path.join(ROOT, 'data', 'app.db')
  },
  PORT: envInt('PORT', 3000),
  HOST: env('HOST', '0.0.0.0'),

  /* Keamanan */
  SESSION_COOKIE: 'sablon_sid',
  CSRF_COOKIE: 'sablon_csrf',
  SESSION_TTL_DAYS: envInt('SESSION_TTL_DAYS', 30),
  MAX_BODY_BYTES: envInt('MAX_BODY_BYTES', 12 * 1024 * 1024), // 12 MB
  MAX_UPLOAD_BYTES: envInt('MAX_UPLOAD_BYTES', 8 * 1024 * 1024), // 8 MB / file
  ALLOWED_IMAGE_EXT: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg'],
  ALLOWED_DESIGN_EXT: ['jpg', 'jpeg', 'png', 'webp', 'pdf', 'ai', 'psd', 'cdr', 'svg'],
  LOGIN_MAX_ATTEMPTS: envInt('LOGIN_MAX_ATTEMPTS', 8),
  LOGIN_WINDOW_MIN: envInt('LOGIN_WINDOW_MIN', 15),

  /* Upload */
  UPLOAD_EXT_ALLOWED: [
    'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg', 'pdf', 'ai', 'psd', 'cdr',
    'zip', 'txt', 'csv'
  ],

  /* Bisnis default (bisa diubah dari Dashboard > Pengaturan) */
  DEFAULTS: {
    NAMA_TOKO: 'PHUNK INK',
    TAGLINE: 'Sablon DTF Premium, Cetak Apa Saja',
    ALAMAT: 'Jl. Kreatif No. 27, Bandung, Jawa Barat 40123',
    TELEPON: '0812-3456-7890',
    WHATSAPP: '6281234567890',
    EMAIL: 'halo@kaosink.id',
    REKENING_BANK: 'BCA 1234567890 a.n. PHUNK INK',
    ONGKIR_RATA: 15000,
    DISKON_MEMBER: 5,           // %
    MIN_ORDER_CUSTOM: 1,
    POTONGAN_RIBU: envBool('POTONGAN_RIBU', true),
    ADMIN_FEE_PCT: 0
  }
};
