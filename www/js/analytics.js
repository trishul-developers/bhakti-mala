/**
 * Bhakti Mala — Zero-CDN Pure JS + SVG/Canvas Sadhana Analytics
 * 100% offline. Uses real local dates via getTodayIso() — never hardcoded.
 */

import { getTodayIso } from './state.js';
import { formatNumber, t } from './i18n.js';

const PURASHCHARANA_TARGET = 100000;
const SVG_NS = 'http://www.w3.org/2000/svg';

const MUHURTA_SLOTS = [
  { key: 'brahma', labelKey: 'muhurta_brahma', fallback: 'Brahma', window: '04:00–06:00', color: '#F59E0B' },
  { key: 'pratah', labelKey: 'muhurta_pratah', fallback: 'Pratah', window: '06:00–10:00', color: '#EA580C' },
  { key: 'madhyahna', labelKey: 'muhurta_madhyahna', fallback: 'Madhyahna', window: '10:00–16:00', color: '#D97706' },
  { key: 'sayahna', labelKey: 'muhurta_sayahna', fallback: 'Sayahna', window: '16:00–20:00', color: '#B45309' },
  { key: 'nishitha', labelKey: 'muhurta_nishitha', fallback: 'Nishitha', window: '20:00–04:00', color: '#7C3AED' },
];

/* -------------------------------------------------------------------------- */
/*  Local Date & Formatting Helpers                                           */
/* -------------------------------------------------------------------------- */

function safeT(key, fallback, lang = 'en') {
  try {
    const val = typeof t === 'function' ? t(key, lang) : null;
    return val && val !== key ? val : fallback;
  } catch {
    return fallback;
  }
}

function safeFormatNum(value, lang = 'en') {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  try {
    return typeof formatNumber === 'function' ? formatNumber(num, lang) : num.toLocaleString();
  } catch {
    return String(num);
  }
}

/**
 * Parse a YYYY-MM-DD string into a local-noon Date to avoid DST midnight drift.
 */
function parseLocalIso(iso) {
  if (typeof iso !== 'string') return new Date();
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return new Date();
  }
  return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
}

function toLocalNoon(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
}

function addDaysLocal(baseDate, deltaDays) {
  const d = toLocalNoon(baseDate);
  d.setDate(d.getDate() + deltaDays);
  return d;
}

