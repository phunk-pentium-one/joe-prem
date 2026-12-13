// Skrip verifikasi cepat (dijalankan: node tools/check.js)
process.chdir(require('path').join(__dirname, '..'));
require('../server/schema').migrate();
const { all, get } = require('../server/lib/db');
const tables = all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
console.log('TABLES(' + tables.length + '):', tables.map((r) => r.name).join(', '));
const idx = all("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%'");
console.log('INDEXES(' + idx.length + '):', idx.length);
console.log('user_version:', Object.values(get('PRAGMA user_version'))[0]);
console.log('integrity:', Object.values(get('PRAGMA integrity_check'))[0]);
