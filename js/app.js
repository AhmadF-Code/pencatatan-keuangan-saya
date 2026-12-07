// DompetKu PWA — Main UI Controller
import {
  initDB,
  getAll,
  putOne,
  deleteOne,
  getSettings,
  saveSettings,
  generateId,
  exportBackup,
  importBackup,
  resetAllData
} from './db.js';

import {
  formatIDR,
  formatShortIDR,
  toISODate,
  formatDateID,
  getCurrentPeriodKey,
  shiftPeriodKey,
  calculatePeriodSummary,
  calculateDateRangeSummary,
  calcPctChange,
  buildCSV,
  calculateGoalProjection
} from './calc.js';

import { renderDonutChart, renderDailyBarChart } from './charts.js';
import { icon, PICKER_ICONS, resolveIconKey } from './icons.js';

const state = {
  view: 'dashboard',
  planTab: 'goals', // 'goals' | 'bills' | 'sim'
  debtTab: 'utang', // 'utang' | 'piutang'
  debtStatusFilter: 'active', // 'active' | 'paid' | 'all'
  simItems: [], // sandbox simulation items (never touches real balance)
  simIncludePlans: true,
  periodKey: null,
  transactions: [],
  categories: [],
  bills: [],
  goals: [],
  plans: [],
  debts: [],
  settings: null,
  txFilter: 'all', // all | wajib | jajan | tabungan | income
  txSearch: '',
  reportFilter: 'all', // all | wajib | jajan
  reportTab: 'expense', // 'expense' | 'income'
  debtFilter: 'active', // active | utang | piutang | paid
  reportPreset: 'month', // 'today' | '7days' | 'month' | 'year' | 'custom'
  reportStartDate: '',
  reportEndDate: '',
  reportCategory: 'all', // 'all' | categoryId
  selectedChartDate: null,
  expandedReportCat: null,
  openSimGoalId: null,
  simOverrides: {},
  deferredPrompt: null
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMoneyInput(val) {
  if (val === null || val === undefined || val === '') return '';
  const digits = String(val).replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function parseMoneyInput(val) {
  const digits = String(val || '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

function bindMoneyInput(el) {
  if (!el || el.dataset.moneyBound) return;
  el.dataset.moneyBound = '1';
  el.addEventListener('input', () => {
    const raw = el.value;
    const caret = el.selectionStart ?? raw.length;
    const digitsBeforeCaret = raw.slice(0, caret).replace(/\D/g, '').length;
    const formatted = formatMoneyInput(raw);
    el.value = formatted;

    // Restore caret right after the same count of digits
    let seen = 0;
    let nextPos = formatted.length;
    for (let i = 0; i < formatted.length; i++) {
      if (/\d/.test(formatted[i])) {
        seen++;
        if (seen === digitsBeforeCaret) {
          nextPos = i + 1;
          break;
        }
      }
    }
    if (digitsBeforeCaret === 0) nextPos = 0;
    try {
      el.setSelectionRange(nextPos, nextPos);
    } catch (_) {}
  });
}

function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
}

function applyAppName(name) {
  const clean = (name || '').trim() || 'DompetKu';
  const titleEl = $('.brand-title');
  if (titleEl) titleEl.textContent = clean;
  document.title = `${clean} — Monitoring Keuangan`;
}

function updateOnlineBadge() {
  const badge = $('#offline-badge');
  if (navigator.onLine) {
    badge.textContent = 'Offline Ready';
    badge.className = 'status-pill online';
  } else {
    badge.textContent = 'Mode Offline';
    badge.className = 'status-pill offline';
  }
}

async function loadAllData() {
  const [transactions, categories, bills, goals, plans, debts, settings] = await Promise.all([
    getAll('transactions'),
    getAll('categories'),
    getAll('bills'),
    getAll('goals'),
    getAll('plans'),
    getAll('debts'),
    getSettings()
  ]);
  state.transactions = transactions;
  state.categories = categories;
  state.bills = bills;
  state.goals = goals;
  state.plans = plans;
  state.debts = debts;
  state.settings = settings;
  if (!state.periodKey) {
    state.periodKey = getCurrentPeriodKey(settings.cycleStartDay);
  }
  applyTheme(settings.theme);
  applyAppName(settings.appName);
}

async function realizePlanById(planId) {
  const plan = state.plans.find((p) => p.id === planId);
  if (!plan || plan.status === 'realized') return false;

  const txId = generateId('tx');
  await putOne('transactions', {
    id: txId,
    type: plan.type === 'income' ? 'income' : 'expense',
    nature: plan.type === 'income' ? 'income' : plan.nature || 'jajan',
    categoryId: plan.categoryId,
    amount: Number(plan.amount) || 0,
    date: plan.date,
    note: `[Plan] ${plan.title}`,
    planId: plan.id,
    createdAt: Date.now()
  });
  await putOne('plans', { ...plan, status: 'realized', txId });
  await loadAllData();
  return true;
}

function getSummary(periodKey = state.periodKey) {
  return calculatePeriodSummary({
    periodKey,
    transactions: state.transactions,
    bills: state.bills,
    plans: state.plans,
    categories: state.categories,
    settings: state.settings
  });
}

function renderAll() {
  const summary = getSummary();
  $('#period-label').textContent = summary.range.label;
  $('#period-sub').textContent =
    state.settings.cycleStartDay > 1 ? summary.range.rangeLabel : '';

  if (state.view === 'dashboard') renderDashboard(summary);
  if (state.view === 'transactions') renderTransactions(summary);
  if (state.view === 'report') renderReport(summary);
  if (state.view === 'plan') renderPlan(summary);
  if (state.view === 'debts') renderDebtsView();
}

function buildComparisonCardHTML(s) {
  const prevKey = shiftPeriodKey(state.periodKey, -1);
  const prev = getSummary(prevKey);
  const diffAmt = s.totalExpense - prev.totalExpense;
  const pct = calcPctChange(s.totalExpense, prev.totalExpense);

  if (prev.totalExpense === 0) {
    return `
      <div class="card">
        <div class="card-header" style="margin-bottom:4px;">
          <h2 class="card-title inline-icon-text">${icon('trendingUp', 15)} Perbandingan vs ${prev.range.shortLabel}</h2>
        </div>
        <div class="hint">Belum ada data pengeluaran di ${prev.range.shortLabel} untuk dibandingkan.</div>
      </div>`;
  }

  const isHemat = diffAmt < 0;
  const isBoros = diffAmt > 0;
  const cls = isHemat ? 'hemat' : isBoros ? 'boros' : '';
  const statusBadge = isHemat
    ? `<span class="badge income">Lebih Hemat ${Math.abs(pct)}%</span>`
    : isBoros
      ? `<span class="badge danger">Lebih Boros ${Math.abs(pct)}%</span>`
      : `<span class="badge wajib">Sama</span>`;

  const desc = isHemat
    ? `Pengeluaranmu <strong>lebih hemat ${formatIDR(Math.abs(diffAmt))}</strong> dari ${prev.range.shortLabel}.`
    : isBoros
      ? `Pengeluaranmu <strong>lebih boros ${formatIDR(diffAmt)}</strong> dari ${prev.range.shortLabel}.`
      : `Total pengeluaranmu sama persis dengan ${prev.range.shortLabel}.`;

  return `
    <div class="card ${cls}">
      <div class="card-header" style="margin-bottom:6px;">
        <h2 class="card-title inline-icon-text">${icon('trendingUp', 15)} Vs ${prev.range.shortLabel}</h2>
        ${statusBadge}
      </div>
      <div style="font-size:13px;margin-bottom:8px;">${desc}</div>
      <div class="goal-amounts">
        <span>${s.range.shortLabel}: <strong>${formatIDR(s.totalExpense)}</strong></span>
        <span>${prev.range.shortLabel}: <strong>${formatIDR(prev.totalExpense)}</strong></span>
      </div>
    </div>`;
}

// ==========================================
// VIEW 1: DASHBOARD
// ==========================================
function renderDashboard(s) {
  const el = $('#view-dashboard');
  const hasPlans = s.upcomingPlans.length > 0;
  const heroClass =
    s.totalSaldoSekarang < 0 || (hasPlans && !s.planSufficient)
      ? 'status-over'
      : '';

  const simBoxHtml = hasPlans
    ? `<div class="hero-sim-box ${s.planSufficient ? '' : 'deficit'}">
         <div class="hero-sim-row">
           <span>Simulasi Setelah Plan (${s.upcomingPlans.length} jadwal)</span>
           <strong>${s.planSufficient ? 'Cukup' : 'Minus'}</strong>
         </div>
         <div class="hero-sim-row">
           <span style="font-size:18px;font-weight:800;font-variant-numeric:tabular-nums;">${formatIDR(s.projectedSaldo)}</span>
           <span style="font-size:11px;opacity:0.92;">
             ${s.plannedIncome > 0 ? `+${formatShortIDR(s.plannedIncome)} ` : ''}${s.plannedExpense > 0 ? `-${formatShortIDR(s.plannedExpense)}` : ''}
           </span>
         </div>
         <div style="font-size:11px;opacity:0.9;">
           ${
             s.planSufficient
               ? `Saldo sekarang cukup untuk semua plan mendatang (estimasi sisa ${formatIDR(s.projectedSaldo)}).`
               : `Saldo sekarang kurang ${formatIDR(Math.abs(s.projectedSaldo))} untuk menjalankan semua plan.`
           }
         </div>
       </div>`
    : `<div class="hero-sim-box">
         <div class="hero-sim-row">
           <span>Belum ada Plan terjadwal bulan ini</span>
         </div>
         <div style="font-size:11px;opacity:0.88;">
           Buat rencana keluar/masuk di tanggal tertentu untuk simulasi kecukupan saldo tanpa memotong saldo sekarang.
         </div>
       </div>`;

  const manualBudgetHtml =
    s.carryOverEnabled && s.carryOverSaldo !== 0
      ? `<div class="hero-formula">
           <span>Sisa bulan lalu: ${formatShortIDR(s.carryOverSaldo)}</span>
           <span>Kas ${s.range.shortLabel}: ${s.cashflow >= 0 ? '+' : ''}${formatShortIDR(s.cashflow)}</span>
           <span>Akumulasi Tabungan: ${formatShortIDR(s.totalAccumulatedSavings)}</span>
         </div>`
      : `<div class="hero-formula">
           <span>Masuk: ${formatShortIDR(s.totalIncome)}</span>
           ${s.totalTarikTabungan > 0 ? `<span>Tarik tabungan: +${formatShortIDR(s.totalTarikTabungan)}</span>` : ''}
           <span>Keluar: -${formatShortIDR(s.totalExpense)}</span>
           <span>Total Tabungan: ${formatShortIDR(s.totalAccumulatedSavings)}</span>
         </div>`;

  const todayISO = toISODate(new Date());
  const todaySummary = calculateDateRangeSummary({
    startISO: todayISO,
    endISO: todayISO,
    transactions: state.transactions,
    categories: state.categories
  });

  // Daily spending limit (today override takes precedence over dailyLimitDefault)
  const hasTodayOverride =
    state.settings.dailyLimitOverrides &&
    state.settings.dailyLimitOverrides[todayISO] !== undefined &&
    Number(state.settings.dailyLimitOverrides[todayISO]) > 0;
  const todayLimit = hasTodayOverride
    ? Number(state.settings.dailyLimitOverrides[todayISO])
    : Number(state.settings.dailyLimitDefault) || 0;
  const todaySpent = todaySummary.totalExpense;
  const rawTodayRem = todayLimit - todaySpent;
  // Remaining allowed today cannot exceed actual current balance
  const maxBySaldo = Math.max(0, s.totalSaldoSekarang);
  const todayRem = rawTodayRem > 0 ? Math.min(rawTodayRem, maxBySaldo) : rawTodayRem;
  const cappedBySaldo = todayLimit > 0 && rawTodayRem > maxBySaldo;
  const todayPct = todayLimit > 0 ? Math.round((todaySpent / todayLimit) * 100) : 0;
  const todayStatus =
    todayLimit <= 0 ? 'none' : todaySpent > todayLimit ? 'over' : todayPct >= 80 || cappedBySaldo ? 'warning' : 'ok';

  const topCategories = s.breakdown.filter((b) => b.nature !== 'tabungan').slice(0, 3);
  const recentTx = s.transactions.slice(0, 5);
  const catMap = new Map(state.categories.map((c) => [c.id, c]));

  const activeDebts = state.debts.filter(
    (d) => (Number(d.totalAmount) || 0) - (Number(d.paidAmount) || 0) > 0
  );
  const totalSisaUtang = activeDebts
    .filter((d) => d.kind === 'utang')
    .reduce((sum, d) => sum + Math.max(0, (Number(d.totalAmount) || 0) - (Number(d.paidAmount) || 0)), 0);
  const totalSisaPiutang = activeDebts
    .filter((d) => d.kind === 'piutang')
    .reduce((sum, d) => sum + Math.max(0, (Number(d.totalAmount) || 0) - (Number(d.paidAmount) || 0)), 0);

  const userName = (state.settings.userName || '').trim();
  const greetingHtml = userName
    ? `<div style="font-size:15px;font-weight:700;margin-bottom:6px;opacity:0.98;">Hi, ${esc(userName)}</div>`
    : '';

  el.innerHTML = `
    <!-- Hero Total Saldo Sekarang + Simulasi Plan -->
    <div class="card hero-card ${heroClass}">
      ${greetingHtml}
      <div class="hero-top">
        <span class="hero-label">${s.carryOverEnabled ? 'Total Saldo Sekarang' : `Saldo ${s.range.shortLabel}`}</span>
        <div style="display:flex;gap:6px;">
          <button id="btn-hero-sim" class="mode-switch-pill inline-icon-text" title="Simulasi iseng-iseng">
            ${icon('sliders', 12)} Simulasi
          </button>
          <button id="btn-hero-plan" class="mode-switch-pill inline-icon-text">
            ${icon('calendar', 12)} + Plan
          </button>
        </div>
      </div>
      <div class="hero-amount">${formatIDR(s.totalSaldoSekarang)}</div>
      <div class="hero-sub">
        <span>${s.carryOverEnabled ? 'Termasuk sisa saldo bulan lalu (belum dikurangi plan mendatang)' : 'Saldo nyata bulan ini (belum dikurangi plan mendatang)'}</span>
      </div>
      ${simBoxHtml}
      ${manualBudgetHtml}
    </div>

    <!-- Perbandingan Bulan Ini vs Bulan Lalu (Lebih Hemat / Lebih Boros) -->
    ${buildComparisonCardHTML(s)}

    <!-- 4 Key Numbers (Pengeluaran dipisah dari Tabungan) -->
    <div class="summary-grid two-col">
      <div class="stat-box">
        <span class="stat-label">Pemasukan</span>
        <span class="stat-val income">${formatIDR(s.totalIncome)}</span>
      </div>
      <div class="stat-box">
        <span class="stat-label">Pengeluaran (Wajib + Jajan)</span>
        <span class="stat-val ${s.deficitAmount > 0 ? 'danger' : ''}">${formatIDR(s.totalExpense)}</span>
      </div>
      <div class="stat-box">
        <span class="stat-label">Total Akumulasi Tabungan</span>
        <span class="stat-val ${s.totalAccumulatedSavings < 0 ? 'danger' : 'tabungan'}">${formatIDR(s.totalAccumulatedSavings)}</span>
        <span class="hint">
          Bulan ini: ${s.effectiveTabungan >= 0 ? '+' : ''}${formatShortIDR(s.effectiveTabungan)}
          ${s.totalTarikTabungan > 0 ? ` • Tarik -${formatShortIDR(s.totalTarikTabungan)}` : ''}
        </span>
      </div>
      <div class="stat-box">
        <span class="stat-label">Sisa Kas ${s.range.shortLabel}</span>
        <span class="stat-val ${s.cashflow < 0 ? 'danger' : 'income'}">${formatIDR(s.cashflow)}</span>
      </div>
    </div>

    <!-- Limit Pengeluaran Hari Ini -->
    <div class="card">
      <div class="card-header" style="margin-bottom:8px;">
        <div>
          <h2 class="card-title inline-icon-text">${icon('clock', 15)} Pengeluaran Hari Ini</h2>
          <p class="hint">${formatDateID(todayISO)}${todayLimit > 0 ? (hasTodayOverride ? ' • Limit khusus hari ini' : ' • Limit harian standar') : ''}</p>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn sm primary" id="btn-set-daily-limit">${todayLimit > 0 ? 'Ubah Limit' : '+ Set Limit'}</button>
          <button class="btn sm" id="btn-goto-today-report">Detail</button>
        </div>
      </div>
      <div class="breakdown-top" style="margin-bottom:6px;">
        <span style="font-size:18px;font-weight:800;font-variant-numeric:tabular-nums;">${formatIDR(todaySpent)}</span>
        ${
          todayStatus === 'over'
            ? `<span class="badge danger">Over +${formatShortIDR(Math.abs(todayRem))}</span>`
            : todayStatus === 'warning'
              ? `<span class="badge warning">Sisa ${formatShortIDR(todayRem)} (${todayPct}%)</span>`
              : todayStatus === 'ok'
                ? `<span class="badge income">Sisa ${formatIDR(todayRem)}</span>`
                : `<span class="hint">Belum ada limit harian</span>`
        }
      </div>
      ${
        todayLimit > 0
          ? `<div class="breakdown-bar-track" style="margin-bottom:6px;">
               <div class="breakdown-bar-fill" style="width:${Math.min(100, todayPct)}%;background:${todayStatus === 'over' ? 'var(--danger)' : todayStatus === 'warning' ? 'var(--warning)' : 'var(--primary)'}"></div>
             </div>
             <div class="goal-amounts">
               <span>${
                 todayRem >= 0
                   ? `Boleh keluar lagi: <strong>${formatIDR(todayRem)}</strong>${cappedBySaldo ? ' (dibatasi saldo)' : ''}`
                   : `Melewati limit harian: <strong style="color:var(--danger);">${formatIDR(Math.abs(todayRem))}</strong>`
               }</span>
               <span>Limit ${formatIDR(todayLimit)}</span>
             </div>`
          : ''
      }
    </div>

    <!-- Limit Budget per Kategori -->
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title inline-icon-text">${icon('gauge', 16)} Limit Budget Kategori</h2>
          <p class="hint">
            ${
              s.budgetStatus.length > 0
                ? s.overBudgetCount > 0
                  ? `<span style="color:var(--danger);font-weight:600;">${s.overBudgetCount} kategori melewati batas (Miss)</span>`
                  : `Semua ${s.budgetStatus.length} kategori masih dalam batas aman`
                : 'Pasang batas bulanan per kategori agar tahu mana yang aman atau miss.'
            }
          </p>
        </div>
        <button class="btn sm" id="btn-open-budgets">${s.budgetStatus.length > 0 ? 'Atur' : '+ Set Limit'}</button>
      </div>
      ${
        s.budgetStatus.length > 0
          ? `<div class="breakdown-list">
              ${s.budgetStatus
                .slice(0, 5)
                .map((b) => {
                  const barColor =
                    b.status === 'over'
                      ? 'var(--danger)'
                      : b.status === 'warning'
                        ? 'var(--warning)'
                        : 'var(--primary)';
                  const badgeHtml =
                    b.status === 'over'
                      ? `<span class="badge danger">Miss +${formatShortIDR(Math.abs(b.remaining))}</span>`
                      : b.status === 'warning'
                        ? `<span class="badge warning">Mepet (${b.pct}%)</span>`
                        : `<span class="badge income">Aman (${b.pct}%)</span>`;
                  return `
                    <div class="breakdown-row">
                      <div class="breakdown-top">
                        <span class="breakdown-name">${icon(b.icon, 15)} ${esc(b.name)}</span>
                        ${badgeHtml}
                      </div>
                      <div class="breakdown-bar-track">
                        <div class="breakdown-bar-fill" style="width:${Math.min(100, b.pct)}%;background:${barColor}"></div>
                      </div>
                      <div class="goal-amounts">
                        <span>Terpakai <strong>${formatIDR(b.spent)}</strong></span>
                        <span>Limit ${formatIDR(b.limit)}</span>
                      </div>
                    </div>`;
                })
                .join('')}
            </div>`
          : ''
      }
    </div>

    <!-- Plan Terjadwal Mendatang (Langsung di Halaman Awal) -->
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title inline-icon-text">${icon('calendar', 16)} Plan Terjadwal (${s.upcomingPlans.length})</h2>
          <p class="hint">Tidak mempengaruhi saldo sampai kamu klik <strong>Realisasi</strong>.</p>
        </div>
        <button class="btn sm primary" id="btn-add-plan">+ Plan</button>
      </div>
      ${
        s.upcomingPlans.length > 0
          ? `<div class="tx-list">
              ${s.upcomingPlans
                .map((p) => {
                  const cat = catMap.get(p.categoryId) || { icon: 'calendar', name: 'Plan' };
                  const isInc = p.type === 'income';
                  return `
                    <div class="plan-item" style="cursor:default;">
                      <div class="tx-left" data-plan-id="${p.id}" style="cursor:pointer;flex:1;">
                        <div class="tx-icon ${isInc ? 'income' : p.nature || 'jajan'}">${icon(cat.icon, 18)}</div>
                        <div class="tx-info">
                          <div class="tx-name">${esc(p.title)}</div>
                          <div class="tx-meta">
                            <span class="badge ${isInc ? 'income' : p.nature || 'jajan'}">${isInc ? 'Plan Masuk' : p.nature === 'wajib' ? 'Plan Wajib' : 'Plan Jajan'}</span>
                            ${p.isDue ? `<span class="badge warning">Jatuh Tempo</span>` : ''}
                            <span>${formatDateID(p.date)}</span>
                          </div>
                          <div class="tx-amount ${isInc ? 'income' : 'expense'}" style="text-align:left;margin-top:2px;">${isInc ? '+' : '-'}${formatIDR(p.amount)}</div>
                        </div>
                      </div>
                      <button type="button" class="btn sm primary" data-realize-plan="${p.id}">Realisasi</button>
                    </div>`;
                })
                .join('')}
            </div>`
          : `<div class="empty-inline">Belum ada plan terjadwal. Contoh: bikin plan 3× hari Minggu @ Rp 150.000 — baru memotong saldo jika kamu klik Realisasi.</div>`
      }
    </div>

    <!-- Wajib vs Jajan Bar -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Rasio Wajib vs Jajan</h2>
        <span class="badge ${s.jajanRatio > 40 ? 'danger' : 'jajan'}">Jajan ${s.jajanRatio}%</span>
      </div>
      ${
        s.totalExpense > 0
          ? `
        <div class="ratio-bar">
          <div class="ratio-seg wajib" style="width:${s.wajibRatio}%"></div>
          <div class="ratio-seg jajan" style="width:${s.jajanRatio}%"></div>
        </div>
        <div class="legend-row">
          <span class="legend-item"><span class="dot" style="background:var(--wajib)"></span>Wajib ${s.wajibRatio}% (${formatShortIDR(s.totalWajib)})</span>
          <span class="legend-item"><span class="dot" style="background:var(--jajan)"></span>Jajan ${s.jajanRatio}% (${formatShortIDR(s.totalJajan)})</span>
          ${s.totalTabungan > 0 ? `<span class="legend-item"><span class="dot" style="background:var(--tabungan)"></span>Tabungan (${formatShortIDR(s.totalTabungan)})</span>` : ''}
        </div>`
          : `<div class="empty-inline">Belum ada pengeluaran di periode ini.</div>`
      }
    </div>

    <!-- Unpaid Bills Reminder + 1-Tap Apply -->
    ${
      s.unpaidBillsCount > 0
        ? `
      <div class="card">
        <div class="card-header" style="margin-bottom:8px;">
          <div>
            <div class="card-title inline-icon-text">${icon('calendar', 15)} ${s.unpaidBillsCount} Template Wajib Belum Diterapkan</div>
            <div class="hint">Total ${formatIDR(s.unpaidBillsTotal)} untuk ${s.range.label}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn sm primary flex-1 inline-icon-text" style="justify-content:center;" id="btn-dash-apply-bills">${icon('zap', 14)} Terapkan Semua</button>
          <button class="btn sm" id="btn-goto-bills">Lihat Daftar</button>
        </div>
      </div>`
        : ''
    }

    <!-- Utang & Piutang Aktif (Carry-Over) -->
    ${
      activeDebts.length > 0
        ? `
      <div class="card">
        <div class="card-header" style="margin-bottom:8px;">
          <div>
            <h2 class="card-title inline-icon-text">${icon('creditCard', 16)} Utang & Piutang Aktif</h2>
            <p class="hint">Carry-over otomatis ke bulan berikutnya sampai lunas.</p>
          </div>
          <button class="btn sm" id="btn-goto-debts">Kelola</button>
        </div>
        <div class="summary-grid two-col" style="margin-bottom:0;">
          <div class="stat-box">
            <span class="stat-label">Sisa Utang</span>
            <span class="stat-val ${totalSisaUtang > 0 ? 'danger' : ''}">${formatIDR(totalSisaUtang)}</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">Sisa Piutang</span>
            <span class="stat-val ${totalSisaPiutang > 0 ? 'income' : ''}">${formatIDR(totalSisaPiutang)}</span>
          </div>
        </div>
      </div>`
        : ''
    }

    <!-- Savings Goals Preview -->
    ${
      state.goals.length > 0
        ? `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title inline-icon-text">${icon('target', 16)} Target Tabungan (${state.goals.length})</h2>
          <button class="btn sm" id="btn-goto-goals">Simulasi</button>
        </div>
        <div class="breakdown-list">
          ${state.goals
            .slice(0, 2)
            .map((g) => {
              const p = calculateGoalProjection(g);
              return `
                <div class="breakdown-row">
                  <div class="breakdown-top">
                    <span class="breakdown-name">${icon(g.icon || 'target', 16)} ${esc(g.name)}</span>
                    <span class="hint">${p.achieved ? 'Tercapai' : `± ${p.durationLabel} (${p.etaLabel})`}</span>
                  </div>
                  <div class="breakdown-bar-track">
                    <div class="breakdown-bar-fill" style="width:${p.pct}%;background:var(--tabungan)"></div>
                  </div>
                  <div class="goal-amounts">
                    <span>${formatShortIDR(p.saved)} / ${formatShortIDR(p.target)}</span>
                    <strong>${p.pct}%</strong>
                  </div>
                </div>`;
            })
            .join('')}
        </div>
      </div>`
        : ''
    }

    <!-- Top 3 Pengeluaran -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Top 3 Pengeluaran Bulan Ini</h2>
        <button class="btn sm" id="btn-goto-report">Detail Report</button>
      </div>
      ${
        topCategories.length > 0
          ? `<div class="breakdown-list">
              ${topCategories
                .map((b) => {
                  const pct = s.totalExpense > 0 ? Math.round((b.amount / s.totalExpense) * 100) : 0;
                  return `
                    <div class="breakdown-row">
                      <div class="breakdown-top">
                        <span class="breakdown-name">${icon(b.icon, 16)} ${esc(b.name)} <span class="badge ${b.nature}">${b.nature}</span></span>
                        <span><strong>${formatIDR(b.amount)}</strong> (${pct}%)</span>
                      </div>
                      <div class="breakdown-bar-track">
                        <div class="breakdown-bar-fill" style="width:${pct}%;background:${b.nature === 'wajib' ? 'var(--wajib)' : 'var(--jajan)'}"></div>
                      </div>
                    </div>`;
                })
                .join('')}
            </div>`
          : `<div class="empty-inline">Catat pengeluaran pertamamu dengan tombol <strong>+</strong> di bawah.</div>`
      }
    </div>

    <!-- Recent Transactions -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Transaksi Terbaru</h2>
        <button class="btn sm" id="btn-goto-tx">Semua</button>
      </div>
      ${
        recentTx.length > 0
          ? `<div class="tx-list">${recentTx.map((tx) => renderTxItem(tx, catMap)).join('')}</div>`
          : `<div class="empty-inline">Belum ada transaksi bulan ini.</div>`
      }
    </div>
  `;

  $('#btn-hero-sim')?.addEventListener('click', () => {
    state.planTab = 'sim';
    switchView('plan');
  });
  $('#btn-hero-plan')?.addEventListener('click', () => openPlanModal(null));
  $('#btn-add-plan')?.addEventListener('click', () => openPlanModal(null));
  $('#btn-set-daily-limit')?.addEventListener('click', openDailyLimitModal);
  $('#btn-open-budgets')?.addEventListener('click', openBudgetsModal);
  el.querySelectorAll('[data-plan-id]').forEach((node) => {
    node.addEventListener('click', () => {
      const p = state.plans.find((x) => x.id === node.dataset.planId);
      if (p) openPlanModal(p);
    });
  });
  el.querySelectorAll('[data-realize-plan]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = state.plans.find((x) => x.id === btn.dataset.realizePlan);
      if (!p) return;
      const ok = await realizePlanById(p.id);
      if (ok) {
        showToast(
          p.type === 'income'
            ? `Plan "${p.title}" direalisasikan (+${formatIDR(p.amount)} ke saldo)`
            : `Plan "${p.title}" direalisasikan (-${formatIDR(p.amount)} dari saldo)`
        );
        renderAll();
      }
    });
  });

  $('#btn-dash-apply-bills')?.addEventListener('click', async () => {
    const count = await applyUnpaidBillsForPeriod(state.periodKey);
    if (count > 0) {
      await loadAllData();
      showToast(`${count} pengeluaran wajib bulan ini langsung diterapkan`);
      renderAll();
    }
  });
  $('#btn-goto-bills')?.addEventListener('click', () => {
    state.planTab = 'bills';
    switchView('plan');
  });
  $('#btn-goto-debts')?.addEventListener('click', () => switchView('debts'));
  $('#btn-goto-goals')?.addEventListener('click', () => {
    state.planTab = 'goals';
    switchView('plan');
  });
  $('#btn-goto-today-report')?.addEventListener('click', () => openDailyHistoryModal('all'));
  $('#btn-goto-report')?.addEventListener('click', () => switchView('report'));
  $('#btn-goto-tx')?.addEventListener('click', () => switchView('transactions'));
  bindTxItemClicks(el);
}

