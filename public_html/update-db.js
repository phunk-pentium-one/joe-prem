const { run, all, get } = require('./server/lib/db');

console.log('Updating database to PHUNK INK...');

// Update settings
run("UPDATE settings SET value = 'PHUNK INK' WHERE key = 'NAMA_TOKO'");
run("UPDATE settings SET value = 'Sablon DTF Premium, Cetak Apa Saja' WHERE key = 'TAGLINE'");
run("UPDATE settings SET value = 'BCA 1234567890 a.n. PHUNK INK' WHERE key = 'REKENING_BANK'");
run("UPDATE settings SET value = 'phunkink.id' WHERE key = 'SOCIAL_IG'");
run("UPDATE settings SET value = '@phunkink' WHERE key = 'SOCIAL_TIKTOK'");
run("UPDATE settings SET value = 'PHUNK INK sablon' WHERE key = 'SOCIAL_FB'");

// Update admin - handle both cases
const adminKaos = get("SELECT * FROM users WHERE email = 'admin@kaosink.id'");
const adminPhunk = get("SELECT * FROM users WHERE email = 'admin@phunkink.id'");

if (adminKaos && !adminPhunk) {
  // Only kaosink exists, update it
  run("UPDATE users SET name = 'Admin PHUNK INK', email = 'admin@phunkink.id' WHERE email = 'admin@kaosink.id'");
  console.log('Updated admin@kaosink.id -> admin@phunkink.id');
} else if (adminKaos && adminPhunk) {
  // Both exist, delete the old one
  run("DELETE FROM users WHERE email = 'admin@kaosink.id'");
  console.log('Removed duplicate admin@kaosink.id');
} else if (!adminPhunk) {
  console.log('No admin account found');
} else {
  console.log('Admin account already updated');
}

console.log('Database updated successfully!');
console.log('\nUpdated settings:');
const settings = all("SELECT key, value FROM settings WHERE key IN ('NAMA_TOKO','TAGLINE','REKENING_BANK','SOCIAL_IG','SOCIAL_TIKTOK','SOCIAL_FB')");
settings.forEach(s => console.log(`  ${s.key}: ${s.value}`));

console.log('\nAdmin account:');
const admin = all("SELECT name, email, role FROM users WHERE role = 'admin'");
admin.forEach(a => console.log(`  ${a.name} (${a.email})`));
