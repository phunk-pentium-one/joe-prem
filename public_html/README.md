# 🖨️ KAOS INK - Website UMKM Sablon

Website lengkap untuk usaha sablon kaos dengan fitur toko online, dashboard admin, dan sistem pembukuan.

## 📋 Cara Menjalankan (LENGKAP)

### Langkah 1: Install Node.js

**Node.js BELUM terinstall di komputer Anda!**

1. **Download Node.js**:
   - Buka browser (Chrome/Edge)
   - Kunjungi: **https://nodejs.org/**
   - Klik tombol hijau **"22.x.x LTS"** (Recommended)
   - Tunggu download selesai

2. **Install Node.js**:
   - Buka file `node-v22.x.x-x64.msi` yang sudah didownload
   - Klik **Next** > **Next** > **Install**
   - Tunggu sampai selesai
   - Klik **Finish**

3. **Restart Command Prompt**:
   - **TUTUP** semua Command Prompt yang terbuka
   - Buka Command Prompt **BARU** (tekan `Windows + R`, ketik `cmd`, Enter)

### Langkah 2: Jalankan Website

**Cara 1 - Pakai Script Otomatis (MUDAH)**:
```cmd
cd c:\Users\bdstd\joe-prem\public_html
MULAI.bat
```

**Cara 2 - Manual**:
```cmd
cd c:\Users\bdstd\joe-prem\public_html
npm start
```

### Langkah 3: Buka di Browser

Setelah server jalan, buka browser dan kunjungi:

- **Toko Online**: http://localhost:3000
- **Dashboard Admin**: http://localhost:3000/admin

### Langkah 4: Login

**Akun Admin**:
- Email: `admin@kaosink.id`
- Password: `Admin123!`

**Akun Member (contoh)**:
- Email: `budi@example.com`
- Password: `Member123!`

---

## 🎯 Fitur Website

### 🛒 Toko Online (Untuk Pelanggan)
- ✅ Beranda dengan produk unggulan
- ✅ Katalog produk dengan filter & pencarian
- ✅ Detail produk dengan galeri foto
- ✅ Keranjang belanja
- ✅ Checkout & pembayaran
- ✅ Lacak pesanan
- ✅ Custom order (pesan desain sendiri)
- ✅ Akun member (riwayat pesanan, profil)

### 📊 Dashboard Admin
- ✅ Statistik penjualan
- ✅ Manajemen produk (tambah/edit/hapus)
- ✅ Manajemen pesanan
- ✅ Manajemen pengguna
- ✅ Laporan keuangan
- ✅ Pengaturan toko

### 💰 Sistem Pembukuan
- ✅ Pencatatan transaksi otomatis
- ✅ Laporan laba/rugi
- ✅ Arus kas
- ✅ Manajemen piutang
- ✅ Export ke CSV

---

## 🛠️ Teknologi

- **Backend**: Node.js (zero-dependency, tanpa library eksternal)
- **Database**: SQLite (file-based, tidak perlu install database server)
- **Frontend**: HTML + CSS + JavaScript murni (vanilla)
- **Keamanan**: CSRF protection, session management, password hashing

---

## 📁 Struktur Folder

```
public_html/
├── server/          # Backend (Node.js)
│   ├── index.js     # Server utama
│   ├── config.js    # Konfigurasi
│   ├── schema.js    # Database schema
│   ├── lib/         # Library (auth, db, finance, dll)
│   ├── routes/      # API routes
│   └── data/        # Database & seed data
├── public/          # Frontend (HTML/CSS/JS)
│   ├── index.html   # Halaman toko
│   ├── admin.html   # Dashboard admin
│   ├── css/         # Stylesheet
│   ├── js/          # JavaScript
│   └── img/         # Gambar
├── tools/           # Script testing
├── MULAI.bat        # Script untuk menjalankan server
└── README.md        # File ini
```

---

## ❓ Troubleshooting

### Error: "node is not recognized"
**Solusi**: Node.js belum terinstall. Lihat **Langkah 1** di atas.

### Error: "Cannot find module"
**Solusi**: Pastikan Anda berada di folder `public_html` saat menjalankan `npm start`.

### Port 3000 sudah dipakai
**Solusi**: Ubah port dengan set environment variable:
```cmd
set PORT=3001
npm start
```
Lalu buka http://localhost:3001

### Database error
**Solusi**: Hapus file database dan restart:
```cmd
del data\app.db
npm start
```
Database akan dibuat ulang dengan data contoh.

---

## 📞 Kontak & Bantuan

Jika ada pertanyaan atau masalah, silakan hubungi tim development.

---

## 📄 Lisensi

MIT License - Bebas digunakan untuk usaha UMKM

---

**Selamat menggunakan Kaos Ink! 🎉**