function renderTxItem(tx, catMap) {
  const cat = catMap.get(tx.categoryId) || { name: 'Lainnya', icon: 'tag' };
  const isWithdraw = tx.type === 'saving_withdraw';
  const isSaving = tx.type === 'saving' || (tx.type === 'expense' && tx.nature === 'tabungan');
  const badgeType =
    tx.type === 'income'
      ? 'income'
      : isWithdraw
        ? 'warning'
        : isSaving
          ? 'tabungan'
          : tx.nature || 'jajan';
  const badgeText =
    tx.type === 'income'
      ? 'Masuk'
      : isWithdraw
        ? 'Tarik Tabungan'
        : isSaving
          ? 'Tabungan'
          : tx.nature === 'wajib'
            ? 'Wajib'
            : 'Jajan';
  const sign = tx.type === 'income' || isWithdraw ? '+' : isSaving ? '' : '-';
  const goal = tx.goalId ? state.goals.find((g) => g.id === tx.goalId) : null;
  const amtClass =
    tx.type === 'income'
      ? 'income'
      : isWithdraw
        ? 'withdraw'
        : isSaving
          ? 'tabungan'
          : 'expense';

  return `
    <div class="tx-item" data-tx-id="${tx.id}">
      <div class="tx-left">
        <div class="tx-icon ${isWithdraw ? 'jajan' : badgeType}">${icon(cat.icon, 19)}</div>
        <div class="tx-info">
          <div class="tx-name">${esc(tx.note || cat.name)}</div>
          <div class="tx-meta">
            <span class="badge ${badgeType}">${badgeText}</span>
            ${goal ? `<span class="badge tabungan">${esc(goal.name)}</span>` : ''}
            <span>${esc(cat.name)}</span>
            <span>• ${formatDateID(tx.date)}</span>
          </div>
        </div>
      </div>
      <div class="tx-amount ${amtClass}">${sign}${formatIDR(tx.amount)}</div>
    </div>
  `;
}

function bindTxItemClicks(container) {
  container.querySelectorAll('.tx-item').forEach((node) => {
    node.addEventListener('click', () => {
      const tx = state.transactions.find((t) => t.id === node.dataset.txId);
      if (tx) openTxModal(tx);
    });
  });
}

// ==========================================
// VIEW 2: TRANSACTIONS
// ==========================================
function renderTransactions(s) {
  const el = $('#view-transactions');
  const catMap = new Map(state.categories.map((c) => [c.id, c]));

  const filtered = s.transactions.filter((tx) => {
    const isWithdraw = tx.type === 'saving_withdraw';
    const isSaving = tx.type === 'saving' || (tx.type === 'expense' && tx.nature === 'tabungan');
    if (state.txFilter === 'income' && tx.type !== 'income') return false;
    if (state.txFilter === 'wajib' && !(tx.type === 'expense' && tx.nature === 'wajib')) return false;
    if (state.txFilter === 'jajan' && !(tx.type === 'expense' && !isSaving && tx.nature !== 'wajib')) return false;
    if (state.txFilter === 'tabungan' && !(isSaving || isWithdraw)) return false;

    if (state.txSearch.trim()) {
      const q = state.txSearch.toLowerCase();
      const cat = catMap.get(tx.categoryId);
      const hay = `${tx.note || ''} ${cat?.name || ''} ${tx.date}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filters = [
    { key: 'all', label: `Semua (${s.transactions.length})` },
    { key: 'wajib', label: '<span class="dot" style="background:var(--wajib)"></span> Wajib' },
    { key: 'jajan', label: '<span class="dot" style="background:var(--jajan)"></span> Jajan' },
    { key: 'tabungan', label: '<span class="dot" style="background:var(--tabungan)"></span> Tabungan' },
    { key: 'income', label: '<span class="dot" style="background:var(--income)"></span> Pemasukan' }
  ];

  el.innerHTML = `
    <input type="search" id="tx-search-input" class="search-input" placeholder="Cari catatan atau kategori..." value="${esc(state.txSearch)}" />
    <div class="filter-bar">
      ${filters
        .map(
          (f) =>
            `<button class="filter-chip ${state.txFilter === f.key ? 'active' : ''}" data-filter="${f.key}">${f.label}</button>`
        )
        .join('')}
    </div>
    <div class="card" id="tx-list-container">
      ${
        filtered.length > 0
          ? `<div class="tx-list">${filtered.map((tx) => renderTxItem(tx, catMap)).join('')}</div>`
          : `<div class="empty-state">Tidak ada transaksi yang cocok di periode ini.</div>`
      }
    </div>
  `;

  $('#tx-search-input').addEventListener('input', (e) => {
    state.txSearch = e.target.value;
    const q = state.txSearch.trim().toLowerCase();
    const list = s.transactions.filter((tx) => {
      const isWithdraw = tx.type === 'saving_withdraw';
      const isSaving = tx.type === 'saving' || (tx.type === 'expense' && tx.nature === 'tabungan');
      if (state.txFilter === 'income' && tx.type !== 'income') return false;
      if (state.txFilter === 'wajib' && !(tx.type === 'expense' && tx.nature === 'wajib')) return false;
      if (state.txFilter === 'jajan' && !(tx.type === 'expense' && !isSaving && tx.nature !== 'wajib')) return false;
      if (state.txFilter === 'tabungan' && !(isSaving || isWithdraw)) return false;
      if (q) {
        const cat = catMap.get(tx.categoryId);
        const hay = `${tx.note || ''} ${cat?.name || ''} ${tx.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const box = $('#tx-list-container');
    box.innerHTML =
      list.length > 0
        ? `<div class="tx-list">${list.map((tx) => renderTxItem(tx, catMap)).join('')}</div>`
        : `<div class="empty-state">Tidak ada transaksi yang cocok di periode ini.</div>`;
    bindTxItemClicks(box);
  });

  el.querySelectorAll('.filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.txFilter = btn.dataset.filter;
      renderTransactions(s);
    });
  });

  bindTxItemClicks(el);
}

function buildReportInsights(r, isMonthMode) {
  if (r.totalExpense <= 0 && r.totalIncome <= 0) return [];
  const items = [];

  // 1. Rata-rata keluar/hari & rasio menabung
  const activeDays = Math.max(
    1,
    r.dailyTrend ? r.dailyTrend.filter((d) => d.date <= toISODate(new Date())).length || r.dailyTrend.length : 1
  );
  const avgDaily = Math.round(r.totalExpense / activeDays);
  const saveRatio =
    r.totalIncome > 0 ? Math.round((Math.max(0, r.effectiveTabungan) / r.totalIncome) * 100) : null;
  items.push(
    `Rata-rata pengeluaran: <strong>${formatIDR(avgDaily)} / hari</strong>` +
      (saveRatio !== null ? ` • Rasio menabung: <strong>${saveRatio}%</strong> dari pemasukan.` : '.')
  );

  // 2. Pos Jajan paling sering / terbesar
  const jajanCats = (r.breakdown || []).filter((b) => b.nature === 'jajan');
  if (jajanCats.length > 0) {
    const topJajan = jajanCats[0];
    const mostFreq = [...jajanCats].sort((a, b) => b.count - a.count || b.amount - a.amount)[0];
    if (topJajan.categoryId === mostFreq.categoryId) {
      items.push(
        `Jajan terbesar & tersering: <strong>${esc(topJajan.name)}</strong> (${topJajan.count}× transaksi, total <strong>${formatIDR(topJajan.amount)}</strong>).`
      );
    } else {
      items.push(
        `Jajan terbesar: <strong>${esc(topJajan.name)}</strong> (${formatIDR(topJajan.amount)}) • Tersering: <strong>${esc(mostFreq.name)}</strong> (${mostFreq.count}×).`
      );
    }
  }

  // 3. Pola Weekend vs Weekday (when range has >= 5 days)
  if (r.dailyTrend && r.dailyTrend.length >= 5) {
    let wkndSum = 0,
      wkndDays = 0,
      wkdySum = 0,
      wkdyDays = 0;
    const todayISO = toISODate(new Date());
    for (const d of r.dailyTrend) {
      if (d.date > todayISO) continue;
      const [y, m, day] = d.date.split('-').map(Number);
      const dow = new Date(y, m - 1, day).getDay();
      if (dow === 0 || dow === 6) {
        wkndSum += d.total;
        wkndDays++;
      } else {
        wkdySum += d.total;
        wkdyDays++;
      }
    }
    if (wkndDays > 0 && wkdyDays > 0 && (wkndSum > 0 || wkdySum > 0)) {
      const avgWknd = Math.round(wkndSum / wkndDays);
      const avgWkdy = Math.round(wkdySum / wkdyDays);
      if (avgWknd > avgWkdy * 1.15) {
        items.push(
          `Pola akhir pekan: rata-rata keluar saat <strong>Weekend (${formatShortIDR(avgWknd)}/hr)</strong> lebih tinggi dari hari kerja (${formatShortIDR(avgWkdy)}/hr).`
        );
      } else if (avgWkdy > avgWknd * 1.15) {
        items.push(
          `Pola hari kerja: rata-rata keluar saat <strong>Weekday (${formatShortIDR(avgWkdy)}/hr)</strong> lebih tinggi dari weekend (${formatShortIDR(avgWknd)}/hr).`
        );
      }
    }
  }

  return items;
}

function buildWhatsAppSummaryText(r, s, rangeTitle, isMonthMode) {
  const lines = [
    `*Laporan Keuangan — ${rangeTitle}*`,
    ``,
    `• Pemasukan: ${formatIDR(r.totalIncome)}`,
    `• Total Pengeluaran: ${formatIDR(r.totalExpense)}`,
    `  - Wajib: ${formatIDR(r.totalWajib)}`,
    `  - Jajan: ${formatIDR(r.totalJajan)}`,
    `• Tabungan Bersih: ${formatIDR(r.effectiveTabungan)}`
  ];

  if (isMonthMode) {
    lines.push(`• Total Saldo Sekarang: ${formatIDR(s.totalSaldoSekarang)}`);
    const prev = getSummary(shiftPeriodKey(state.periodKey, -1));
    if (prev.totalExpense > 0) {
      const diff = s.totalExpense - prev.totalExpense;
      const pct = Math.abs(calcPctChange(s.totalExpense, prev.totalExpense) || 0);
      if (diff < 0) lines.push(`• Status vs ${prev.range.shortLabel}: Lebih Hemat ${formatIDR(Math.abs(diff))} (${pct}%)`);
      else if (diff > 0) lines.push(`• Status vs ${prev.range.shortLabel}: Lebih Boros ${formatIDR(diff)} (${pct}%)`);
    }
  }

  const top3 = (r.breakdown || []).filter((b) => b.nature !== 'tabungan').slice(0, 3);
  if (top3.length > 0) {
    lines.push(``, `*Top Pengeluaran:*`);
    top3.forEach((b, i) => {
      lines.push(`${i + 1}. ${b.name} (${b.nature}): ${formatIDR(b.amount)}`);
    });
  }

  const appLabel = (state.settings?.appName || 'DompetKu').trim() || 'DompetKu';
  lines.push(``, `_Dibuat dari ${appLabel}_`);
  return lines.join('\n');
}

function buildIncomeComparisonCardHTML(s) {
  const prevKey = shiftPeriodKey(state.periodKey, -1);
  const prev = getSummary(prevKey);
  const diffAmt = s.totalIncome - prev.totalIncome;
  const pct = calcPctChange(s.totalIncome, prev.totalIncome);

  if (prev.totalIncome === 0) {
    return `
      <div class="card">
        <div class="card-header" style="margin-bottom:4px;">
          <h2 class="card-title inline-icon-text">${icon('trendingUp', 15)} Pemasukan vs ${prev.range.shortLabel}</h2>
        </div>
        <div class="hint">Belum ada data pemasukan di ${prev.range.shortLabel} untuk dibandingkan.</div>
      </div>`;
  }

  const isUp = diffAmt > 0;
  const isDown = diffAmt < 0;
  const cls = isUp ? 'hemat' : isDown ? 'boros' : '';
  const statusBadge = isUp
    ? `<span class="badge income">Naik ${Math.abs(pct)}%</span>`
    : isDown
      ? `<span class="badge danger">Turun ${Math.abs(pct)}%</span>`
      : `<span class="badge wajib">Sama</span>`;

  const desc = isUp
    ? `Pemasukanmu <strong>naik ${formatIDR(diffAmt)}</strong> dibanding ${prev.range.shortLabel}.`
    : isDown
      ? `Pemasukanmu <strong>turun ${formatIDR(Math.abs(diffAmt))}</strong> dibanding ${prev.range.shortLabel}.`
      : `Total pemasukanmu sama persis dengan ${prev.range.shortLabel}.`;

  return `
    <div class="card ${cls}">
      <div class="card-header" style="margin-bottom:6px;">
        <h2 class="card-title inline-icon-text">${icon('trendingUp', 15)} Pemasukan vs ${prev.range.shortLabel}</h2>
        ${statusBadge}
      </div>
      <div style="font-size:13px;margin-bottom:8px;">${desc}</div>
      <div class="goal-amounts">
        <span>${s.range.shortLabel}: <strong>${formatIDR(s.totalIncome)}</strong></span>
        <span>${prev.range.shortLabel}: <strong>${formatIDR(prev.totalIncome)}</strong></span>
      </div>
    </div>`;
}

