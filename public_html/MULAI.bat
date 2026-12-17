@echo off
echo.
echo ========================================
echo   KAOS INK - Website UMKM Sablon
echo ========================================
echo.

:: Cek apakah Node.js sudah terinstall
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js belum terinstall!
    echo.
    echo Cara install:
    echo 1. Buka browser, kunjungi: https://nodejs.org/
    echo 2. Download versi LTS (tombol hijau)
    echo 3. Install file .msi yang didownload
    echo 4. Restart Command Prompt ini
    echo.
    echo Tekan tombol apa saja untuk membuka website Node.js...
    pause >nul
    start https://nodejs.org/
    exit /b 1
)

:: Tampilkan versi Node.js
echo [OK] Node.js terinstall:
node --version
echo.

:: Jalankan server
echo Memulai server...
echo.
node server\index.js

pause
