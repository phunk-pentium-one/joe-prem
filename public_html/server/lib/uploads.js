'use strict';
/**
 * Penyimpanan file upload: validasi ekstensi + ukuran, nama file acak,
 * penulisan aman ke folder uploads, dan penghapusan file.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('../config');
const { badRequest, notFound } = require('./utils');

function extOf(filename) {
  return path.extname(String(filename || '')).toLowerCase().replace(/^\./, '');
}

/** Tanda magic (byte pertama) untuk menolak file yang menyamar */
const SIGNATURES = [
  { ext: ['jpg', 'jpeg'], test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: ['png'], test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { ext: ['gif'], test: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 },
  { ext: ['pdf'], test: (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 },
  { ext: ['zip'], test: (b) => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05) },
  { ext: ['webp'], test: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 }
];

function looksLegit(ext, buffer) {
  const rule = SIGNATURES.find((r) => r.ext.includes(ext));
  if (!rule) return true; // svg/ai/psd/cdr/txt: tanpa cek signature
  if (buffer.length < 4) return false;
  return rule.test(buffer);
}

/**
 * Simpan satu file hasil parse multipart.
 * @returns {{ abs:string, path:string, url:string, filename:string, size:number }}
 */
function saveUpload(file, subdir = 'products', allowedExt = cfg.UPLOAD_EXT_ALLOWED, maxBytes = cfg.MAX_UPLOAD_BYTES) {
  if (!file || !file.data || !file.data.length) throw badRequest('File tidak terbaca (kosong).');
  if (file.size > maxBytes) {
    throw badRequest(`Ukuran "${file.filename}" melebihi batas ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  }
  const ext = extOf(file.filename);
  if (!ext) throw badRequest('File harus memiliki ekstensi yang jelas.');
  if (!allowedExt.includes(ext)) {
    throw badRequest(`Format .${ext} tidak diizinkan. Gunakan: ${allowedExt.join(', ')}`);
  }
  if (!looksLegit(ext, file.data)) {
    throw badRequest(`Isi file "${file.filename}" tidak sesuai format .${ext}.`);
  }

  const dir = path.join(cfg.DIRS.UPLOADS, subdir);
  fs.mkdirSync(dir, { recursive: true });

  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(6).toString('hex');
  const safeBase = path.basename(String(file.filename).replace(/[^\w.\-]+/g, '_').slice(0, 60) || 'file', path.extname(String(file.filename)));
  const storedName = `${stamp}-${rand}-${safeBase || 'file'}.${ext}`;
  const abs = path.join(dir, storedName);

  fs.writeFileSync(abs, file.data);

  return {
    abs,
    path: `uploads/${subdir}/${storedName}`,
    url: `/uploads/${subdir}/${storedName}`,
    filename: file.filename,
    size: file.size
  };
}

/** Simpan semua file pada field tertentu */
function saveUploads(files, field, subdir, allowedExt, maxBytes) {
  const list = (files || []).filter((f) => f.field === field && f.data && f.data.length);
  return list.map((f) => saveUpload(f, subdir, allowedExt, maxBytes));
}

/** Hapus file berdasarkan path relatif 'uploads/...' (aman terhadap traversal) */
function deleteUpload(relPath) {
  if (!relPath || typeof relPath !== 'string') return false;
  const norm = relPath.replace(/^\//, '');
  if (!norm.startsWith('uploads/')) return false;
  const abs = path.join(cfg.ROOT, norm);
  if (!abs.startsWith(path.join(cfg.ROOT, 'uploads'))) return false;
  try {
    if (fs.existsSync(abs)) { fs.unlinkSync(abs); return true; }
  } catch (_) { /* abaikan */ }
  return false;
}

/** Baca file untuk dikirim sebagai download/preview */
function readUpload(relPath) {
  const norm = String(relPath || '').replace(/^\//, '');
  if (!norm.startsWith('uploads/')) throw notFound('File tidak ditemukan.');
  const abs = path.join(cfg.ROOT, norm);
  if (!abs.startsWith(path.join(cfg.ROOT, 'uploads')) || !fs.existsSync(abs)) {
    throw notFound('File tidak ditemukan.');
  }
  return abs;
}

module.exports = { saveUpload, saveUploads, deleteUpload, readUpload, extOf, looksLegit };