// ==========================================
// VIEW 3: REPORT ("Duit Gua Kemana?" + Custom Date Range)
// ==========================================
function renderReport(s) {
  const el = $('#view-report');
  const today = new Date();
  const todayISO = toISODate(today);

  // Determine active date range based on preset
  let startISO = s.range.startISO;
  let endISO = s.range.endISO;

  if (state.reportPreset === 'today') {
    startISO = todayISO;
    endISO = todayISO;
  } else if (state.reportPreset === '7days') {
    const d7 = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    startISO = toISODate(d7);
    endISO = todayISO;
  } else if (state.reportPreset === 'year') {
    const yr = Number(state.periodKey.split('-')[0]) || today.getFullYear();
    startISO = `${yr}-01-01`;
    endISO = `${yr}-12-31`;
  } else if (state.reportPreset === 'custom') {
    startISO = state.reportStartDate || s.range.startISO;
    endISO = state.reportEndDate || todayISO;
  }

  const isMonthMode = state.reportPreset === 'month';
  const r = isMonthMode
    ? s
    : calculateDateRangeSummary({
        startISO,
        endISO,
        transactions: state.transactions,
        categories: state.categories
      });

  const yrLabel = Number(state.periodKey.split('-')[0]) || today.getFullYear();
  const rangeTitle =
    state.reportPreset === 'year'
      ? `Tahun ${yrLabel}`
      : isMonthMode
        ? s.range.label
        : r.label;
  const catMap = new Map(state.categories.map((c) => [c.id, c]));

  // Optional per-category filter ("Filter per Kebutuhan")
  const selectedCatObj =
    state.reportCategory && state.reportCategory !== 'all'
      ? catMap.get(state.reportCategory) || null
      : null;
  const filteredCatTx = selectedCatObj
    ? r.transactions.filter((tx) => tx.categoryId === selectedCatObj.id)
    : [];
  const filteredCatTotal = filteredCatTx.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
  const filteredCatAvg =
    filteredCatTx.length > 0 ? Math.round(filteredCatTotal / filteredCatTx.length) : 0;

  const wajibCatOpts = state.categories.filter((c) => c.group === 'wajib');
  const jajanCatOpts = state.categories.filter((c) => c.group === 'jajan');
  const incomeCatOpts = state.categories.filter((c) => c.group === 'income');
  const isIncomeTab = state.reportTab === 'income';

  // Income breakdown & list for Tab Pemasukan
  const incomeList = r.transactions.filter((tx) => tx.type === 'income');
  const incomeBreakdownMap = new Map();
  for (const tx of incomeList) {
    const cat = catMap.get(tx.categoryId) || { id: tx.categoryId || 'inc', name: 'Pemasukan Lain', icon: 'coins', color: '#0d9488' };
    const prev = incomeBreakdownMap.get(cat.id) || {
      categoryId: cat.id,
      name: cat.name,
      icon: cat.icon,
      color: cat.color || '#0d9488',
      amount: 0,
      count: 0
    };
    prev.amount += Number(tx.amount) || 0;
    prev.count += 1;
    incomeBreakdownMap.set(cat.id, prev);
  }
  const incomeBreakdown = Array.from(incomeBreakdownMap.values()).sort((a, b) => b.amount - a.amount);
  const incomePalette = ['#059669', '#2563eb', '#0d9488', '#0284c7', '#4f46e5'];
  const incomeDonutSvg = renderDonutChart(
    incomeBreakdown.map((b, idx) => ({
      label: b.name,
      value: b.amount,
      color: incomePalette[idx % incomePalette.length]
    })),
    'Pemasukan',
    formatShortIDR(r.totalIncome)
  );

  let expDiff = null;
  let jajanDiff = null;
  if (isMonthMode) {
    const prevKey = shiftPeriodKey(state.periodKey, -1);
    const prev = getSummary(prevKey);
    expDiff = calcPctChange(s.totalExpense, prev.totalExpense);
    jajanDiff = calcPctChange(s.totalJajan, prev.totalJajan);
  }

  const formatDiff = (diff) => {
    if (!isMonthMode) return '';
    if (diff === null) return '<span class="hint">Belum ada data bulan lalu</span>';
    if (diff === 0) return '<span class="hint">Sama dengan bulan lalu</span>';
    const cls = diff > 0 ? 'danger' : 'income';
    const arrow = diff > 0 ? '▲' : '▼';
    return `<span class="badge ${cls}">${arrow} ${Math.abs(diff)}% vs bulan lalu</span>`;
  };

  const donutSvg = renderDonutChart(
    [
      { label: 'Wajib', value: r.totalWajib, color: 'var(--wajib)' },
      { label: 'Jajan', value: r.totalJajan, color: 'var(--jajan)' }
    ],
    'Pengeluaran',
    formatShortIDR(r.totalExpense)
  );

  // Default selected chart day to peakDay (or today if in range)
  const validChartDay =
    r.dailyTrend.find((d) => d.date === state.selectedChartDate) ||
    (r.peakDay && r.peakDay.total > 0 ? r.peakDay : null);
  const selectedDayISO = validChartDay ? validChartDay.date : null;
  const barSvg = renderDailyBarChart(r.dailyTrend, selectedDayISO);
  const insights = buildReportInsights(r, isMonthMode);

  const filteredBreakdown = r.breakdown.filter((b) => {
    if (state.reportFilter === 'wajib') return b.nature === 'wajib';
    if (state.reportFilter === 'jajan') return b.nature === 'jajan';
    return b.nature !== 'tabungan';
  });

  const denom = filteredBreakdown.reduce((sum, b) => sum + b.amount, 0);

  let jajanHealth = '';
  if (isMonthMode && s.jajanOfIncomePct !== null) {
    if (s.jajanOfIncomePct <= 30) {
      jajanHealth = `<span class="badge income">Sehat (${s.jajanOfIncomePct}% dari pemasukan)</span>`;
    } else {
      jajanHealth = `<span class="badge danger">Tinggi (${s.jajanOfIncomePct}% dari pemasukan, ideal ≤30%)</span>`;
    }
  }

  const expenseList = r.transactions.filter(
    (tx) =>
      tx.type === 'expense' && tx.nature !== 'tabungan'
  );

  const withdrawalsHtml =
    r.savingWithdrawals && r.savingWithdrawals.length > 0
      ? `
        <div class="withdraw-log">
          <div class="hint" style="font-weight:700;color:var(--text);">Riwayat Penarikan Tabungan (Alasan Minus):</div>
          ${r.savingWithdrawals
            .map((w) => {
              const g = w.goalId ? state.goals.find((x) => x.id === w.goalId) : null;
              return `
                <div class="withdraw-log-item" data-tx-id="${w.id}" style="cursor:pointer;">
                  <div>
                    <strong>${esc(w.note || 'Tanpa catatan')}</strong>
                    <div class="hint">${formatDateID(w.date)} • ${g ? `Dari Target: ${esc(g.name)}` : 'Dari Tabungan Umum'}</div>
                  </div>
                  <strong style="color:var(--danger);white-space:nowrap;">-${formatIDR(w.amount)}</strong>
                </div>`;
            })
            .join('')}
        </div>`
      : '';

  // Historical Utang & Piutang Report (all records: active + lunas)
  const allDebtsSorted = [...state.debts].sort(
    (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0)
  );
  const utangAll = allDebtsSorted.filter((d) => d.kind === 'utang');
  const piutangAll = allDebtsSorted.filter((d) => d.kind === 'piutang');
  const totalEverUtang = utangAll.reduce((sum, d) => sum + (Number(d.totalAmount) || 0), 0);
  const totalPaidUtang = utangAll.reduce((sum, d) => sum + (Number(d.paidAmount) || 0), 0);
  const totalEverPiutang = piutangAll.reduce((sum, d) => sum + (Number(d.totalAmount) || 0), 0);
  const totalPaidPiutang = piutangAll.reduce((sum, d) => sum + (Number(d.paidAmount) || 0), 0);
  const debtReportHtml =
    allDebtsSorted.length > 0
      ? `
    <!-- Laporan & Riwayat Utang / Piutang -->
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title inline-icon-text">${icon('creditCard', 16)} Laporan & Riwayat Utang / Piutang</h2>
          <p class="hint">Rekap seluruh utang & piutang yang pernah dicatat (aktif maupun sudah lunas).</p>
        </div>
        <button class="btn sm" id="btn-report-goto-debts">Kelola</button>
      </div>
      <div class="summary-grid two-col" style="margin-bottom:10px;">
        <div class="stat-box">
          <span class="stat-label">Total Pernah Utang (${utangAll.length})</span>
          <span class="stat-val danger">${formatIDR(totalEverUtang)}</span>
          <span class="hint">Dibayar: ${formatShortIDR(totalPaidUtang)} • Sisa: ${formatShortIDR(Math.max(0, totalEverUtang - totalPaidUtang))}</span>
        </div>
        <div class="stat-box">
          <span class="stat-label">Total Pernah Piutang (${piutangAll.length})</span>
          <span class="stat-val income">${formatIDR(totalEverPiutang)}</span>
          <span class="hint">Diterima: ${formatShortIDR(totalPaidPiutang)} • Sisa: ${formatShortIDR(Math.max(0, totalEverPiutang - totalPaidPiutang))}</span>
        </div>
      </div>
      <div class="drilldown-list" style="margin-top:0;padding-top:0;border-top:none;">
        ${allDebtsSorted
          .map((d) => {
            const total = Number(d.totalAmount) || 0;
            const paid = Number(d.paidAmount) || 0;
            const rem = Math.max(0, total - paid);
            const lunas = total > 0 && rem === 0;
            const isUtang = d.kind === 'utang';
            return `
              <div class="drilldown-item" data-report-debt="${d.id}">
                <div style="min-width:0;">
                  <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                    <strong>${esc(d.person)}</strong>
                    <span class="badge ${isUtang ? 'danger' : 'income'}">${isUtang ? 'Utang' : 'Piutang'}</span>
                    <span class="badge ${lunas ? 'income' : 'warning'}">${lunas ? 'Lunas' : `Sisa ${formatShortIDR(rem)}`}</span>
                  </div>
                  <div class="hint">${formatDateID(d.date)}${d.note ? ` • ${esc(d.note)}` : ''}</div>
                </div>
                <div style="text-align:right;white-space:nowrap;">
                  <strong>${formatIDR(total)}</strong>
                  <div class="hint">${isUtang ? 'Bayar' : 'Terima'} ${formatShortIDR(paid)}</div>
                </div>
              </div>`;
          })
          .join('')}
      </div>
    </div>`
      : '';

  el.innerHTML = `
    <!-- Sub-tab Report: Pengeluaran vs Pemasukan -->
    <div class="segmented" style="margin-bottom:12px;">
      <button type="button" class="seg-btn ${!isIncomeTab ? 'active' : ''}" data-reptab="expense">Pengeluaran</button>
      <button type="button" class="seg-btn ${isIncomeTab ? 'active' : ''}" data-reptab="income">Pemasukan</button>
    </div>

    <!-- Filter Rentang Tanggal & Share -->
    <div class="card">
      <div class="card-header" style="margin-bottom:8px;">
        <h2 class="card-title inline-icon-text">${icon('calendar', 16)} Rentang Tanggal</h2>
        <div class="share-actions">
          <button class="btn sm wa inline-icon-text" id="btn-share-wa">${icon('share', 13)} WA</button>
          <button class="btn sm inline-icon-text" id="btn-copy-summary">${icon('copy', 13)} Salin</button>
          <button class="btn sm inline-icon-text" id="btn-export-csv">${icon('download', 13)} CSV</button>
        </div>
      </div>
      <div class="filter-bar" style="margin-bottom:4px;">
        <button class="filter-chip ${state.reportPreset === 'today' ? 'active' : ''}" data-rpreset="today">Hari Ini</button>
        <button class="filter-chip ${state.reportPreset === '7days' ? 'active' : ''}" data-rpreset="7days">7 Hari</button>
        <button class="filter-chip ${state.reportPreset === 'month' ? 'active' : ''}" data-rpreset="month">Bulan Ini</button>
        <button class="filter-chip ${state.reportPreset === 'year' ? 'active' : ''}" data-rpreset="year">Tahun Ini</button>
        <button class="filter-chip ${state.reportPreset === 'custom' ? 'active' : ''}" data-rpreset="custom">Custom</button>
      </div>
      <div class="date-range-row">
        <div class="date-range-field">
          <label for="report-start">Dari Tanggal</label>
          <input type="date" id="report-start" value="${startISO}" />
        </div>
        <div class="date-range-field">
          <label for="report-end">Sampai Tanggal</label>
          <input type="date" id="report-end" value="${endISO}" />
        </div>
      </div>
      <div class="field" style="margin-top:10px;">
        <label for="report-cat-select">${isIncomeTab ? 'Filter Sumber Pemasukan' : 'Filter per Kebutuhan / Kategori'}</label>
        <select id="report-cat-select">
          <option value="all" ${!selectedCatObj ? 'selected' : ''}>${isIncomeTab ? 'Semua Sumber Pemasukan' : 'Semua Kategori / Kebutuhan'}</option>
          ${
            isIncomeTab
              ? incomeCatOpts
                  .map(
                    (c) =>
                      `<option value="${c.id}" ${state.reportCategory === c.id ? 'selected' : ''}>${esc(c.name)}</option>`
                  )
                  .join('')
              : `<optgroup label="Pengeluaran Wajib">
                   ${wajibCatOpts
                     .map(
                       (c) =>
                         `<option value="${c.id}" ${state.reportCategory === c.id ? 'selected' : ''}>${esc(c.name)}</option>`
                     )
                     .join('')}
                 </optgroup>
                 <optgroup label="Pengeluaran Jajan">
                   ${jajanCatOpts
                     .map(
                       (c) =>
                         `<option value="${c.id}" ${state.reportCategory === c.id ? 'selected' : ''}>${esc(c.name)}</option>`
                     )
                     .join('')}
                 </optgroup>`
          }
        </select>
      </div>
    </div>

    ${
      selectedCatObj
        ? `
      <!-- Highlight Hasil Filter per Kebutuhan / Sumber -->
      <div class="card hero-card">
        <div class="hero-top">
          <span class="hero-label inline-icon-text">${icon(selectedCatObj.icon, 14)} ${esc(selectedCatObj.name)} • ${rangeTitle}</span>
          <button type="button" id="btn-clear-rcat" class="mode-switch-pill">Reset Filter</button>
        </div>
        <div class="hero-amount">${formatIDR(filteredCatTotal)}</div>
        <div class="hero-sub">
          <span>${filteredCatTx.length}× transaksi${filteredCatTx.length > 0 ? ` • Rata-rata ${formatIDR(filteredCatAvg)} / transaksi` : ''}</span>
        </div>
      </div>
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Riwayat ${esc(selectedCatObj.name)} (${rangeTitle})</h2>
          <strong>${formatIDR(filteredCatTotal)}</strong>
        </div>
        ${
          filteredCatTx.length > 0
            ? `<div class="tx-list">${filteredCatTx.map((tx) => renderTxItem(tx, catMap)).join('')}</div>`
            : `<div class="empty-inline">Belum ada transaksi "${esc(selectedCatObj.name)}" pada rentang ${rangeTitle}.</div>`
        }
      </div>`
        : ''
    }

    ${
      isIncomeTab
        ? `
      <!-- TAB PEMASUKAN -->
      ${isMonthMode ? buildIncomeComparisonCardHTML(s) : ''}

      <div class="card">
        <div class="card-header">
          <h2 class="card-title inline-icon-text">${icon('trendingUp', 16)} Ringkasan Pemasukan (${rangeTitle})</h2>
          <span class="hint">${incomeList.length} transaksi</span>
        </div>
        <div class="summary-grid two-col" style="margin-bottom:0;">
          <div class="stat-box">
            <span class="stat-label">Total Pemasukan</span>
            <span class="stat-val income">${formatIDR(r.totalIncome)}</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">Rata-rata / Transaksi</span>
            <span class="stat-val">${formatIDR(incomeList.length > 0 ? Math.round(r.totalIncome / incomeList.length) : 0)}</span>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Sumber Pemasukan</h2>
        </div>
        <div class="donut-wrap">
          ${incomeDonutSvg}
          <div class="donut-legend">
            ${
              incomeBreakdown.length > 0
                ? incomeBreakdown
                    .map((b, idx) => {
                      const pct = r.totalIncome > 0 ? Math.round((b.amount / r.totalIncome) * 100) : 0;
                      return `
                        <div class="donut-legend-row">
                          <span class="legend-item"><span class="dot" style="background:${incomePalette[idx % incomePalette.length]}"></span>${esc(b.name)} (${pct}%)</span>
                          <strong>${formatIDR(b.amount)}</strong>
                        </div>`;
                    })
                    .join('')
                : `<div class="empty-inline">Belum ada pemasukan di rentang ini.</div>`
            }
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Daftar Pemasukan (${rangeTitle})</h2>
          <strong>${formatIDR(r.totalIncome)}</strong>
        </div>
        ${
          incomeList.length > 0
            ? `<div class="tx-list">${incomeList.map((tx) => renderTxItem(tx, catMap)).join('')}</div>`
            : `<div class="empty-inline">Belum ada catatan pemasukan pada rentang tanggal ini.</div>`
        }
      </div>
      `
        : `
      <!-- TAB PENGELUARAN -->
      ${isMonthMode ? buildComparisonCardHTML(s) : ''}

    <!-- Insight Otomatis -->
    ${
      insights.length > 0
        ? `
      <div class="card">
        <div class="card-header" style="margin-bottom:8px;">
          <h2 class="card-title inline-icon-text">${icon('lightbulb', 16)} Insight Otomatis</h2>
        </div>
        <div class="insight-list">
          ${insights.map((txt) => `<div class="insight-item">${txt}</div>`).join('')}
        </div>
      </div>`
        : ''
    }

    <!-- Ringkasan Akhir -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title inline-icon-text">${icon('barChart', 16)} ${rangeTitle}</h2>
        <span class="hint">${expenseList.length} pengeluaran</span>
      </div>
      <div class="summary-grid two-col" style="margin-bottom:8px;">
        <div class="stat-box">
          <span class="stat-label">Total Pengeluaran</span>
          <span class="stat-val">${formatIDR(r.totalExpense)}</span>
          <div style="margin-top:4px;">${formatDiff(expDiff)}</div>
        </div>
        <div class="stat-box">
          <span class="stat-label">Total Jajan</span>
          <span class="stat-val jajan">${formatIDR(r.totalJajan)}</span>
          <div style="margin-top:4px;">${formatDiff(jajanDiff)}</div>
        </div>
      </div>
      <div class="summary-grid two-col" style="margin-bottom:0;">
        <div class="stat-box">
          <span class="stat-label">Total Wajib</span>
          <span class="stat-val wajib">${formatIDR(r.totalWajib)}</span>
        </div>
        <div class="stat-box">
          <span class="stat-label">${isMonthMode ? 'Sisa Kas Bulan Ini' : 'Pemasukan Rentang Ini'}</span>
          <span class="stat-val ${isMonthMode && r.cashflow < 0 ? 'danger' : 'income'}">${formatIDR(isMonthMode ? r.cashflow : r.totalIncome)}</span>
        </div>
      </div>
    </div>

    ${
      !isMonthMode
        ? `
      <!-- Detail Daftar Pengeluaran pada Range Tanggal -->
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Daftar Pengeluaran (${rangeTitle})</h2>
          <strong>${formatIDR(r.totalExpense)}</strong>
        </div>
        ${
          expenseList.length > 0
            ? `<div class="tx-list">${expenseList.map((tx) => renderTxItem(tx, catMap)).join('')}</div>`
            : `<div class="empty-inline">Tidak ada pengeluaran pada rentang tanggal ini.</div>`
        }
      </div>`
        : ''
    }

    <!-- Donut Chart Pengeluaran (Terpisah dari Tabungan) -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Komposisi Pengeluaran (Wajib vs Jajan)</h2>
        ${jajanHealth}
      </div>
      <div class="donut-wrap">
        ${donutSvg}
        <div class="donut-legend">
          <div class="donut-legend-row">
            <span class="legend-item"><span class="dot" style="background:var(--wajib)"></span>Wajib</span>
            <strong>${formatIDR(r.totalWajib)}</strong>
          </div>
          <div class="donut-legend-row">
            <span class="legend-item"><span class="dot" style="background:var(--jajan)"></span>Jajan</span>
            <strong>${formatIDR(r.totalJajan)}</strong>
          </div>
        </div>
      </div>
    </div>

    <!-- Ringkasan Tabungan & Target (Terpisah dari Pengeluaran) -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title inline-icon-text">${icon('piggyBank', 16)} Ringkasan Tabungan & Penarikan</h2>
      </div>
      <div class="donut-legend" style="width:100%;">
        <div class="donut-legend-row">
          <span class="legend-item"><span class="dot" style="background:var(--tabungan)"></span>Disetor ke Tabungan Umum</span>
          <strong>+${formatIDR(r.totalTabunganUmum)}</strong>
        </div>
        <div class="donut-legend-row">
          <span class="legend-item"><span class="dot" style="background:var(--primary)"></span>Dialokasikan ke Target Tabungan</span>
          <strong>+${formatIDR(r.totalTabunganTarget)}</strong>
        </div>
        ${
          r.totalTarikTabungan > 0
            ? `<div class="donut-legend-row" style="color:var(--warning);">
                 <span>Ditarik untuk Tambah Saldo</span>
                 <strong>-${formatIDR(r.totalTarikTabungan)}</strong>
               </div>`
            : ''
        }
        ${
          r.deficitAmount > 0
            ? `<div class="donut-legend-row" style="color:var(--danger);">
                 <span>Defisit Pengeluaran (mengurangi tabungan)</span>
                 <strong>-${formatIDR(r.deficitAmount)}</strong>
               </div>`
            : ''
        }
        <div class="donut-legend-row" style="padding-top:8px;border-top:1px solid var(--border);">
          <strong>Tabungan Bersih Periode Ini</strong>
          <strong style="color:${r.effectiveTabungan < 0 ? 'var(--danger)' : 'var(--tabungan)'};">${formatIDR(r.effectiveTabungan)}</strong>
        </div>
        ${
          isMonthMode
            ? `<div class="donut-legend-row">
                 <strong>Total Akumulasi Tabungan (Semua Bulan)</strong>
                 <strong style="color:var(--primary);">${formatIDR(s.totalAccumulatedSavings)}</strong>
               </div>`
            : ''
        }
      </div>
      ${withdrawalsHtml}
    </div>

    ${debtReportHtml}

    <!-- Daily Trend (Tap-to-Inspect) -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Tren Pengeluaran Harian</h2>
        <span class="hint">Tap batang untuk detail</span>
      </div>
      <div id="daily-chart-wrap">${barSvg}</div>
      ${
        validChartDay
          ? `<div id="chart-inspect-box" class="chart-inspect-box">
               <strong>${formatDateID(validChartDay.date)}</strong>
               <span>Total <strong>${formatIDR(validChartDay.total)}</strong> (Wajib ${formatShortIDR(validChartDay.wajib)} • Jajan ${formatShortIDR(validChartDay.jajan)})</span>
             </div>`
          : ''
      }
      <div class="legend-row" style="margin-top:8px;">
        <span class="legend-item"><span class="dot" style="background:var(--wajib)"></span>Wajib</span>
        <span class="legend-item"><span class="dot" style="background:var(--jajan)"></span>Jajan</span>
      </div>
    </div>

    <!-- Category Breakdown (Tap untuk Drill-Down) -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Duit Kemana Aja? (Per Kategori)</h2>
        <span class="hint">Tap kategori untuk rincian</span>
      </div>
      <div class="filter-bar">
        <button class="filter-chip ${state.reportFilter === 'all' ? 'active' : ''}" data-rfilter="all">Semua</button>
        <button class="filter-chip ${state.reportFilter === 'wajib' ? 'active' : ''}" data-rfilter="wajib"><span class="dot" style="background:var(--wajib)"></span> Wajib</button>
        <button class="filter-chip ${state.reportFilter === 'jajan' ? 'active' : ''}" data-rfilter="jajan"><span class="dot" style="background:var(--jajan)"></span> Jajan</button>
      </div>
      ${
        filteredBreakdown.length > 0
          ? `<div class="breakdown-list">
              ${filteredBreakdown
                .map((b) => {
                  const pct = denom > 0 ? Math.round((b.amount / denom) * 100) : 0;
                  const rowKey = `${b.categoryId}__${b.nature}`;
                  const isExpanded = state.expandedReportCat === rowKey;
                  const catBudget = isMonthMode ? Number(state.settings.categoryBudgets?.[b.categoryId]) || 0 : 0;
                  const overAmt = catBudget > 0 ? b.amount - catBudget : 0;
                  const budgetNote =
                    catBudget > 0
                      ? overAmt > 0
                        ? `<span class="badge danger">Miss +${formatShortIDR(overAmt)} dari limit ${formatShortIDR(catBudget)}</span>`
                        : `<span class="badge income">Aman (limit ${formatShortIDR(catBudget)})</span>`
                      : '';
                  const drillItems = isExpanded
                    ? expenseList.filter(
                        (tx) =>
                          tx.categoryId === b.categoryId &&
                          (tx.nature || catMap.get(tx.categoryId)?.group || 'jajan') === b.nature
                      )
                    : [];
                  return `
                    <div class="breakdown-row clickable" data-drill-cat="${rowKey}">
                      <div class="breakdown-top">
                        <span class="breakdown-name">
                          ${icon(b.icon, 16)} ${esc(b.name)}
                          <span class="badge ${b.nature}">${b.nature}</span>
                          <span class="hint">(${b.count}×)</span>
                        </span>
                        <span class="inline-icon-text">
                          <strong>${formatIDR(b.amount)}</strong> (${pct}%)
                          ${icon('chevronDown', 14)}
                        </span>
                      </div>
                      <div class="breakdown-bar-track">
                        <div class="breakdown-bar-fill" style="width:${pct}%;background:${catBudget > 0 && overAmt > 0 ? 'var(--danger)' : b.nature === 'wajib' ? 'var(--wajib)' : 'var(--jajan)'}"></div>
                      </div>
                      ${budgetNote ? `<div>${budgetNote}</div>` : ''}
                      ${
                        isExpanded && drillItems.length > 0
                          ? `<div class="drilldown-list">
                               ${drillItems
                                 .map(
                                   (tx) => `
                                   <div class="drilldown-item" data-drill-tx="${tx.id}">
                                     <div>
                                       <strong>${esc(tx.note || b.name)}</strong>
                                       <div class="hint">${formatDateID(tx.date)}</div>
                                     </div>
                                     <strong>${formatIDR(tx.amount)}</strong>
                                   </div>`
                                 )
                                 .join('')}
                             </div>`
                          : ''
                      }
                    </div>`;
                })
                .join('')}
            </div>`
          : `<div class="empty-inline">Belum ada data pada filter ini.</div>`
      }
    </div>
    `
    }
  `;

  el.querySelectorAll('[data-reptab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reportTab = btn.dataset.reptab;
      state.reportCategory = 'all';
      renderReport(s);
    });
  });

  el.querySelectorAll('[data-rpreset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reportPreset = btn.dataset.rpreset;
      if (state.reportPreset === 'custom' && !state.reportStartDate) {
        state.reportStartDate = startISO;
        state.reportEndDate = endISO;
      }
      renderReport(s);
    });
  });

  $('#report-start')?.addEventListener('change', (e) => {
    state.reportPreset = 'custom';
    state.reportStartDate = e.target.value;
    state.reportEndDate = $('#report-end').value || e.target.value;
    renderReport(s);
  });

  $('#report-end')?.addEventListener('change', (e) => {
    state.reportPreset = 'custom';
    state.reportStartDate = $('#report-start').value || e.target.value;
    state.reportEndDate = e.target.value;
    renderReport(s);
  });

  $('#report-cat-select')?.addEventListener('change', (e) => {
    state.reportCategory = e.target.value || 'all';
    renderReport(s);
  });

  $('#btn-clear-rcat')?.addEventListener('click', () => {
    state.reportCategory = 'all';
    renderReport(s);
  });

  el.querySelectorAll('[data-rfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reportFilter = btn.dataset.rfilter;
      renderReport(s);
    });
  });

  $('#btn-share-wa')?.addEventListener('click', () => {
    const text = buildWhatsAppSummaryText(r, s, rangeTitle, isMonthMode);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  });

  $('#btn-copy-summary')?.addEventListener('click', async () => {
    const text = buildWhatsAppSummaryText(r, s, rangeTitle, isMonthMode);
    try {
      await navigator.clipboard.writeText(text);
      showToast('Ringkasan disalin — siap tempel ke WhatsApp/Notes');
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('Ringkasan disalin');
    }
  });

  $('#btn-export-csv')?.addEventListener('click', () => {
    const txToExport = selectedCatObj ? filteredCatTx : r.transactions;
    const csv = buildCSV(txToExport, state.categories);
    const catSlug = selectedCatObj ? `-${selectedCatObj.name.replace(/[^a-zA-Z0-9]+/g, '_')}` : '';
    const suffix = isMonthMode ? state.periodKey : `${startISO}_sd_${endISO}`;
    downloadFile(csv, `DompetKu-Report-${suffix}${catSlug}.csv`, 'text/csv;charset=utf-8;');
    showToast('Report CSV berhasil diunduh');
  });

  // Tap-to-Inspect on daily bar chart
  el.querySelectorAll('.bar-hit').forEach((barEl) => {
    barEl.addEventListener('click', () => {
      state.selectedChartDate = barEl.dataset.day;
      renderReport(s);
    });
  });

  // Drill-down category rows
  el.querySelectorAll('[data-drill-cat]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-drill-tx]')) return;
      const key = row.dataset.drillCat;
      state.expandedReportCat = state.expandedReportCat === key ? null : key;
      renderReport(s);
    });
  });

  el.querySelectorAll('[data-drill-tx]').forEach((item) => {
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      const tx = state.transactions.find((t) => t.id === item.dataset.drillTx);
      if (tx) openTxModal(tx);
    });
  });

  $('#btn-report-goto-debts')?.addEventListener('click', () => switchView('debts'));
  el.querySelectorAll('[data-report-debt]').forEach((item) => {
    item.addEventListener('click', () => {
      const d = state.debts.find((x) => x.id === item.dataset.reportDebt);
      if (d) openDebtModal(d);
    });
  });

  bindTxItemClicks(el);
  el.querySelectorAll('.withdraw-log-item').forEach((node) => {
    node.addEventListener('click', () => {
      const tx = state.transactions.find((t) => t.id === node.dataset.txId);
      if (tx) openTxModal(tx);
    });
  });
}

