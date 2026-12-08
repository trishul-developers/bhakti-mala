/**
 * Bhakti Mala — Main App Controller & Material 3 UX Orchestrator
 * 100% offline ES module. Zero external CDN dependencies.
 */

import {
  BUILT_IN_MANTRAS,
  BEAD_MATERIALS,
  THEMES,
  getAllMantras,
  getMantraById,
} from './mantras.js';
import {
  SUPPORTED_LANGUAGES,
  t,
  applyTranslations,
  formatNumber,
} from './i18n.js';
import {
  getTodayIso,
  getCurrentMuhurta,
  loadState,
  saveState,
  recordChant,
  undoChant,
  completeMalaInstant,
  logManualEntry,
  resetCurrentMala,
  addCustomMantra,
  updateCustomMantra,
  deleteCustomMantra,
  exportStateJson,
  importStateJson,
  resetAllData,
} from './state.js';
import {
  isNativeAndroid,
  haptic,
  setSystemBarTheme,
  setVolumeCountMode,
  setKeepScreenOn,
  setScreenDimmed,
  setBackInterceptEnabled,
  exportFile,
  requestImportJson,
  registerHostHandlers,
} from './bridge.js';
import { MalaCanvasEngine } from './mala-canvas.js';
import { SacredAudioEngine } from './audio-engine.js';
import {
  computeSummary,
  renderSankalpaRing,
  renderDailyBarChart,
  renderHeatmap,
  renderMantraBreakdown,
  renderMuhurtaChart,
  generateCsvReport,
} from './analytics.js';

/* -------------------------------------------------------------------------- */
/*  Constants & Runtime Controller State                                      */
/* -------------------------------------------------------------------------- */

const MALA_COMPLETION_DETENT_MS = 450;
const DHYANA_EXIT_HOLD_MS = 1200;
const KEEP_SCREEN_IDLE_MS = 10 * 60 * 1000; // 10 minutes
const PACE_WINDOW_MS = 60 * 1000; // rolling 60s window for japs/min
const SHEET_IDS = ['sheetMantras', 'sheetStudio', 'sheetAnalytics', 'sheetSettings'];

let state = null;
let canvas = null;
let audio = null;

let activeSheetId = null;
let dhyanaActive = false;
let confirmCallback = null;
let editingMantraId = null;

let analyticsPeriodDays = 30;
let analyticsFilterMantraId = 'all';

let lastTapTs = 0;
let detentUntilTs = 0;
let autoChantActive = false;
let autoChantTimerId = null;
let keepScreenTimerId = null;
let keepScreenEngaged = false;
let toastTimerId = null;
let dhyanaHoldRafId = null;
let dhyanaHoldStartTs = 0;

// Timestamps of chants in current session for live pace (japs/min)
const recentTapTimestamps = [];

/* -------------------------------------------------------------------------- */
/*  Defensive DOM & Translation Helpers                                       */
/* -------------------------------------------------------------------------- */

function byId(id) {
  return document.getElementById(id);
}

function firstEl(...ids) {
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el) return el;
  }
  return null;
}

function setText(elOrIds, text) {
  const el = Array.isArray(elOrIds) ? firstEl(...elOrIds) : typeof elOrIds === 'string' ? byId(elOrIds) : elOrIds;
  if (el) el.textContent = text;
}

function safeT(key, fallback) {
  try {
    const val = typeof t === 'function' ? t(key) : null;
    return val && val !== key ? val : fallback;
  } catch {
    return fallback;
  }
}

function safeFmt(n) {
  const num = Number.isFinite(Number(n)) ? Number(n) : 0;
  try {
    return typeof formatNumber === 'function' ? formatNumber(num) : num.toLocaleString();
  } catch {
    return String(num);
  }
}

function getActiveMantra() {
  const activeId = state?.activeMantraId;
  const found =
    (typeof getMantraById === 'function' ? getMantraById(state, activeId) : null) ||
    (typeof getMantraById === 'function' ? getMantraById(activeId) : null);
  if (found) return found;
  const all = getAllMantrasList();
  return all.find((m) => m.id === activeId) || all[0] || BUILT_IN_MANTRAS?.[0] || {
    id: 'om-namah-shivaya',
    name: 'Om Namah Shivaya',
    devanagari: 'ॐ नमः शिवाय',
    beadsPerMala: 108,
  };
}

function getAllMantrasList() {
  try {
    const list = getAllMantras(state);
    if (Array.isArray(list) && list.length > 0) return list;
  } catch {
    // Fallback below
  }
  const builtIn = Array.isArray(BUILT_IN_MANTRAS) ? BUILT_IN_MANTRAS : [];
  const custom = Array.isArray(state?.customMantras) ? state.customMantras : [];
  return [...builtIn, ...custom];
}

function getBeadsPerMala() {
  const mantra = getActiveMantra();
  const n = Number(mantra?.beadsPerMala ?? state?.settings?.beadsPerMala ?? 108);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 108;
}

function getTodayRecord() {
  const iso = getTodayIso();
  return state?.history?.[iso] || { japs: 0, malas: 0 };
}

function getSetting(key, fallback) {
  const val = state?.settings?.[key];
  return val !== undefined ? val : fallback;
}

function updateSetting(key, value) {
  if (!state.settings) state.settings = {};
  state.settings[key] = value;
  saveState(state);
}

/* -------------------------------------------------------------------------- */
/*  Toast & Confirmation Modal                                                */
/* -------------------------------------------------------------------------- */

function showToast(message, durationMs = 2400) {
  const toastEl = firstEl('toast', 'appToast', 'toastMessage');
  if (!toastEl || !message) return;
  toastEl.textContent = message;
  toastEl.hidden = false;
  toastEl.classList.add('show', 'visible');
  clearTimeout(toastTimerId);
  toastTimerId = setTimeout(() => {
    toastEl.classList.remove('show', 'visible');
  }, durationMs);
}

function openConfirmModal(title, message, onConfirm) {
  const modal = firstEl('confirmModal', 'modalConfirm');
  if (!modal) {
    if (typeof window.confirm === 'function') {
      if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    } else {
      onConfirm();
    }
    return;
  }

  confirmCallback = onConfirm;
  setText(['confirmTitle', 'confirmModalTitle'], title);
  setText(['confirmMessage', 'confirmModalMessage'], message);
  modal.hidden = false;
  modal.classList.add('open', 'active');
  modal.setAttribute('aria-hidden', 'false');
  syncBackIntercept();
}

function closeConfirmModal() {
  const modal = firstEl('confirmModal', 'modalConfirm');
  confirmCallback = null;
  if (modal) {
    modal.classList.remove('open', 'active');
    modal.setAttribute('aria-hidden', 'true');
    modal.hidden = true;
  }
  syncBackIntercept();
}

/* -------------------------------------------------------------------------- */
/*  Smart Keep-Screen-On & Back Intercept Management                          */
/* -------------------------------------------------------------------------- */

function touchActivity() {
  if (!getSetting('keepScreenOn', true)) return;
  if (!keepScreenEngaged) {
    keepScreenEngaged = true;
    setKeepScreenOn(true);
  }
  clearTimeout(keepScreenTimerId);
  keepScreenTimerId = setTimeout(() => {
    releaseKeepScreenOn();
  }, KEEP_SCREEN_IDLE_MS);
}

function releaseKeepScreenOn() {
  clearTimeout(keepScreenTimerId);
  keepScreenTimerId = null;
  if (keepScreenEngaged) {
    keepScreenEngaged = false;
    setKeepScreenOn(false);
  }
}

