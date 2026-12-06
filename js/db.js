// IndexedDB Storage Layer — 100% Offline Local Storage
const DB_NAME = 'dompetku_db';
const DB_VERSION = 4;

export const DEFAULT_SETTINGS = {
  key: 'app',
  appName: 'DompetKu',
  userName: '',
  budgetMode: 'auto', // 'auto' | 'manual'
  manualJajanBudget: 0,
  savingsTarget: 0,
  dailyLimitDefault: 0,
  dailyLimitOverrides: {},
  cycleStartDay: 1,
  carryOverEnabled: true,
  categoryBudgets: {},
  theme: 'light'
};

export const DEFAULT_CATEGORIES = [
  // Pemasukan
  { id: 'cat_gaji', name: 'Gaji', icon: 'briefcase', group: 'income', color: '#0d9488' },
  { id: 'cat_bonus', name: 'Bonus / Freelance', icon: 'trendingUp', group: 'income', color: '#10b981' },
  { id: 'cat_inc_other', name: 'Pemasukan Lain', icon: 'coins', group: 'income', color: '#14b8a6' },

  // Wajib (Needs) — dipisah agar tracking akurat
  { id: 'cat_istri', name: 'Bulanan Istri', icon: 'heart', group: 'wajib', color: '#2563eb' },
  { id: 'cat_ortu', name: 'Kasih Orang Tua', icon: 'users', group: 'wajib', color: '#1d4ed8' },
  { id: 'cat_kebutuhan_anak', name: 'Kebutuhan Anak / Keluarga', icon: 'users', group: 'wajib', color: '#2563eb' },
  { id: 'cat_sedekah', name: 'Sedekah', icon: 'handHeart', group: 'wajib', color: '#0d9488' },
  { id: 'cat_makan', name: 'Makan Pokok', icon: 'utensils', group: 'wajib', color: '#2563eb' },
  { id: 'cat_bulanan', name: 'Belanja Bulanan / Dapur', icon: 'shoppingCart', group: 'wajib', color: '#0ea5e9' },
  { id: 'cat_kos', name: 'Kos / Kontrakan', icon: 'home', group: 'wajib', color: '#1d4ed8' },
  { id: 'cat_cicilan', name: 'Cicilan / KPR', icon: 'creditCard', group: 'wajib', color: '#1e40af' },
  { id: 'cat_tagihan', name: 'Listrik', icon: 'zap', group: 'wajib', color: '#0284c7' },
  { id: 'cat_air', name: 'Air', icon: 'droplet', group: 'wajib', color: '#0ea5e9' },
  { id: 'cat_internet', name: 'Internet / WiFi', icon: 'wifi', group: 'wajib', color: '#2563eb' },
  { id: 'cat_pulsa', name: 'Pulsa', icon: 'smartphone', group: 'wajib', color: '#3b82f6' },
  { id: 'cat_kuota', name: 'Kuota Data', icon: 'wifi', group: 'wajib', color: '#3b82f6' },
  { id: 'cat_bensin', name: 'Bensin', icon: 'fuel', group: 'wajib', color: '#0ea5e9' },
  { id: 'cat_parkir_tol', name: 'Parkir & Tol', icon: 'car', group: 'wajib', color: '#3b82f6' },
  { id: 'cat_transport', name: 'Transportasi Umum / Ojol', icon: 'car', group: 'wajib', color: '#3b82f6' },
  { id: 'cat_servis', name: 'Servis Kendaraan', icon: 'wrench', group: 'wajib', color: '#475569' },
  { id: 'cat_pendidikan', name: 'Pendidikan', icon: 'graduationCap', group: 'wajib', color: '#4f46e5' },
  { id: 'cat_kesehatan', name: 'Kesehatan / Obat', icon: 'heartPulse', group: 'wajib', color: '#6366f1' },
  { id: 'cat_asuransi', name: 'BPJS / Asuransi', icon: 'shield', group: 'wajib', color: '#1d4ed8' },
  { id: 'cat_laundry', name: 'Laundry / Kebersihan', icon: 'sparkles', group: 'wajib', color: '#0284c7' },

  // Jajan (Wants) — dipisah agar jelas bocornya di mana
  { id: 'cat_kopi', name: 'Kopi / Minuman', icon: 'coffee', group: 'jajan', color: '#f97316' },
  { id: 'cat_cemilan', name: 'Cemilan / Jajan Ringan', icon: 'utensils', group: 'jajan', color: '#fb923c' },
  { id: 'cat_makan_luar', name: 'Makan di Luar / Pesan Antar', icon: 'utensils', group: 'jajan', color: '#ea580c' },
  { id: 'cat_nongkrong', name: 'Nongkrong', icon: 'coffee', group: 'jajan', color: '#ea580c' },
  { id: 'cat_belanja', name: 'Belanja Online (Checkout)', icon: 'shoppingBag', group: 'jajan', color: '#ec4899' },
  { id: 'cat_pakaian', name: 'Pakaian / Fashion', icon: 'shirt', group: 'jajan', color: '#db2777' },
  { id: 'cat_skincare', name: 'Perawatan Diri / Barbershop', icon: 'sparkles', group: 'jajan', color: '#d946ef' },
  { id: 'cat_hiburan', name: 'Hiburan / Bioskop', icon: 'film', group: 'jajan', color: '#a855f7' },
  { id: 'cat_langganan', name: 'Langganan (Netflix/Spotify)', icon: 'tv', group: 'jajan', color: '#9333ea' },
  { id: 'cat_hobi', name: 'Hobi', icon: 'gamepad', group: 'jajan', color: '#f59e0b' },
  { id: 'cat_kado', name: 'Kado / Kondangan / Traktir', icon: 'gift', group: 'jajan', color: '#f43f5e' },
  { id: 'cat_liburan', name: 'Jalan-jalan / Wisata', icon: 'plane', group: 'jajan', color: '#0ea5e9' },
  { id: 'cat_lainnya', name: 'Pengeluaran Lainnya', icon: 'tag', group: 'jajan', color: '#64748b' },

  // Tabungan / Investasi
  { id: 'cat_tabungan', name: 'Tabungan', icon: 'piggyBank', group: 'tabungan', color: '#059669' },
  { id: 'cat_darurat', name: 'Dana Darurat', icon: 'shield', group: 'tabungan', color: '#047857' },
  { id: 'cat_investasi', name: 'Investasi', icon: 'trendingUp', group: 'tabungan', color: '#16a34a' }
];

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains('transactions')) {
        const txStore = db.createObjectStore('transactions', { keyPath: 'id' });
        txStore.createIndex('date', 'date', { unique: false });
        txStore.createIndex('type', 'type', { unique: false });
        txStore.createIndex('nature', 'nature', { unique: false });
      }

      if (!db.objectStoreNames.contains('categories')) {
        db.createObjectStore('categories', { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains('bills')) {
        db.createObjectStore('bills', { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains('goals')) {
        db.createObjectStore('goals', { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains('plans')) {
        const planStore = db.createObjectStore('plans', { keyPath: 'id' });
        planStore.createIndex('date', 'date', { unique: false });
      }

      if (!db.objectStoreNames.contains('debts')) {
        db.createObjectStore('debts', { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function initDB() {
  const db = await openDB();

  // Seed categories if empty
  const existingCats = await getAll('categories');
  if (existingCats.length === 0) {
    const tx = db.transaction('categories', 'readwrite');
    const store = tx.objectStore('categories');
    DEFAULT_CATEGORIES.forEach((c) => store.put(c));
    await txDone(tx);
  }

  // Seed settings & migrate new default categories for existing users
  let settings = await getOne('settings', 'app');
  if (!settings) {
    settings = {
      ...DEFAULT_SETTINGS,
      seededCatIstri: true,
      seededCatExtra1: true,
      seededCatPendidikan: true,
      seededSplitUtilities: true,
      seededSplitCatsV2: true
    };
    await putOne('settings', settings);
  } else {
    let settingsChanged = false;
    const catIds = new Set(existingCats.map((c) => c.id));

    if (!settings.seededCatIstri) {
      if (!catIds.has('cat_istri')) {
        await putOne('categories', {
          id: 'cat_istri',
          name: 'Bulanan Istri',
          icon: 'heart',
          group: 'wajib',
          color: '#2563eb'
        });
      }
      settings.seededCatIstri = true;
      settingsChanged = true;
    }

    if (!settings.seededCatExtra1) {
      const extraDefaults = [
        { id: 'cat_ortu', name: 'Kasih Orang Tua', icon: 'users', group: 'wajib', color: '#1d4ed8' },
        { id: 'cat_sedekah', name: 'Sedekah', icon: 'handHeart', group: 'wajib', color: '#0d9488' },
        { id: 'cat_bensin', name: 'Bensin', icon: 'fuel', group: 'wajib', color: '#0ea5e9' },
        { id: 'cat_pulsa', name: 'Pulsa / Kuota', icon: 'smartphone', group: 'wajib', color: '#3b82f6' }
      ];
      for (const item of extraDefaults) {
        if (!catIds.has(item.id)) {
          await putOne('categories', item);
        }
      }
      settings.seededCatExtra1 = true;
      settingsChanged = true;
    }

    if (!settings.seededCatPendidikan) {
      if (!catIds.has('cat_pendidikan')) {
        await putOne('categories', {
          id: 'cat_pendidikan',
          name: 'Pendidikan',
          icon: 'graduationCap',
          group: 'wajib',
          color: '#4f46e5'
        });
      }
      settings.seededCatPendidikan = true;
      settingsChanged = true;
    }

    if (!settings.seededSplitUtilities) {
      const oldUtil = existingCats.find((c) => c.id === 'cat_tagihan');
      if (oldUtil) {
        await putOne('categories', { ...oldUtil, name: 'Listrik', icon: 'zap' });
      } else {
        await putOne('categories', {
          id: 'cat_tagihan',
          name: 'Listrik',
          icon: 'zap',
          group: 'wajib',
          color: '#0284c7'
        });
      }
      if (!catIds.has('cat_air')) {
        await putOne('categories', {
          id: 'cat_air',
          name: 'Air',
          icon: 'droplet',
          group: 'wajib',
          color: '#0ea5e9'
        });
      }
      if (!catIds.has('cat_internet')) {
        await putOne('categories', {
          id: 'cat_internet',
          name: 'Internet / WiFi',
          icon: 'wifi',
          group: 'wajib',
          color: '#2563eb'
        });
      }
      settings.seededSplitUtilities = true;
      settingsChanged = true;
    }

    if (!settings.seededSplitCatsV2) {
      const renameMap = {
        cat_kos: { name: 'Kos / Kontrakan', icon: 'home' },
        cat_pulsa: { name: 'Pulsa', icon: 'smartphone' },
        cat_transport: { name: 'Transportasi Umum / Ojol', icon: 'car' },
        cat_bulanan: { name: 'Belanja Bulanan / Dapur', icon: 'shoppingCart' },
        cat_kesehatan: { name: 'Kesehatan / Obat', icon: 'heartPulse' },
        cat_kopi: { name: 'Kopi / Minuman', icon: 'coffee' },
        cat_nongkrong: { name: 'Nongkrong', icon: 'coffee' },
        cat_belanja: { name: 'Belanja Online (Checkout)', icon: 'shoppingBag' },
        cat_hiburan: { name: 'Hiburan / Bioskop', icon: 'film' },
        cat_hobi: { name: 'Hobi', icon: 'gamepad' }
      };
      for (const cat of existingCats) {
        if (renameMap[cat.id]) {
          await putOne('categories', { ...cat, ...renameMap[cat.id] });
        }
      }
      for (const defCat of DEFAULT_CATEGORIES) {
        if (!catIds.has(defCat.id)) {
          await putOne('categories', defCat);
        }
      }
      settings.seededSplitCatsV2 = true;
      settingsChanged = true;
    }

    if (settingsChanged) {
      await putOne('settings', settings);
    }
  }
}

export async function getAll(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return reqToPromise(tx.objectStore(storeName).getAll());
}

export async function getOne(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return reqToPromise(tx.objectStore(storeName).get(key));
}

export async function putOne(storeName, value) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(value);
  await txDone(tx);
  return value;
}

export async function deleteOne(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(key);
  await txDone(tx);
}

export async function getSettings() {
  const s = await getOne('settings', 'app');
  return { ...DEFAULT_SETTINGS, ...(s || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const updated = { ...current, ...partial, key: 'app' };
  await putOne('settings', updated);
  return updated;
}

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function exportBackup() {
  const [transactions, categories, bills, goals, plans, debts, settings] = await Promise.all([
    getAll('transactions'),
    getAll('categories'),
    getAll('bills'),
    getAll('goals'),
    getAll('plans'),
    getAll('debts'),
    getSettings()
  ]);

  return {
    app: 'DompetKu-PWA',
    version: 4,
    exportedAt: new Date().toISOString(),
    data: { transactions, categories, bills, goals, plans, debts, settings }
  };
}

export async function importBackup(payload) {
  if (!payload || !payload.data || !Array.isArray(payload.data.transactions)) {
    throw new Error('Format file backup tidak valid.');
  }

  const db = await openDB();
  const stores = ['transactions', 'categories', 'bills', 'goals', 'plans', 'debts', 'settings'];
  const tx = db.transaction(stores, 'readwrite');

  stores.forEach((name) => tx.objectStore(name).clear());

  const {
    transactions = [],
    categories = [],
    bills = [],
    goals = [],
    plans = [],
    debts = [],
    settings
  } = payload.data;

  transactions.forEach((item) => tx.objectStore('transactions').put(item));
  const catsToRestore = categories.length > 0 ? categories : DEFAULT_CATEGORIES;
  catsToRestore.forEach((item) => tx.objectStore('categories').put(item));
  bills.forEach((item) => tx.objectStore('bills').put(item));
  goals.forEach((item) => tx.objectStore('goals').put(item));
  plans.forEach((item) => tx.objectStore('plans').put(item));
  debts.forEach((item) => tx.objectStore('debts').put(item));
  tx.objectStore('settings').put({ ...DEFAULT_SETTINGS, ...(settings || {}), key: 'app' });

  await txDone(tx);
}

export async function resetAllData() {
  const db = await openDB();
  const stores = ['transactions', 'categories', 'bills', 'goals', 'plans', 'debts', 'settings'];
  const tx = db.transaction(stores, 'readwrite');
  stores.forEach((name) => tx.objectStore(name).clear());
  DEFAULT_CATEGORIES.forEach((c) => tx.objectStore('categories').put(c));
  tx.objectStore('settings').put({ ...DEFAULT_SETTINGS });
  await txDone(tx);
}