// ==========================================
// VIEW 4: RENCANA (Target, Template Wajib, Simulasi Sandbox)
// ==========================================
function renderPlan(s) {
  const el = $('#view-plan');
  el.innerHTML = `
    <div class="segmented three-col" style="margin-bottom:12px;">
      <button type="button" class="seg-btn inline-icon-text" style="justify-content:center;font-size:12px;" data-plantab="goals">${icon('target', 14)} Target</button>
      <button type="button" class="seg-btn inline-icon-text" style="justify-content:center;font-size:12px;" data-plantab="bills">${icon('calendar', 14)} Wajib</button>
      <button type="button" class="seg-btn inline-icon-text" style="justify-content:center;font-size:12px;" data-plantab="sim">${icon('sliders', 14)} Simulasi</button>
    </div>
    <div id="plan-subview"></div>
  `;
  el.querySelectorAll('[data-plantab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.plantab === state.planTab);
    btn.addEventListener('click', () => {
      state.planTab = btn.dataset.plantab;
      renderPlan(s);
    });
  });

  if (state.planTab === 'goals') {
    renderGoalsSection($('#plan-subview'));
  } else if (state.planTab === 'sim') {
    renderSimSandboxSection($('#plan-subview'), s);
  } else {
    renderBillsSection($('#plan-subview'), s);
  }
}

function renderSimSandboxSection(container, s) {
  const baseSaldo = state.simIncludePlans ? s.projectedSaldo : s.totalSaldoSekarang;
  const checkedItems = state.simItems.filter((it) => it.checked);
  const simOut = checkedItems
    .filter((it) => it.type === 'expense')
    .reduce((sum, it) => sum + it.amount, 0);
  const simIn = checkedItems
    .filter((it) => it.type === 'income')
    .reduce((sum, it) => sum + it.amount, 0);
  const finalSaldo = baseSaldo + simIn - simOut;
  const isEnough = finalSaldo >= 0;

  container.innerHTML = `
    <!-- Hasil Simulasi Real-Time -->
    <div class="card hero-card ${isEnough ? '' : 'status-over'}">
      <div class="hero-top">
        <span class="hero-label">Simulasi Pengeluaran (Coretan)</span>
        <span class="mode-switch-pill">${isEnough ? 'Memungkinkan' : 'Tidak Cukup'}</span>
      </div>
      <div class="hero-amount">${formatIDR(finalSaldo)}</div>
      <div class="hero-sub">
        <span>${
          isEnough
            ? `Estimasi sisa saldo jika semua item tercentang dijalankan.`
            : `Saldo kamu masih kurang ${formatIDR(Math.abs(finalSaldo))} untuk semua rencana ini.`
        }</span>
      </div>
      <div class="hero-formula">
        <span>Saldo awal: ${formatShortIDR(baseSaldo)}</span>
        ${simIn > 0 ? `<span>Simulasi masuk: +${formatShortIDR(simIn)}</span>` : ''}
        <span>Simulasi keluar: -${formatShortIDR(simOut)}</span>
      </div>
    </div>

    <!-- Form Tambah Item Simulasi -->
    <div class="card">
      <div class="card-header" style="margin-bottom:8px;">
        <div>
          <h2 class="card-title inline-icon-text">${icon('sliders', 16)} Tambah Rencana Iseng-Iseng</h2>
          <p class="hint">Aman dicoba-coba — tidak mengubah saldo atau transaksi aslimu.</p>
        </div>
        ${state.simItems.length > 0 ? `<button type="button" class="btn sm danger" id="btn-sim-reset">Reset</button>` : ''}
      </div>

      ${
        s.upcomingPlans.length > 0
          ? `<label class="checkbox-row" style="margin-bottom:10px;font-size:12px;">
               <input type="checkbox" id="sim-include-plans" ${state.simIncludePlans ? 'checked' : ''} />
               <span>Hitung dari saldo setelah Plan Terjadwal (${formatIDR(s.projectedSaldo)})</span>
             </label>`
          : ''
      }

      <form id="form-sim-add" style="display:flex;flex-direction:column;gap:8px;width:100%;">
        <div class="sim-add-grid">
          <select id="sim-add-type">
            <option value="expense">- Keluar</option>
            <option value="income">+ Masuk</option>
          </select>
          <input type="text" id="sim-add-name" maxlength="50" placeholder="Misal: Beli sepatu, Liburan..." required />
        </div>
        <div class="sim-add-row">
          <input type="text" id="sim-add-amount" inputmode="numeric" autocomplete="off" placeholder="Nominal (cth: 500.000)" required />
          <button type="submit" class="btn primary">+ Tambah</button>
        </div>
      </form>
    </div>

    <!-- Daftar Item Simulasi (Bisa Centang ON/OFF) -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Daftar Simulasi (${checkedItems.length}/${state.simItems.length} aktif)</h2>
        <span class="hint">Centang untuk hitung</span>
      </div>
      ${
        state.simItems.length > 0
          ? `<div class="tx-list">
              ${state.simItems
                .map(
                  (it) => `
                  <div class="bill-item ${it.checked ? '' : 'paid'}" style="margin-bottom:0;">
                    <label class="checkbox-row" style="flex:1;min-width:0;">
                      <input type="checkbox" data-sim-toggle="${it.id}" ${it.checked ? 'checked' : ''} />
                      <div style="min-width:0;">
                        <div class="tx-name">${esc(it.name)}</div>
                        <div class="hint">${it.type === 'income' ? 'Simulasi Masuk' : 'Simulasi Keluar'}</div>
                      </div>
                    </label>
                    <div style="display:flex;align-items:center;gap:8px;">
                      <strong class="tx-amount ${it.type === 'income' ? 'income' : 'expense'}">${it.type === 'income' ? '+' : '-'}${formatIDR(it.amount)}</strong>
                      <button type="button" class="close-btn" style="width:30px;height:30px;font-size:13px;" data-sim-del="${it.id}" aria-label="Hapus">✕</button>
                    </div>
                  </div>`
                )
                .join('')}
            </div>`
          : `<div class="empty-inline">Belum ada item simulasi.<br/>Tambahkan beberapa rencana pengeluaran/pemasukan di atas untuk tes apakah saldo sekarang cukup!</div>`
      }
    </div>
  `;

  bindMoneyInput($('#sim-add-amount'));

  $('#sim-include-plans')?.addEventListener('change', (e) => {
    state.simIncludePlans = e.target.checked;
    renderSimSandboxSection(container, s);
  });

  $('#form-sim-add').addEventListener('submit', (e) => {
    e.preventDefault();
    const type = $('#sim-add-type').value;
    const name = $('#sim-add-name').value.trim();
    const amount = parseMoneyInput($('#sim-add-amount').value);
    if (!name || !amount || amount <= 0) return;

    state.simItems.push({
      id: generateId('sim'),
      type,
      name,
      amount,
      checked: true
    });
    renderSimSandboxSection(container, s);
  });

  $('#btn-sim-reset')?.addEventListener('click', () => {
    state.simItems = [];
    renderSimSandboxSection(container, s);
  });

  container.querySelectorAll('[data-sim-toggle]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const it = state.simItems.find((x) => x.id === cb.dataset.simToggle);
      if (it) it.checked = cb.checked;
      renderSimSandboxSection(container, s);
    });
  });

  container.querySelectorAll('[data-sim-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.simItems = state.simItems.filter((x) => x.id !== btn.dataset.simDel);
      renderSimSandboxSection(container, s);
    });
  });
}