function isConfirmModalOpen() {
  const modal = firstEl('confirmModal', 'modalConfirm');
  return Boolean(modal && !modal.hidden && (modal.classList.contains('open') || modal.classList.contains('active')));
}

function syncBackIntercept() {
  const anyOverlayOpen = Boolean(activeSheetId || dhyanaActive || isConfirmModalOpen());
  setBackInterceptEnabled(anyOverlayOpen);
}

/* -------------------------------------------------------------------------- */
/*  Theme, Language & Bridge Sync                                             */
/* -------------------------------------------------------------------------- */

function getThemeMeta(themeId) {
  if (Array.isArray(THEMES)) {
    return THEMES.find((th) => th.id === themeId) || THEMES[0] || null;
  }
  if (THEMES && typeof THEMES === 'object') {
    return THEMES[themeId] || Object.values(THEMES)[0] || null;
  }
  return null;
}

function applyTheme(themeId) {
  const meta = getThemeMeta(themeId);
  const resolvedId = meta?.id || themeId || 'saffron-sandalwood';
  document.documentElement.dataset.theme = resolvedId;

  const bgColor = meta?.bg || meta?.background || meta?.surface || (meta?.isDark ? '#120E0B' : '#FFF8F0');
  const isDark = Boolean(meta?.isDark ?? meta?.dark ?? (resolvedId.includes('dark') || resolvedId.includes('night') || resolvedId.includes('amoled')));

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', bgColor);

  setSystemBarTheme(bgColor, isDark);
  canvas?.setTheme?.(resolvedId, meta);
}

function applyLanguage(langCode) {
  const lang = langCode || getSetting('language', 'en');
  document.documentElement.lang = lang;
  try {
    applyTranslations(lang);
  } catch {
    // Defensive against partial DOM
  }
}

/* -------------------------------------------------------------------------- */
/*  Session Pace Calculation (japs/min)                                       */
/* -------------------------------------------------------------------------- */

function recordPaceSample(nowTs) {
  recentTapTimestamps.push(nowTs);
  const cutoff = nowTs - PACE_WINDOW_MS;
  while (recentTapTimestamps.length > 0 && recentTapTimestamps[0] < cutoff) {
    recentTapTimestamps.shift();
  }
}

function computeCurrentPaceJpm() {
  const now = Date.now();
  const cutoff = now - PACE_WINDOW_MS;
  while (recentTapTimestamps.length > 0 && recentTapTimestamps[0] < cutoff) {
    recentTapTimestamps.shift();
  }
  const n = recentTapTimestamps.length;
  if (n < 2) return 0;
  const elapsedMs = Math.max(2000, now - recentTapTimestamps[0]);
  return Math.round(((n - 1) / elapsedMs) * 60000);
}

/* -------------------------------------------------------------------------- */
/*  HUD Rendering                                                             */
/* -------------------------------------------------------------------------- */

function updateHud() {
  const mantra = getActiveMantra();
  const beadsPerMala = getBeadsPerMala();
  const currentBead = Math.max(0, Number(state?.currentBead) || 0);
  const today = getTodayRecord();
  const dailySankalpa = Number(getSetting('dailySankalpa', getSetting('dailySankalpaMalas', 1))) || 1;
  const paceJpm = computeCurrentPaceJpm();

  setText(['beadCount', 'hudBeadCount', 'currentBeadCount'], safeFmt(currentBead));
  setText(['beadTotal', 'hudBeadTotal', 'beadsPerMalaDisplay'], `/ ${safeFmt(beadsPerMala)}`);
  setText(['malaCount', 'hudMalaCount', 'todayMalasCount'], safeFmt(today.malas || 0));
  setText(['todayJapsCount', 'hudTodayJaps'], safeFmt(today.japs || 0));
  setText(['lifetimeJapsCount', 'hudLifetimeJaps'], safeFmt(state?.lifetimeJaps || 0));
  setText(['sankalpaHud', 'hudSankalpa'], `${safeFmt(today.malas || 0)} / ${safeFmt(dailySankalpa)}`);

  setText(['activeMantraDevanagari', 'mantraDevanagariDisplay', 'hudMantraDevanagari'], mantra?.devanagari || mantra?.sanskrit || mantra?.name || '');
  setText(['activeMantraName', 'mantraNameDisplay', 'hudMantraName'], mantra?.name || '');
  setText(['activeMantraMeaning', 'mantraMeaningDisplay'], mantra?.meaning || '');

  try {
    const muhurta = getCurrentMuhurta();
    setText(['hudMuhurta', 'currentMuhurtaLabel'], safeT(`muhurta.${muhurta}`, muhurta));
  } catch {
    // ignore
  }
  setText(['hudPace', 'sessionPace'], paceJpm > 0 ? `${safeFmt(paceJpm)} ${safeT('hud.japsPerMin', 'japs/min')}` : '—');

  setText(['dhyanaBeadCount', 'veilBeadCount'], `${safeFmt(currentBead)} / ${safeFmt(beadsPerMala)}`);
  setText(['dhyanaMalaCount', 'veilMalaCount'], `${safeFmt(today.malas || 0)} ${safeT('common.malas', 'Malas')}`);
  setText(['dhyanaMantraText', 'veilMantraText'], mantra?.devanagari || mantra?.name || '');

  const btnAuto = byId('btnAutoChant');
  if (btnAuto) {
    btnAuto.classList.toggle('active', autoChantActive);
    btnAuto.setAttribute('aria-pressed', String(autoChantActive));
  }
  const btnDrone = byId('btnDroneToggle');
  const droneOn = Boolean(getSetting('droneEnabled', false));
  if (btnDrone) {
    btnDrone.classList.toggle('active', droneOn);
    btnDrone.setAttribute('aria-pressed', String(droneOn));
  }

  const hudRing = byId('hudSankalpaRing');
  if (hudRing) {
    renderSankalpaRing(hudRing, today.malas || 0, dailySankalpa);
  }
}

/* -------------------------------------------------------------------------- */
/*  Core Bead Advancement Flow (with Debounce + 450ms Reverent Detent)        */
/* -------------------------------------------------------------------------- */

