// Uji parser multipart: node tools/test-multipart.js
const m = require('../server/lib/multipart');
const B = '----boundary123';
const CRLF = '\r\n';
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7]);
const txt = Buffer.from('isi teks biasa', 'utf8');

const parts = [];
parts.push(Buffer.from(`--${B}${CRLF}Content-Disposition: form-data; name="nama"${CRLF}${CRLF}Budi Santoso${CRLF}`, 'binary'));
parts.push(Buffer.from(`--${B}${CRLF}Content-Disposition: form-data; name="ukuran[]"${CRLF}${CRLF}M${CRLF}`, 'binary'));
parts.push(Buffer.from(`--${B}${CRLF}Content-Disposition: form-data; name="ukuran[]"${CRLF}${CRLF}L${CRLF}`, 'binary'));
parts.push(Buffer.from(`--${B}${CRLF}Content-Disposition: form-data; name="foto"; filename="desain baru.png"${CRLF}Content-Type: image/png${CRLF}${CRLF}`, 'binary'));
parts.push(png);
parts.push(Buffer.from(`${CRLF}`, 'binary'));
parts.push(Buffer.from(`--${B}${CRLF}Content-Disposition: form-data; name="berkas"; filename="notes.txt"${CRLF}Content-Type: text/plain${CRLF}${CRLF}`, 'binary'));
parts.push(txt);
parts.push(Buffer.from(`${CRLF}--${B}--${CRLF}`, 'binary'));

const buf = Buffer.concat(parts);
const out = m.parseMultipart(buf, B);

console.log('fields:', JSON.stringify(out.fields));
console.log('files :', out.files.map((f) => `${f.field}|${f.filename}|${f.size}b|${f.data.toString('hex')}`));

const ok =
  out.fields.nama === 'Budi Santoso' &&
  Array.isArray(out.fields.ukuran) && out.fields.ukuran.join(',') === 'M,L' &&
  out.files.length === 2 &&
  Buffer.compare(out.files[0].data, png) === 0 &&
  out.files[0].filename === 'desain baru.png' &&
  Buffer.compare(out.files[1].data, txt) === 0;
console.log(ok ? 'MULTIPART: PASS' : 'MULTIPART: FAIL');
process.exit(ok ? 0 : 1);
