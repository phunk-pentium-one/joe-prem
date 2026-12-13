'use strict';
/**
 * Router HTTP minimal berbasis node:http (tanpa dependency).
 * - Parsing cookie, JSON, urlencoded, multipart
 * - Route dengan parameter (:id) + metode (GET/POST/PUT/PATCH/DELETE)
 * - Helper response (json, html, text, redirect, file, csv)
 * - Static file server dengan proteksi path traversal
 */
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const cfg = require('../config');
const { parseMultipart, extractBoundary } = require('./multipart');
const { HttpError, badRequest, payloadTooLarge } = (() => {
  const u = require('./utils');
  return {
    HttpError: u.HttpError,
    badRequest: u.badRequest,
    payloadTooLarge: (m) => new u.HttpError(413, m)
  };
})();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip'
};

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
  }
  return out;
}

function readBody(req, limit = cfg.MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > limit) {
        done = true;
        req.destroy();
        reject(payloadTooLarge('Ukuran file/data yang dikirim melebihi batas.'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => { if (!done) resolve(Buffer.concat(chunks)); });
    req.on('error', (err) => { if (!done) { done = true; reject(err); } });
  });
}

/* ----------------------------- Response ----------------------------- */

function makeResult(res) {
  let sent = false;
  const api = {
    get sent() { return sent; },
    headersSent: () => res.headersSent,
    setHeader(k, v) { res.setHeader(k, v); return api; },
    status(code) { res.statusCode = code; return api; },
    json(data, code) {
      if (code) res.statusCode = code;
      const body = Buffer.from(JSON.stringify(data), 'utf8');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Length', body.length);
      sent = true;
      res.end(body);
    },
    text(str, code = 200, type = 'text/plain; charset=utf-8') {
      res.statusCode = code;
      const body = Buffer.from(String(str), 'utf8');
      res.setHeader('Content-Type', type);
      res.setHeader('Content-Length', body.length);
      sent = true;
      res.end(body);
    },
    html(str, code = 200) { api.text(str, code, 'text/html; charset=utf-8'); },
    csv(csvText, filename = 'data.csv') {
      const body = Buffer.from(String(csvText), 'utf8');
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${String(filename).replace(/[^\w.\-]/g, '_')}"`);
      res.setHeader('Content-Length', body.length);
      sent = true;
      res.end(body);
    },
    redirect(location, code = 302) {
      res.statusCode = code;
      res.setHeader('Location', location);
      sent = true;
      res.end();
    },
    download(filePath, filename, contentType) {
      const ext = path.extname(filePath).toLowerCase();
      res.setHeader('Content-Type', contentType || MIME[ext] || 'application/octet-stream');
      if (filename) {
        res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/"/g, '')}"`);
      }
      sent = true;
      fs.createReadStream(filePath).pipe(res);
    },
    raw: res
  };
  return api;
}

/* ------------------------------ Router ------------------------------ */

class Router {
  constructor() {
    this.routes = [];
    this.middlewares = [];
  }
  use(fn) { this.middlewares.push(fn); return this; }
  add(method, pattern, handler, options = {}) {
    const keys = [];
    const regexSrc = pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/:(\w+)/g, (_, key) => { keys.push(key); return '([^/]+)'; })
      .replace(/\*/g, '(.*)');
    this.routes.push({
      method,
      regex: new RegExp('^' + regexSrc + '/?$'),
      keys,
      handler,
      options
    });
    return this;
  }
  get(p, h, o) { return this.add('GET', p, h, o); }
  post(p, h, o) { return this.add('POST', p, h, o); }
  put(p, h, o) { return this.add('PUT', p, h, o); }
  patch(p, h, o) { return this.add('PATCH', p, h, o); }
  delete(p, h, o) { return this.add('DELETE', p, h, o); }

  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = r.regex.exec(pathname);
      if (!m) continue;
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
    return null;
  }

  /** Cari rute yang cocok untuk path yang sama (metode lain) -> 405 */
  pathExists(pathname) {
    return this.routes.some((r) => r.regex.test(pathname));
  }
}

/* --------------------------- Body parsing --------------------------- */

async function parseBody(req, ctx) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') return;

  const type = String(req.headers['content-type'] || '');
  const raw = await readBody(req);
  ctx.rawBody = raw;

  if (type.startsWith('application/json')) {
    if (!raw.length) { ctx.body = {}; return; }
    try {
      ctx.body = JSON.parse(raw.toString('utf8'));
    } catch (_) {
      throw badRequest('Format JSON tidak valid.');
    }
    return;
  }

  if (type.startsWith('multipart/form-data')) {
    const boundary = extractBoundary(type);
    if (!boundary) throw badRequest('Header multipart tidak memiliki boundary.');
    const parsed = parseMultipart(raw, boundary);
    ctx.fields = parsed.fields;
    ctx.files = parsed.files;
    ctx.body = parsed.fields;
    return;
  }

  if (type.startsWith('application/x-www-form-urlencoded')) {
    const params = new URLSearchParams(raw.toString('utf8'));
    const obj = {};
    for (const [k, v] of params) {
      if (k in obj) obj[k] = Array.isArray(obj[k]) ? [...obj[k], v] : [obj[k], v];
      else obj[k] = v;
    }
    ctx.body = obj;
    return;
  }

  ctx.body = {};
}

/* ---------------------------- Static files ---------------------------- */

/** Amankan path terhadap path traversal; kembalikan null bila licik */
function safeJoin(baseDir, urlPath) {
  const decoded = (() => { try { return decodeURIComponent(urlPath); } catch (_) { return urlPath; } })();
  const cleanPath = decoded.replace(/\0/g, '').replace(/^\/+/, '');
  const full = path.resolve(path.join(baseDir, cleanPath));
  const base = path.resolve(baseDir);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

function serveStatic(res, baseDir, urlPath, opts = {}) {
  const full = safeJoin(baseDir, urlPath);
  if (!full) return send404(res);
  let stat;
  try { stat = fs.statSync(full); } catch (_) { return send404(res); }
  if (stat.isDirectory()) {
    const index = path.join(full, 'index.html');
    if (fs.existsSync(index)) return sendFile(res, index, opts);
    return send404(res);
  }
  return sendFile(res, full, opts);
}

function sendFile(res, filePath, opts = {}) {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
  const headers = {
    'Content-Type': type,
    'Content-Length': stat.size,
    ETag: etag
  };
  headers['Cache-Control'] = opts.cache || (ext === '.html' ? 'no-cache' : 'public, max-age=3600');
  if (opts.download) {
    headers['Content-Disposition'] = `attachment; filename="${opts.download}"`;
  }
  if (opts.ifNoneMatch && opts.ifNoneMatch === etag) {
    res.statusCode = 304;
    res.end();
    return;
  }
  for (const [k, v] of Object.entries(headers)) res.raw.setHeader(k, v);
  res.raw.statusCode = opts.status || res.raw.statusCode || 200;
  fs.createReadStream(filePath).pipe(res.raw);
}

function send404(res) {
  res.status(404).text('404 — Tidak ditemukan');
}

module.exports = {
  Router, MIME, parseCookies, readBody, parseBody, makeResult,
  serveStatic, sendFile, send404, safeJoin
};