function handleChant(tapX, tapY) {
  const now = Date.now();
  const minDebounce = Math.max(0, Number(getSetting('minTapDebounceMs', 120)) || 0);

  if (now < detentUntilTs) return false;
  if (now - lastTapTs < minDebounce) return false;

  lastTapTs = now;
  touchActivity();
  recordPaceSample(now);

  const beadsPerMala = getBeadsPerMala();
  const prevBead = Number(state?.currentBead) || 0;
  const prevTodayMalas = Number(getTodayRecord()?.malas) || 0;

  const result = recordChant(state, 1);
  if (result && typeof result === 'object' && result.state) {
    state = result.state;
  }
  saveState(state);

  const newBead = Number(state?.currentBead) || 0;
  const newTodayMalas = Number(getTodayRecord()?.malas) || 0;

  const isMalaComplete = Boolean(
    result?.malaCompleted ||
    result?.completedMala ||
    (newTodayMalas > prevTodayMalas) ||
    (prevBead === beadsPerMala - 1 && (newBead === 0 || newBead === beadsPerMala))
  );

  const q1 = Math.round(beadsPerMala * 0.25);
  const q2 = Math.round(beadsPerMala * 0.5);
  const q3 = Math.round(beadsPerMala * 0.75);
  const isQuarter =
    !isMalaComplete &&
    (Boolean(result?.quarterCompleted) ||
      (newBead > 0 && (newBead === q1 || newBead === q2 || newBead === q3)));

  canvas?.advanceBead?.(1, {
    x: tapX,
    y: tapY,
    currentBead: newBead,
    beadsPerMala,
    malaCompleted: isMalaComplete,
    quarterCompleted: isQuarter,
  });

  const soundEnabled = getSetting('soundEnabled', true);
  const soundMode = getSetting('soundMode', 'bead');
  const hapticsEnabled = getSetting('hapticsEnabled', true);
  const beadMaterial = getSetting('beadMaterial', 'rudraksha');

  audio?.resume?.();

  if (isMalaComplete) {
    detentUntilTs = now + MALA_COMPLETION_DETENT_MS;
    if (soundEnabled && getSetting('malaBellEnabled', true)) {
      if (typeof audio?.playGhanta === 'function') audio.playGhanta();
      else audio?.playMalaComplete?.();
    }
    canvas?.triggerPushpanjali?.();
    if (hapticsEnabled) haptic('mala_complete');
    showToast(
      `${safeT('toast.malaComplete', 'Mala complete!')} (${safeFmt(newTodayMalas)} ${safeT('common.today', 'today')})`
    );
  } else if (isQuarter) {
    if (soundEnabled && getSetting('quarterChimeEnabled', true)) {
      audio?.playQuarterChime?.();
    }
    if (hapticsEnabled) haptic('quarter');
  } else {
    if (soundEnabled && soundMode !== 'silent') {
      if (soundMode === 'om') {
        if (typeof audio?.playOmChant === 'function') audio.playOmChant();
        else audio?.playOm?.();
      } else {
        audio?.playBeadClick?.(beadMaterial);
      }
    }
    if (hapticsEnabled) haptic('bead');
  }

  updateHud();
  return true;
}

function handleUndo() {
  touchActivity();
  const result = undoChant(state);
  if (result === false) return;
  if (result && typeof result === 'object' && result.state) {
    state = result.state;
  }
  saveState(state);

  if (typeof canvas?.advanceBead === 'function') {
    canvas.advanceBead(-1, { currentBead: state.currentBead });
  } else {
    canvas?.setBead?.(state.currentBead);
  }

  if (getSetting('hapticsEnabled', true)) {
    haptic('bead');
  }
  updateHud();
}

function handleInstantMala() {
  touchActivity();
  const now = Date.now();
  detentUntilTs = now + MALA_COMPLETION_DETENT_MS;

  const result = completeMalaInstant(state);
  if (result && typeof result === 'object' && result.state) {
    state = result.state;
  }
  saveState(state);

  canvas?.triggerPushpanjali?.();
  audio?.resume?.();
  if (getSetting('soundEnabled', true) && getSetting('malaBellEnabled', true)) {
    if (typeof audio?.playGhanta === 'function') audio.playGhanta();
    else audio?.playMalaComplete?.();
  }
  if (getSetting('hapticsEnabled', true)) {
    haptic('mala_complete');
  }

  const today = getTodayRecord();
  showToast(
    `${safeT('toast.instantMala', '+108 Mala logged')} · ${safeFmt(today.malas)} ${safeT('common.malas', 'Malas')}`
  );
  updateHud();
}

/* -------------------------------------------------------------------------- */
/*  Auto-Chant Pacer & Sacred Drone Toggle                                    */
/* -------------------------------------------------------------------------- */

function scheduleNextAutoChant() {
  if (!autoChantActive) return;
  const bpm = Math.max(6, Math.min(120, Number(getSetting('autoChantBpm', 30)) || 30));
  const baseIntervalMs = Math.round(60000 / bpm);
  const now = Date.now();
  const waitMs = Math.max(baseIntervalMs, detentUntilTs - now + 40);

  clearTimeout(autoChantTimerId);
  autoChantTimerId = setTimeout(() => {
    if (!autoChantActive) return;
    handleChant();
    scheduleNextAutoChant();
  }, waitMs);
}

function startAutoChant() {
  if (autoChantActive) return;
  autoChantActive = true;
  touchActivity();
  audio?.resume?.();
  updateHud();
  scheduleNextAutoChant();
  showToast(
    `${safeT('toast.autoChantOn', 'Auto-chant active')} (${getSetting('autoChantBpm', 30)} BPM)`
  );
}

function stopAutoChant(silent = false) {
  const wasActive = autoChantActive;
  autoChantActive = false;
  clearTimeout(autoChantTimerId);
  autoChantTimerId = null;
  updateHud();
  if (wasActive && !silent) {
    showToast(safeT('toast.autoChantOff', 'Auto-chant paused'));
  }
}

function toggleAutoChant() {
  if (autoChantActive) stopAutoChant();
  else startAutoChant();
}

function toggleDrone() {
  const next = !Boolean(getSetting('droneEnabled', false));
  updateSetting('droneEnabled', next);
  audio?.resume?.();

  const pitch = getSetting('dronePitch', 'C#');
  if (next) {
    if (typeof audio?.startDrone === 'function') audio.startDrone(pitch);
    else audio?.setDrone?.(true, pitch);
    showToast(safeT('toast.droneOn', 'Tanpura drone on'));
  } else {
    if (typeof audio?.stopDrone === 'function') audio.stopDrone();
    else audio?.setDrone?.(false);
    showToast(safeT('toast.droneOff', 'Tanpura drone off'));
  }
  updateHud();
}

/* -------------------------------------------------------------------------- */
/*  Dhyana AMOLED Veil (Tap to Chant + 1.2s Hold-to-Exit Radial Ring)         */
/* -------------------------------------------------------------------------- */

function enterDhyanaVeil() {
  const veil = byId('dhyanaVeil');
  if (!veil) return;

  closeAllSheets();
  dhyanaActive = true;
  veil.hidden = false;
  veil.classList.add('active', 'open');
  veil.setAttribute('aria-hidden', 'false');

  setScreenDimmed(true);
  canvas?.setDhyanaVeil?.(true);
  touchActivity();
  syncBackIntercept();
  updateHud();
}

function exitDhyanaVeil() {
  cancelDhyanaExitHold();
  const veil = byId('dhyanaVeil');
  dhyanaActive = false;
  if (veil) {
    veil.classList.remove('active', 'open');
    veil.setAttribute('aria-hidden', 'true');
    veil.hidden = true;
  }

  setScreenDimmed(false);
  canvas?.setDhyanaVeil?.(false);
  syncBackIntercept();
}

function updateDhyanaExitRing(progress) {
  const clamped = Math.max(0, Math.min(1, progress));
  const exitBtn = byId('dhyanaExitBtn');
  if (exitBtn) {
    exitBtn.style.setProperty('--hold-progress', clamped.toFixed(3));
    exitBtn.classList.toggle('holding', clamped > 0);
  }
  const ringCircle = firstEl('dhyanaExitRing', 'dhyanaExitProgress');
  if (ringCircle) {
    const r = Number(ringCircle.getAttribute('r')) || 22;
    const circ = 2 * Math.PI * r;
    ringCircle.style.strokeDasharray = String(circ);
    ringCircle.style.strokeDashoffset = String(circ * (1 - clamped));
  }
}

