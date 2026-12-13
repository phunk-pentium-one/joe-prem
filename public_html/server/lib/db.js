'use strict';
/**
 * Lapisan database: node:sqlite (bawaan Node >= 22.5), tanpa dependency eksternal.
 * Menyediakan helper all/get/run/exec dan transaksi yang aman (rollback otomatis).
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const cfg = require('../config');

fs.mkdirSync(cfg.DIRS.DATA, { recursive: true });
fs.mkdirSync(cfg.DIRS.UPLOADS, { recursive: true });
for (const sub of ['products', 'payments', 'designs']) {
  fs.mkdirSync(path.join(cfg.DIRS.UPLOADS, sub), { recursive: true });
}

const db = new DatabaseSync(cfg.DIRS.DB);

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 5000');
db.exec('PRAGMA synchronous = NORMAL');

const stmtCache = new Map();
function prepare(sql) {
  let st = stmtCache.get(sql);
  if (!st) {
    st = db.prepare(sql);
    stmtCache.set(sql, st);
  }
  return st;
}

/** Semua baris hasil query */
function all(sql, ...params) {
  return prepare(sql).all(...normParams(params));
}
/** Satu baris hasil query */
function get(sql, ...params) {
  return prepare(sql).get(...normParams(params));
}
/** Insert/update/delete -> { changes, lastInsertRowid } */
function run(sql, ...params) {
  return prepare(sql).run(...normParams(params));
}
/** Eksekusi DDL / multi statement */
function exec(sql) {
  return db.exec(sql);
}
function normParams(params) {
  return params.flat().map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
}

/**
 * Jalankan fungsi fn di dalam transaksi.
 * Re-entrant: panggilan bersarang memakai savepoint sehingga tidak error
 * saat sudah berada di dalam transaksi.
 */
let txDepth = 0;
function tx(fn) {
  if (txDepth > 0) {
    const name = `sp_${txDepth}_${Date.now() % 100000}`;
    txDepth++;
    try {
      db.exec(`SAVEPOINT ${name}`);
      const result = fn();
      db.exec(`RELEASE ${name}`);
      return result;
    } catch (err) {
      try { db.exec(`ROLLBACK TO ${name}`); } catch (_) { /* ignore */ }
      try { db.exec(`RELEASE ${name}`); } catch (_) { /* ignore */ }
      throw err;
    } finally {
      txDepth--;
    }
  }

  db.exec('BEGIN IMMEDIATE');
  txDepth = 1;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* sudah ter-rollback */ }
    throw err;
  } finally {
    txDepth = 0;
  }
}

const nowIso = () => new Date().toISOString();

/** Simpan/ambil setting key-value */
function setting(key, fallback = null) {
  const row = get('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}
function setSetting(key, value) {
  run(
    'INSERT INTO settings(key, value, updated_at) VALUES(?,?,?) ' +
    'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    key, String(value), nowIso()
  );
}
function allSettings() {
  const out = {};
  for (const r of all('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}

/** Helper: ambil satu kolom numerik */
function scalar(sql, ...params) {
  const row = get(sql, ...params);
  if (!row) return 0;
  const key = Object.keys(row)[0];
  return Number(row[key]) || 0;
}

module.exports = { db, all, get, run, exec, tx, setting, setSetting, allSettings, scalar, nowIso, cfg };