// ==========================================
// VIEW 5: MENU UTANG & PIUTANG (Monitoring Terpisah)
// ==========================================
function renderDebtsView() {
  const el = $('#view-debts');
  const isUtangTab = state.debtTab === 'utang';

  const allWithCalc = state.debts
    .map((d) => {
      const total = Math.max(0, Number(d.totalAmount) || 0);
      const paid = Math.max(0, Number(d.paidAmount) || 0);
      const remaining = Math.max(0, total - paid);
      const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
      const isPaid = total > 0 && remaining === 0;
      return { ...d, total, paid, remaining, pct, isPaid };
    })
    .sort((a, b) => Number(a.isPaid) - Number(b.isPaid) || (b.createdAt || 0) - (a.createdAt || 0));

  const tabItems = allWithCalc.filter((d) => d.kind === state.debtTab);
  const totalActiveRem = tabItems.filter((d) => !d.isPaid).reduce((sum, d) => sum + d.remaining, 0);
  const totalEver = tabItems.reduce((sum, d) => sum + d.total, 0);
  const totalSettled = tabItems.reduce((sum, d) => sum + d.paid, 0);
  const activeCount = tabItems.filter((d) => !d.isPaid).length;
  const paidCount = tabItems.filter((d) => d.isPaid).length;

  const filtered = tabItems.filter((d) => {
    if (state.debtStatusFilter === 'active') return !d.isPaid;
    if (state.debtStatusFilter === 'paid') return d.isPaid;
    return true;
  });

  el.innerHTML = `
    <!-- Sub-menu Terpisah: Utang Saya vs Piutang -->
    <div class="segmented" style="margin-bottom:12px;">
      <button type="button" class="seg-btn inline-icon-text ${isUtangTab ? 'active' : ''}" style="justify-content:center;" data-debttab="utang">
        ${icon('creditCard', 15)} Utang Saya
      </button>
      <button type="button" class="seg-btn inline-icon-text ${!isUtangTab ? 'active' : ''}" style="justify-content:center;" data-debttab="piutang">
        ${icon('users', 15)} Piutang
      </button>
    </div>

    <!-- Monitoring Khusus Utang / Piutang -->
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title inline-icon-text">
            ${icon(isUtangTab ? 'creditCard' : 'users', 16)}
            ${isUtangTab ? 'Monitoring Utang Saya' : 'Monitoring Piutang (Orang Pinjam)'}
          </h2>
          <p class="hint">Otomatis carry-over ke bulan berikutnya sampai lunas.</p>
        </div>
        <button class="btn sm primary" id="btn-add-debt">
          ${isUtangTab ? '+ Utang' : '+ Piutang'}
        </button>
      </div>
      <div class="summary-grid two-col" style="margin-bottom:8px;">
        <div class="stat-box">
          <span class="stat-label">${isUtangTab ? 'Sisa Utang Aktif' : 'Sisa Piutang Aktif'}</span>
          <span class="stat-val ${isUtangTab ? (totalActiveRem > 0 ? 'danger' : '') : (totalActiveRem > 0 ? 'income' : '')}">${formatIDR(totalActiveRem)}</span>
          <span class="hint">${activeCount} belum lunas</span>
        </div>
        <div class="stat-box">
          <span class="stat-label">${isUtangTab ? 'Total Sudah Dibayar' : 'Total Sudah Diterima'}</span>
          <span class="stat-val tabungan">${formatIDR(totalSettled)}</span>
          <span class="hint">${paidCount} sudah lunas</span>
        </div>
      </div>
      <div class="hint">
        Total historis ${isUtangTab ? 'pernah utang' : 'pernah piutang'}: <strong>${formatIDR(totalEver)}</strong> (${tabItems.length} catatan)
      </div>
    </div>

    <div class="filter-bar">
      <button class="filter-chip ${state.debtStatusFilter === 'active' ? 'active' : ''}" data-dsfilter="active">Belum Lunas (${activeCount})</button>
      <button class="filter-chip ${state.debtStatusFilter === 'paid' ? 'active' : ''}" data-dsfilter="paid">Lunas (${paidCount})</button>
      <button class="filter-chip ${state.debtStatusFilter === 'all' ? 'active' : ''}" data-dsfilter="all">Semua (${tabItems.length})</button>
    </div>

    ${
      filtered.length > 0
        ? filtered
            .map((d) => {
              const recentPays = (d.payments || []).slice(-3).reverse();
              return `
                <div class="goal-card ${d.isPaid ? 'achieved' : ''}">
                  <div class="goal-head">
                    <div class="goal-title-wrap">
                      <div class="tx-icon ${isUtangTab ? 'jajan' : 'income'}">${icon(isUtangTab ? 'creditCard' : 'users', 19)}</div>
                      <div>
                        <div class="tx-name">${esc(d.person)}</div>
                        <div class="tx-meta">
                          <span>Mulai ${formatDateID(d.date)}</span>
                          ${d.dueDate ? `<span>• Tempo ${formatDateID(d.dueDate)}</span>` : ''}
                        </div>
                      </div>
                    </div>
                    <button class="btn sm" data-edit-debt="${d.id}">Edit</button>
                  </div>
                  ${d.note ? `<div class="hint" style="margin-bottom:6px;">${esc(d.note)}</div>` : ''}
                  <div class="goal-progress-track">
                    <div class="goal-progress-fill" style="width:${d.pct}%;background:${isUtangTab ? 'var(--danger)' : 'var(--tabungan)'}"></div>
                  </div>
                  <div class="goal-amounts">
                    <span>${isUtangTab ? 'Dibayar' : 'Diterima'} <strong>${formatIDR(d.paid)}</strong> (${d.pct}%)</span>
                    <span>Total ${formatIDR(d.total)}</span>
                  </div>
                  <div class="goal-eta-row">
                    <span>${d.isPaid ? 'Status: <strong>Lunas</strong>' : `Sisa (Carry-Over): <strong>${formatIDR(d.remaining)}</strong>`}</span>
                    ${
                      !d.isPaid
                        ? `<button class="btn sm primary" data-pay-debt="${d.id}">${isUtangTab ? 'Bayar Cicilan' : 'Terima Bayaran'}</button>`
                        : `<span class="badge income inline-icon-text">${icon('check', 12)} Lunas</span>`
                    }
                  </div>
                  ${
                    recentPays.length > 0
                      ? `<div class="withdraw-log">
                           <div class="hint" style="font-weight:700;">Riwayat Pembayaran Terakhir:</div>
                           ${recentPays
                             .map(
                               (p) => `
                               <div style="display:flex;justify-content:space-between;font-size:12px;">
                                 <span>${formatDateID(p.date)}${p.note ? ` • ${esc(p.note)}` : ''}</span>
                                 <strong>${formatIDR(p.amount)}</strong>
                               </div>`
                             )
                             .join('')}
                         </div>`
                      : ''
                  }
                </div>`;
            })
            .join('')
        : `<div class="card"><div class="empty-state">Belum ada catatan ${isUtangTab ? 'utang' : 'piutang'} di filter ini.<br/>Klik <strong>${isUtangTab ? '+ Utang' : '+ Piutang'}</strong> untuk mulai mencatat.</div></div>`
    }
  `;

  el.querySelectorAll('[data-debttab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.debtTab = btn.dataset.debttab;
      renderDebtsView();
    });
  });

  $('#btn-add-debt')?.addEventListener('click', () => openDebtModal(null, state.debtTab));

  el.querySelectorAll('[data-dsfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.debtStatusFilter = btn.dataset.dsfilter;
      renderDebtsView();
    });
  });

  el.querySelectorAll('[data-edit-debt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const d = state.debts.find((x) => x.id === btn.dataset.editDebt);
      if (d) openDebtModal(d);
    });
  });

  el.querySelectorAll('[data-pay-debt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const d = state.debts.find((x) => x.id === btn.dataset.payDebt);
      if (d) openDebtPayModal(d);
    });
  });
}

function renderGoalsSection(container) {
  const sortedGoals = [...state.goals].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const totalTarget = sortedGoals.reduce((sum, g) => sum + (Number(g.targetAmount) || 0), 0);
  const totalSaved = sortedGoals.reduce((sum, g) => sum + (Number(g.savedAmount) || 0), 0);
  const activeMonthlyPlan = sortedGoals.reduce((sum, g) => {
    const p = calculateGoalProjection(g);
    return sum + (p.achieved ? 0 : p.monthly);
  }, 0);

  const canSyncTarget =
    activeMonthlyPlan > 0 && activeMonthlyPlan !== (Number(state.settings.savingsTarget) || 0);

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title inline-icon-text">${icon('target', 16)} Target Tabungan & Simulasi</h2>
          <p class="hint">Buat beberapa target sekaligus & simulasikan estimasi waktu tercapainya.</p>
        </div>
        <button class="btn sm primary" id="btn-add-goal">+ Target</button>
      </div>
      <div class="summary-grid two-col" style="margin-bottom:${canSyncTarget ? '10px' : '0'};">
        <div class="stat-box">
          <span class="stat-label">Total Terkumpul</span>
          <span class="stat-val tabungan">${formatShortIDR(totalSaved)}</span>
          <span class="hint">dari ${formatShortIDR(totalTarget)}</span>
        </div>
        <div class="stat-box">
          <span class="stat-label">Rencana Nabung / Bln</span>
          <span class="stat-val">${formatShortIDR(activeMonthlyPlan)}</span>
          <span class="hint">${sortedGoals.length} target</span>
        </div>
      </div>
      ${
        canSyncTarget
          ? `<button class="btn sm flex-1 inline-icon-text" id="btn-sync-savings-target" style="width:100%;justify-content:center;">
               ${icon('zap', 14)} Pakai ${formatIDR(activeMonthlyPlan)}/bln sbg Target Tabungan Otomatis
             </button>`
          : ''
      }
    </div>

    ${
      sortedGoals.length > 0
        ? sortedGoals.map((g) => renderGoalCard(g)).join('')
        : `<div class="card"><div class="empty-state">Belum ada target tabungan.<br/>Klik <strong>+ Target</strong> untuk mulai bikin target & simulasi kapan tercapainya!</div></div>`
    }
  `;

  $('#btn-add-goal')?.addEventListener('click', () => openGoalModal(null));

  $('#btn-sync-savings-target')?.addEventListener('click', async () => {
    state.settings = await saveSettings({ savingsTarget: activeMonthlyPlan });
    showToast(`Target tabungan Mode Otomatis diset ke ${formatIDR(activeMonthlyPlan)}/bln`);
    renderAll();
  });

  container.querySelectorAll('[data-edit-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = state.goals.find((x) => x.id === btn.dataset.editGoal);
      if (g) openGoalModal(g);
    });
  });

  container.querySelectorAll('[data-deposit-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = state.goals.find((x) => x.id === btn.dataset.depositGoal);
      if (g) openDepositModal(g);
    });
  });

  container.querySelectorAll('[data-toggle-sim]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleSim;
      state.openSimGoalId = state.openSimGoalId === id ? null : id;
      if (state.openSimGoalId && state.simOverrides[id] === undefined) {
        const g = state.goals.find((x) => x.id === id);
        state.simOverrides[id] = g ? Number(g.monthlyPlan) || 500000 : 500000;
      }
      renderGoalsSection(container);
    });
  });

  // Bind live simulation inputs inside open sim drawer
  if (state.openSimGoalId) {
    const goal = state.goals.find((x) => x.id === state.openSimGoalId);
    const slider = container.querySelector(`#sim-slider-${state.openSimGoalId}`);
    const numInput = container.querySelector(`#sim-input-${state.openSimGoalId}`);
    const outputEl = container.querySelector(`#sim-output-${state.openSimGoalId}`);
    const applyBtn = container.querySelector(`#sim-apply-${state.openSimGoalId}`);

    const updateSimUI = (val) => {
      const cleanVal = Math.max(0, Number(val) || 0);
      state.simOverrides[goal.id] = cleanVal;
      if (outputEl) outputEl.innerHTML = buildSimResultHTML(goal, cleanVal);
    };

    bindMoneyInput(numInput);

    slider?.addEventListener('input', (e) => {
      if (numInput) numInput.value = formatMoneyInput(e.target.value);
      updateSimUI(e.target.value);
    });

    numInput?.addEventListener('input', (e) => {
      const v = parseMoneyInput(e.target.value);
      if (slider) slider.value = Math.min(Number(slider.max), Math.max(Number(slider.min), v));
      updateSimUI(v);
    });

    applyBtn?.addEventListener('click', async () => {
      const nextMonthly = Math.max(0, Number(state.simOverrides[goal.id]) || 0);
      await putOne('goals', { ...goal, monthlyPlan: nextMonthly });
      await loadAllData();
      state.openSimGoalId = null;
      showToast(`Rencana nabung "${goal.name}" diubah jadi ${formatIDR(nextMonthly)}/bln`);
      renderAll();
    });
  }
}

function buildSimResultHTML(goal, simMonthly) {
  const base = calculateGoalProjection(goal);
  const sim = calculateGoalProjection(goal, simMonthly);

  if (sim.achieved) {
    return `Target ini sudah tercapai!`;
  }
  if (sim.monthly <= 0) {
    return `Masukkan nominal nabung per bulan untuk melihat estimasi waktu.`;
  }

  let compare = '';
  if (base.monthsNeeded && sim.monthsNeeded !== base.monthsNeeded) {
    const diff = base.monthsNeeded - sim.monthsNeeded;
    compare =
      diff > 0
        ? ` • <strong>${diff} bulan lebih cepat</strong> dari rencana saat ini!`
        : ` • ${Math.abs(diff)} bulan lebih lama dari rencana saat ini.`;
  }

  return `Dengan nabung <strong>${formatIDR(sim.monthly)}/bulan</strong>, sisa ${formatIDR(sim.remaining)} akan tercapai dalam <strong>${sim.durationLabel}</strong> (perkiraan <strong>${sim.etaLabel}</strong>)${compare}`;
}

function renderGoalCard(goal) {
  const p = calculateGoalProjection(goal);
  const isSimOpen = state.openSimGoalId === goal.id;
  const simVal =
    state.simOverrides[goal.id] !== undefined ? state.simOverrides[goal.id] : p.monthly || 500000;
  const sliderMax = Math.max(
    5000000,
    Math.ceil((p.remaining || p.target || 5000000) / 100000) * 100000
  );
  const sliderStep = sliderMax >= 10000000 ? 100000 : 50000;

  return `
    <div class="goal-card ${p.achieved ? 'achieved' : ''}">
      <div class="goal-head">
        <div class="goal-title-wrap">
          <div class="tx-icon tabungan">${icon(goal.icon || 'target', 20)}</div>
          <div>
            <div class="tx-name">${esc(goal.name)}</div>
            <div class="tx-meta">
              ${
                p.achieved
                  ? `<span class="badge income">Tercapai</span>`
                  : `<span>Rencana ${formatIDR(p.monthly)}/bln</span>`
              }
            </div>
          </div>
        </div>
        <button class="btn sm" data-edit-goal="${goal.id}">Edit</button>
      </div>

      <div class="goal-progress-track">
        <div class="goal-progress-fill" style="width:${p.pct}%"></div>
      </div>
      <div class="goal-amounts">
        <span>Terkumpul <strong>${formatIDR(p.saved)}</strong></span>
        <span>Target ${formatIDR(p.target)} (${p.pct}%)</span>
      </div>

      <div class="goal-eta-row">
        <span class="inline-icon-text">${p.achieved ? `${icon('award', 15)} Target tercapai` : `${icon('clock', 14)} Estimasi: <strong>${p.durationLabel}</strong>`}</span>
        <span>${p.achieved ? '' : `Kurang ${formatShortIDR(p.remaining)} • <strong>${p.etaLabel}</strong>`}</span>
      </div>

      <div class="goal-actions">
        ${
          !p.achieved
            ? `<button class="btn sm primary flex-1" data-deposit-goal="${goal.id}">+ Nabung</button>
               <button class="btn sm flex-1 inline-icon-text" style="justify-content:center;" data-toggle-sim="${goal.id}">${icon('sliders', 14)} ${isSimOpen ? 'Tutup Simulasi' : 'Simulasi'}</button>`
            : `<button class="btn sm flex-1" data-deposit-goal="${goal.id}">+ Tambah Saldo</button>`
        }
      </div>

      ${
        isSimOpen && !p.achieved
          ? `
        <div class="sim-box">
          <div class="card-title inline-icon-text" style="font-size:12px;">${icon('sliders', 14)} Simulasi Kecepatan Nabung</div>
          <input type="range" id="sim-slider-${goal.id}" class="sim-slider" min="50000" max="${sliderMax}" step="${sliderStep}" value="${Math.min(sliderMax, Math.max(50000, simVal))}" />
          <div class="sim-input-row">
            <span class="hint">Rp</span>
            <input type="text" id="sim-input-${goal.id}" inputmode="numeric" autocomplete="off" data-money="true" value="${formatMoneyInput(simVal)}" />
            <span class="hint">/ bulan</span>
          </div>
          <div id="sim-output-${goal.id}" class="sim-preview">${buildSimResultHTML(goal, simVal)}</div>
          <button type="button" id="sim-apply-${goal.id}" class="btn sm primary">Terapkan Rencana Ini</button>
        </div>`
          : ''
      }
    </div>
  `;
}

async function applyUnpaidBillsForPeriod(periodKey) {
  const s = getSummary(periodKey);
  const unpaid = s.billsStatus.filter((b) => !b.isPaid);
  if (unpaid.length === 0) return 0;

  const today = toISODate(new Date());
  const range = s.range;
  const payDate = today >= range.startISO && today <= range.endISO ? today : range.startISO;
  const catMap = new Map(state.categories.map((c) => [c.id, c]));

  for (const bill of unpaid) {
    const cat = catMap.get(bill.categoryId);
    const isSavingBill = bill.kind === 'saving' || cat?.group === 'tabungan';

    await putOne('transactions', {
      id: generateId('tx'),
      type: isSavingBill ? 'saving' : 'expense',
      nature: isSavingBill ? 'tabungan' : 'wajib',
      categoryId: bill.categoryId,
      amount: Number(bill.amount),
      date: payDate,
      note: bill.name,
      goalId: isSavingBill && bill.goalId ? bill.goalId : undefined,
      billId: bill.id,
      billPeriod: periodKey,
      createdAt: Date.now()
    });

    if (isSavingBill && bill.goalId) {
      const g = state.goals.find((x) => x.id === bill.goalId);
      if (g) {
        await putOne('goals', {
          ...g,
          savedAmount: (Number(g.savedAmount) || 0) + Number(bill.amount)
        });
        await loadAllData();
      }
    }
  }
  return unpaid.length;
}