function startDhyanaExitHold(e) {
  if (e) e.stopPropagation();
  cancelDhyanaExitHold();
  dhyanaHoldStartTs = performance.now();

  const step = (now) => {
    const elapsed = now - dhyanaHoldStartTs;
    const progress = elapsed / DHYANA_EXIT_HOLD_MS;
    updateDhyanaExitRing(progress);
    if (progress >= 1) {
      dhyanaHoldRafId = null;
      if (getSetting('hapticsEnabled', true)) haptic('quarter');
      exitDhyanaVeil();
      return;
    }
    dhyanaHoldRafId = requestAnimationFrame(step);
  };
  dhyanaHoldRafId = requestAnimationFrame(step);
}

function cancelDhyanaExitHold(e) {
  if (e) e.stopPropagation();
  if (dhyanaHoldRafId !== null) {
    cancelAnimationFrame(dhyanaHoldRafId);
    dhyanaHoldRafId = null;
  }
  dhyanaHoldStartTs = 0;
  updateDhyanaExitRing(0);
}

function bindDhyanaVeil() {
  const veil = byId('dhyanaVeil');
  const exitBtn = byId('dhyanaExitBtn');
  const openBtn = firstEl('btnDhyana', 'btnDhyanaVeil');

  openBtn?.addEventListener('click', enterDhyanaVeil);

  if (veil) {
    veil.addEventListener('pointerdown', (e) => {
      if (exitBtn && (e.target === exitBtn || exitBtn.contains(e.target))) {
        return;
      }
      handleChant(e.clientX, e.clientY);
    });
  }

  if (exitBtn) {
    exitBtn.addEventListener('pointerdown', startDhyanaExitHold);
    exitBtn.addEventListener('pointerup', cancelDhyanaExitHold);
    exitBtn.addEventListener('pointerleave', cancelDhyanaExitHold);
    exitBtn.addEventListener('pointercancel', cancelDhyanaExitHold);
    exitBtn.addEventListener('click', (e) => e.stopPropagation());
  }
}

/* -------------------------------------------------------------------------- */
/*  Material 3 Bottom Sheet Manager (Single Active Sheet + Backdrop)          */
/* -------------------------------------------------------------------------- */

function openSheet(sheetId) {
  if (!SHEET_IDS.includes(sheetId)) return;
  const target = byId(sheetId);
  if (!target) return;

  if (activeSheetId && activeSheetId !== sheetId) {
    const prev = byId(activeSheetId);
    if (prev) {
      prev.classList.remove('open', 'active');
      prev.setAttribute('aria-hidden', 'true');
      prev.hidden = true;
    }
  }

  activeSheetId = sheetId;
  target.hidden = false;
  target.classList.add('open', 'active');
  target.setAttribute('aria-hidden', 'false');

  const backdrop = byId('sheetBackdrop');
  if (backdrop) {
    backdrop.hidden = false;
    backdrop.classList.add('open', 'active', 'visible');
  }

  document.querySelectorAll('[data-open-sheet]').forEach((btn) => {
    const isMatch = btn.dataset.openSheet === sheetId;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-expanded', String(isMatch));
  });

  if (sheetId === 'sheetMantras') renderMantrasSheet();
  else if (sheetId === 'sheetStudio') renderStudioSheet();
  else if (sheetId === 'sheetAnalytics') renderAnalyticsSheet();
  else if (sheetId === 'sheetSettings') renderSettingsSheet();

  syncBackIntercept();
}

function closeAllSheets() {
  SHEET_IDS.forEach((id) => {
    const el = byId(id);
    if (el) {
      el.classList.remove('open', 'active');
      el.setAttribute('aria-hidden', 'true');
      el.hidden = true;
    }
  });
  activeSheetId = null;

  const backdrop = byId('sheetBackdrop');
  if (backdrop) {
    backdrop.classList.remove('open', 'active', 'visible');
    backdrop.hidden = true;
  }

  document.querySelectorAll('[data-open-sheet]').forEach((btn) => {
    btn.classList.remove('active');
    btn.setAttribute('aria-expanded', 'false');
  });

  syncBackIntercept();
}

function bindSheetNavigation() {
  document.querySelectorAll('[data-open-sheet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.openSheet;
      if (activeSheetId === targetId) closeAllSheets();
      else openSheet(targetId);
    });
  });

  const navMap = [
    [['btnMantras', 'navMantras', 'btnOpenMantras'], 'sheetMantras'],
    [['btnStudio', 'navStudio', 'btnOpenStudio'], 'sheetStudio'],
    [['btnAnalytics', 'navAnalytics', 'btnOpenAnalytics'], 'sheetAnalytics'],
    [['btnSettings', 'navSettings', 'btnOpenSettings'], 'sheetSettings'],
  ];
  navMap.forEach(([ids, sheetId]) => {
    const el = firstEl(...ids);
    if (el && !el.dataset.openSheet) {
      el.addEventListener('click', () => {
        if (activeSheetId === sheetId) closeAllSheets();
        else openSheet(sheetId);
      });
    }
  });

  byId('sheetBackdrop')?.addEventListener('click', closeAllSheets);
  document.querySelectorAll('[data-close-sheet], .sheet-close, .btn-close-sheet').forEach((btn) => {
    btn.addEventListener('click', closeAllSheets);
  });
}

/* -------------------------------------------------------------------------- */
/*  Sheet 1: Mantras & Full Custom Mantra CRUD                                */
/* -------------------------------------------------------------------------- */

function renderMantrasSheet() {
  const listEl = firstEl('mantraList', 'mantrasList');
  if (!listEl) return;

  const mantras = getAllMantrasList();
  const activeId = state?.activeMantraId;
  const builtInIds = new Set((BUILT_IN_MANTRAS || []).map((m) => m.id));

  listEl.innerHTML = '';

  mantras.forEach((m) => {
    const isActive = m.id === activeId;
    const isCustom = Boolean(m.isCustom || !builtInIds.has(m.id));

    const card = document.createElement('div');
    card.className = `mantra-card${isActive ? ' active selected' : ''}`;
    card.dataset.mantraId = m.id;

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'mantra-select-btn';

    const dev = document.createElement('div');
    dev.className = 'mantra-devanagari';
    dev.textContent = m.devanagari || m.sanskrit || m.name || m.id;
    mainBtn.appendChild(dev);

    if (m.name && m.name !== dev.textContent) {
      const sub = document.createElement('div');
      sub.className = 'mantra-translit';
      sub.textContent = m.name;
      mainBtn.appendChild(sub);
    }

    if (m.meaning) {
      const meaning = document.createElement('div');
      meaning.className = 'mantra-meaning';
      meaning.textContent = m.meaning;
      mainBtn.appendChild(meaning);
    }

    mainBtn.addEventListener('click', () => {
      state.activeMantraId = m.id;
      saveState(state);
      canvas?.setBeadsPerMala?.(getBeadsPerMala());
      updateHud();
      closeAllSheets();
      showToast(m.devanagari || m.name);
    });

    card.appendChild(mainBtn);

    if (isCustom) {
      const actions = document.createElement('div');
      actions.className = 'mantra-custom-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn-icon btn-edit-mantra';
      editBtn.textContent = safeT('common.edit', 'Edit');
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        populateMantraForm(m);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-icon btn-delete-mantra';
      delBtn.textContent = safeT('common.delete', 'Delete');
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openConfirmModal(
          safeT('mantras.deleteTitle', 'Delete custom mantra?'),
          safeT('mantras.deleteConfirm', `Remove "${m.name || m.devanagari}" from your library?`),
          () => {
            deleteCustomMantra(state, m.id);
            saveState(state);
            if (editingMantraId === m.id) resetMantraForm();
            renderMantrasSheet();
            updateHud();
            showToast(safeT('toast.mantraDeleted', 'Mantra removed'));
          }
        );
      });

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      card.appendChild(actions);
    }

    listEl.appendChild(card);
  });
}

