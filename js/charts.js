// Pure SVG Charts — Zero External Dependencies, 100% Offline
import { formatShortIDR, formatIDR } from './calc.js';

export function renderDonutChart(segments, centerTop, centerBottom) {
  const size = 180;
  const strokeWidth = 24;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((s, seg) => s + (seg.value || 0), 0);

  if (total <= 0) {
    return `
      <svg viewBox="0 0 ${size} ${size}" class="donut-svg" aria-label="Grafik kosong">
        <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="var(--border)" stroke-width="${strokeWidth}" />
        <text x="50%" y="48%" text-anchor="middle" class="donut-center-label">Belum ada</text>
        <text x="50%" y="60%" text-anchor="middle" class="donut-center-sub">pengeluaran</text>
      </svg>
    `;
  }

  let offset = 0;
  const circles = segments
    .filter((s) => s.value > 0)
    .map((seg) => {
      const ratio = seg.value / total;
      const dash = ratio * circumference;
      const gap = circumference - dash;
      const html = `
        <circle
          cx="${size / 2}"
          cy="${size / 2}"
          r="${radius}"
          fill="none"
          stroke="${seg.color}"
          stroke-width="${strokeWidth}"
          stroke-dasharray="${dash} ${gap}"
          stroke-dashoffset="${-offset}"
          stroke-linecap="butt"
          transform="rotate(-90 ${size / 2} ${size / 2})"
        >
          <title>${seg.label}: ${formatIDR(seg.value)} (${Math.round(ratio * 100)}%)</title>
        </circle>
      `;
      offset += dash;
      return html;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${size} ${size}" class="donut-svg" role="img" aria-label="Rasio pengeluaran">
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="var(--surface-alt)" stroke-width="${strokeWidth}" />
      ${circles}
      <text x="50%" y="46%" text-anchor="middle" class="donut-center-sub">${centerTop}</text>
      <text x="50%" y="59%" text-anchor="middle" class="donut-center-val">${centerBottom}</text>
    </svg>
  `;
}

export function renderDailyBarChart(dailyTrend, selectedDate = null) {
  if (!dailyTrend || dailyTrend.length === 0) {
    return '<div class="empty-inline">Belum ada data harian</div>';
  }

  const maxVal = Math.max(...dailyTrend.map((d) => d.total), 0);
  if (maxVal === 0) {
    return '<div class="empty-inline">Belum ada pengeluaran di periode ini</div>';
  }

  const width = 460;
  const height = 160;
  const padTop = 18;
  const padBottom = 24;
  const padX = 6;
  const plotHeight = height - padTop - padBottom;
  const plotWidth = width - padX * 2;
  const step = plotWidth / dailyTrend.length;
  const barW = Math.max(4, Math.min(12, step * 0.68));

  const bars = dailyTrend
    .map((d, idx) => {
      const slotX = padX + idx * step;
      const x = slotX + (step - barW) / 2;
      const wajibH = (d.wajib / maxVal) * plotHeight;
      const jajanH = (d.jajan / maxVal) * plotHeight;
      const baseY = padTop + plotHeight;

      const wajibY = baseY - wajibH;
      const jajanY = wajibY - jajanH;
      const isSelected = selectedDate === d.date;

      const showLabel = isSelected || idx === 0 || idx === dailyTrend.length - 1 || idx % 5 === 0;
      const label = showLabel
        ? `<text x="${x + barW / 2}" y="${height - 6}" text-anchor="middle" class="bar-axis-label" style="${isSelected ? 'fill:var(--primary);font-weight:700;' : ''}">${d.dayLabel}</text>`
        : '';

      return `
        <g class="bar-hit" data-day="${d.date}" style="cursor:pointer;">
          <title>${d.date}: Total ${formatIDR(d.total)} (Wajib ${formatIDR(d.wajib)}, Jajan ${formatIDR(d.jajan)})</title>
          ${isSelected ? `<rect x="${slotX}" y="${padTop}" width="${step}" height="${plotHeight}" rx="4" fill="var(--primary-soft)" />` : ''}
          <rect x="${slotX}" y="${padTop}" width="${step}" height="${plotHeight + padBottom}" fill="transparent" />
          ${wajibH > 0 ? `<rect x="${x}" y="${wajibY}" width="${barW}" height="${wajibH}" rx="2" fill="var(--wajib)" />` : ''}
          ${jajanH > 0 ? `<rect x="${x}" y="${jajanY}" width="${barW}" height="${jajanH}" rx="2" fill="var(--jajan)" />` : ''}
          ${d.total === 0 ? `<rect x="${x}" y="${baseY - 2}" width="${barW}" height="2" rx="1" fill="var(--border)" />` : ''}
          ${label}
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" class="bar-svg" role="img" aria-label="Tren pengeluaran harian">
      <line x1="${padX}" y1="${padTop}" x2="${width - padX}" y2="${padTop}" stroke="var(--border)" stroke-dasharray="3 3" />
      <text x="${padX}" y="${padTop - 4}" class="bar-axis-label">${formatShortIDR(maxVal)}</text>
      <line x1="${padX}" y1="${padTop + plotHeight}" x2="${width - padX}" y2="${padTop + plotHeight}" stroke="var(--border)" />
      ${bars}
    </svg>
  `;
}