function renderBillsSection(container, s) {
  const catMap = new Map(state.categories.map((c) => [c.id, c]));

  // Find Wajib transactions in this period that are not yet linked to a monthly template
  const unlinkedWajibTx = s.transactions.filter(
    (tx) => tx.type === 'expense' && tx.nature === 'wajib' && !tx.billId
  );
  const unpaidCount = s.billsStatus.filter((b) => !b.isPaid).length;

  // Check if previous period had Wajib transactions (useful when starting a new month with no templates yet)
  const prevSummary = getSummary(shiftPeriodKey(state.periodKey, -1));
  const prevWajibTx =
    state.bills.length === 0
      ? prevSummary.transactions.filter((tx) => tx.type === 'expense' && tx.nature === 'wajib')
      : [];

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title inline-icon-text">${icon('calendar', 16)} Template Pengeluaran Wajib</h2>
          <p class="hint">Otomatis muncul ulang setiap bulan & bisa langsung diterapkan saat input gaji.</p>
        </div>
        <button class="btn sm primary" id="btn-add-bill">+ Tambah</button>
      </div>
      <div class="summary-grid two-col" style="margin-bottom:${unlinkedWajibTx.length > 0 || prevWajibTx.length > 0 || unpaidCount > 0 ? '10px' : '0'};">
        <div class="stat-box">
          <span class="stat-label">Belum Diterapkan</span>
          <span class="stat-val danger">${formatIDR(s.unpaidBillsTotal)}</span>
        </div>
        <div class="stat-box">
          <span class="stat-label">Sudah Diterapkan</span>
          <span class="stat-val income">${formatIDR(s.paidBillsTotal)}</span>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${
          prevWajibTx.length > 0
            ? `<button class="btn sm primary inline-icon-text" id="btn-import-prev-wajib" style="width:100%;justify-content:center;">
                 ${icon('download', 14)} Impor ${prevWajibTx.length} Pengeluaran Wajib dari ${prevSummary.range.shortLabel}
               </button>`
            : ''
        }
        ${
          unlinkedWajibTx.length > 0
            ? `<button class="btn sm inline-icon-text" id="btn-import-wajib-tpl" style="width:100%;justify-content:center;">
                 ${icon('zap', 14)} Jadikan ${unlinkedWajibTx.length} Wajib Bulan Ini sbg Template Bulanan
               </button>`
            : ''
        }
        ${
          unpaidCount > 0
            ? `<button class="btn sm primary inline-icon-text" id="btn-pay-all-bills" style="width:100%;justify-content:center;">
                 ${icon('check', 14)} Terapkan Semua (${unpaidCount}) Wajib Bulan Ini
               </button>`
            : ''
        }
      </div>
    </div>

    <div class="card">
      ${
        s.billsStatus.length > 0
          ? s.billsStatus
              .sort((a, b) => Number(a.isPaid) - Number(b.isPaid) || a.dueDay - b.dueDay)
              .map((bill) => {
                const cat = catMap.get(bill.categoryId) || { icon: 'zap', name: 'Tagihan', group: 'wajib' };
                const isSavingBill = bill.kind === 'saving' || cat.group === 'tabungan';
                const linkedGoal = bill.goalId ? state.goals.find((g) => g.id === bill.goalId) : null;
                return `
                  <div class="bill-item ${bill.isPaid ? 'paid' : ''}">
                    <div class="tx-left" data-edit-bill="${bill.id}" style="cursor:pointer;">
                      <div class="tx-icon ${isSavingBill ? 'tabungan' : 'wajib'}">${icon(cat.icon, 19)}</div>
                      <div class="tx-info">
                        <div class="tx-name">${esc(bill.name)}</div>
                        <div class="tx-meta">
                          <span class="badge ${isSavingBill ? 'tabungan' : 'wajib'}">${isSavingBill ? 'Tabungan' : 'Wajib'}</span>
                          ${linkedGoal ? `<span>${esc(linkedGoal.name)}</span>` : ''}
                          <span>${formatIDR(bill.amount)}</span>
                          <span>• Tgl ${bill.dueDay}</span>
                        </div>
                      </div>
                    </div>
                    ${
                      bill.isPaid
                        ? `<span class="badge income inline-icon-text">${icon('check', 12)} Lunas</span>`
                        : `<button class="btn sm primary" data-pay-bill="${bill.id}">${isSavingBill ? 'Setor' : 'Bayar'}</button>`
                    }
                  </div>`;
              })
              .join('')
          : `<div class="empty-state">Belum ada template wajib bulanan.<br/>Tambahkan manual dengan <strong>+ Tambah</strong>, atau catat pengeluaran Wajib dulu lalu klik <strong>Jadikan Template</strong> agar otomatis muncul tiap bulan.</div>`
      }
    </div>
  `;

  $('#btn-add-bill')?.addEventListener('click', () => openBillModal(null));

  $('#btn-import-prev-wajib')?.addEventListener('click', async () => {
    for (const tx of prevWajibTx) {
      const cat = catMap.get(tx.categoryId);
      const dayNum = Math.max(1, Math.min(28, Number((tx.date || '').split('-')[2]) || 1));
      await putOne('bills', {
        id: generateId('bill'),
        name: tx.note || cat?.name || 'Pengeluaran Wajib',
        amount: Number(tx.amount),
        categoryId: tx.categoryId,
        dueDay: dayNum,
        active: true
      });
    }
    await loadAllData();
    showToast(`${prevWajibTx.length} pos wajib dari ${prevSummary.range.shortLabel} diimpor jadi template`);
    renderAll();
  });

  $('#btn-import-wajib-tpl')?.addEventListener('click', async () => {
    for (const tx of unlinkedWajibTx) {
      const cat = catMap.get(tx.categoryId);
      const dayNum = Math.max(1, Math.min(28, Number((tx.date || '').split('-')[2]) || 1));
      const billId = generateId('bill');
      await putOne('bills', {
        id: billId,
        name: tx.note || cat?.name || 'Pengeluaran Wajib',
        amount: Number(tx.amount),
        categoryId: tx.categoryId,
        dueDay: dayNum,
        active: true
      });
      // Link existing transaction so this month is already marked Lunas (no duplicate)
      await putOne('transactions', {
        ...tx,
        billId,
        billPeriod: state.periodKey
      });
    }
    await loadAllData();
    showToast(`${unlinkedWajibTx.length} pos wajib disimpan sebagai template bulanan`);
    renderAll();
  });

  $('#btn-pay-all-bills')?.addEventListener('click', async () => {
    const count = await applyUnpaidBillsForPeriod(state.periodKey);
    if (count > 0) {
      await loadAllData();
      showToast(`${count} pengeluaran wajib bulan ini diterapkan`);
      renderAll();
    }
  });

  container.querySelectorAll('[data-edit-bill]').forEach((node) => {
    node.addEventListener('click', () => {
      const bill = state.bills.find((b) => b.id === node.dataset.editBill);
      if (bill) openBillModal(bill);
    });
  });

  container.querySelectorAll('[data-pay-bill]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const bill = state.bills.find((b) => b.id === btn.dataset.payBill);
      if (!bill) return;

      const today = toISODate(new Date());
      const range = s.range;
      const payDate = today >= range.startISO && today <= range.endISO ? today : range.startISO;
      const cat = catMap.get(bill.categoryId);
      const isSavingBill = bill.kind === 'saving' || cat?.group === 'tabungan';

      await putOne('transactions', {
        id: generateId('tx'),
        type: isSavingBill ? 'saving' : 'expense',
        nature: isSavingBill ? 'tabungan' : 'wajib',
        categoryId: bill.categoryId,
        amount: Number(bill.amount),
        date: payDate,
        note: bill.name,
        goalId: isSavingBill && bill.goalId ? bill.goalId : undefined,
        billId: bill.id,
        billPeriod: state.periodKey,
        createdAt: Date.now()
      });

      if (isSavingBill && bill.goalId) {
        const g = state.goals.find((x) => x.id === bill.goalId);
        if (g) {
          await putOne('goals', {
            ...g,
            savedAmount: (Number(g.savedAmount) || 0) + Number(bill.amount)
          });
        }
      }

      await loadAllData();
      showToast(isSavingBill ? `Tabungan "${bill.name}" disetor` : `"${bill.name}" dicatat sebagai Wajib`);
      renderAll();
    });
  });
}

// ==========================================
// MODAL: TRANSACTION FORM
// ==========================================
let currentTxType = 'expense';
let currentTxNature = 'jajan';
let currentSavingDir = 'deposit'; // 'deposit' | 'withdraw'

function populateTxCategories(type, nature, selectedId = null) {
  const sel = $('#tx-category');
  let cats = [];
  let others = [];

  if (type === 'income') {
    cats = state.categories.filter((c) => c.group === 'income');
  } else if (type === 'saving') {
    cats = state.categories.filter((c) => c.group === 'tabungan');
  } else {
    cats = state.categories.filter((c) => c.group === nature);
    others = state.categories.filter(
      (c) => (c.group === 'wajib' || c.group === 'jajan') && c.group !== nature
    );
  }

  let html = cats
    .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`)
    .join('');

  if (others.length > 0) {
    html += `<optgroup label="Kategori Pengeluaran Lainnya">${others
      .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`)
      .join('')}</optgroup>`;
  }

  sel.innerHTML = html;
  if (selectedId && state.categories.some((c) => c.id === selectedId)) {
    sel.value = selectedId;
  }
}

function populateTxGoalSelect(type, selectedGoalId = '') {
  const wrap = $('#tx-goal-wrap');
  const sel = $('#tx-goal');
  const label = $('#tx-goal-label');
  const hint = $('#tx-goal-hint');

  if (type === 'income' || (type === 'expense' && state.goals.length === 0)) {
    wrap.classList.add('hidden');
    sel.innerHTML = '<option value="">-</option>';
    return;
  }

  wrap.classList.remove('hidden');
  if (type === 'saving') {
    if (currentSavingDir === 'withdraw') {
      label.textContent = 'Ambil dari Target Tabungan';
      hint.textContent =
        'Mengurangi tabungan (atau target yang dipilih) untuk menambah saldo kas kamu.';
      sel.innerHTML =
        `<option value="">Tabungan Umum (Tanpa Target)</option>` +
        state.goals
          .map(
            (g) =>
              `<option value="${g.id}">${esc(g.name)} (Saldo: ${formatShortIDR(g.savedAmount)})</option>`
          )
          .join('');
    } else {
      label.textContent = 'Tujuan Target Tabungan';
      hint.textContent =
        state.goals.length > 0
          ? 'Pilih target agar saldo target otomatis bertambah.'
          : 'Belum ada target. Kamu bisa buat target di tab Rencana.';
      sel.innerHTML =
        `<option value="">Tabungan Umum (Tanpa Target)</option>` +
        state.goals
          .map(
            (g) =>
              `<option value="${g.id}">${esc(g.name)} (${formatShortIDR(g.savedAmount)} / ${formatShortIDR(g.targetAmount)})</option>`
          )
          .join('');
    }
  } else {
    // expense with existing goals
    label.textContent = 'Terkait Target Tabungan (opsional)';
    hint.textContent =
      'Jika pengeluaran ini memakai dana dari target tertentu, saldo target tersebut akan ikut berkurang.';
    sel.innerHTML =
      `<option value="">Tidak terkait target</option>` +
      state.goals
        .map(
          (g) =>
            `<option value="${g.id}">${esc(g.name)} (Saldo: ${formatShortIDR(g.savedAmount)})</option>`
        )
        .join('');
  }

  sel.value = selectedGoalId || '';
}

function updateTxTemplateVisibility() {
  const id = $('#tx-id').value;
  const isEditing = Boolean(id);
  const isSavingDeposit = currentTxType === 'saving' && currentSavingDir === 'deposit';
  const isSavingWithdraw = currentTxType === 'saving' && currentSavingDir === 'withdraw';
  const showSaveTpl =
    isSavingDeposit || (currentTxType === 'expense' && currentTxNature === 'wajib');
  $('#tx-template-wrap').classList.toggle('hidden', !showSaveTpl);
  if (!showSaveTpl) $('#tx-save-template').checked = false;

  // Toggle saving direction pills & required reason note for withdrawal
  $('#tx-saving-dir-wrap').classList.toggle('hidden', currentTxType !== 'saving');
  $('#tx-saving-dir-hint').textContent = isSavingWithdraw
    ? 'Saldo kas & jatah jajan kamu akan bertambah, dan alasan penarikan tercatat di Report.'
    : 'Menyisihkan uang dari saldo kas ke tabungan / target.';

  if (isSavingWithdraw) {
    $('#tx-note-label').textContent = 'Alasan Penarikan Tabungan (wajib diisi)';
    $('#tx-note').placeholder = 'Misal: Servis motor mendadak, tambal kebutuhan bulan ini...';
    $('#tx-note').required = true;
  } else {
    $('#tx-note-label').textContent = 'Catatan (opsional)';
    $('#tx-note').placeholder = 'Misal: Kopi susu, bayar WiFi...';
    $('#tx-note').required = false;
  }

  // For new Income: offer auto-applying unpaid monthly Wajib templates right away
  const s = getSummary(state.periodKey);
  const showApplyBills = !isEditing && currentTxType === 'income' && s.unpaidBillsCount > 0;
  $('#tx-apply-bills-wrap').classList.toggle('hidden', !showApplyBills);
  if (showApplyBills) {
    $('#tx-apply-bills-label').innerHTML =
      `Langsung terapkan <strong>${s.unpaidBillsCount} Template Wajib</strong> bulan ini (<strong>-${formatIDR(s.unpaidBillsTotal)}</strong>)`;
  } else {
    $('#tx-apply-bills').checked = false;
  }
}

function setSavingDir(dir) {
  currentSavingDir = dir === 'withdraw' ? 'withdraw' : 'deposit';
  $$('#tx-saving-dir-pills .pill').forEach((p) =>
    p.classList.toggle('active', p.dataset.sdir === currentSavingDir)
  );
  populateTxGoalSelect(currentTxType, $('#tx-goal').value || '');
  updateTxTemplateVisibility();
}

function setTxType(type) {
  currentTxType = type;
  if (type !== 'saving') currentSavingDir = 'deposit';
  $$('#tx-type-switch .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === type));
  $('#tx-nature-wrap').classList.toggle('hidden', type !== 'expense');
  $$('#tx-saving-dir-pills .pill').forEach((p) =>
    p.classList.toggle('active', p.dataset.sdir === currentSavingDir)
  );
  populateTxCategories(type, currentTxNature);
  populateTxGoalSelect(type, '');
  updateTxTemplateVisibility();
}

function setTxNature(nature) {
  currentTxNature = nature;
  $$('#tx-nature-pills .pill').forEach((p) => p.classList.toggle('active', p.dataset.nature === nature));
  populateTxCategories(currentTxType, nature);
  updateTxTemplateVisibility();
}

function openTxModal(tx = null) {
  $('#modal-tx-title').textContent = tx ? 'Edit Transaksi' : 'Catat Transaksi';
  $('#tx-id').value = tx ? tx.id : '';
  $('#tx-amount').value = tx ? formatMoneyInput(tx.amount) : '';
  $('#tx-date').value = tx ? tx.date : toISODate(new Date());
  $('#tx-note').value = tx ? tx.note || '' : '';
  const alreadyLinkedBill = Boolean(
    tx?.billId && state.bills.some((b) => b.id === tx.billId)
  );
  $('#tx-save-template').checked = alreadyLinkedBill;
  $('#btn-delete-tx').classList.toggle('hidden', !tx);

  const isLegacySaving = tx && tx.type === 'expense' && tx.nature === 'tabungan';
  const isWithdraw = tx && tx.type === 'saving_withdraw';
  currentTxType = tx ? (isLegacySaving || isWithdraw ? 'saving' : tx.type) : 'expense';
  currentSavingDir = isWithdraw ? 'withdraw' : 'deposit';
  currentTxNature = tx && tx.nature === 'wajib' ? 'wajib' : 'jajan';

  $$('#tx-type-switch .seg-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.type === currentTxType)
  );
  $('#tx-nature-wrap').classList.toggle('hidden', currentTxType !== 'expense');
  $$('#tx-nature-pills .pill').forEach((p) =>
    p.classList.toggle('active', p.dataset.nature === currentTxNature)
  );
  $$('#tx-saving-dir-pills .pill').forEach((p) =>
    p.classList.toggle('active', p.dataset.sdir === currentSavingDir)
  );
  populateTxCategories(currentTxType, currentTxNature, tx?.categoryId);
  populateTxGoalSelect(currentTxType, tx?.goalId || '');
  updateTxTemplateVisibility();

  openModalEl('modal-tx');
  setTimeout(() => $('#tx-amount').focus(), 50);
}

// ==========================================
// MODAL: BILL FORM
// ==========================================
function openBillModal(bill = null) {
  $('#modal-bill-title').textContent = bill ? 'Edit Template Wajib' : 'Tambah Template Wajib';
  $('#bill-id').value = bill ? bill.id : '';
  $('#bill-name').value = bill ? bill.name : '';
  $('#bill-amount').value = bill ? formatMoneyInput(bill.amount) : '';
  $('#bill-due').value = bill ? bill.dueDay : 1;
  $('#btn-delete-bill').classList.toggle('hidden', !bill);

  const wajibCats = state.categories.filter((c) => c.group === 'wajib');
  const savingCats = state.categories.filter((c) => c.group === 'tabungan');
  $('#bill-category').innerHTML =
    `<optgroup label="Pengeluaran Wajib">${wajibCats
      .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`)
      .join('')}</optgroup>` +
    `<optgroup label="Tabungan Wajib">${savingCats
      .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`)
      .join('')}</optgroup>`;
  if (bill?.categoryId) $('#bill-category').value = bill.categoryId;

  openModalEl('modal-bill');
}

// ==========================================
// MODAL: GOAL FORM & DEPOSIT FORM
// ==========================================
function updateGoalModalPreview() {
  const target = parseMoneyInput($('#goal-target').value);
  const saved = parseMoneyInput($('#goal-saved').value);
  const monthly = parseMoneyInput($('#goal-monthly').value);
  const el = $('#goal-modal-preview');

  if (target <= 0) {
    el.innerHTML = 'Isi <strong>Target Nominal</strong> dan <strong>Rencana Nabung / Bulan</strong> untuk melihat simulasi estimasi waktu.';
    return;
  }

  const p = calculateGoalProjection({ targetAmount: target, savedAmount: saved, monthlyPlan: monthly });
  if (p.achieved) {
    el.innerHTML = `Saldo terkumpul sudah memenuhi target (${formatIDR(p.target)}).`;
  } else if (p.monthly <= 0) {
    el.innerHTML = `Sisa yang perlu ditabung: <strong>${formatIDR(p.remaining)}</strong>. Masukkan rencana nabung/bulan untuk hitung estimasi waktunya.`;
  } else {
    el.innerHTML = `<strong>Simulasi:</strong> Sisa ${formatIDR(p.remaining)} dengan nabung <strong>${formatIDR(p.monthly)}/bln</strong> akan tercapai dalam <strong>${p.durationLabel}</strong> (perkiraan <strong>${p.etaLabel}</strong>).`;
  }
}

function renderGoalIconPicker(selectedKey) {
  const wrap = $('#goal-icon-picks');
  const activeKey = resolveIconKey(selectedKey || 'target');
  $('#goal-icon').value = activeKey;
  wrap.innerHTML = PICKER_ICONS.map(
    (k) =>
      `<button type="button" class="icon-pick-btn ${k === activeKey ? 'active' : ''}" data-icon="${k}" aria-label="${k}">${icon(k, 19)}</button>`
  ).join('');
  wrap.querySelectorAll('.icon-pick-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('#goal-icon').value = btn.dataset.icon;
      wrap.querySelectorAll('.icon-pick-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.icon === btn.dataset.icon)
      );
    });
  });
}

function openGoalModal(goal = null) {
  $('#modal-goal-title').textContent = goal ? 'Edit Target Tabungan' : 'Tambah Target Tabungan';
  $('#goal-id').value = goal ? goal.id : '';
  renderGoalIconPicker(goal ? goal.icon : 'target');
  $('#goal-name').value = goal ? goal.name : '';
  $('#goal-target').value = goal ? formatMoneyInput(goal.targetAmount) : '';
  $('#goal-saved').value = goal ? formatMoneyInput(goal.savedAmount) : '0';
  $('#goal-monthly').value = goal ? formatMoneyInput(goal.monthlyPlan) : '';
  $('#btn-delete-goal').classList.toggle('hidden', !goal);

  updateGoalModalPreview();
  openModalEl('modal-goal');
  setTimeout(() => $('#goal-name').focus(), 50);
}

function updateDepositPreview() {
  const goal = state.goals.find((g) => g.id === $('#deposit-goal-id').value);
  const amt = Math.max(0, parseMoneyInput($('#deposit-amount').value));
  const el = $('#deposit-preview');
  if (!goal) return;

  const after = calculateGoalProjection({
    ...goal,
    savedAmount: (Number(goal.savedAmount) || 0) + amt
  });

  if (amt <= 0) {
    el.innerHTML = `Progress saat ini: <strong>${formatIDR(goal.savedAmount)}</strong> / ${formatIDR(goal.targetAmount)}`;
  } else if (after.achieved) {
    el.innerHTML = `Dengan setoran ini, target <strong>${esc(goal.name)}</strong> langsung <strong>TERCAPAI (100%)</strong>.`;
  } else {
    el.innerHTML = `Setelah setor: <strong>${formatIDR(after.saved)}</strong> (${after.pct}%) • Sisa ${formatIDR(after.remaining)} (estimasi <strong>${after.durationLabel}</strong>, ${after.etaLabel}).`;
  }
}

function openDepositModal(goal) {
  $('#modal-deposit-title').textContent = `Nabung: ${goal.name}`;
  $('#deposit-goal-id').value = goal.id;
  $('#deposit-amount').value = goal.monthlyPlan ? formatMoneyInput(goal.monthlyPlan) : '';
  $('#deposit-record-tx').checked = true;
  $('#deposit-goal-info').textContent = `Terkumpul ${formatIDR(goal.savedAmount)} dari ${formatIDR(goal.targetAmount)}`;
  updateDepositPreview();
  openModalEl('modal-goal-deposit');
  setTimeout(() => $('#deposit-amount').focus(), 50);
}

// ==========================================
// MODAL: PLAN TERJADWAL (Single / Weekly / Daily + Live Simulasi)
// ==========================================
let currentPlanType = 'expense';
let currentPlanNature = 'jajan';

function populatePlanCategories(type, nature, selectedId = null) {
  const sel = $('#plan-category');
  let cats = [];
  if (type === 'income') {
    cats = state.categories.filter((c) => c.group === 'income');
  } else {
    cats = state.categories.filter((c) => c.group === nature);
  }
  sel.innerHTML = cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  if (selectedId && cats.some((c) => c.id === selectedId)) {
    sel.value = selectedId;
  }
}

function getPlannedDates(startISO, repeatMode, repeatCount) {
  if (!startISO) return [];
  const count = repeatMode === 'once' ? 1 : Math.max(1, Math.min(12, Number(repeatCount) || 1));
  const stepDays = repeatMode === 'weekly' ? 7 : repeatMode === 'daily' ? 1 : 0;
  const [y, m, d] = startISO.split('-').map(Number);
  const dates = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(y, m - 1, d + i * stepDays);
    dates.push(toISODate(dt));
  }
  return dates;
}

function updatePlanModalPreview() {
  const el = $('#plan-modal-preview');
  const amt = parseMoneyInput($('#plan-amount').value);
  const startDate = $('#plan-date').value;
  const isEditing = Boolean($('#plan-id').value);
  const repeatMode = isEditing ? 'once' : $('#plan-repeat').value;
  const repeatCount = Number($('#plan-repeat-count').value) || 1;
  const dates = getPlannedDates(startDate, repeatMode, repeatCount);

  if (!amt || dates.length === 0) {
    el.innerHTML = 'Isi nominal & tanggal plan untuk melihat simulasi kecukupan saldo.';
    return;
  }

  const totalPlanAmt = amt * dates.length;
  const s = getSummary(state.periodKey);
  const existing = isEditing ? state.plans.find((p) => p.id === $('#plan-id').value) : null;
  const existingDelta = existing
    ? existing.type === 'income'
      ? -(Number(existing.amount) || 0)
      : Number(existing.amount) || 0
    : 0;
  const newDelta = currentPlanType === 'income' ? totalPlanAmt : -totalPlanAmt;
  const nextProjected = s.projectedSaldo + existingDelta + newDelta;

  const dateLabels = dates.map((d) => formatDateID(d).replace(/ \d{4}$/, '')).join(', ');
  const statusText =
    nextProjected >= 0
      ? `<strong>Cukup</strong> • Estimasi saldo setelah semua plan: <strong>${formatIDR(nextProjected)}</strong>`
      : `<strong style="color:var(--danger);">Kurang / Minus ${formatIDR(nextProjected)}</strong> — saldo sekarang belum mencukupi semua plan ini.`;

  el.innerHTML = `
    <div><strong>Jadwal (${dates.length}×):</strong> ${dateLabels} • Total <strong>${currentPlanType === 'income' ? '+' : '-'}${formatIDR(totalPlanAmt)}</strong></div>
    <div style="margin-top:4px;">${statusText}</div>
  `;
}

function setPlanType(type) {
  currentPlanType = type;
  $$('#plan-type-switch .seg-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.ptype === type)
  );
  $('#plan-nature-wrap').classList.toggle('hidden', type !== 'expense');
  populatePlanCategories(type, currentPlanNature);
  updatePlanModalPreview();
}

function setPlanNature(nature) {
  currentPlanNature = nature;
  $$('#plan-nature-pills .pill').forEach((p) =>
    p.classList.toggle('active', p.dataset.pnature === nature)
  );
  populatePlanCategories(currentPlanType, nature);
}

function openPlanModal(plan = null) {
  $('#modal-plan-title').textContent = plan ? 'Edit Plan Terjadwal' : 'Buat Plan Terjadwal';
  $('#plan-id').value = plan ? plan.id : '';
  $('#plan-title').value = plan ? plan.title : '';
  $('#plan-amount').value = plan ? formatMoneyInput(plan.amount) : '';

  // Default to tomorrow when creating new plan
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  $('#plan-date').value = plan ? plan.date : toISODate(tomorrow);

  $('#plan-repeat-wrap').classList.toggle('hidden', Boolean(plan));
  $('#plan-repeat').value = 'once';
  $('#plan-repeat-count').value = 3;
  $('#plan-repeat-count').classList.add('hidden');
  $('#btn-delete-plan').classList.toggle('hidden', !plan);

  currentPlanType = plan ? plan.type : 'expense';
  currentPlanNature = plan && plan.nature === 'wajib' ? 'wajib' : 'jajan';

  $$('#plan-type-switch .seg-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.ptype === currentPlanType)
  );
  $('#plan-nature-wrap').classList.toggle('hidden', currentPlanType !== 'expense');
  $$('#plan-nature-pills .pill').forEach((p) =>
    p.classList.toggle('active', p.dataset.pnature === currentPlanNature)
  );
  populatePlanCategories(currentPlanType, currentPlanNature, plan?.categoryId);
  updatePlanModalPreview();

  openModalEl('modal-plan');
  setTimeout(() => $('#plan-title').focus(), 50);
}

// ==========================================
// MODAL: RIWAYAT MONITOR PENGELUARAN HARIAN
// ==========================================
let dailyHistoryFilter = 'all'; // 'all' | 'over' | 'ok'
let dailyHistoryExpandedDate = null;

function openDailyHistoryModal(filter = 'all') {
  dailyHistoryFilter = filter;
  dailyHistoryExpandedDate = null;
  renderDailyHistoryModal();
  openModalEl('modal-daily-history');
}

function renderDailyHistoryModal() {
  const body = $('#daily-history-body');
  const s = getSummary(state.periodKey);
  const todayISO = toISODate(new Date());
  const overrides = state.settings.dailyLimitOverrides || {};
  const defaultLimit = Number(state.settings.dailyLimitDefault) || 0;
  const catMap = new Map(state.categories.map((c) => [c.id, c]));

  $('#modal-daily-history-title').textContent = `Riwayat Harian (${s.range.shortLabel})`;

  // Build day-by-day rows up to today (newest first)
  const elapsedDays = s.dailyTrend
    .filter((d) => d.date <= todayISO)
    .map((d) => {
      const hasOverride = overrides[d.date] !== undefined && Number(overrides[d.date]) > 0;
      const limit = hasOverride ? Number(overrides[d.date]) : defaultLimit;
      const spent = d.total || 0;
      const diff = limit - spent;
      const pct = limit > 0 ? Math.round((spent / limit) * 100) : 0;
      const status =
        limit <= 0 ? 'none' : spent > limit ? 'over' : 'ok';
      return {
        date: d.date,
        spent,
        wajib: d.wajib || 0,
        jajan: d.jajan || 0,
        limit,
        hasOverride,
        diff,
        pct,
        status,
        isToday: d.date === todayISO
      };
    })
    .reverse();

  const daysWithLimit = elapsedDays.filter((d) => d.limit > 0);
  const overDays = daysWithLimit.filter((d) => d.status === 'over');
  const okDays = daysWithLimit.filter((d) => d.status === 'ok');
  const disciplinePct =
    daysWithLimit.length > 0 ? Math.round((okDays.length / daysWithLimit.length) * 100) : null;

  const filtered = elapsedDays.filter((d) => {
    if (dailyHistoryFilter === 'over') return d.status === 'over';
    if (dailyHistoryFilter === 'ok') return d.status === 'ok';
    return true;
  });

  body.innerHTML = `
    <!-- Ringkasan Kedisiplinan Harian -->
    <div class="summary-grid two-col" style="margin-bottom:0;">
      <div class="stat-box">
        <span class="stat-label">Hari Aman (≤ Limit)</span>
        <span class="stat-val income">${okDays.length} hari</span>
        <span class="hint">${disciplinePct !== null ? `${disciplinePct}% disiplin` : 'Belum ada limit'}</span>
      </div>
      <div class="stat-box">
        <span class="stat-label">Lewat Batas (Over)</span>
        <span class="stat-val ${overDays.length > 0 ? 'danger' : ''}">${overDays.length} hari</span>
        <span class="hint">dari ${daysWithLimit.length} hari berlimit</span>
      </div>
    </div>

    ${
      daysWithLimit.length === 0
        ? `<div class="settings-section">
             <p class="hint">Kamu belum mengatur Limit Harian. Atur limit harian dulu agar status <strong>Aman / Lewat Batas</strong> otomatis tercatat tiap hari.</p>
             <button type="button" id="btn-dh-set-limit" class="btn sm primary">Atur Limit Harian</button>
           </div>`
        : ''
    }

    <div class="filter-bar" style="margin-bottom:0;">
      <button type="button" class="filter-chip ${dailyHistoryFilter === 'all' ? 'active' : ''}" data-dhfilter="all">Semua (${elapsedDays.length})</button>
      <button type="button" class="filter-chip ${dailyHistoryFilter === 'over' ? 'active' : ''}" data-dhfilter="over">Lewat Batas (${overDays.length})</button>
      <button type="button" class="filter-chip ${dailyHistoryFilter === 'ok' ? 'active' : ''}" data-dhfilter="ok">Aman (${okDays.length})</button>
    </div>

    ${
      filtered.length > 0
        ? `<div class="breakdown-list">
            ${filtered
              .map((d) => {
                const isExpanded = dailyHistoryExpandedDate === d.date;
                const barColor =
                  d.status === 'over'
                    ? 'var(--danger)'
                    : d.pct >= 80
                      ? 'var(--warning)'
                      : 'var(--primary)';
                const badgeHtml =
                  d.status === 'over'
                    ? `<span class="badge danger">Over +${formatShortIDR(Math.abs(d.diff))}</span>`
                    : d.status === 'ok'
                      ? `<span class="badge income">Aman</span>`
                      : `<span class="badge">Tanpa Limit</span>`;
                const dayTx = isExpanded
                  ? s.transactions.filter(
                      (tx) => tx.date === d.date && tx.type === 'expense' && tx.nature !== 'tabungan'
                    )
                  : [];

                return `
                  <div class="breakdown-row clickable" data-dh-date="${d.date}" style="padding:10px;margin:0;border:1px solid var(--border);border-radius:12px;background:var(--surface-alt);">
                    <div class="breakdown-top">
                      <span class="breakdown-name">
                        ${formatDateID(d.date)}
                        ${d.isToday ? `<span class="badge wajib">Hari Ini</span>` : ''}
                      </span>
                      ${badgeHtml}
                    </div>
                    <div class="goal-amounts">
                      <span>Keluar: <strong>${formatIDR(d.spent)}</strong></span>
                      <span>${d.limit > 0 ? `Limit ${formatIDR(d.limit)}${d.hasOverride ? ' (khusus)' : ''}` : '-'}</span>
                    </div>
                    ${
                      d.limit > 0
                        ? `<div class="breakdown-bar-track">
                             <div class="breakdown-bar-fill" style="width:${Math.min(100, d.pct)}%;background:${barColor}"></div>
                           </div>`
                        : ''
                    }
                    ${
                      isExpanded
                        ? `<div class="drilldown-list">
                             ${
                               dayTx.length > 0
                                 ? dayTx
                                     .map((tx) => {
                                       const cat = catMap.get(tx.categoryId) || { name: 'Lainnya' };
                                       return `
                                         <div class="drilldown-item" data-dh-tx="${tx.id}">
                                           <div>
                                             <strong>${esc(tx.note || cat.name)}</strong>
                                             <div class="hint">${esc(cat.name)} • ${tx.nature === 'wajib' ? 'Wajib' : 'Jajan'}</div>
                                           </div>
                                           <strong>${formatIDR(tx.amount)}</strong>
                                         </div>`;
                                     })
                                     .join('')
                                 : `<div class="hint">Tidak ada pengeluaran di tanggal ini.</div>`
                             }
                           </div>`
                        : ''
                    }
                  </div>`;
              })
              .join('')}
          </div>`
        : `<div class="empty-inline">Tidak ada hari pada filter ini.</div>`
    }
  `;

  $('#btn-dh-set-limit')?.addEventListener('click', () => {
    closeModal('modal-daily-history');
    openDailyLimitModal();
  });

  body.querySelectorAll('[data-dhfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dailyHistoryFilter = btn.dataset.dhfilter;
      renderDailyHistoryModal();
    });
  });

  body.querySelectorAll('[data-dh-date]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-dh-tx]')) return;
      const dt = row.dataset.dhDate;
      dailyHistoryExpandedDate = dailyHistoryExpandedDate === dt ? null : dt;
      renderDailyHistoryModal();
    });
  });

  body.querySelectorAll('[data-dh-tx]').forEach((item) => {
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      const tx = state.transactions.find((t) => t.id === item.dataset.dhTx);
      if (tx) {
        closeModal('modal-daily-history');
        openTxModal(tx);
      }
    });
  });
}

// ==========================================
// MODAL: LIMIT PENGELUARAN HARIAN
// ==========================================
function openDailyLimitModal() {
  const todayISO = toISODate(new Date());
  const s = getSummary(state.periodKey);
  const maxAllowed = Math.max(0, s.totalSaldoSekarang);
  const overrides = state.settings.dailyLimitOverrides || {};
  const todayVal = Number(overrides[todayISO]) || 0;
  const defVal = Number(state.settings.dailyLimitDefault) || 0;

  $('#daily-limit-today-label').textContent = `Limit Khusus Hari Ini (${formatDateID(todayISO)}) • Maks: ${formatIDR(maxAllowed)}`;
  $('#daily-limit-today').value = todayVal > 0 ? formatMoneyInput(todayVal) : '';
  $('#daily-limit-default').value = defVal > 0 ? formatMoneyInput(defVal) : '';

  openModalEl('modal-daily-limit');
  setTimeout(() => $('#daily-limit-today').focus(), 50);
}

// ==========================================
// MODAL: LIMIT BUDGET PER KATEGORI
// ==========================================
function openBudgetsModal() {
  const body = $('#budgets-body');
  const budgets = state.settings.categoryBudgets || {};
  const wajibCats = state.categories.filter((c) => c.group === 'wajib');
  const jajanCats = state.categories.filter((c) => c.group === 'jajan');

  const renderGroup = (title, cats) => `
    <div class="settings-section">
      <h3>${title}</h3>
      ${cats
        .map(
          (c) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
            <span class="inline-icon-text" style="font-size:13px;font-weight:600;min-width:0;flex:1;">
              ${icon(c.icon, 16)} <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(c.name)}</span>
            </span>
            <input
              type="text"
              inputmode="numeric"
              autocomplete="off"
              data-budget-cat="${c.id}"
              placeholder="Tanpa limit"
              value="${budgets[c.id] ? formatMoneyInput(budgets[c.id]) : ''}"
              style="width:130px;padding:9px 10px;border-radius:10px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:15px;text-align:right;"
            />
          </div>`
        )
        .join('')}
    </div>
  `;

  body.innerHTML = `
    <p class="hint">Isi nominal batas bulanan untuk kategori yang ingin kamu pantau (kosongkan atau isi 0 jika tanpa limit).</p>
    ${renderGroup('Pengeluaran Jajan', jajanCats)}
    ${renderGroup('Pengeluaran Wajib', wajibCats)}
    <button type="button" id="btn-save-budgets" class="btn primary">Simpan Limit Budget</button>
  `;

  body.querySelectorAll('[data-budget-cat]').forEach(bindMoneyInput);

  $('#btn-save-budgets').addEventListener('click', async () => {
    const nextBudgets = {};
    body.querySelectorAll('[data-budget-cat]').forEach((inp) => {
      const val = parseMoneyInput(inp.value);
      if (val > 0) nextBudgets[inp.dataset.budgetCat] = val;
    });
    state.settings = await saveSettings({ categoryBudgets: nextBudgets });
    closeModal('modal-budgets');
    showToast('Limit budget kategori disimpan');
    renderAll();
  });

  openModalEl('modal-budgets');
}