function populateMantraForm(mantra) {
  editingMantraId = mantra.id;
  const devInput = firstEl('mantraDevanagariInput', 'customMantraDevanagari', 'mantraDevanagari');
  const nameInput = firstEl('mantraNameInput', 'customMantraName', 'mantraName');
  const meaningInput = firstEl('mantraMeaningInput', 'customMantraMeaning', 'mantraMeaning');
  const beadsInput = firstEl('mantraBeadsInput', 'customMantraBeads', 'mantraBeads');
  const submitBtn = firstEl('btnSaveMantra', 'btnAddMantraSubmit');

  if (devInput) devInput.value = mantra.devanagari || '';
  if (nameInput) nameInput.value = mantra.name || '';
  if (meaningInput) meaningInput.value = mantra.meaning || '';
  if (beadsInput) beadsInput.value = String(mantra.beadsPerMala || 108);
  if (submitBtn) submitBtn.textContent = safeT('common.update', 'Update Mantra');

  nameInput?.focus();
}

function resetMantraForm() {
  editingMantraId = null;
  const form = firstEl('customMantraForm', 'mantraForm');
  form?.reset?.();
  const submitBtn = firstEl('btnSaveMantra', 'btnAddMantraSubmit');
  if (submitBtn) submitBtn.textContent = safeT('mantras.add', 'Add Mantra');
}

function bindMantraForm() {
  const form = firstEl('customMantraForm', 'mantraForm');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const devInput = firstEl('mantraDevanagariInput', 'customMantraDevanagari', 'mantraDevanagari');
    const nameInput = firstEl('mantraNameInput', 'customMantraName', 'mantraName');
    const meaningInput = firstEl('mantraMeaningInput', 'customMantraMeaning', 'mantraMeaning');
    const beadsInput = firstEl('mantraBeadsInput', 'customMantraBeads', 'mantraBeads');

    const name = (nameInput?.value || '').trim();
    const devanagari = (devInput?.value || '').trim() || name;
    const meaning = (meaningInput?.value || '').trim();
    const beadsPerMala = Math.max(1, Math.min(1008, Number(beadsInput?.value) || 108));

    if (!name && !devanagari) {
      showToast(safeT('mantras.nameRequired', 'Please enter a mantra name'));
      return;
    }

    const payload = {
      name: name || devanagari,
      devanagari,
      meaning,
      beadsPerMala,
    };

    if (editingMantraId) {
      updateCustomMantra(state, editingMantraId, payload);
      showToast(safeT('toast.mantraUpdated', 'Mantra updated'));
    } else {
      const created = addCustomMantra(state, payload);
      if (created?.id) state.activeMantraId = created.id;
      showToast(safeT('toast.mantraAdded', 'Custom mantra added'));
    }

    saveState(state);
    resetMantraForm();
    renderMantrasSheet();
    updateHud();
  });

  firstEl('btnCancelMantraEdit')?.addEventListener('click', resetMantraForm);
}

/* -------------------------------------------------------------------------- */
/*  Sheet 2: Bead & Theme Studio (Live Preview Click + Canvas Redraw)         */
/* -------------------------------------------------------------------------- */

function getBeadMaterialsList() {
  if (Array.isArray(BEAD_MATERIALS)) return BEAD_MATERIALS;
  if (BEAD_MATERIALS && typeof BEAD_MATERIALS === 'object') {
    return Object.entries(BEAD_MATERIALS).map(([id, val]) => ({ id, ...val }));
  }
  return [];
}

function getThemesList() {
  if (Array.isArray(THEMES)) return THEMES;
  if (THEMES && typeof THEMES === 'object') {
    return Object.entries(THEMES).map(([id, val]) => ({ id, ...val }));
  }
  return [];
}

function renderStudioSheet() {
  const matGrid = firstEl('beadMaterialGrid', 'studioMaterials');
  const currentMat = getSetting('beadMaterial', 'rudraksha');

  if (matGrid) {
    matGrid.innerHTML = '';
    getBeadMaterialsList().forEach((mat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `studio-chip material-chip${mat.id === currentMat ? ' active selected' : ''}`;
      btn.dataset.materialId = mat.id;

      const swatch = document.createElement('span');
      swatch.className = 'material-swatch';
      swatch.style.background = mat.color || mat.baseColor || '#8B5A2B';

      const label = document.createElement('span');
      label.textContent = mat.name || mat.label || mat.id;

      btn.appendChild(swatch);
      btn.appendChild(label);

      btn.addEventListener('click', () => {
        updateSetting('beadMaterial', mat.id);
        canvas?.setMaterial?.(mat.id);
        audio?.resume?.();
        if (getSetting('soundEnabled', true)) {
          audio?.playBeadClick?.(mat.id);
        }
        if (getSetting('hapticsEnabled', true)) haptic('bead');
        renderStudioSheet();
      });

      matGrid.appendChild(btn);
    });
  }

  const themeGrid = firstEl('themeGrid', 'studioThemes');
  const currentTheme = getSetting('theme', 'saffron-sandalwood');

  if (themeGrid) {
    themeGrid.innerHTML = '';
    getThemesList().forEach((th) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `studio-chip theme-chip${th.id === currentTheme ? ' active selected' : ''}`;
      btn.dataset.themeId = th.id;

      const swatch = document.createElement('span');
      swatch.className = 'theme-swatch';
      swatch.style.background = th.accent || th.bg || '#D97706';

      const label = document.createElement('span');
      label.textContent = th.name || th.label || th.id;

      btn.appendChild(swatch);
      btn.appendChild(label);

      btn.addEventListener('click', () => {
        updateSetting('theme', th.id);
        applyTheme(th.id);
        if (getSetting('hapticsEnabled', true)) haptic('bead');
        renderStudioSheet();
      });

      themeGrid.appendChild(btn);
    });
  }

  const soundModeSelect = firstEl('soundModeSelect', 'settingSoundMode');
  if (soundModeSelect) soundModeSelect.value = getSetting('soundMode', 'bead');

  const quarterToggle = firstEl('quarterChimeToggle', 'settingQuarterChime');
  if (quarterToggle) quarterToggle.checked = Boolean(getSetting('quarterChimeEnabled', true));

  const bellToggle = firstEl('malaBellToggle', 'settingMalaBell');
  if (bellToggle) bellToggle.checked = Boolean(getSetting('malaBellEnabled', true));

  const dronePitchSelect = firstEl('dronePitchSelect', 'settingDronePitch');
  if (dronePitchSelect) dronePitchSelect.value = getSetting('dronePitch', 'C#');
}

function bindStudioControls() {
  firstEl('soundModeSelect', 'settingSoundMode')?.addEventListener('change', (e) => {
    const mode = e.target.value;
    updateSetting('soundMode', mode);
    updateSetting('soundEnabled', mode !== 'silent');
    audio?.resume?.();
    if (mode === 'om') {
      if (typeof audio?.playOmChant === 'function') audio.playOmChant();
      else audio?.playOm?.();
    } else if (mode === 'bead') {
      audio?.playBeadClick?.(getSetting('beadMaterial', 'rudraksha'));
    }
  });

  firstEl('quarterChimeToggle', 'settingQuarterChime')?.addEventListener('change', (e) => {
    updateSetting('quarterChimeEnabled', Boolean(e.target.checked));
    if (e.target.checked) {
      audio?.resume?.();
      audio?.playQuarterChime?.();
    }
  });

  firstEl('malaBellToggle', 'settingMalaBell')?.addEventListener('change', (e) => {
    updateSetting('malaBellEnabled', Boolean(e.target.checked));
  });

  firstEl('dronePitchSelect', 'settingDronePitch')?.addEventListener('change', (e) => {
    const pitch = e.target.value;
    updateSetting('dronePitch', pitch);
    if (getSetting('droneEnabled', false)) {
      audio?.resume?.();
      if (typeof audio?.startDrone === 'function') audio.startDrone(pitch);
      else audio?.setDrone?.(true, pitch);
    }
  });
}

