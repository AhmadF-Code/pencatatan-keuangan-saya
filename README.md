# DompetKu — PWA Monitoring & Planning Keuangan (100% Offline)

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-2563eb?style=for-the-badge)](https://ahmadf-code.github.io/pencatatan-keuangan-saya/)
![Offline First](https://img.shields.io/badge/PWA-100%25%20Offline--First-059669?style=for-the-badge)
![Zero Dependencies](https://img.shields.io/badge/Stack-HTML%20%7C%20CSS%20%7C%20Vanilla%20JS-1d4ed8?style=for-the-badge)
![Privacy](https://img.shields.io/badge/Storage-Local%20IndexedDB-475569?style=for-the-badge)

**DompetKu** adalah Progressive Web App (PWA) mobile-first yang ringan untuk memantau arus uang bulanan, memisahkan pengeluaran **Wajib vs Jajan**, mengelola **Tabungan & Target**, membuat **Plan Terjadwal & Simulasi**, serta melacak **Pinjaman (Utang & Piutang)** — tanpa backend, tanpa login, dan seluruh data tersimpan **100% lokal di perangkatmu**.

---

## Preview Tampilan (Mobile-First UI)

![Preview UI DompetKu](./docs/preview.svg)

> **Coba langsung di HP / Browser:** 👉 [https://ahmadf-code.github.io/pencatatan-keuangan-saya/](https://ahmadf-code.github.io/pencatatan-keuangan-saya/)  
> Setelah terbuka di browser HP, pilih **Add to Home Screen / Install App** agar berjalan full-screen seperti aplikasi native dan tetap aktif meski tanpa sinyal.

---

## Fitur Lengkap

### 1. Dashboard & Kontrol Saldo (`Ringkas`)
- **Total Saldo Sekarang (Carry-Over):** Otomatis menjumlahkan sisa saldo bulan lalu + kas bulan berjalan (bisa diaktifkan/nonaktifkan di Pengaturan).
- **Total Akumulasi Tabungan:** Memisahkan tabungan dari pengeluaran/cost, lengkap dengan riwayat penarikan tabungan ke saldo agar selalu tahu alasan minus.
- **Limit Pengeluaran Harian:** Atur limit harian standar atau **limit khusus hari ini** (divalidasi otomatis agar tidak melebihi saldo saat ini).
- **Limit Budget per Kategori:** Pantau setiap pos pengeluaran dengan indikator **Aman**, **Mepet (≥ 80%)**, atau **Miss (Overbudget)**.
- **Perbandingan Bulan Lalu:** Otomatis menampilkan status **Lebih Hemat** atau **Lebih Boros** dibanding bulan sebelumnya.

### 2. Pencatatan Cepat (`+` & `Transaksi`)
- 3 tipe transaksi terpisah: **Pengeluaran** (*Wajib* / *Jajan*), **Tabungan** (*Setor Tabungan* / *Tarik ke Saldo* dengan alasan wajib diisi), dan **Pemasukan**.
- Format input nominal titik ribuan otomatis (`3.000.000`) dengan keyboard angka mobile (`inputmode="numeric"`).
- Pilihan kategori harian Indonesia yang lengkap & terpisah (*Bulanan Istri, Kasih Orang Tua, Sedekah, Pendidikan, Listrik, Air, Internet/WiFi, Pulsa, Kuota, Bensin, Parkir & Tol, Kopi, Cemilan, dll*) + bisa tambah kategori sendiri.
- Pencarian instan & filter berdasarkan jenis transaksi.

### 3. Perencanaan & Simulasi (`Rencana`)
- **Plan Terjadwal (Manual Realisasi):** Buat rencana pemasukan/pengeluaran untuk 1 tanggal atau berulang mingguan/harian (misal: *3× hari Minggu @ Rp 150.000*). Tidak mempengaruhi saldo sebelum kamu klik **Realisasi**, tetapi langsung menampilkan simulasi **Cukup / Minus** di halaman awal.
- **Simulasi Pengeluaran (Coretan / Sandbox):** Ruang uji coba bebas untuk mengetes kombinasi beberapa rencana pengeluaran/pemasukan (centang ON/OFF) tanpa menyentuh saldo asli.
- **Target Tabungan (Multiple Targets):** Kelola banyak target tabungan sekaligus dengan slider simulasi estimasi waktu tercapai.
- **Template Wajib Bulanan:** Simpan pos Pengeluaran Wajib maupun Tabungan Wajib agar otomatis muncul ulang tiap bulan dan bisa langsung diterapkan saat input Gaji.

### 4. Monitoring Utang & Piutang (`Pinjaman`)
- Menu terpisah dengan 2 halaman monitoring khusus: **Utang Saya** dan **Piutang (Orang Pinjam)**.
- **Carry-Over lintas bulan** sampai lunas, mendukung pembayaran cicilan sebagian (`25%`, `50%`, `Lunas`), riwayat pembayaran, serta sinkronisasi otomatis ke transaksi & saldo.

### 5. Laporan Interaktif (`Report`)
- Terbagi dalam 2 tab: **Pengeluaran** dan **Pemasukan** (lengkap dengan perbandingan pemasukan naik/turun vs bulan lalu).
- Filter rentang tanggal fleksibel: **Hari Ini**, **7 Hari**, **Bulan Ini**, **Tahun Ini**, atau **Custom**, plus **Filter per Kebutuhan / Kategori** (misal cek total bayar cicilan rumah selama 1 tahun).
- **Insight Otomatis**, **Donut Chart**, **Tren Harian Tap-to-Inspect** (sentuh batang tanggal di HP untuk lihat detail), dan **Drill-Down Kategori** (klik kategori untuk lihat daftar transaksinya).
- **Share langsung ke WhatsApp (`WA`)**, **Salin Ringkasan Teks**, dan **Export CSV**.

### 6. Privasi, Personalisasi & Offline-First
- **100% Lokal di Perangkat:** Semua data disimpan di **IndexedDB** browser kamu — tidak ada data yang dikirim ke server mana pun.
- **Backup & Restore JSON:** Export dan Import seluruh data kapan saja dari menu Pengaturan.
- **Personalisasi:** Custom **Nama Aplikasi**, **Nama Pengguna** (sapaan *"Hi, ..."* di halaman awal), **Tanggal Siklus Gajian (1–28)**, dan **Tema Terang / Gelap**.

---

## Struktur Project

```text
├── index.html          # App shell, navigasi bottom bar & bottom-sheet modals
├── manifest.json       # Konfigurasi PWA (installable & standalone)
├── sw.js               # Service Worker (network-first online, cache offline)
├── css/
│   └── style.css       # Styling mobile-first (Light & Dark theme)
├── js/
│   ├── db.js           # IndexedDB layer, migrasi kategori, Backup/Restore JSON
│   ├── calc.js         # Engine perhitungan saldo, carry-over, budget, plan & report
│   ├── charts.js       # Pure SVG Donut & Tap-to-Inspect Bar Chart (0 library)
│   ├── icons.js        # Library ikon SVG offline (Lucide-style)
│   └── app.js          # Controller UI & interaksi
├── icons/              # Ikon PWA (SVG, 192px, 512px)
└── docs/
    └── preview.svg     # Ilustrasi mockup UI untuk README
```

---

## Cara Menjalankan Secara Lokal

Karena PWA (Service Worker & ES Modules) memerlukan protokol `http://localhost`:

```bash
# Menggunakan Node.js
npx serve .

# Atau menggunakan Python
python -m http.server 8080
```

Buka `http://localhost:8080` di browser (aktifkan mode mobile di DevTools `Ctrl+Shift+M` untuk melihat tampilan HP).
