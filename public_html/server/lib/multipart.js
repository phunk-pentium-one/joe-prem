'use strict';
/**
 * Parser multipart/form-data berbasis Buffer, tanpa dependency eksternal.
 * Mendukung field teks + beberapa file (input `files[]`).
 */

/** Ambil nilai boundary dari header Content-Type */
function extractBoundary(contentType) {
  const m = /boundary\s*=\s*("?)([^";]+)\1/i.exec(String(contentType || ''));
  return m ? m[2] : null;
}

/** Bersihkan nama file: buang path, spasi, dan karakter berbahaya */
function sanitizeFilename(name) {
  let n = String(name || 'file').replace(/\\/g, '/');
  n = n.slice(n.lastIndexOf('/') + 1);
  n = n.replace(/[^\w.\-\u00C0-\u024F ]+/g, '_').trim();
  return n || 'file';
}

/**
 * Parse buffer multipart menjadi { fields, files }.
 * fields: { nama: string | string[] }
 * files : [{ field, filename, contentType, data: Buffer, size }]
 */
function parseMultipart(buffer, boundary) {
  const fields = Object.create(null);
  const files = [];
  const delim = Buffer.from('--' + boundary);
  const len = buffer.length;
  let pos = buffer.indexOf(delim);

  while (pos !== -1) {
    pos += delim.length;

    // Penanda akhir: "--"
    if (buffer[pos] === 0x2d && buffer[pos + 1] === 0x2d) break;

    // Lewati CRLF pemisah
    while (buffer[pos] === 0x0d || buffer[pos] === 0x0a) pos++;
    if (pos >= len) break;

    const headerEnd = buffer.indexOf('\r\n\r\n', pos);
    if (headerEnd === -1) break;
    const rawHeaders = buffer.slice(pos, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;

    const next = buffer.indexOf(delim, bodyStart);
    const partEnd = next === -1 ? len : next;

    let part = buffer.slice(bodyStart, partEnd);
    // Buang CRLF penutup bagian
    if (part.length >= 2 && part[part.length - 2] === 0x0d && part[part.length - 1] === 0x0a) {
      part = part.slice(0, part.length - 2);
    }

    const nameM = /name\s*=\s*("([^"]*)"|([^;"]*))/i.exec(rawHeaders);
    const fileM = /filename\s*=\s*("([^"]*)"|([^;"]*))/i.exec(rawHeaders);
    const typeM = /content-type\s*:\s*([^\r\n;]+)/i.exec(rawHeaders);
    const rawField = nameM ? String(nameM[2] !== undefined ? nameM[2] : nameM[3]).trim() : '';
    if (!rawField) { pos = next; continue; }

    const isArrayField = /\[\]$/.test(rawField);
    const field = rawField.replace(/\[\]$/, '');

    if (fileM) {
      const filename = sanitizeFilename(fileM[2] !== undefined ? fileM[2] : fileM[3]);
      const isEmpty = filename === '' && part.length === 0;
      if (!isEmpty) {
        files.push({
          field,
          filename,
          contentType: (typeM ? typeM[1] : 'application/octet-stream').trim(),
          data: part,
          size: part.length
        });
      }
    } else {
      const value = part.toString('utf8');
      if (isArrayField) {
        if (!Array.isArray(fields[field])) fields[field] = fields[field] ? [fields[field]] : [];
        fields[field].push(value);
      } else if (field in fields) {
        if (!Array.isArray(fields[field])) fields[field] = [fields[field]];
        fields[field].push(value);
      } else {
        fields[field] = value;
      }
    }
    pos = next;
  }

  return { fields, files };
}

module.exports = { parseMultipart, extractBoundary, sanitizeFilename };