/* -------------------------------------------------------------------------- */
/*  Sheet 3: Analytics, Sankalpa Stepper, Manual Log, Export / Import         */
/* -------------------------------------------------------------------------- */

function renderPurashcharana(containerEl, list, mantras) {
  if (!containerEl) return;
  containerEl.innerHTML = '';

  const mantraMap = new Map(mantras.map((m) => [m.id, m]));
  const items = Array.isArray(list) ? list.slice(0, 5) : [];

  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = safeT('analytics.noPurashcharana', 'Begin chanting to track your 1,00,000 Purashcharana journey.');
    empty.style.opacity = '0.7';
    empty.style.fontSize = '0.88rem';
    containerEl.appendChild(empty);
    return;
  }

  items.forEach((p) => {
    const meta = mantraMap.get(p.mantraId);
    const row = document.createElement('div');
    row.className = 'purashcharana-item';
    row.style.marginBottom = '10px';

    const top = document.createElement('div');
    top.style.display = 'flex';
    top.style.justifyContent = 'space-between';
    top.style.fontSize = '0.86rem';
    top.style.marginBottom = '4px';

    const name = document.createElement('strong');
    name.textContent = meta?.devanagari || meta?.name || p.mantraId;

    const stat = document.createElement('span');
    stat.style.fontVariantNumeric = 'tabular-nums';
    stat.textContent = `${safeFmt(p.completedJaps)} / ${safeFmt(p.targetJaps)} (${p.pct}%)`;

    top.appendChild(name);
    top.appendChild(stat);

    const track = document.createElement('div');
    track.style.height = '6px';
    track.style.borderRadius = '999px';
    track.style.background = 'rgba(180, 140, 90, 0.16)';
    track.style.overflow = 'hidden';

    const fill = document.createElement('div');
    fill.style.height = '100%';
    fill.style.width = `${Math.max(p.completedJaps > 0 ? 2 : 0, Math.min(100, p.pct))}%`;
    fill.style.background = 'linear-gradient(90deg, var(--accent, #D97706), #F59E0B)';
    track.appendChild(fill);

    const eta = document.createElement('div');
    eta.style.fontSize = '0.76rem';
    eta.style.opacity = '0.72';
    eta.style.marginTop = '3px';
    if (p.completed) {
      eta.textContent = safeT('analytics.purashcharanaDone', 'Purashcharana complete!');
    } else if (p.etaDateIso) {
      eta.textContent = `${safeT('analytics.eta', 'Est. completion')}: ${p.etaDateIso} (${safeFmt(p.dailyPace30d)}/day)`;
    } else {
      eta.textContent = safeT('analytics.etaPending', 'Chant regularly to calculate ETA');
    }

    row.appendChild(top);
    row.appendChild(track);
    row.appendChild(eta);
    containerEl.appendChild(row);
  });
}

function renderAnalyticsSheet() {
  const mantras = getAllMantrasList();
  const summary = computeSummary(state, analyticsPeriodDays, analyticsFilterMantraId, new Date());

  document.querySelectorAll('[data-period]').forEach((btn) => {
    const days = Number(btn.dataset.period);
    btn.classList.toggle('active', days === analyticsPeriodDays);
    btn.setAttribute('aria-pressed', String(days === analyticsPeriodDays));
  });

  const filterSelect = firstEl('analyticsMantraFilter', 'filterMantraSelect');
  if (filterSelect) {
    const prev = analyticsFilterMantraId;
    filterSelect.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = safeT('analytics.allMantras', 'All Mantras');
    filterSelect.appendChild(allOpt);
    mantras.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.devanagari || m.name || m.id;
      filterSelect.appendChild(opt);
    });
    filterSelect.value = prev;
  }

  const manualDate = byId('manualLogDate');
  if (manualDate && !manualDate.value) {
    manualDate.value = getTodayIso();
  }
  const manualMantra = firstEl('manualLogMantra', 'manualMantraSelect');
  if (manualMantra) {
    const selected = manualMantra.value || state.activeMantraId;
    manualMantra.innerHTML = '';
    mantras.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.devanagari || m.name || m.id;
      manualMantra.appendChild(opt);
    });
    if (selected) manualMantra.value = selected;
  }

  setText(['statTodayJaps', 'analyticsTodayJaps'], safeFmt(summary.todayJaps));
  setText(['statTodayMalas', 'analyticsTodayMalas'], safeFmt(summary.todayMalas));
  setText(['statCurrentStreak', 'analyticsCurrentStreak'], `${safeFmt(summary.currentStreak)}d`);
  setText(['statLongestStreak', 'analyticsLongestStreak'], `${safeFmt(summary.longestStreak)}d`);
  setText(['statLifetimeJaps', 'analyticsLifetimeJaps'], safeFmt(summary.lifetimeJaps));
  setText(['statLifetimeMalas', 'analyticsLifetimeMalas'], safeFmt(summary.lifetimeMalas));
  setText(['statDailyAvg', 'analyticsDailyAvg'], safeFmt(summary.dailyAvg));
  setText(
    ['statPeakDay', 'analyticsPeakDay'],
    summary.peakDay ? `${safeFmt(summary.peakDay.japs)} (${summary.peakDay.label})` : '—'
  );
  setText(['sankalpaTargetValue', 'sankalpaTargetDisplay'], safeFmt(summary.dailySankalpa));

  const themeMeta = getThemeMeta(getSetting('theme', 'saffron-sandalwood'));
  const accentColor = themeMeta?.accent || '#D97706';

  renderSankalpaRing(
    firstEl('sankalpaRingSvg', 'analyticsSankalpaRing'),
    summary.todayMalas,
    summary.dailySankalpa,
    accentColor
  );

  renderDailyBarChart(
    firstEl('dailyBarChart', 'analyticsBarChart'),
    summary.seriesDays,
    summary.targetJaps,
    { accent: accentColor }
  );

  renderHeatmap(
    firstEl('heatmapGrid', 'analyticsHeatmap'),
    summary.heatmapDays,
    (day) => {
      setText(
        ['heatmapSelectedInfo', 'heatmapTooltip'],
        `${day.label}: ${safeFmt(day.japs)} ${safeT('common.japs', 'japs')} (${safeFmt(day.malas)} ${safeT('common.malas', 'malas')})`
      );
    }
  );

  renderMantraBreakdown(
    firstEl('mantraBreakdownList', 'analyticsMantraBreakdown'),
    summary.mantraBreakdown,
    mantras
  );

  renderMuhurtaChart(
    firstEl('muhurtaChart', 'analyticsMuhurtaChart'),
    summary.muhurtaBreakdown
  );

  renderPurashcharana(
    firstEl('purashcharanaList', 'analyticsPurashcharana'),
    summary.purashcharana,
    mantras
  );
}