function diffDaysLocal(isoA, isoB) {
  const a = parseLocalIso(isoA);
  const b = parseLocalIso(isoB);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function formatShortDateLabel(date) {
  try {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
  } catch {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[date.getMonth()]} ${date.getDate()}`;
  }
}

/* -------------------------------------------------------------------------- */
/*  State Accessor Helpers (defensive against schema variations)              */
/* -------------------------------------------------------------------------- */

function getBeadsPerMala(state) {
  const n = Number(state?.settings?.malaLength ?? state?.settings?.beadsPerMala);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 108;
}

function getDailySankalpa(state) {
  const raw =
    state?.settings?.dailySankalpa ??
    state?.settings?.dailySankalpaMalas ??
    state?.sankalpa?.dailyMalas ??
    1;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : 1;
}

function getHistoryMap(state) {
  if (state?.daily && typeof state.daily === 'object') return state.daily;
  if (state?.history && typeof state.history === 'object') return state.history;
  if (state?.dailyHistory && typeof state.dailyHistory === 'object') return state.dailyHistory;
  return {};
}

function readMantraEntry(rawEntry, beadsPerMala) {
  if (typeof rawEntry === 'number') {
    const japs = Math.max(0, Math.round(rawEntry));
    return { japs, malas: Math.floor(japs / beadsPerMala) };
  }
  if (rawEntry && typeof rawEntry === 'object') {
    const japs = Math.max(0, Math.round(Number(rawEntry.japs ?? rawEntry.count ?? 0) || 0));
    const malas =
      rawEntry.malas !== undefined && Number.isFinite(Number(rawEntry.malas))
        ? Math.max(0, Math.round(Number(rawEntry.malas)))
        : Math.floor(japs / beadsPerMala);
    return { japs, malas };
  }
  return { japs: 0, malas: 0 };
}

function extractDayStats(dayRec, filterMantraId, beadsPerMala) {
  if (!dayRec || typeof dayRec !== 'object') {
    return { japs: 0, malas: 0, byMantra: {}, byMuhurta: {} };
  }

  const rawByMantra = dayRec.byMantra || dayRec.mantras || {};
  const byMantra = {};
  let sumMantraJaps = 0;
  let sumMantraMalas = 0;

  for (const [mId, val] of Object.entries(rawByMantra)) {
    const entry = readMantraEntry(val, beadsPerMala);
    if (entry.japs > 0 || entry.malas > 0) {
      byMantra[mId] = entry;
      sumMantraJaps += entry.japs;
      sumMantraMalas += entry.malas;
    }
  }

  const rawByMuhurta = dayRec.byMuhurta || dayRec.muhurtas || {};
  const byMuhurta = {};
  for (const slot of MUHURTA_SLOTS) {
    let rawVal = Number(rawByMuhurta[slot.key] ?? 0);
    if (slot.key === 'sayahna') rawVal += Number(rawByMuhurta.sandhya ?? 0);
    if (slot.key === 'nishitha') rawVal += Number(rawByMuhurta.ratri ?? 0);
    byMuhurta[slot.key] = Number.isFinite(rawVal) && rawVal > 0 ? Math.round(rawVal) : 0;
  }

  if (filterMantraId && filterMantraId !== 'all') {
    const filtered = byMantra[filterMantraId] || { japs: 0, malas: 0 };
    return {
      japs: filtered.japs,
      malas: filtered.malas,
      byMantra: filtered.japs > 0 ? { [filterMantraId]: filtered } : {},
      byMuhurta,
    };
  }

  const japs = Math.max(
    0,
    Math.round(Number(dayRec.japs ?? dayRec.totalJaps ?? sumMantraJaps) || 0)
  );
  const malas =
    dayRec.malas !== undefined && Number.isFinite(Number(dayRec.malas))
      ? Math.max(0, Math.round(Number(dayRec.malas)))
      : Math.max(sumMantraMalas, Math.floor(japs / beadsPerMala));

  return { japs, malas, byMantra, byMuhurta };
}

/* -------------------------------------------------------------------------- */
/*  Streak Calculation (supports compassionate 1-day rest/travel grace)       */
/* -------------------------------------------------------------------------- */

function computeStreaks(activeDatesSet, todayIso, graceDayEnabled) {
  const sortedDates = Array.from(activeDatesSet)
    .filter((iso) => iso <= todayIso)
    .sort();
  if (sortedDates.length === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  const maxAllowedGap = graceDayEnabled ? 2 : 1;

  // Longest streak across all recorded history
  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < sortedDates.length; i++) {
    const gap = diffDaysLocal(sortedDates[i - 1], sortedDates[i]);
    if (gap >= 1 && gap <= maxAllowedGap) {
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else if (gap > maxAllowedGap) {
      run = 1;
    }
  }

  // Current streak ending at today (or yesterday / grace-bridged day)
  const latestActive = sortedDates[sortedDates.length - 1];
  const gapFromLatestToToday = diffDaysLocal(latestActive, todayIso);

  const maxTailGap = graceDayEnabled ? 2 : 1;
  if (gapFromLatestToToday > maxTailGap || gapFromLatestToToday < 0) {
    const pastOrToday = sortedDates.filter((iso) => iso <= todayIso);
    if (pastOrToday.length === 0) {
      return { currentStreak: 0, longestStreak };
    }
    const lastValid = pastOrToday[pastOrToday.length - 1];
    if (diffDaysLocal(lastValid, todayIso) > maxTailGap) {
      return { currentStreak: 0, longestStreak };
    }
    let current = 1;
    for (let i = pastOrToday.length - 2; i >= 0; i--) {
      const gap = diffDaysLocal(pastOrToday[i], pastOrToday[i + 1]);
      if (gap >= 1 && gap <= maxAllowedGap) {
        current += 1;
      } else {
        break;
      }
    }
    return { currentStreak: current, longestStreak };
  }

  let currentStreak = 1;
  for (let i = sortedDates.length - 2; i >= 0; i--) {
    const gap = diffDaysLocal(sortedDates[i], sortedDates[i + 1]);
    if (gap >= 1 && gap <= maxAllowedGap) {
      currentStreak += 1;
    } else {
      break;
    }
  }

  return { currentStreak, longestStreak };
}

/* -------------------------------------------------------------------------- */
/*  1. computeSummary                                                         */
/* -------------------------------------------------------------------------- */

export function computeSummary(state, days = 30, filterMantraId = 'all', todayDate = new Date()) {
  const safeDays = Math.max(1, Math.min(365, Math.round(Number(days) || 30)));
  const anchorDate = toLocalNoon(todayDate);
  const todayIso = getTodayIso(anchorDate);
  const beadsPerMala = getBeadsPerMala(state);
  const dailySankalpa = getDailySankalpa(state);
  const targetJaps = dailySankalpa * beadsPerMala;
  const graceDayEnabled = Boolean(state?.settings?.graceDayEnabled ?? true);
  const history = getHistoryMap(state);

  // Today's totals
  const todayStats = extractDayStats(history[todayIso], filterMantraId, beadsPerMala);
  const todayJaps = todayStats.japs;
  const todayMalas = todayStats.malas;
  const sankalpaPct =
    targetJaps > 0
      ? Math.min(100, Math.round((todayJaps / targetJaps) * 100))
      : 0;

  // All-time scan for streaks, lifetime totals, and per-mantra all-time totals
  const activeDatesSet = new Set();
  let historyTotalJaps = 0;
  let historyTotalMalas = 0;
  const allTimeByMantra = {};

  for (const [dateIso, dayRec] of Object.entries(history)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) continue;
    const stats = extractDayStats(dayRec, filterMantraId, beadsPerMala);
    if (stats.japs > 0) {
      activeDatesSet.add(dateIso);
    }
    historyTotalJaps += stats.japs;
    historyTotalMalas += stats.malas;

    const fullStats = extractDayStats(dayRec, 'all', beadsPerMala);
    for (const [mId, entry] of Object.entries(fullStats.byMantra)) {
      allTimeByMantra[mId] = (allTimeByMantra[mId] || 0) + entry.japs;
    }
  }

  const { currentStreak, longestStreak } = computeStreaks(
    activeDatesSet,
    todayIso,
    graceDayEnabled
  );

  const stateLifetimeJaps = Number(state?.totals?.lifetimeJaps ?? state?.lifetimeJaps) || 0;
  const lifetimeJaps =
    filterMantraId === 'all'
      ? Math.max(stateLifetimeJaps, historyTotalJaps)
      : historyTotalJaps;
  const stateLifetimeMalas = Number(state?.totals?.lifetimeMalas ?? state?.lifetimeMalas) || 0;
  const lifetimeMalas =
    filterMantraId === 'all'
      ? Math.max(stateLifetimeMalas, historyTotalMalas)
      : historyTotalMalas;

  // Period series (last `safeDays` days, chronological)
  const seriesDays = [];
  let periodJaps = 0;
  let periodMalas = 0;
  let peakDay = null;
  const periodByMantra = {};
  const periodMuhurta = { brahma: 0, pratah: 0, madhyahna: 0, sayahna: 0, nishitha: 0 };

  for (let offset = safeDays - 1; offset >= 0; offset--) {
    const d = addDaysLocal(anchorDate, -offset);
    const dateIso = getTodayIso(d);
    const label = formatShortDateLabel(d);
    const stats = extractDayStats(history[dateIso], filterMantraId, beadsPerMala);

    const point = { dateIso, label, japs: stats.japs, malas: stats.malas };
    seriesDays.push(point);

    periodJaps += stats.japs;
    periodMalas += stats.malas;
    if (stats.japs > 0 && (!peakDay || stats.japs > peakDay.japs)) {
      peakDay = point;
    }

    const fullDay = extractDayStats(history[dateIso], 'all', beadsPerMala);
    for (const [mId, entry] of Object.entries(fullDay.byMantra)) {
      if (!periodByMantra[mId]) {
        periodByMantra[mId] = { japs: 0, malas: 0 };
      }
      periodByMantra[mId].japs += entry.japs;
      periodByMantra[mId].malas += entry.malas;
    }

    for (const slot of MUHURTA_SLOTS) {
      periodMuhurta[slot.key] += stats.byMuhurta[slot.key] || 0;
    }
  }

  const dailyAvg = Math.round(periodJaps / safeDays);

  // Mantra breakdown (sorted descending by japs)
  const totalBreakdownJaps = Object.values(periodByMantra).reduce((acc, v) => acc + v.japs, 0);
  const mantraBreakdown = Object.entries(periodByMantra)
    .filter(([, v]) => v.japs > 0)
    .map(([mantraId, v]) => ({
      mantraId,
      japs: v.japs,
      malas: v.malas,
      pct: totalBreakdownJaps > 0 ? Math.round((v.japs / totalBreakdownJaps) * 100) : 0,
    }))
    .sort((a, b) => b.japs - a.japs);

  // Muhurta breakdown (counts + percentages)
  const totalMuhurtaJaps = MUHURTA_SLOTS.reduce((acc, s) => acc + periodMuhurta[s.key], 0);
  const muhurtaBreakdown = { total: totalMuhurtaJaps, slots: [] };
  for (const slot of MUHURTA_SLOTS) {
    const count = periodMuhurta[slot.key];
    const pct = totalMuhurtaJaps > 0 ? Math.round((count / totalMuhurtaJaps) * 100) : 0;
    const item = {
      key: slot.key,
      count,
      japs: count,
      pct,
      window: slot.window,
      color: slot.color,
    };
    muhurtaBreakdown[slot.key] = item;
    muhurtaBreakdown.slots.push(item);
  }

  // Last 30 days per-mantra pace for Purashcharana ETA
  const last30ByMantra = {};
  for (let offset = 29; offset >= 0; offset--) {
    const d = addDaysLocal(anchorDate, -offset);
    const dateIso = getTodayIso(d);
    const fullDay = extractDayStats(history[dateIso], 'all', beadsPerMala);
    for (const [mId, entry] of Object.entries(fullDay.byMantra)) {
      last30ByMantra[mId] = (last30ByMantra[mId] || 0) + entry.japs;
    }
  }

  const activeMantraId = state?.activeMantraId || null;
  const purashcharanaIds = new Set(Object.keys(allTimeByMantra));
  if (activeMantraId) purashcharanaIds.add(activeMantraId);

  const purashcharana = Array.from(purashcharanaIds)
    .map((mantraId) => {
      const completedJaps = allTimeByMantra[mantraId] || 0;
      const remainingJaps = Math.max(0, PURASHCHARANA_TARGET - completedJaps);
      const pct = Math.min(100, Number(((completedJaps / PURASHCHARANA_TARGET) * 100).toFixed(2)));
      const pace30d = (last30ByMantra[mantraId] || 0) / 30;
      const completed = completedJaps >= PURASHCHARANA_TARGET;

      let etaDays = null;
      let etaDateIso = null;
      if (completed) {
        etaDays = 0;
        etaDateIso = todayIso;
      } else if (pace30d > 0) {
        etaDays = Math.ceil(remainingJaps / pace30d);
        const clampedDays = Math.min(etaDays, 36500);
        etaDateIso = getTodayIso(addDaysLocal(anchorDate, clampedDays));
      }

      return {
        mantraId,
        completedJaps,
        targetJaps: PURASHCHARANA_TARGET,
        remainingJaps,
        pct,
        dailyPace30d: Math.round(pace30d),
        etaDays,
        etaDateIso,
        completed,
        isActive: mantraId === activeMantraId,
      };
    })
    .sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      return b.completedJaps - a.completedJaps;
    });

  // 28-day sacred intensity heatmap
  const heatmapDays = [];
  for (let offset = 27; offset >= 0; offset--) {
    const d = addDaysLocal(anchorDate, -offset);
    const dateIso = getTodayIso(d);
    const label = formatShortDateLabel(d);
    const stats = extractDayStats(history[dateIso], filterMantraId, beadsPerMala);

    let level = 0;
    if (stats.japs > 0) {
      if (stats.japs >= targetJaps * 2) level = 4;
      else if (stats.japs >= targetJaps) level = 3;
      else if (stats.japs >= targetJaps * 0.5) level = 2;
      else level = 1;
    }

    heatmapDays.push({
      dateIso,
      label,
      japs: stats.japs,
      malas: stats.malas,
      level,
    });
  }

  return {
    todayIso,
    todayJaps,
    todayMalas,
    dailySankalpa,
    targetJaps,
    sankalpaPct,
    currentStreak,
    longestStreak,
    graceDayEnabled,
    lifetimeJaps,
    lifetimeMalas,
    periodDays: safeDays,
    periodJaps,
    periodMalas,
    dailyAvg,
    peakDay,
    mantraBreakdown,
    muhurtaBreakdown,
    purashcharana,
    heatmapDays,
    seriesDays,
  };
}

/* -------------------------------------------------------------------------- */
/*  2. renderSankalpaRing (SVG Progress Ring)                                 */
/* -------------------------------------------------------------------------- */

export function renderSankalpaRing(svgEl, completedMalas, targetMalas, accentColor = '#D97706', lang = 'en') {
  if (!svgEl) return;

  const completed = Math.max(0, Number(completedMalas) || 0);
  const target = Math.max(1, Number(targetMalas) || 1);
  const ratio = Math.min(1, completed / target);
  const pct = Math.min(100, Math.round((completed / target) * 100));

  const size = 120;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 48;
  const strokeWidth = 9;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference * (1 - ratio);

  svgEl.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svgEl.setAttribute('role', 'img');
  svgEl.setAttribute(
    'aria-label',
    `${safeT('analytics.sankalpa', 'Sankalpa')}: ${completed} / ${target} (${pct}%)`
  );

  while (svgEl.firstChild) {
    svgEl.removeChild(svgEl.firstChild);
  }

  const defs = document.createElementNS(SVG_NS, 'defs');
  const gradId = `sankalpaGrad_${Math.random().toString(36).slice(2, 8)}`;
  const grad = document.createElementNS(SVG_NS, 'linearGradient');
  grad.setAttribute('id', gradId);
  grad.setAttribute('x1', '0%');
  grad.setAttribute('y1', '0%');
  grad.setAttribute('x2', '100%');
  grad.setAttribute('y2', '100%');

  const stop1 = document.createElementNS(SVG_NS, 'stop');
  stop1.setAttribute('offset', '0%');
  stop1.setAttribute('stop-color', accentColor || '#D97706');
  const stop2 = document.createElementNS(SVG_NS, 'stop');
  stop2.setAttribute('offset', '100%');
  stop2.setAttribute('stop-color', '#F59E0B');

  grad.appendChild(stop1);
  grad.appendChild(stop2);
  defs.appendChild(grad);
  svgEl.appendChild(defs);

  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('cx', String(cx));
  track.setAttribute('cy', String(cy));
  track.setAttribute('r', String(radius));
  track.setAttribute('fill', 'none');
  track.setAttribute('stroke', 'currentColor');
  track.setAttribute('stroke-opacity', '0.14');
  track.setAttribute('stroke-width', String(strokeWidth));
  svgEl.appendChild(track);

  const progress = document.createElementNS(SVG_NS, 'circle');
  progress.setAttribute('cx', String(cx));
  progress.setAttribute('cy', String(cy));
  progress.setAttribute('r', String(radius));
  progress.setAttribute('fill', 'none');
  progress.setAttribute('stroke', `url(#${gradId})`);
  progress.setAttribute('stroke-width', String(strokeWidth));
  progress.setAttribute('stroke-linecap', 'round');
  progress.setAttribute('stroke-dasharray', String(circumference));
  progress.setAttribute('stroke-dashoffset', String(circumference));
  progress.setAttribute('transform', `rotate(-90 ${cx} ${cy})`);
  progress.style.transition = 'stroke-dashoffset 650ms cubic-bezier(0.22, 1, 0.36, 1)';
  svgEl.appendChild(progress);

  const mainText = document.createElementNS(SVG_NS, 'text');
  mainText.setAttribute('x', String(cx));
  mainText.setAttribute('y', String(cy - 2));
  mainText.setAttribute('text-anchor', 'middle');
  mainText.setAttribute('dominant-baseline', 'central');
  mainText.setAttribute('fill', 'currentColor');
  mainText.setAttribute('font-size', '20');
  mainText.setAttribute('font-weight', '700');
  mainText.style.fontVariantNumeric = 'tabular-nums';
  mainText.textContent = `${safeFormatNum(completed, lang)}/${safeFormatNum(target, lang)}`;
  svgEl.appendChild(mainText);

  const subText = document.createElementNS(SVG_NS, 'text');
  subText.setAttribute('x', String(cx));
  subText.setAttribute('y', String(cy + 18));
  subText.setAttribute('text-anchor', 'middle');
  subText.setAttribute('dominant-baseline', 'central');
  subText.setAttribute('fill', 'currentColor');
  subText.setAttribute('fill-opacity', '0.68');
  subText.setAttribute('font-size', '11');
  subText.setAttribute('font-weight', '600');
  subText.style.fontVariantNumeric = 'tabular-nums';
  subText.textContent = `${pct}%`;
  svgEl.appendChild(subText);

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      progress.setAttribute('stroke-dashoffset', String(targetOffset));
    });
  } else {
    progress.setAttribute('stroke-dashoffset', String(targetOffset));
  }
}

