// Financial Calculation Engine — Cycle Dates, Safe-to-Spend, Breakdown & Trends

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const MONTH_SHORT_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
];

export function formatIDR(amount) {
  const n = Math.round(Number(amount) || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}Rp ${abs}`;
}

export function formatShortIDR(amount) {
  const n = Math.abs(Number(amount) || 0);
  const sign = amount < 0 ? '-' : '';
  if (n >= 1_000_000) {
    const val = (n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1).replace('.', ',');
    return `${sign}Rp${val}jt`;
  }
  if (n >= 1_000) {
    const val = Math.round(n / 1_000);
    return `${sign}Rp${val}rb`;
  }
  return `${sign}Rp${Math.round(n)}`;
}

export function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISODate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function formatDateID(isoDate) {
  if (!isoDate) return '';
  const d = parseISODate(isoDate);
  return `${d.getDate()} ${MONTH_SHORT_ID[d.getMonth()]} ${d.getFullYear()}`;
}

export function getCurrentPeriodKey(cycleStartDay = 1, now = new Date()) {
  const day = now.getDate();
  let year = now.getFullYear();
  let month = now.getMonth() + 1; // 1..12

  if (cycleStartDay > 1 && day >= cycleStartDay) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function shiftPeriodKey(periodKey, deltaMonths) {
  const [y, m] = periodKey.split('-').map(Number);
  const d = new Date(y, m - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getPeriodRange(periodKey, cycleStartDay = 1) {
  const [year, month] = periodKey.split('-').map(Number); // month 1..12
  const startDay = Math.max(1, Math.min(28, Number(cycleStartDay) || 1));

  let startDate;
  let endDate;

  if (startDay === 1) {
    startDate = new Date(year, month - 1, 1);
    endDate = new Date(year, month, 0);
  } else {
    startDate = new Date(year, month - 2, startDay);
    endDate = new Date(year, month - 1, startDay - 1);
  }

  return {
    periodKey,
    label: `${MONTH_NAMES_ID[month - 1]} ${year}`,
    shortLabel: `${MONTH_SHORT_ID[month - 1]} ${year}`,
    startISO: toISODate(startDate),
    endISO: toISODate(endDate),
    rangeLabel:
      startDay === 1
        ? `${MONTH_NAMES_ID[month - 1]} ${year}`
        : `${startDate.getDate()} ${MONTH_SHORT_ID[startDate.getMonth()]} – ${endDate.getDate()} ${MONTH_SHORT_ID[endDate.getMonth()]} ${endDate.getFullYear()}`,
    startDate,
    endDate
  };
}

export function calculatePeriodSummary({
  periodKey,
  transactions = [],
  bills = [],
  plans = [],
  categories = [],
  settings = {},
  now = new Date()
}) {
  const cycleStartDay = Number(settings.cycleStartDay) || 1;
  const range = getPeriodRange(periodKey, cycleStartDay);
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const periodTx = transactions
    .filter((tx) => tx.date >= range.startISO && tx.date <= range.endISO)
    .sort((a, b) => (b.date === a.date ? (b.createdAt || 0) - (a.createdAt || 0) : b.date.localeCompare(a.date)));

  let totalIncome = 0;
  let totalWajib = 0;
  let totalJajan = 0;
  let totalTabungan = 0;
  let totalTabunganTarget = 0;
  let totalTabunganUmum = 0;
  let totalTarikTabungan = 0;
  const savingWithdrawals = [];

  const categoryTotals = new Map();

  for (const tx of periodTx) {
    const amt = Number(tx.amount) || 0;
    const isWithdraw = tx.type === 'saving_withdraw';
    const isSaving = tx.type === 'saving' || (tx.type === 'expense' && tx.nature === 'tabungan');

    if (tx.type === 'income') {
      totalIncome += amt;
    } else if (isWithdraw) {
      totalTarikTabungan += amt;
      savingWithdrawals.push(tx);
    } else if (isSaving) {
      totalTabungan += amt;
      if (tx.goalId) totalTabunganTarget += amt;
      else totalTabunganUmum += amt;
    } else {
      const nature = tx.nature || catMap.get(tx.categoryId)?.group || 'jajan';
      if (nature === 'wajib') totalWajib += amt;
      else totalJajan += amt;

      const cat = catMap.get(tx.categoryId) || {
        id: tx.categoryId || 'other',
        name: 'Lainnya',
        icon: 'tag',
        group: nature,
        color: '#64748b'
      };
      const key = `${cat.id}__${nature}`;
      const prev = categoryTotals.get(key) || {
        categoryId: cat.id,
        name: cat.name,
        icon: cat.icon,
        color: cat.color,
        nature,
        amount: 0,
        count: 0
      };
      prev.amount += amt;
      prev.count += 1;
      categoryTotals.set(key, prev);
    }
  }

  // Routine bills status for this period
  const paidBillIds = new Set(
    periodTx
      .filter((tx) => tx.billId && (!tx.billPeriod || tx.billPeriod === periodKey))
      .map((tx) => tx.billId)
  );

  const activeBills = bills.filter((b) => b.active !== false);
  const billsStatus = activeBills.map((bill) => {
    const isPaid = paidBillIds.has(bill.id);
    return { ...bill, isPaid };
  });

  const unpaidBills = billsStatus.filter((b) => !b.isPaid);
  const unpaidBillsTotal = unpaidBills.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
  const paidBillsTotal = billsStatus
    .filter((b) => b.isPaid)
    .reduce((sum, b) => sum + (Number(b.amount) || 0), 0);

  const totalExpense = totalWajib + totalJajan; // pure spending (excludes Tabungan)
  const totalOutflow = totalExpense + totalTabungan;
  const netBeforeSaving = totalIncome + totalTarikTabungan - totalExpense;
  const deficitAmount = netBeforeSaving < 0 ? Math.abs(netBeforeSaving) : 0;
  const effectiveTabungan = totalTabungan - totalTarikTabungan - deficitAmount; // withdrawals & deficit reduce savings
  const cashflow = totalIncome + totalTarikTabungan - totalOutflow;

  // Carry-Over Saldo (all transactions strictly before this period) & Total Akumulasi Tabungan (up to end of this period)
  let carryOverSaldo = 0;
  let totalAccumulatedSavings = 0;
  for (const tx of transactions) {
    const amt = Number(tx.amount) || 0;
    const isWithdraw = tx.type === 'saving_withdraw';
    const isSaving = tx.type === 'saving' || (tx.type === 'expense' && tx.nature === 'tabungan');

    if (tx.date < range.startISO) {
      if (tx.type === 'income' || isWithdraw) carryOverSaldo += amt;
      else carryOverSaldo -= amt;
    }

    if (tx.date <= range.endISO) {
      if (isSaving) totalAccumulatedSavings += amt;
      else if (isWithdraw) totalAccumulatedSavings -= amt;
    }
  }

  const carryOverEnabled = settings.carryOverEnabled !== false;
  const totalSaldoSekarang = carryOverEnabled ? carryOverSaldo + cashflow : cashflow;

  // Sisa Boleh Jajan calculation (Switchable Auto vs Manual)
  const budgetMode = settings.budgetMode === 'manual' ? 'manual' : 'auto';
  const savingsTarget = Number(settings.savingsTarget) || 0;
  const manualAllowance = Number(settings.manualJajanBudget) || 0;

  // In Auto mode: Income + Tarik Tabungan - Wajib paid - Unpaid routine bills - max(Tabungan recorded, Target Tabungan)
  const reservedSavings = Math.max(totalTabungan, savingsTarget);
  const autoAllowanceRaw =
    totalIncome + totalTarikTabungan - totalWajib - unpaidBillsTotal - reservedSavings;
  const jajanAllowance = budgetMode === 'manual' ? manualAllowance : autoAllowanceRaw;
  const sisaJajan = jajanAllowance - totalJajan;

  const jajanUsedPct =
    jajanAllowance > 0
      ? Math.round((totalJajan / jajanAllowance) * 100)
      : totalJajan > 0
        ? 100
        : 0;

  // Days calculation for daily safe allowance
  const todayISO = toISODate(now);
  const msPerDay = 86400000;
  const totalDays = Math.round((range.endDate - range.startDate) / msPerDay) + 1;
  let daysLeft = 0;
  if (todayISO < range.startISO) {
    daysLeft = totalDays;
  } else if (todayISO > range.endISO) {
    daysLeft = 0;
  } else {
    const todayDate = parseISODate(todayISO);
    daysLeft = Math.round((range.endDate - todayDate) / msPerDay) + 1;
  }

  const dailySafeJajan = daysLeft > 0 && sisaJajan > 0 ? Math.floor(sisaJajan / daysLeft) : 0;

  let jajanStatus = 'safe';
  if (budgetMode === 'auto' && totalIncome === 0 && totalTarikTabungan === 0) {
    jajanStatus = 'no-income';
  } else if (budgetMode === 'manual' && manualAllowance === 0) {
    jajanStatus = 'no-manual-budget';
  } else if (sisaJajan < 0) {
    jajanStatus = 'over';
  } else if (jajanAllowance > 0 && sisaJajan / jajanAllowance < 0.25) {
    jajanStatus = 'warning';
  }

  // Category breakdown sorted descending
  const breakdown = Array.from(categoryTotals.values()).sort((a, b) => b.amount - a.amount);

  // Daily trend across the period
  const dailyMap = new Map();
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(range.startDate.getFullYear(), range.startDate.getMonth(), range.startDate.getDate() + i);
    const iso = toISODate(d);
    dailyMap.set(iso, { date: iso, dayLabel: String(d.getDate()), wajib: 0, jajan: 0, tabungan: 0, total: 0 });
  }

  for (const tx of periodTx) {
    if (tx.type !== 'expense') continue;
    const entry = dailyMap.get(tx.date);
    if (!entry) continue;
    const amt = Number(tx.amount) || 0;
    const nature = tx.nature || catMap.get(tx.categoryId)?.group || 'jajan';
    if (nature === 'wajib') {
      entry.wajib += amt;
      entry.total += amt;
    } else if (nature === 'jajan') {
      entry.jajan += amt;
      entry.total += amt;
    } else {
      entry.tabungan += amt;
    }
  }

  const dailyTrend = Array.from(dailyMap.values());
  const peakDay = dailyTrend.reduce((max, d) => (d.total > (max?.total || 0) ? d : max), null);

  // Scheduled Plans (all pending plans in this period — never affect current saldo until user clicks Realisasi)
  const upcomingPlans = plans
    .filter(
      (p) =>
        p.status !== 'realized' &&
        p.date >= range.startISO &&
        p.date <= range.endISO
    )
    .map((p) => ({ ...p, isDue: p.date <= todayISO }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const plannedExpense = upcomingPlans
    .filter((p) => p.type !== 'income')
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const plannedIncome = upcomingPlans
    .filter((p) => p.type === 'income')
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const plannedNet = plannedIncome - plannedExpense;
  const projectedSaldo = totalSaldoSekarang + plannedNet;
  const planSufficient = projectedSaldo >= 0;

  // Per-Category Budget Status (Limit Budget per Kategori)
  const categoryBudgets = settings.categoryBudgets || {};
  const spentByCatId = new Map();
  for (const tx of periodTx) {
    const isSaving = tx.type === 'saving' || (tx.type === 'expense' && tx.nature === 'tabungan');
    if (tx.type === 'expense' && !isSaving) {
      spentByCatId.set(tx.categoryId, (spentByCatId.get(tx.categoryId) || 0) + (Number(tx.amount) || 0));
    }
  }

  const budgetStatus = Object.entries(categoryBudgets)
    .filter(([, limit]) => Number(limit) > 0)
    .map(([categoryId, limit]) => {
      const cat = catMap.get(categoryId) || { id: categoryId, name: 'Lainnya', icon: 'tag', group: 'jajan' };
      const lim = Number(limit);
      const spent = spentByCatId.get(categoryId) || 0;
      const remaining = lim - spent;
      const pct = Math.round((spent / lim) * 100);
      const status = spent > lim ? 'over' : pct >= 80 ? 'warning' : 'ok';
      return {
        categoryId,
        name: cat.name,
        icon: cat.icon,
        nature: cat.group,
        limit: lim,
        spent,
        remaining,
        pct,
        status
      };
    })
    .sort((a, b) => b.pct - a.pct);

  const overBudgetCount = budgetStatus.filter((b) => b.status === 'over').length;

  // Ratios
  const wajibRatio = totalExpense > 0 ? Math.round((totalWajib / totalExpense) * 100) : 0;
  const jajanRatio = totalExpense > 0 ? 100 - wajibRatio : 0;
  const jajanOfIncomePct = totalIncome > 0 ? Math.round((totalJajan / totalIncome) * 100) : null;

  return {
    range,
    transactions: periodTx,
    totalIncome,
    totalWajib,
    totalJajan,
    totalTabungan,
    totalTabunganTarget,
    totalTabunganUmum,
    totalTarikTabungan,
    savingWithdrawals,
    totalExpense,
    totalOutflow,
    netBeforeSaving,
    deficitAmount,
    effectiveTabungan,
    reservedSavings,
    cashflow,
    carryOverEnabled,
    carryOverSaldo,
    totalSaldoSekarang,
    totalAccumulatedSavings,
    budgetStatus,
    overBudgetCount,
    upcomingPlans,
    plannedExpense,
    plannedIncome,
    plannedNet,
    projectedSaldo,
    planSufficient,
    budgetMode,
    savingsTarget,
    manualAllowance,
    autoAllowanceRaw,
    jajanAllowance,
    sisaJajan,
    jajanUsedPct,
    jajanStatus,
    daysLeft,
    totalDays,
    dailySafeJajan,
    billsStatus,
    unpaidBillsTotal,
    paidBillsTotal,
    unpaidBillsCount: unpaidBills.length,
    breakdown,
    dailyTrend,
    peakDay,
    wajibRatio,
    jajanRatio,
    jajanOfIncomePct
  };
}

export function calcPctChange(current, previous) {
  if (!previous || previous === 0) {
    return current > 0 ? null : 0;
  }
  return Math.round(((current - previous) / previous) * 100);
}

export function buildCSV(transactions, categories) {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const header = ['Tanggal', 'Tipe', 'Sifat', 'Kategori', 'Nominal', 'Catatan'];
  const rows = transactions.map((tx) => {
    const cat = catMap.get(tx.categoryId);
    const isWithdraw = tx.type === 'saving_withdraw';
    const isSaving = tx.type === 'saving' || (tx.type === 'expense' && tx.nature === 'tabungan');
    const tipe =
      tx.type === 'income'
        ? 'Pemasukan'
        : isWithdraw
          ? 'Tarik Tabungan'
          : isSaving
            ? 'Tabungan'
            : 'Pengeluaran';
    const sifat =
      tx.type === 'income'
        ? 'Pemasukan'
        : isWithdraw
          ? 'Tarik Tabungan'
          : isSaving
            ? 'Tabungan'
            : tx.nature === 'wajib'
              ? 'Wajib'
              : 'Jajan';
    const note = (tx.note || '').replace(/"/g, '""');
    return [tx.date, tipe, sifat, `"${cat ? cat.name : 'Lainnya'}"`, tx.amount, `"${note}"`].join(',');
  });
  return '\uFEFF' + [header.join(','), ...rows].join('\n');
}

export function calculateDateRangeSummary({ startISO, endISO, transactions = [], categories = [] }) {
  const safeStart = startISO <= endISO ? startISO : endISO;
  const safeEnd = startISO <= endISO ? endISO : startISO;
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const rangeTx = transactions
    .filter((tx) => tx.date >= safeStart && tx.date <= safeEnd)
    .sort((a, b) => (b.date === a.date ? (b.createdAt || 0) - (a.createdAt || 0) : b.date.localeCompare(a.date)));

  let totalIncome = 0;
  let totalWajib = 0;
  let totalJajan = 0;
  let totalTabungan = 0;
  let totalTabunganTarget = 0;
  let totalTabunganUmum = 0;
  let totalTarikTabungan = 0;
  const savingWithdrawals = [];
  const expenseTx = [];
  const categoryTotals = new Map();

  for (const tx of rangeTx) {
    const amt = Number(tx.amount) || 0;
    const isWithdraw = tx.type === 'saving_withdraw';
    const isSaving = tx.type === 'saving' || (tx.type === 'expense' && tx.nature === 'tabungan');

    if (tx.type === 'income') {
      totalIncome += amt;
    } else if (isWithdraw) {
      totalTarikTabungan += amt;
      savingWithdrawals.push(tx);
    } else if (isSaving) {
      totalTabungan += amt;
      if (tx.goalId) totalTabunganTarget += amt;
      else totalTabunganUmum += amt;
    } else {
      const nature = tx.nature || catMap.get(tx.categoryId)?.group || 'jajan';
      if (nature === 'wajib') totalWajib += amt;
      else totalJajan += amt;
      expenseTx.push(tx);

      const cat = catMap.get(tx.categoryId) || {
        id: tx.categoryId || 'other',
        name: 'Lainnya',
        icon: 'tag',
        group: nature,
        color: '#64748b'
      };
      const key = `${cat.id}__${nature}`;
      const prev = categoryTotals.get(key) || {
        categoryId: cat.id,
        name: cat.name,
        icon: cat.icon,
        color: cat.color,
        nature,
        amount: 0,
        count: 0
      };
      prev.amount += amt;
      prev.count += 1;
      categoryTotals.set(key, prev);
    }
  }

  const totalExpense = totalWajib + totalJajan;
  const netBeforeSaving = totalIncome + totalTarikTabungan - totalExpense;
  const deficitAmount = netBeforeSaving < 0 ? Math.abs(netBeforeSaving) : 0;
  const effectiveTabungan = totalTabungan - totalTarikTabungan - deficitAmount;
  const cashflow = totalIncome + totalTarikTabungan - totalExpense - totalTabungan;
  const breakdown = Array.from(categoryTotals.values()).sort((a, b) => b.amount - a.amount);

  // Daily trend across date range (cap at 62 days for clean bar chart)
  const startDate = parseISODate(safeStart);
  const endDate = parseISODate(safeEnd);
  const totalDays = Math.min(62, Math.round((endDate - startDate) / 86400000) + 1);
  const dailyMap = new Map();
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    const iso = toISODate(d);
    dailyMap.set(iso, { date: iso, dayLabel: String(d.getDate()), wajib: 0, jajan: 0, total: 0 });
  }
  for (const tx of expenseTx) {
    const entry = dailyMap.get(tx.date);
    if (!entry) continue;
    const amt = Number(tx.amount) || 0;
    const nature = tx.nature || catMap.get(tx.categoryId)?.group || 'jajan';
    if (nature === 'wajib') entry.wajib += amt;
    else entry.jajan += amt;
    entry.total += amt;
  }
  const dailyTrend = Array.from(dailyMap.values());
  const peakDay = dailyTrend.reduce((max, d) => (d.total > (max?.total || 0) ? d : max), null);

  return {
    startISO: safeStart,
    endISO: safeEnd,
    label: safeStart === safeEnd ? formatDateID(safeStart) : `${formatDateID(safeStart)} – ${formatDateID(safeEnd)}`,
    transactions: rangeTx,
    expenseTx,
    totalIncome,
    totalWajib,
    totalJajan,
    totalExpense,
    totalTabungan,
    totalTabunganTarget,
    totalTabunganUmum,
    totalTarikTabungan,
    savingWithdrawals,
    deficitAmount,
    effectiveTabungan,
    cashflow,
    breakdown,
    dailyTrend,
    peakDay
  };
}

export function formatDurationID(totalMonths) {
  if (totalMonths <= 0) return 'Tercapai';
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  if (years > 0 && months > 0) return `${years} thn ${months} bln`;
  if (years > 0) return `${years} tahun`;
  return `${months} bulan`;
}

export function calculateGoalProjection(goal, overrideMonthly = null, now = new Date()) {
  const target = Math.max(0, Number(goal.targetAmount) || 0);
  const saved = Math.max(0, Number(goal.savedAmount) || 0);
  const remaining = Math.max(0, target - saved);
  const monthly =
    overrideMonthly !== null && overrideMonthly !== undefined
      ? Math.max(0, Number(overrideMonthly) || 0)
      : Math.max(0, Number(goal.monthlyPlan) || 0);

  const pct = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
  const achieved = target > 0 && remaining === 0;

  if (achieved) {
    return {
      target,
      saved,
      remaining: 0,
      monthly,
      pct: 100,
      achieved: true,
      monthsNeeded: 0,
      durationLabel: 'Target tercapai',
      etaLabel: 'Selesai'
    };
  }

  if (monthly <= 0) {
    return {
      target,
      saved,
      remaining,
      monthly: 0,
      pct,
      achieved: false,
      monthsNeeded: null,
      durationLabel: 'Belum ada rencana bulanan',
      etaLabel: '-'
    };
  }

  const monthsNeeded = Math.ceil(remaining / monthly);
  const etaDate = new Date(now.getFullYear(), now.getMonth() + monthsNeeded, 1);
  const etaLabel = `${MONTH_SHORT_ID[etaDate.getMonth()]} ${etaDate.getFullYear()}`;

  return {
    target,
    saved,
    remaining,
    monthly,
    pct,
    achieved: false,
    monthsNeeded,
    durationLabel: formatDurationID(monthsNeeded),
    etaLabel
  };
}