function handleImportedJson(jsonString) {
  if (!jsonString || typeof jsonString !== 'string') return;
  try {
    const imported = importStateJson(jsonString);
    state = imported || loadState();
    saveState(state);
    applyTheme(getSetting('theme', 'saffron-sandalwood'));
    applyLanguage(getSetting('language', 'en'));
    setVolumeCountMode(getSetting('volumeKeyMode', 'off'));
    canvas?.setMaterial?.(getSetting('beadMaterial', 'rudraksha'));
    updateHud();
    if (activeSheetId === 'sheetAnalytics') renderAnalyticsSheet();
    showToast(safeT('toast.importSuccess', 'Sadhana backup restored'));
  } catch {
    showToast(safeT('toast.importError', 'Invalid backup file'));
  }
}

function bindAnalyticsControls() {
  document.querySelectorAll('[data-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const days = Number(btn.dataset.period);
      if (Number.isFinite(days) && days > 0) {
        analyticsPeriodDays = days;
        renderAnalyticsSheet();
      }
    });
  });

  firstEl('analyticsMantraFilter', 'filterMantraSelect')?.addEventListener('change', (e) => {
    analyticsFilterMantraId = e.target.value || 'all';
    renderAnalyticsSheet();
  });

  const adjustSankalpa = (delta) => {
    const curr = Number(getSetting('dailySankalpa', 1)) || 1;
    const next = Math.max(1, Math.min(108, curr + delta));
    updateSetting('dailySankalpa', next);
    renderAnalyticsSheet();
    updateHud();
  };
  firstEl('btnSankalpaDec', 'sankalpaDec')?.addEventListener('click', () => adjustSankalpa(-1));
  firstEl('btnSankalpaInc', 'sankalpaInc')?.addEventListener('click', () => adjustSankalpa(1));

  const manualForm = firstEl('manualLogForm', 'formManualLog');
  if (manualForm) {
    const dateInput = byId('manualLogDate');
    if (dateInput && !dateInput.value) dateInput.value = getTodayIso();

    manualForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const dateIso = byId('manualLogDate')?.value || getTodayIso();
      const mantraId = firstEl('manualLogMantra', 'manualMantraSelect')?.value || state.activeMantraId;
      const malasVal = Number(firstEl('manualLogMalas', 'manualMalasInput')?.value || 0);
      const japsVal = Number(firstEl('manualLogJaps', 'manualJapsInput')?.value || 0);
      const muhurta = firstEl('manualLogMuhurta', 'manualMuhurtaSelect')?.value || getCurrentMuhurta();
      const beadsPerMala = getBeadsPerMala();

      const totalJaps = japsVal > 0 ? Math.round(japsVal) : Math.round(malasVal * beadsPerMala);
      if (totalJaps <= 0) {
        showToast(safeT('analytics.enterAmount', 'Enter at least 1 mala or jap'));
        return;
      }

      const res = logManualEntry(state, {
        dateIso,
        mantraId,
        japs: totalJaps,
        malas: malasVal > 0 ? Math.round(malasVal) : Math.floor(totalJaps / beadsPerMala),
        muhurta,
      });
      if (res && typeof res === 'object' && res.state) state = res.state;
      saveState(state);

      renderAnalyticsSheet();
      updateHud();
      showToast(safeT('toast.manualLogged', 'Physical mala logged'));
    });
  }

  firstEl('btnExportJson', 'exportJsonBtn')?.addEventListener('click', () => {
    const payload = exportStateJson(state);
    exportFile(`bhakti-mala-backup-${getTodayIso()}.json`, payload, 'application/json');
    showToast(safeT('toast.exportedJson', 'Backup exported'));
  });

  firstEl('btnExportCsv', 'exportCsvBtn')?.addEventListener('click', () => {
    const csv = generateCsvReport(state, getAllMantrasList());
    exportFile(`bhakti-mala-sadhana-${getTodayIso()}.csv`, csv, 'text/csv');
    showToast(safeT('toast.exportedCsv', 'CSV report exported'));
  });

  const fileInput = firstEl('importFileInput', 'jsonImportInput');
  firstEl('btnImportJson', 'importJsonBtn')?.addEventListener('click', () => {
    if (isNativeAndroid()) {
      requestImportJson();
    } else if (fileInput) {
      fileInput.value = '';
      fileInput.click();
    }
  });

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => handleImportedJson(String(reader.result || ''));
    reader.readAsText(file);
  });
}

/* -------------------------------------------------------------------------- */
/*  Sheet 4: Settings                                                         */
/* -------------------------------------------------------------------------- */

function renderSettingsSheet() {
  const langSelect = firstEl('languageSelect', 'settingLanguage');
  if (langSelect && langSelect.options.length === 0 && Array.isArray(SUPPORTED_LANGUAGES)) {
    SUPPORTED_LANGUAGES.forEach((lang) => {
      const opt = document.createElement('option');
      opt.value = typeof lang === 'string' ? lang : lang.code || lang.id;
      opt.textContent = typeof lang === 'string' ? lang : lang.nativeName || lang.name || lang.code;
      langSelect.appendChild(opt);
    });
  }
  if (langSelect) langSelect.value = getSetting('language', 'en');

  const volSelect = firstEl('volumeKeyModeSelect', 'settingVolumeKeyMode');
  if (volSelect) volSelect.value = getSetting('volumeKeyMode', 'off');

  const debounceInput = firstEl('debounceInput', 'settingDebounceMs');
  if (debounceInput) debounceInput.value = String(getSetting('minTapDebounceMs', 120));
  setText(['debounceValue', 'settingDebounceValue'], `${getSetting('minTapDebounceMs', 120)} ms`);

  const bpmInput = firstEl('autoChantBpmInput', 'settingAutoChantBpm');
  if (bpmInput) bpmInput.value = String(getSetting('autoChantBpm', 30));
  setText(['autoChantBpmValue', 'settingAutoChantBpmValue'], `${getSetting('autoChantBpm', 30)} BPM`);

  const hapticsToggle = firstEl('hapticsToggle', 'settingHaptics');
  if (hapticsToggle) hapticsToggle.checked = Boolean(getSetting('hapticsEnabled', true));

  const keepScreenToggle = firstEl('keepScreenToggle', 'settingKeepScreenOn');
  if (keepScreenToggle) keepScreenToggle.checked = Boolean(getSetting('keepScreenOn', true));

  const graceToggle = firstEl('graceDayToggle', 'settingGraceDay');
  if (graceToggle) graceToggle.checked = Boolean(getSetting('graceDayEnabled', true));
}

