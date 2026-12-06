# DompetKu — PWA Monitoring Keuangan (Offline-First)

Aplikasi Progressive Web App (PWA) ringan berbasis **HTML, CSS, dan Vanilla JavaScript** untuk memantau pengeluaran bulanan, rasio **Wajib vs Jajan**, **Sisa Boleh Jajan** (Mode Otomatis & Manual), **Target Tabungan & Simulasi**, serta **Template Pengeluaran Wajib Bulanan** — 100% offline dengan IndexedDB.

## Fitur Utama
- **100% Offline-First:** Service Worker untuk cache aplikasi + IndexedDB untuk penyimpanan data lokal (tanpa backend/login).
- **Sisa Boleh Jajan (Switchable):**
  - **Otomatis (Safe-to-Spend):** `Pemasukan − Wajib Terpakai − Template Wajib Belum Bayar − Target Tabungan − Jajan Terpakai`
  - **Manual:** Budget jajan bulanan yang ditentukan sendiri.
  - Menampilkan estimasi **jatah aman per hari**.
- **Wajib vs Jajan & Report Bulanan:** Grafik SVG offline (Donut & Tren Harian), perbandingan bulan lalu, breakdown per kategori, dan Export CSV.
- **Target Tabungan & Simulasi (Multiple Targets):** Buat beberapa target tabungan dengan slider simulasi estimasi waktu tercapai.
- **Template Pengeluaran Wajib Bulanan:** Otomatis muncul ulang setiap bulan, bisa diimpor dari transaksi Wajib bulan berjalan.
- **Backup & Restore:** Export dan Import data lengkap dalam format `.json`.

## Hosting di GitHub Pages
1. Buka **Settings → Pages** di repository ini.
2. Pada **Build and deployment → Source**, pilih **Deploy from a branch**.
3. Pilih branch **`main`** dan folder **`/ (root)`**, lalu klik **Save**.
4. Akses di `https://ahmadf-code.github.io/pencatatan-keuangan-saya/` lewat browser HP, lalu pilih **Add to Home Screen / Install App**.