// ==========================================
// MODAL: UTANG & PIUTANG + BAYAR CICILAN
// ==========================================
let currentDebtKind = 'utang';

function setDebtKind(kind) {
  currentDebtKind = kind === 'piutang' ? 'piutang' : 'utang';
  $$('#debt-kind-switch .seg-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.dkind === currentDebtKind)
  );
  $('#debt-init-tx-label').textContent =
    currentDebtKind === 'utang'
      ? 'Catat juga uang pinjaman ini masuk ke Saldo (Pemasukan) bulan ini'
      : 'Catat juga uang yang dipinjamkan ini mengurangi Saldo (Pengeluaran) bulan ini';
}

function openDebtModal(debt = null, defaultKind = 'utang') {
  $('#modal-debt-title').textContent = debt ? 'Edit Utang / Piutang' : 'Catat Utang / Piutang';
  $('#debt-id').value = debt ? debt.id : '';
  $('#debt-person').value = debt ? debt.person : '';
  $('#debt-total').value = debt ? formatMoneyInput(debt.totalAmount) : '';
  $('#debt-date').value = debt ? debt.date : toISODate(new Date());
  $('#debt-due').value = debt ? debt.dueDate || '' : '';
  $('#debt-note').value = debt ? debt.note || '' : '';
  $('#debt-init-tx').checked = false;
  $('#debt-init-tx-wrap').classList.toggle('hidden', Boolean(debt));
  $('#btn-delete-debt').classList.toggle('hidden', !debt);

  setDebtKind(debt ? debt.kind : defaultKind);
  openModalEl('modal-debt');
  setTimeout(() => $('#debt-person').focus(), 50);
}

function openDebtPayModal(debt) {
  const remaining = Math.max(0, (Number(debt.totalAmount) || 0) - (Number(debt.paidAmount) || 0));
  const isUtang = debt.kind === 'utang';

  $('#modal-debt-pay-title').textContent = isUtang
    ? `Bayar Utang: ${debt.person}`
    : `Terima Piutang: ${debt.person}`;
  $('#debt-pay-id').value = debt.id;
  $('#debt-pay-info').textContent = `Sisa saat ini: ${formatIDR(remaining)} (dari total ${formatIDR(debt.totalAmount)})`;
  $('#debt-pay-amount').value = formatMoneyInput(remaining);
  $('#debt-pay-date').value = toISODate(new Date());
  $('#debt-pay-note').value = '';
  $('#debt-pay-record-tx').checked = true;
  $('#debt-pay-record-label').textContent = isUtang
    ? 'Catat sebagai Pengeluaran Wajib bulan ini (mengurangi saldo)'
    : 'Catat sebagai Pemasukan bulan ini (menambah saldo)';

  openModalEl('modal-debt-pay');
  setTimeout(() => $('#debt-pay-amount').focus(), 50);
}

// ==========================================
// MODAL: SETTINGS & BACKUP
// ==========================================
function openSettingsModal() {
  const s = state.settings;
  const body = $('#settings-body');

  body.innerHTML = `
    <!-- Limit Budget Shortcut -->
    <div class="settings-section">
      <h3 class="inline-icon-text">${icon('gauge', 15)} Limit Budget per Kategori</h3>
      <p class="hint">Pasang batas pengeluaran bulanan untuk tiap kategori agar langsung tahu mana yang aman atau miss.</p>
      <button type="button" id="btn-set-open-budgets" class="btn">Atur Limit Budget Kategori</button>
    </div>

    <!-- Cycle & Theme -->
    <div class="settings-section">
      <h3 class="inline-icon-text">${icon('calendar', 15)} Profil Aplikasi, Siklus & Tampilan</h3>
      <div class="field">
        <label for="set-app-name">Nama Aplikasi</label>
        <input type="text" id="set-app-name" maxlength="30" placeholder="Misal: DompetKu, Keuangan Ahmad" value="${esc(s.appName || 'DompetKu')}" />
      </div>
      <div class="field">
        <label for="set-user-name">Nama Pengguna (Sapaan di Halaman Awal)</label>
        <input type="text" id="set-user-name" maxlength="30" placeholder="Misal: Oji" value="${esc(s.userName || '')}" />
      </div>
      <label class="checkbox-row">
        <input type="checkbox" id="set-carry-over" ${s.carryOverEnabled !== false ? 'checked' : ''} />
        <span><strong>Carry-Over Saldo:</strong> Sisa saldo bulan lalu otomatis lanjut ke bulan berikutnya</span>
      </label>
      <div class="field">
        <label for="set-cycle-day">Tanggal Mulai Periode (1–28, misal tanggal gajian)</label>
        <input type="number" id="set-cycle-day" min="1" max="28" value="${s.cycleStartDay}" />
      </div>
      <div class="field">
        <label for="set-theme">Tema Aplikasi</label>
        <select id="set-theme">
          <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Terang</option>
          <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Gelap</option>
        </select>
      </div>
      <button type="button" id="btn-save-settings" class="btn primary">Simpan Pengaturan</button>
    </div>

    <!-- Custom Category -->
    <div class="settings-section">
      <h3 class="inline-icon-text">${icon('tag', 15)} Tambah Kategori Baru</h3>
      <input type="text" id="new-cat-name" maxlength="30" placeholder="Nama kategori..." style="padding:11px;border-radius:10px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:16px;" />
      <div class="icon-picker-grid" id="new-cat-icon-picks">
        ${PICKER_ICONS.map(
          (k, idx) =>
            `<button type="button" class="icon-pick-btn ${idx === 0 ? 'active' : ''}" data-caticon="${k}">${icon(k, 18)}</button>`
        ).join('')}
      </div>
      <div style="display:flex;gap:8px;">
        <select id="new-cat-group" style="flex:1;padding:11px;border-radius:10px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:16px;">
          <option value="jajan">Jajan</option>
          <option value="wajib">Wajib</option>
          <option value="tabungan">Tabungan</option>
          <option value="income">Pemasukan</option>
        </select>
        <button type="button" id="btn-add-cat" class="btn primary">Tambah</button>
      </div>
      <div class="cat-chip-list">
        ${state.categories
          .map(
            (c) =>
              `<span class="cat-chip">${icon(c.icon, 14)} ${esc(c.name)} <button type="button" data-del-cat="${c.id}" title="Hapus">✕</button></span>`
          )
          .join('')}
      </div>
    </div>

    <!-- Backup & Restore -->
    <div class="settings-section">
      <h3 class="inline-icon-text">${icon('database', 15)} Backup & Restore (Offline)</h3>
      <p class="hint">Semua data tersimpan lokal di perangkat ini. Export backup secara berkala agar aman jika ganti HP atau hapus cache browser.</p>
      <div style="display:flex;gap:8px;">
        <button type="button" id="btn-export-json" class="btn flex-1 inline-icon-text" style="justify-content:center;">${icon('download', 15)} Export JSON</button>
        <button type="button" id="btn-import-json" class="btn flex-1 inline-icon-text" style="justify-content:center;">${icon('upload', 15)} Import JSON</button>
        <input type="file" id="input-import-file" accept=".json,application/json" class="hidden" />
      </div>
      <button type="button" id="btn-reset-all" class="btn danger">Hapus Semua Data</button>
    </div>
  `;

  let selectedCatIcon = PICKER_ICONS[0];
  body.querySelectorAll('[data-caticon]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedCatIcon = btn.dataset.caticon;
      body.querySelectorAll('[data-caticon]').forEach((b) =>
        b.classList.toggle('active', b.dataset.caticon === selectedCatIcon)
      );
    });
  });

  $('#btn-set-open-budgets')?.addEventListener('click', () => {
    closeModal('modal-settings');
    openBudgetsModal();
  });

  $('#btn-save-settings').addEventListener('click', async () => {
    const appName = $('#set-app-name').value.trim() || 'DompetKu';
    const userName = $('#set-user-name').value.trim();
    const cycleStartDay = Math.max(1, Math.min(28, Number($('#set-cycle-day').value) || 1));
    const carryOverEnabled = $('#set-carry-over').checked;
    const theme = $('#set-theme').value;

    state.settings = await saveSettings({
      appName,
      userName,
      cycleStartDay,
      carryOverEnabled,
      theme
    });
    state.periodKey = getCurrentPeriodKey(cycleStartDay);
    applyTheme(theme);
    applyAppName(appName);
    closeModal('modal-settings');
    showToast('Pengaturan disimpan');
    renderAll();
  });

  $('#btn-add-cat').addEventListener('click', async () => {
    const name = $('#new-cat-name').value.trim();
    if (!name) return showToast('Isi nama kategori dulu');
    const group = $('#new-cat-group').value;
    const colorMap = { wajib: '#2563eb', jajan: '#f97316', tabungan: '#10b981', income: '#059669' };

    await putOne('categories', {
      id: generateId('cat'),
      name,
      icon: selectedCatIcon,
      group,
      color: colorMap[group] || '#64748b'
    });
    await loadAllData();
    showToast(`Kategori "${name}" ditambahkan`);
    openSettingsModal();
  });

  body.querySelectorAll('[data-del-cat]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (state.categories.length <= 4) return showToast('Minimal sisakan kategori dasar');
      await deleteOne('categories', btn.dataset.delCat);
      await loadAllData();
      openSettingsModal();
    });
  });

  $('#btn-export-json').addEventListener('click', async () => {
    const backup = await exportBackup();
    downloadFile(
      JSON.stringify(backup, null, 2),
      `DompetKu-Backup-${toISODate(new Date())}.json`,
      'application/json'
    );
    showToast('Backup JSON berhasil diunduh');
  });

  $('#btn-import-json').addEventListener('click', () => $('#input-import-file').click());

  $('#input-import-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await importBackup(parsed);
      await loadAllData();
      closeModal('modal-settings');
      showToast('Data backup berhasil dipulihkan!');
      renderAll();
    } catch (err) {
      showToast(err.message || 'Gagal membaca file backup');
    }
  });

  $('#btn-reset-all').addEventListener('click', async () => {
    if (!confirm('Hapus semua transaksi & tagihan? Pastikan kamu sudah Export Backup dulu.')) return;
    await resetAllData();
    await loadAllData();
    closeModal('modal-settings');
    showToast('Semua data telah direset');
    renderAll();
  });

  openModalEl('modal-settings');
}

