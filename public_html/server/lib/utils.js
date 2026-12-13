'use strict';
/**
 * Utilitas umum: error HTTP, format rupiah/angka, tanggal, validasi, CSV, pagination.
 */

class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const badRequest = (msg, details) => new HttpError(400, msg, details);
const unauthorized = (msg = 'Silakan login terlebih dahulu.') => new HttpError(401, msg);
const forbidden = (msg = 'Anda tidak punya akses ke bagian ini.') => new HttpError(403, msg);
const notFound = (msg = 'Data tidak ditemukan.') => new HttpError(404, msg);
const conflict = (msg) => new HttpError(409, msg);

/* --------------------------- Angka & Rupiah ---------------------------- */

/** Bulatkan ke rupiah penuh (menghindari sisa error floating point) */
function money(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function formatRupiah(value, withSymbol = true) {
  const n = money(value);
  return `${n < 0 ? '-' : ''}${withSymbol ? 'Rp' : ''}${Math.abs(n).toLocaleString('id-ID')}`;
}

function formatNumber(value, digits = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function formatPercent(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0%';
  return `${n.toLocaleString('id-ID', { maximumFractionDigits: digits })}%`;
}

/** Versi ringkas untuk label grafik: 1,2 jt / 45 rb */
function compactNumber(value) {
  const n = Number(value) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e9) return sign + trimZero(abs / 1e9) + ' M';
  if (abs >= 1e6) return sign + trimZero(abs / 1e6) + ' jt';
  if (abs >= 1e3) return sign + Math.round(abs / 1e3) + ' rb';
  return sign + Math.round(abs);
}
function trimZero(n) {
  return (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');
}

/* ------------------------------ Tanggal ------------------------------ */

const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const pad2 = (n) => String(n).padStart(2, '0');

function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') { const d = new Date(value); return Number.isNaN(d.getTime()) ? null : d; }
  const s = String(value || '').trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function ymd(value = new Date()) {
  const d = toDate(value) || new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function monthKey(value = new Date()) { return ymd(value).slice(0, 7); }

function formatDate(value, style = 'short') {
  const d = toDate(value);
  if (!d) return '-';
  if (style === 'full') return `${DAYS_ID[d.getDay()]}, ${d.getDate()} ${MONTHS_ID[d.getMonth()]} ${d.getFullYear()}`;
  if (style === 'slash') return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS_ID[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
}

function formatDateTime(value) {
  const d = toDate(value);
  if (!d) return '-';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function timeAgo(value) {
  const d = toDate(value);
  if (!d) return '-';
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return 'baru saja';
  if (diff < 3600) return `${Math.floor(diff / 60)} menit lalu`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} jam lalu`;
  if (diff < 2592000) return `${Math.floor(diff / 86400)} hari lalu`;
  if (diff < 31536000) return `${Math.floor(diff / 2592000)} bulan lalu`;
  return `${Math.floor(diff / 31536000)} tahun lalu`;
}

function addDays(value, days) {
  const d = toDate(value) || new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12, 0, 0);
}

function daysBetween(a, b) {
  const d1 = toDate(a), d2 = toDate(b);
  if (!d1 || !d2) return 0;
  return Math.round((new Date(d1.getFullYear(), d1.getMonth(), d1.getDate(), 12)
    - new Date(d2.getFullYear(), d2.getMonth(), d2.getDate(), 12)) / 86400000) * -1;
}

/** Daftar 'YYYY-MM' n bulan terakhir, urut terlama -> terbaru */
function lastMonths(n = 6, from = new Date()) {
  const base = toDate(from) || new Date();
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
    out.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
  }
  return out;
}

/** Daftar 'YYYY-MM-DD' n hari terakhir, urut terlama -> terbaru */
function lastDays(n = 30, from = new Date()) {
  const base = toDate(from) || new Date();
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(ymd(addDays(base, -i)));
  return out;
}

function monthLabel(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
  if (!m) return key;
  return `${MONTHS_ID[+m[2] - 1].slice(0, 3)} ${m[1]}`;
}

function dayLabel(dmy) {
  const d = toDate(dmy);
  return d ? `${d.getDate()} ${MONTHS_ID[d.getMonth()].slice(0, 3)}` : dmy;
}

/* ------------------------- Validasi input ------------------------- */

function isBlank(v) {
  return v === null || v === undefined || String(v).trim() === '';
}
function str(value, fallback = '') {
  if (value === null || value === undefined) return fallback;
  const s = String(value).trim();
  return s === '' ? fallback : s;
}
function text(value, max = 255, fallback = '') {
  return str(value, fallback).slice(0, max);
}
function clean(value, max = 255, fallback = '') {
  return text(value, max, fallback).replace(/[<>]/g, '');
}
function num(value, fallback = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(String(value).replace(/[^\d.\-]/g, ''));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, n);
}
function intIn(value, allowed, fallback) {
  const n = parseInt(value, 10);
  return allowed.includes(n) ? n : fallback;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
function isEmail(v) { return EMAIL_RE.test(String(v || '').trim()); }
const PHONE_RE = /^[+]?[\d][\d\s\-()]{6,17}$/;
function isPhone(v) { return PHONE_RE.test(String(v || '').trim()); }

/** Normalisasi nomor WA ke format 62xxxx (angka saja) */
function normalizePhone(v) {
  let s = String(v || '').replace(/\D/g, '');
  if (s.startsWith('0')) s = '62' + s.slice(1);
  else if (s.startsWith('8')) s = '62' + s;
  return s.slice(0, 16);
}

/** Kumpulkan error -> { field: pesan }; kosong berarti valid */
function validate(rules, data) {
  const errors = {};
  for (const [field, checks] of Object.entries(rules)) {
    for (const [test, message] of checks) {
      if (!test(data[field], data)) { errors[field] = message; break; }
    }
  }
  return errors;
}

/* ---------------------------- Pagination ---------------------------- */

/** Hitung total baris dari query, lalu hitung offset yang aman */
function paginate(query, params, { page = 1, per = 12, max = 100 } = {}) {
  const { all } = require('./db');
  const rows = all(`SELECT COUNT(*) AS c FROM (${query})`, ...params);
  const total = rows.length ? Number(rows[0].c) || 0 : 0;
  const size = Math.min(max, Math.max(1, parseInt(per, 10) || per));
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, parseInt(page, 10) || 1), pages);
  return { page: current, per: size, total, pages, offset: (current - 1) * size };
}

/* -------------------------------- CSV -------------------------------- */

/** Bangun CSV dengan pemisah ';' (ramah Excel locale Indonesia) */
function toCsv(rows, columns) {
  const cols = columns || (rows.length ? Object.keys(rows[0]) : []);
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [cols.join(';')];
  for (const r of rows) lines.push(cols.map((c) => esc(r[c] && r[c].value !== undefined ? r[c].value : r[c])).join(';'));
  return '\ufeff' + lines.join('\r\n');
}

/** Bulatkan nominal ke bawah kelipatan seribu (Rp9.750 -> Rp9.000) */
function roundDownRibu(value, on = true) {
  const n = money(value);
  return on ? Math.floor(n / 1000) * 1000 : n;
}

/** Inisial nama untuk avatar: 'Budi Santoso' -> 'BS' */
function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0].toUpperCase()).join('') || '?';
}

/** Warna avatar deterministik dari string */
function colorFrom(str) {
  const palette = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#8b5cf6', '#ef4444', '#3b82f6'];
  let h = 0;
  for (const ch of String(str || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

/** Nomor invoice otomatis: INV-20261213-0007 */
function invoiceNumber(seq, date = new Date()) {
  return `INV-${ymd(date).replace(/-/g, '')}-${String(seq).padStart(4, '0')}`;
}

/** Kode pesanan: SKT-XXXXXX */
function orderCode(date = new Date()) {
  const crypto = require('crypto');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (const b of crypto.randomBytes(6)) out += alphabet[b % alphabet.length];
  return `SKT-${out}`;
}

/** Parse JSON aman */
function parseJsonSafe(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch (_) { return fallback; }
}

module.exports = {
  HttpError, badRequest, unauthorized, forbidden, notFound, conflict,
  money, formatRupiah, formatNumber, formatPercent, compactNumber,
  MONTHS_ID, DAYS_ID, toDate, ymd, monthKey, formatDate, formatDateTime, timeAgo,
  addDays, daysBetween, lastMonths, lastDays, monthLabel, dayLabel,
  isBlank, str, text, clean, num, intIn, isEmail, isPhone, normalizePhone, validate,
  paginate, toCsv, roundDownRibu, initials, colorFrom, invoiceNumber, orderCode, parseJsonSafe
};