function bindSettingsControls() {
  firstEl('languageSelect', 'settingLanguage')?.addEventListener('change', (e) => {
    const lang = e.target.value;
    updateSetting('language', lang);
    applyLanguage(lang);
    updateHud();
    if (activeSheetId === 'sheetAnalytics') renderAnalyticsSheet();
  });

  firstEl('volumeKeyModeSelect', 'settingVolumeKeyMode')?.addEventListener('change', (e) => {
    const mode = e.target.value;
    updateSetting('volumeKeyMode', mode);
    setVolumeCountMode(mode);
  });

  firstEl('debounceInput', 'settingDebounceMs')?.addEventListener('input', (e) => {
    const ms = Math.max(0, Math.min(800, Number(e.target.value) || 0));
    updateSetting('minTapDebounceMs', ms);
    setText(['debounceValue', 'settingDebounceValue'], `${ms} ms`);
  });

  firstEl('autoChantBpmInput', 'settingAutoChantBpm')?.addEventListener('input', (e) => {
    const bpm = Math.max(6, Math.min(120, Number(e.target.value) || 30));
    updateSetting('autoChantBpm', bpm);
    setText(['autoChantBpmValue', 'settingAutoChantBpmValue'], `${bpm} BPM`);
  });

  firstEl('hapticsToggle', 'settingHaptics')?.addEventListener('change', (e) => {
    updateSetting('hapticsEnabled', Boolean(e.target.checked));
    if (e.target.checked) haptic('bead');
  });

  firstEl('keepScreenToggle', 'settingKeepScreenOn')?.addEventListener('change', (e) => {
    const enabled = Boolean(e.target.checked);
    updateSetting('keepScreenOn', enabled);
    if (!enabled) releaseKeepScreenOn();
    else touchActivity();
  });

  firstEl('graceDayToggle', 'settingGraceDay')?.addEventListener('change', (e) => {
    updateSetting('graceDayEnabled', Boolean(e.target.checked));
    if (activeSheetId === 'sheetAnalytics') renderAnalyticsSheet();
  });

  firstEl('btnResetAllData', 'resetAllDataBtn')?.addEventListener('click', () => {
    openConfirmModal(
      safeT('settings.resetAllTitle', 'Reset all sadhana data?'),
      safeT('settings.resetAllConfirm', 'This permanently clears your history, streaks, and custom mantras.'),
      () => {
        stopAutoChant(true);
        const fresh = resetAllData();
        state = fresh || loadState();
        applyTheme(getSetting('theme', 'saffron-sandalwood'));
        applyLanguage(getSetting('language', 'en'));
        setVolumeCountMode(getSetting('volumeKeyMode', 'off'));
        canvas?.setMaterial?.(getSetting('beadMaterial', 'rudraksha'));
        updateHud();
        closeAllSheets();
        showToast(safeT('toast.dataReset', 'All data reset'));
      }
    );
  });
}

/* -------------------------------------------------------------------------- */
/*  Quick Controls, Confirm Modal, Keyboard & Hardware Volume Keys            */
/* -------------------------------------------------------------------------- */

function bindQuickControls() {
  byId('btnUndo')?.addEventListener('click', handleUndo);
  byId('btnInstantMala')?.addEventListener('click', handleInstantMala);
  byId('btnAutoChant')?.addEventListener('click', toggleAutoChant);
  byId('btnDroneToggle')?.addEventListener('click', toggleDrone);

  byId('btnResetBead')?.addEventListener('click', () => {
    openConfirmModal(
      safeT('controls.resetBeadTitle', 'Reset current mala?'),
      safeT('controls.resetBeadConfirm', 'Reset bead count back to 0 without erasing completed malas?'),
      () => {
        const res = resetCurrentMala(state);
        if (res && typeof res === 'object' && res.state) state = res.state;
        saveState(state);
        canvas?.setBead?.(0);
        updateHud();
        showToast(safeT('toast.beadReset', 'Current mala reset to 0'));
      }
    );
  });

  firstEl('btnConfirmOk', 'confirmOkBtn')?.addEventListener('click', () => {
    const cb = confirmCallback;
    closeConfirmModal();
    if (typeof cb === 'function') cb();
  });
  firstEl('btnConfirmCancel', 'confirmCancelBtn')?.addEventListener('click', closeConfirmModal);
}

function handleVolumeKey(dir) {
  const mode = getSetting('volumeKeyMode', 'off');
  if (mode === 'both_plus') {
    if (dir === 'up' || dir === 'down') handleChant();
  } else if (mode === 'up_plus_down_undo') {
    if (dir === 'up') handleChant();
    else if (dir === 'down') handleUndo();
  }
}

function handleBackPressed() {
  if (isConfirmModalOpen()) {
    closeConfirmModal();
    return true;
  }
  if (dhyanaActive) {
    exitDhyanaVeil();
    return true;
  }
  if (activeSheetId) {
    closeAllSheets();
    return true;
  }
  return false;
}

function bindKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (handleBackPressed()) e.preventDefault();
      return;
    }

    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
      return;
    }

    if (activeSheetId || isConfirmModalOpen()) return;

    if (e.code === 'Space' || e.key === ' ' || e.key === 'ArrowUp') {
      e.preventDefault();
      handleChant();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      handleUndo();
    }
  });
}

/* -------------------------------------------------------------------------- */
/*  Lifecycle Hygiene (Visibility, Pagehide & Android Host Lifecycle)         */
/* -------------------------------------------------------------------------- */

function handlePause() {
  stopAutoChant(true);
  audio?.suspend?.();
  canvas?.pause?.();
  releaseKeepScreenOn();
  setScreenDimmed(false);
  if (state) saveState(state);
}

function handleResume() {
  canvas?.resume?.();
  if (dhyanaActive) {
    setScreenDimmed(true);
  }
  if (getSetting('droneEnabled', false)) {
    audio?.resume?.();
  }
  updateHud();
}

function bindLifecycleHygiene() {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) handlePause();
    else handleResume();
  });

  window.addEventListener('pagehide', handlePause);
  window.addEventListener('beforeunload', () => {
    if (state) saveState(state);
  });
}

/* -------------------------------------------------------------------------- */
/*  PWA Service Worker Registration (Web Only — Never Inside Android WebView) */
/* -------------------------------------------------------------------------- */

function registerPwaServiceWorker() {
  if (
    !isNativeAndroid() &&
    window.location.hostname !== 'appassets.androidplatform.net' &&
    'serviceWorker' in navigator
  ) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Non-fatal in local file:// or restricted contexts
      });
    });
  }
}

/* -------------------------------------------------------------------------- */
/*  Bootstrap                                                                 */
/* -------------------------------------------------------------------------- */

function initApp() {
  state = loadState();
  audio = new SacredAudioEngine();

  const canvasEl = firstEl('malaCanvas', 'beadCanvas') || document.querySelector('canvas');
  if (canvasEl) {
    canvas = new MalaCanvasEngine(canvasEl, {
      material: getSetting('beadMaterial', 'rudraksha'),
      theme: getSetting('theme', 'saffron-sandalwood'),
      beadsPerMala: getBeadsPerMala(),
      currentBead: Number(state?.currentBead) || 0,
      onChant: (x, y) => handleChant(x, y),
    });

    const tapTarget = firstEl('malaStage', 'canvasStage') || canvasEl;
    tapTarget.addEventListener('pointerdown', (e) => {
      if (activeSheetId || dhyanaActive || isConfirmModalOpen()) return;
      if (e.target?.closest?.('button, a, input, select')) return;
      handleChant(e.clientX, e.clientY);
    });
  }

  registerHostHandlers({
    onVolumeKey: handleVolumeKey,
    onBackPressed: handleBackPressed,
    onLifecycle: (eventName) => {
      if (eventName === 'pause' || eventName === 'stop') handlePause();
      else if (eventName === 'resume' || eventName === 'start') handleResume();
    },
    onImportJson: handleImportedJson,
  });

  applyTheme(getSetting('theme', 'saffron-sandalwood'));
  applyLanguage(getSetting('language', 'en'));
  setVolumeCountMode(getSetting('volumeKeyMode', 'off'));

  bindQuickControls();
  bindDhyanaVeil();
  bindSheetNavigation();
  bindMantraForm();
  bindStudioControls();
  bindAnalyticsControls();
  bindSettingsControls();
  bindKeyboardShortcuts();
  bindLifecycleHygiene();

  updateHud();
  registerPwaServiceWorker();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
  initApp();
}