function openModalEl(id) {
  $(`#${id}`).classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closeModal(id) {
  $(`#${id}`).classList.add('hidden');
  const anyOpen = Array.from($$('.modal-backdrop')).some((m) => !m.classList.contains('hidden'));
  if (!anyOpen) document.body.classList.remove('modal-open');
}

function downloadFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function switchView(viewName) {
  state.view = viewName;
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${viewName}`));
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === viewName));
  window.scrollTo(0, 0);
  renderAll();
}

// ==========================================
// INITIALIZATION & EVENT BINDINGS
// ==========================================
async function boot() {
  await initDB();
  await loadAllData();
  updateOnlineBadge();
  renderAll();

  // Online / Offline status
  window.addEventListener('online', updateOnlineBadge);
  window.addEventListener('offline', updateOnlineBadge);

  // Register Service Worker & auto-reload when updated SW takes control
  if ('serviceWorker' in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // PWA Install prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    $('#btn-install').classList.remove('hidden');
  });

  $('#btn-install').addEventListener('click', async () => {
    if (!state.deferredPrompt) return;
    state.deferredPrompt.prompt();
    await state.deferredPrompt.userChoice;
    state.deferredPrompt = null;
    $('#btn-install').classList.add('hidden');
  });

  // Navigation
  $$('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  $('#btn-prev-period').addEventListener('click', () => {
    state.periodKey = shiftPeriodKey(state.periodKey, -1);
    renderAll();
  });

  $('#btn-next-period').addEventListener('click', () => {
    state.periodKey = shiftPeriodKey(state.periodKey, 1);
    renderAll();
  });

  $('#fab-add').addEventListener('click', () => openTxModal(null));
  $('#btn-settings').addEventListener('click', openSettingsModal);

  // Close modals
  $$('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  $$('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  // Bind live thousand-separator formatting for all static money inputs
  $$('input[data-money="true"]').forEach(bindMoneyInput);

  // Transaction form events
  $$('#tx-type-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setTxType(btn.dataset.type));
  });
  $$('#tx-nature-pills .pill').forEach((btn) => {
    btn.addEventListener('click', () => setTxNature(btn.dataset.nature));
  });
  $$('#tx-saving-dir-pills .pill').forEach((btn) => {
    btn.addEventListener('click', () => setSavingDir(btn.dataset.sdir));
  });
  $$('.quick-amounts .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cur = parseMoneyInput($('#tx-amount').value);
      $('#tx-amount').value = formatMoneyInput(cur + Number(btn.dataset.add));
    });
  });

  async function adjustGoalBalance(goalId, delta) {
    if (!goalId || !delta) return;
    const g = state.goals.find((x) => x.id === goalId);
    if (!g) return;
    const nextSaved = Math.max(0, (Number(g.savedAmount) || 0) + delta);
    await putOne('goals', { ...g, savedAmount: nextSaved });
  }

  $('#form-tx').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#tx-id').value || generateId('tx');
    const amount = parseMoneyInput($('#tx-amount').value);
    if (!amount || amount <= 0) return showToast('Nominal harus lebih dari 0');

    const existing = state.transactions.find((t) => t.id === id);
    const categoryId = $('#tx-category').value;
    const dateVal = $('#tx-date').value;
    const noteVal = $('#tx-note').value.trim();
    const goalId = currentTxType === 'income' ? '' : $('#tx-goal').value || '';
    const isWithdraw = currentTxType === 'saving' && currentSavingDir === 'withdraw';
    const storedType = isWithdraw ? 'saving_withdraw' : currentTxType;

    if (isWithdraw && !noteVal) {
      return showToast('Isi alasan penarikan tabungan dulu');
    }

    let billId = existing?.billId;
    let billPeriod = existing?.billPeriod;
    const hasExistingBill = Boolean(billId && state.bills.some((b) => b.id === billId));
    const canBeTemplate =
      !isWithdraw &&
      (currentTxType === 'saving' || (currentTxType === 'expense' && currentTxNature === 'wajib'));
    const wantTemplate = canBeTemplate && $('#tx-save-template').checked;

    if (wantTemplate) {
      const cat = state.categories.find((c) => c.id === categoryId);
      const dayNum = Math.max(1, Math.min(28, Number((dateVal || '').split('-')[2]) || 1));
      if (!hasExistingBill) {
        billId = generateId('bill');
        billPeriod = state.periodKey;
      }
      await putOne('bills', {
        id: billId,
        name:
          noteVal ||
          cat?.name ||
          (currentTxType === 'saving' ? 'Tabungan Wajib' : 'Pengeluaran Wajib'),
        amount,
        categoryId,
        kind: currentTxType === 'saving' ? 'saving' : 'wajib',
        goalId: currentTxType === 'saving' && goalId ? goalId : undefined,
        dueDay: dayNum,
        active: true
      });
    } else if (hasExistingBill && (!canBeTemplate || !$('#tx-save-template').checked)) {
      // User unchecked "Jadikan template wajib bulanan" while editing
      await deleteOne('bills', billId);
      billId = undefined;
      billPeriod = undefined;
    }

    // Reverse previous goal impact if editing
    if (existing?.goalId) {
      const wasSavingDeposit =
        existing.type === 'saving' || (existing.type === 'expense' && existing.nature === 'tabungan');
      const prevDelta = wasSavingDeposit
        ? -(Number(existing.amount) || 0)
        : Number(existing.amount) || 0;
      await adjustGoalBalance(existing.goalId, prevDelta);
      await loadAllData();
    }

    // Apply new goal impact (deposit adds; withdraw or expense subtracts)
    if (goalId) {
      const nextDelta = storedType === 'saving' ? amount : -amount;
      await adjustGoalBalance(goalId, nextDelta);
    }

    await putOne('transactions', {
      id,
      type: storedType,
      nature:
        storedType === 'income'
          ? 'income'
          : storedType === 'saving' || storedType === 'saving_withdraw'
            ? 'tabungan'
            : currentTxNature,
      categoryId,
      amount,
      date: dateVal,
      note: noteVal,
      goalId: goalId || undefined,
      billId,
      billPeriod,
      createdAt: existing?.createdAt || Date.now()
    });

    // Auto-apply unpaid Wajib templates when recording Income if checked
    let appliedBillsCount = 0;
    if (!existing && storedType === 'income' && $('#tx-apply-bills').checked) {
      await loadAllData();
      appliedBillsCount = await applyUnpaidBillsForPeriod(state.periodKey);
    }

    await loadAllData();
    closeModal('modal-tx');
    showToast(
      appliedBillsCount > 0
        ? `Pemasukan dicatat & ${appliedBillsCount} template wajib langsung diterapkan`
        : billId && !existing
          ? 'Transaksi dicatat & disimpan ke Template Wajib bulanan'
          : existing
            ? 'Transaksi diperbarui'
            : isWithdraw
              ? 'Penarikan tabungan dicatat & saldo bertambah'
              : storedType === 'saving'
                ? 'Tabungan dicatat'
                : 'Transaksi dicatat'
    );
    renderAll();
  });

  $('#btn-delete-tx').addEventListener('click', async () => {
    const id = $('#tx-id').value;
    if (!id) return;
    const existing = state.transactions.find((t) => t.id === id);
    await deleteOne('transactions', id);

    // Reverse goal balance impact if this transaction was linked to a goal
    if (existing?.goalId) {
      const wasSaving =
        existing.type === 'saving' || (existing.type === 'expense' && existing.nature === 'tabungan');
      const reverseDelta = wasSaving ? -(Number(existing.amount) || 0) : Number(existing.amount) || 0;
      await adjustGoalBalance(existing.goalId, reverseDelta);
    }

    // Reverse debt/receivable payment if this transaction came from Bayar Cicilan / Terima Bayaran
    if (existing) {
      for (const d of state.debts) {
        const payMatch = (d.payments || []).find((p) => p.txId === existing.id);
        if (payMatch) {
          const nextPays = (d.payments || []).filter((p) => p.txId !== existing.id);
          const nextPaid = Math.max(0, (Number(d.paidAmount) || 0) - (Number(payMatch.amount) || 0));
          await putOne('debts', { ...d, paidAmount: nextPaid, payments: nextPays });
        }
      }
    }

    // If linked to a recurring Wajib template, ask whether to also delete the template
    if (existing?.billId && state.bills.some((b) => b.id === existing.billId)) {
      const alsoDeleteTemplate = confirm(
        'Transaksi ini terhubung dengan Template Wajib bulanan.\nHapus juga dari Template Wajib agar tidak dihitung lagi sebagai tagihan belum dibayar?'
      );
      if (alsoDeleteTemplate) {
        await deleteOne('bills', existing.billId);
      }
    }

    await loadAllData();
    closeModal('modal-tx');
    showToast('Transaksi dihapus');
    renderAll();
  });

  // Bill form events
  $('#form-bill').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#bill-id').value || generateId('bill');
    const name = $('#bill-name').value.trim();
    const amount = parseMoneyInput($('#bill-amount').value);
    const dueDay = Math.max(1, Math.min(28, Number($('#bill-due').value) || 1));
    const categoryId = $('#bill-category').value;
    if (!name || !amount) return;

    const existingBill = state.bills.find((b) => b.id === id);
    const cat = state.categories.find((c) => c.id === categoryId);
    const kind = cat?.group === 'tabungan' ? 'saving' : 'wajib';

    await putOne('bills', {
      id,
      name,
      amount,
      categoryId,
      kind,
      goalId: kind === 'saving' ? existingBill?.goalId : undefined,
      dueDay,
      active: true
    });

    await loadAllData();
    closeModal('modal-bill');
    showToast('Template wajib disimpan');
    renderAll();
  });

  $('#btn-delete-bill').addEventListener('click', async () => {
    const id = $('#bill-id').value;
    if (!id) return;
    await deleteOne('bills', id);
    await loadAllData();
    closeModal('modal-bill');
    showToast('Tagihan dihapus');
    renderAll();
  });

  // Goal form events
  ['#goal-target', '#goal-saved', '#goal-monthly'].forEach((sel) => {
    $(sel).addEventListener('input', updateGoalModalPreview);
  });

  $('#form-goal').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#goal-id').value || generateId('goal');
    const name = $('#goal-name').value.trim();
    const goalIcon = $('#goal-icon').value.trim() || 'target';
    const targetAmount = parseMoneyInput($('#goal-target').value);
    const savedAmount = Math.max(0, parseMoneyInput($('#goal-saved').value));
    const monthlyPlan = Math.max(0, parseMoneyInput($('#goal-monthly').value));
    if (!name || !targetAmount || targetAmount <= 0) return;

    const existing = state.goals.find((g) => g.id === id);
    await putOne('goals', {
      id,
      name,
      icon: goalIcon,
      targetAmount,
      savedAmount,
      monthlyPlan,
      createdAt: existing?.createdAt || Date.now()
    });

    await loadAllData();
    closeModal('modal-goal');
    showToast(existing ? 'Target tabungan diperbarui' : 'Target tabungan ditambahkan');
    renderAll();
  });

  $('#btn-delete-goal').addEventListener('click', async () => {
    const id = $('#goal-id').value;
    if (!id) return;

    // Check if savingsTarget was synced to previous total active monthly plan
    const prevTotalPlan = state.goals.reduce((sum, g) => {
      const p = calculateGoalProjection(g);
      return sum + (p.achieved ? 0 : p.monthly);
    }, 0);
    const wasSynced =
      prevTotalPlan > 0 && prevTotalPlan === (Number(state.settings.savingsTarget) || 0);

    await deleteOne('goals', id);
    await loadAllData();

    if (wasSynced) {
      const nextTotalPlan = state.goals.reduce((sum, g) => {
        const p = calculateGoalProjection(g);
        return sum + (p.achieved ? 0 : p.monthly);
      }, 0);
      state.settings = await saveSettings({ savingsTarget: nextTotalPlan });
    }

    closeModal('modal-goal');
    showToast('Target tabungan dihapus');
    renderAll();
  });

  // Goal Deposit form events
  $$('[data-dep-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cur = parseMoneyInput($('#deposit-amount').value);
      $('#deposit-amount').value = formatMoneyInput(cur + Number(btn.dataset.depAdd));
      updateDepositPreview();
    });
  });

  $('#deposit-amount').addEventListener('input', updateDepositPreview);

  $('#form-goal-deposit').addEventListener('submit', async (e) => {
    e.preventDefault();
    const goalId = $('#deposit-goal-id').value;
    const goal = state.goals.find((g) => g.id === goalId);
    const amount = parseMoneyInput($('#deposit-amount').value);
    if (!goal || !amount || amount <= 0) return;

    await putOne('goals', {
      ...goal,
      savedAmount: (Number(goal.savedAmount) || 0) + amount
    });

    if ($('#deposit-record-tx').checked) {
      const tabCat =
        state.categories.find((c) => c.group === 'tabungan') || state.categories[0];
      await putOne('transactions', {
        id: generateId('tx'),
        type: 'saving',
        nature: 'tabungan',
        categoryId: tabCat?.id || 'cat_tabungan',
        amount,
        date: toISODate(new Date()),
        note: `Nabung: ${goal.name}`,
        goalId: goal.id,
        createdAt: Date.now()
      });
    }

    await loadAllData();
    closeModal('modal-goal-deposit');
    showToast(`Berhasil nabung ${formatIDR(amount)} ke "${goal.name}"`);
    renderAll();
  });

  // Plan Terjadwal form events
  $$('#plan-type-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setPlanType(btn.dataset.ptype));
  });
  $$('#plan-nature-pills .pill').forEach((btn) => {
    btn.addEventListener('click', () => setPlanNature(btn.dataset.pnature));
  });
  $('#plan-repeat').addEventListener('change', (e) => {
    $('#plan-repeat-count').classList.toggle('hidden', e.target.value === 'once');
    updatePlanModalPreview();
  });
  ['#plan-amount', '#plan-date', '#plan-repeat-count'].forEach((sel) => {
    $(sel).addEventListener('input', updatePlanModalPreview);
    $(sel).addEventListener('change', updatePlanModalPreview);
  });

  $('#form-plan').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#plan-id').value;
    const title = $('#plan-title').value.trim();
    const amount = parseMoneyInput($('#plan-amount').value);
    const startDate = $('#plan-date').value;
    const categoryId = $('#plan-category').value;
    if (!title || !amount || amount <= 0 || !startDate) return;

    if (id) {
      const existing = state.plans.find((p) => p.id === id);
      await putOne('plans', {
        id,
        title,
        type: currentPlanType,
        nature: currentPlanType === 'income' ? 'income' : currentPlanNature,
        categoryId,
        amount,
        date: startDate,
        status: existing?.status || 'pending',
        createdAt: existing?.createdAt || Date.now()
      });
    } else {
      const repeatMode = $('#plan-repeat').value;
      const repeatCount = Number($('#plan-repeat-count').value) || 1;
      const dates = getPlannedDates(startDate, repeatMode, repeatCount);
      for (const dt of dates) {
        await putOne('plans', {
          id: generateId('plan'),
          title,
          type: currentPlanType,
          nature: currentPlanType === 'income' ? 'income' : currentPlanNature,
          categoryId,
          amount,
          date: dt,
          status: 'pending',
          createdAt: Date.now()
        });
      }
    }

    await loadAllData();
    closeModal('modal-plan');
    showToast(id ? 'Plan diperbarui' : 'Plan terjadwal disimpan (klik Realisasi jika sudah terjadi)');
    renderAll();
  });

  $('#btn-delete-plan').addEventListener('click', async () => {
    const id = $('#plan-id').value;
    if (!id) return;
    await deleteOne('plans', id);
    await loadAllData();
    closeModal('modal-plan');
    showToast('Plan dihapus');
    renderAll();
  });

  // Daily Limit modal events
  $$('#daily-limit-quicks [data-dlim]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.dlim) || 0;
      $('#daily-limit-today').value = val > 0 ? formatMoneyInput(val) : '';
    });
  });

  $('#form-daily-limit').addEventListener('submit', async (e) => {
    e.preventDefault();
    const todayISO = toISODate(new Date());
    const s = getSummary(state.periodKey);
    const maxAllowed = Math.max(0, s.totalSaldoSekarang);
    const todayVal = parseMoneyInput($('#daily-limit-today').value);
    const defVal = parseMoneyInput($('#daily-limit-default').value);

    if (todayVal > maxAllowed) {
      return showToast(`Limit hari ini tidak boleh melebihi Saldo Sekarang (${formatIDR(maxAllowed)})`);
    }
    if (defVal > maxAllowed) {
      return showToast(`Limit harian tidak boleh melebihi Saldo Sekarang (${formatIDR(maxAllowed)})`);
    }

    const nextOverrides = { ...(state.settings.dailyLimitOverrides || {}) };
    if (todayVal > 0) nextOverrides[todayISO] = todayVal;
    else delete nextOverrides[todayISO];

    state.settings = await saveSettings({
      dailyLimitDefault: defVal,
      dailyLimitOverrides: nextOverrides
    });
    closeModal('modal-daily-limit');
    showToast('Limit pengeluaran harian disimpan');
    renderAll();
  });

  // Utang & Piutang form events
  $$('#debt-kind-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setDebtKind(btn.dataset.dkind));
  });

  $('#form-debt').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#debt-id').value || generateId('debt');
    const person = $('#debt-person').value.trim();
    const totalAmount = parseMoneyInput($('#debt-total').value);
    const dateVal = $('#debt-date').value;
    const dueDate = $('#debt-due').value || '';
    const note = $('#debt-note').value.trim();
    if (!person || !totalAmount || totalAmount <= 0) return;

    const existing = state.debts.find((d) => d.id === id);
    await putOne('debts', {
      id,
      kind: currentDebtKind,
      person,
      totalAmount,
      paidAmount: existing?.paidAmount || 0,
      date: dateVal,
      dueDate,
      note,
      payments: existing?.payments || [],
      createdAt: existing?.createdAt || Date.now()
    });

    if (!existing && $('#debt-init-tx').checked) {
      if (currentDebtKind === 'utang') {
        await putOne('transactions', {
          id: generateId('tx'),
          type: 'income',
          nature: 'income',
          categoryId: 'cat_inc_other',
          amount: totalAmount,
          date: dateVal,
          note: `Terima Utang: ${person}`,
          createdAt: Date.now()
        });
      } else {
        await putOne('transactions', {
          id: generateId('tx'),
          type: 'expense',
          nature: 'wajib',
          categoryId: 'cat_lainnya',
          amount: totalAmount,
          date: dateVal,
          note: `Pinjamkan (Piutang): ${person}`,
          createdAt: Date.now()
        });
      }
    }

    await loadAllData();
    closeModal('modal-debt');
    showToast(existing ? 'Catatan diperbarui' : `${currentDebtKind === 'utang' ? 'Utang' : 'Piutang'} dicatat`);
    renderAll();
  });

  $('#btn-delete-debt').addEventListener('click', async () => {
    const id = $('#debt-id').value;
    if (!id) return;
    await deleteOne('debts', id);
    await loadAllData();
    closeModal('modal-debt');
    showToast('Catatan dihapus');
    renderAll();
  });

  // Utang & Piutang Payment modal events
  $$('#debt-pay-quicks [data-dpct]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const debt = state.debts.find((d) => d.id === $('#debt-pay-id').value);
      if (!debt) return;
      const remaining = Math.max(0, (Number(debt.totalAmount) || 0) - (Number(debt.paidAmount) || 0));
      const pct = Number(btn.dataset.dpct) || 100;
      const val = pct === 100 ? remaining : Math.round((remaining * pct) / 100);
      $('#debt-pay-amount').value = formatMoneyInput(val);
    });
  });

  $('#form-debt-pay').addEventListener('submit', async (e) => {
    e.preventDefault();
    const debtId = $('#debt-pay-id').value;
    const debt = state.debts.find((d) => d.id === debtId);
    const amount = parseMoneyInput($('#debt-pay-amount').value);
    const payDate = $('#debt-pay-date').value;
    const payNote = $('#debt-pay-note').value.trim();
    if (!debt || !amount || amount <= 0) return;

    let txId;
    if ($('#debt-pay-record-tx').checked) {
      txId = generateId('tx');
      if (debt.kind === 'utang') {
        await putOne('transactions', {
          id: txId,
          type: 'expense',
          nature: 'wajib',
          categoryId: 'cat_cicilan',
          amount,
          date: payDate,
          note: `Bayar Utang: ${debt.person}${payNote ? ` (${payNote})` : ''}`,
          createdAt: Date.now()
        });
      } else {
        await putOne('transactions', {
          id: txId,
          type: 'income',
          nature: 'income',
          categoryId: 'cat_inc_other',
          amount,
          date: payDate,
          note: `Terima Piutang: ${debt.person}${payNote ? ` (${payNote})` : ''}`,
          createdAt: Date.now()
        });
      }
    }

    const nextPayments = [
      ...(debt.payments || []),
      { id: generateId('pay'), amount, date: payDate, note: payNote, txId }
    ];
    const nextPaid = (Number(debt.paidAmount) || 0) + amount;

    await putOne('debts', {
      ...debt,
      paidAmount: nextPaid,
      payments: nextPayments
    });

    await loadAllData();
    closeModal('modal-debt-pay');
    const isNowPaid = nextPaid >= (Number(debt.totalAmount) || 0);
    showToast(
      isNowPaid
        ? `${debt.kind === 'utang' ? 'Utang' : 'Piutang'} "${debt.person}" sudah LUNAS!`
        : `Pembayaran ${formatIDR(amount)} dicatat`
    );
    renderAll();
  });
}

boot();