/* -------------------------------------------------------------------------- */
/*  3. renderDailyBarChart (DPR-scaled Canvas 2D Bar Chart)                   */
/* -------------------------------------------------------------------------- */

function drawRoundedTopRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

export function renderDailyBarChart(canvasEl, seriesDays, targetJaps = 108, themeColors = {}, lang = 'en') {
  if (!canvasEl || typeof canvasEl.getContext !== 'function') return;

  const data = Array.isArray(seriesDays) ? seriesDays : [];
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const rect = canvasEl.getBoundingClientRect?.();
  const cssWidth = Math.max(240, Math.round(rect?.width || canvasEl.clientWidth || 320));
  const cssHeight = Math.max(150, Math.round(rect?.height || canvasEl.clientHeight || 190));

  canvasEl.width = Math.round(cssWidth * dpr);
  canvasEl.height = Math.round(cssHeight * dpr);

  const ctx = canvasEl.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const computed =
    typeof getComputedStyle === 'function'
      ? getComputedStyle(document.documentElement)
      : null;
  const cssVar = (name, fallback) => {
    const val = computed?.getPropertyValue(name)?.trim();
    return val || fallback;
  };

  const accent = themeColors.accent || cssVar('--accent', '#D97706');
  const gold = themeColors.gold || cssVar('--accent-gold', '#F59E0B');
  const textMuted = themeColors.textMuted || cssVar('--text-muted', '#8C7A6B');
  const gridColor = themeColors.grid || cssVar('--border-subtle', 'rgba(180, 140, 90, 0.18)');
  const targetLineColor = themeColors.targetLine || accent;

  const padTop = 18;
  const padRight = 12;
  const padBottom = 28;
  const padLeft = 40;
  const plotW = Math.max(40, cssWidth - padLeft - padRight);
  const plotH = Math.max(40, cssHeight - padTop - padBottom);

  const maxData = data.reduce((m, d) => Math.max(m, Number(d?.japs) || 0), 0);
  const safeTarget = Math.max(0, Number(targetJaps) || 0);
  const rawMax = Math.max(maxData, safeTarget, 108);
  const yMax = Math.ceil((rawMax * 1.15) / 54) * 54;

  const gridSteps = 3;
  ctx.font = '500 10px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= gridSteps; i++) {
    const frac = i / gridSteps;
    const val = Math.round(yMax * frac);
    const y = padTop + plotH - frac * plotH;

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.fillText(val >= 1000 ? `${(val / 1000).toFixed(1)}k` : String(val), padLeft - 6, y);
  }

  const count = data.length;
  if (count > 0) {
    const slotW = plotW / count;
    const gap = Math.max(2, Math.min(8, slotW * 0.24));
    const barW = Math.max(3, slotW - gap);
    const radius = Math.min(5, barW / 2);

    const maxLabels = Math.max(2, Math.floor(plotW / 44));
    const stride = Math.max(1, Math.ceil(count / maxLabels));

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    data.forEach((day, idx) => {
      const japs = Math.max(0, Number(day?.japs) || 0);
      const x = padLeft + idx * slotW + (slotW - barW) / 2;
      const barH = japs > 0 ? Math.max(3, (japs / yMax) * plotH) : 2;
      const y = padTop + plotH - barH;

      if (japs > 0) {
        const grad = ctx.createLinearGradient(0, y, 0, padTop + plotH);
        if (safeTarget > 0 && japs >= safeTarget) {
          grad.addColorStop(0, gold);
          grad.addColorStop(1, accent);
        } else {
          grad.addColorStop(0, accent);
          grad.addColorStop(1, 'rgba(217, 119, 6, 0.55)');
        }
        ctx.fillStyle = grad;
        drawRoundedTopRect(ctx, x, y, barW, barH, radius);
        ctx.fill();
      } else {
        ctx.fillStyle = gridColor;
        ctx.fillRect(x, padTop + plotH - 2, barW, 2);
      }

      const showLabel = idx === 0 || idx === count - 1 || idx % stride === 0;
      if (showLabel && day?.label) {
        ctx.fillStyle = textMuted;
        ctx.fillText(day.label, x + barW / 2, padTop + plotH + 8);
      }
    });
  }

  if (safeTarget > 0 && safeTarget <= yMax) {
    const targetY = padTop + plotH - (safeTarget / yMax) * plotH;
    ctx.save();
    ctx.strokeStyle = targetLineColor;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, targetY);
    ctx.lineTo(padLeft + plotW, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    const labelText = `${safeT('analytics.target', 'Goal', lang)} ${safeFormatNum(safeTarget, lang)}`;
    ctx.font = '600 9.5px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = targetLineColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(labelText, padLeft + plotW - 2, Math.max(padTop + 10, targetY - 3));
    ctx.restore();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/*  4. renderHeatmap (28-day Sacred Intensity Grid)                           */
/* -------------------------------------------------------------------------- */

const HEATMAP_LEVEL_COLORS = [
  'rgba(180, 140, 90, 0.14)',
  'rgba(217, 119, 6, 0.32)',
  'rgba(217, 119, 6, 0.58)',
  'rgba(217, 119, 6, 0.85)',
  '#F59E0B',
];

export function renderHeatmap(containerEl, heatmapDays, onSelectDay, lang = 'en') {
  if (!containerEl) return;

  const days = Array.isArray(heatmapDays) ? heatmapDays : [];
  containerEl.innerHTML = '';
  containerEl.setAttribute('role', 'grid');
  containerEl.setAttribute('aria-label', safeT('analytics.heatmapTitle', '28-day Sadhana heatmap'));
  containerEl.style.display = 'grid';
  containerEl.style.gridTemplateColumns = 'repeat(7, minmax(0, 1fr))';
  containerEl.style.gap = '6px';

  let selectedBtn = null;

  days.forEach((day) => {
    const level = Math.max(0, Math.min(4, Number(day?.level) || 0));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `heatmap-cell level-${level}`;
    btn.dataset.date = day.dateIso || '';
    btn.dataset.level = String(level);

    const tooltip = `${day.label || day.dateIso}: ${safeFormatNum(day.japs, lang)} ${safeT('beads_label', 'japs', lang)} (${safeFormatNum(day.malas, lang)} ${safeT('mala_label', 'malas', lang)})`;
    btn.title = tooltip;
    btn.setAttribute('aria-label', tooltip);

    btn.style.aspectRatio = '1 / 1';
    btn.style.width = '100%';
    btn.style.borderRadius = '8px';
    btn.style.border = level === 4 ? '1px solid rgba(251, 191, 36, 0.8)' : '1px solid transparent';
    btn.style.background = HEATMAP_LEVEL_COLORS[level];
    btn.style.cursor = 'pointer';
    btn.style.padding = '0';
    btn.style.transition = 'transform 140ms ease, box-shadow 140ms ease';

    btn.addEventListener('click', () => {
      if (selectedBtn) {
        selectedBtn.classList.remove('selected');
        selectedBtn.style.outline = 'none';
      }
      selectedBtn = btn;
      btn.classList.add('selected');
      btn.style.outline = '2px solid currentColor';
      btn.style.outlineOffset = '1px';
      if (typeof onSelectDay === 'function') {
        onSelectDay(day);
      }
    });

    containerEl.appendChild(btn);
  });
}

/* -------------------------------------------------------------------------- */
/*  5. renderMantraBreakdown (Horizontal Progress Bars)                       */
/* -------------------------------------------------------------------------- */

export function renderMantraBreakdown(containerEl, mantraBreakdown, mantras = [], lang = 'en') {
  if (!containerEl) return;

  const rows = Array.isArray(mantraBreakdown) ? mantraBreakdown : [];
  containerEl.innerHTML = '';

  if (rows.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'analytics-empty';
    empty.textContent = safeT('empty_no_data', 'No sadhana recorded in this period yet.', lang);
    empty.style.opacity = '0.7';
    empty.style.fontSize = '0.9rem';
    empty.style.margin = '8px 0';
    containerEl.appendChild(empty);
    return;
  }

  const mantraMap = new Map();
  if (Array.isArray(mantras)) {
    mantras.forEach((m) => {
      if (m?.id) mantraMap.set(m.id, m);
    });
  }

  const list = document.createElement('div');
  list.className = 'breakdown-list';
  list.style.display = 'flex';
  list.style.flexDirection = 'column';
  list.style.gap = '10px';

  rows.forEach((row) => {
    const meta = mantraMap.get(row.mantraId);
    const primaryLabel = meta?.scripts?.devanagari || meta?.devanagari || meta?.scripts?.iast || meta?.name || row.mantraId;
    const subCandidate = meta?.scripts?.iast || meta?.name || '';
    const secondaryLabel = subCandidate && subCandidate !== primaryLabel ? subCandidate : '';

    const item = document.createElement('div');
    item.className = 'breakdown-item';

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'baseline';
    header.style.gap = '8px';
    header.style.marginBottom = '4px';

    const titleWrap = document.createElement('div');
    titleWrap.style.minWidth = '0';
    titleWrap.style.overflow = 'hidden';
    titleWrap.style.textOverflow = 'ellipsis';
    titleWrap.style.whiteSpace = 'nowrap';

    const title = document.createElement('span');
    title.style.fontWeight = '600';
    title.style.fontSize = '0.92rem';
    title.textContent = primaryLabel;
    titleWrap.appendChild(title);

    if (secondaryLabel) {
      const sub = document.createElement('span');
      sub.style.opacity = '0.68';
      sub.style.fontSize = '0.78rem';
      sub.style.marginLeft = '6px';
      sub.textContent = secondaryLabel;
      titleWrap.appendChild(sub);
    }

    const stats = document.createElement('span');
    stats.style.fontVariantNumeric = 'tabular-nums';
    stats.style.fontSize = '0.82rem';
    stats.style.whiteSpace = 'nowrap';
    stats.style.opacity = '0.85';
    stats.textContent = `${safeFormatNum(row.japs, lang)} · ${row.pct}%`;

    header.appendChild(titleWrap);
    header.appendChild(stats);

    const track = document.createElement('div');
    track.style.height = '7px';
    track.style.borderRadius = '999px';
    track.style.background = 'rgba(180, 140, 90, 0.16)';
    track.style.overflow = 'hidden';

    const fill = document.createElement('div');
    fill.style.height = '100%';
    fill.style.width = `${Math.max(2, Math.min(100, row.pct))}%`;
    fill.style.borderRadius = '999px';
    fill.style.background = 'linear-gradient(90deg, var(--accent, #D97706), #F59E0B)';
    fill.style.transition = 'width 450ms ease';

    track.appendChild(fill);
    item.appendChild(header);
    item.appendChild(track);
    list.appendChild(item);
  });

  containerEl.appendChild(list);
}

/* -------------------------------------------------------------------------- */
/*  6. renderMuhurtaChart (5-slot Vedic Muhurta Horizontal Bars)              */
/* -------------------------------------------------------------------------- */

export function renderMuhurtaChart(containerEl, muhurtaBreakdown, lang = 'en') {
  if (!containerEl) return;

  containerEl.innerHTML = '';

  const list = document.createElement('div');
  list.className = 'muhurta-list';
  list.style.display = 'flex';
  list.style.flexDirection = 'column';
  list.style.gap = '9px';

  MUHURTA_SLOTS.forEach((slot) => {
    const slotData = muhurtaBreakdown?.[slot.key] || { count: 0, pct: 0 };
    const count = Number(slotData.count ?? slotData.japs ?? 0) || 0;
    const pct = Math.max(0, Math.min(100, Number(slotData.pct) || 0));

    const row = document.createElement('div');
    row.className = `muhurta-row muhurta-${slot.key}`;

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'baseline';
    header.style.marginBottom = '4px';
    header.style.fontSize = '0.84rem';

    const left = document.createElement('span');
    const nameSpan = document.createElement('strong');
    nameSpan.textContent = safeT(slot.labelKey, slot.fallback, lang);
    const timeSpan = document.createElement('span');
    timeSpan.style.opacity = '0.62';
    timeSpan.style.fontSize = '0.75rem';
    timeSpan.style.marginLeft = '6px';
    timeSpan.textContent = slot.window;
    left.appendChild(nameSpan);
    left.appendChild(timeSpan);

    const right = document.createElement('span');
    right.style.fontVariantNumeric = 'tabular-nums';
    right.style.opacity = '0.85';
    right.textContent = `${safeFormatNum(count, lang)} (${pct}%)`;

    header.appendChild(left);
    header.appendChild(right);

    const track = document.createElement('div');
    track.style.height = '7px';
    track.style.borderRadius = '999px';
    track.style.background = 'rgba(180, 140, 90, 0.14)';
    track.style.overflow = 'hidden';

    const fill = document.createElement('div');
    fill.style.height = '100%';
    fill.style.width = count > 0 ? `${Math.max(3, pct)}%` : '0%';
    fill.style.borderRadius = '999px';
    fill.style.background = slot.color;
    fill.style.transition = 'width 450ms ease';

    track.appendChild(fill);
    row.appendChild(header);
    row.appendChild(track);
    list.appendChild(row);
  });

  containerEl.appendChild(list);
}

/* -------------------------------------------------------------------------- */
/*  7. generateCsvReport (Safe RFC 4180 CSV Export)                           */
/* -------------------------------------------------------------------------- */

function csvEscape(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateCsvReport(state, mantras = []) {
  const beadsPerMala = getBeadsPerMala(state);
  const history = getHistoryMap(state);
  const mantraMap = new Map();
  if (Array.isArray(mantras)) {
    mantras.forEach((m) => {
      if (m?.id) mantraMap.set(m.id, m);
    });
  }

  const header = [
    'Date',
    'Mantra ID',
    'Mantra Name',
    'Devanagari',
    'Japs',
    'Malas',
    'Brahma',
    'Pratah',
    'Madhyahna',
    'Sayahna',
    'Nishitha',
  ];

  const lines = [header.map(csvEscape).join(',')];
  const sortedDates = Object.keys(history)
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
    .sort();

  for (const dateIso of sortedDates) {
    const stats = extractDayStats(history[dateIso], 'all', beadsPerMala);
    const mEntries = Object.entries(stats.byMantra);
    const muhurtaCols = [
      stats.byMuhurta.brahma || 0,
      stats.byMuhurta.pratah || 0,
      stats.byMuhurta.madhyahna || 0,
      stats.byMuhurta.sayahna || 0,
      stats.byMuhurta.nishitha || 0,
    ];

    if (mEntries.length > 0) {
      mEntries.forEach(([mId, entry], idx) => {
        const meta = mantraMap.get(mId);
        const row = [
          dateIso,
          mId,
          meta?.scripts?.iast || meta?.name || mId,
          meta?.scripts?.devanagari || meta?.devanagari || meta?.sanskrit || '',
          entry.japs,
          entry.malas,
          ...(idx === 0 ? muhurtaCols : [0, 0, 0, 0, 0]),
        ];
        lines.push(row.map(csvEscape).join(','));
      });
    } else if (stats.japs > 0) {
      const row = [
        dateIso,
        'all',
        'All Mantras',
        '',
        stats.japs,
        stats.malas,
        ...muhurtaCols,
      ];
      lines.push(row.map(csvEscape).join(','));
    }
  }

  return lines.join('\r\n') + '\r\n';
}
