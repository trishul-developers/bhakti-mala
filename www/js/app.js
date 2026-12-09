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
  scheduleSaveState,
  flushSaveState,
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
const KEEP_SCREEN_IDLE_MS = 10 * 60 * 1000;
const PACE_WINDOW_MS = 60 * 1000;
const SHEET_IDS = ['sheetMantras', 'sheetStudio', 'sheetAnalytics', 'sheetSettings'];

const SHEET_DOCK_BTN = {
  sheetMantras: 'btnOpenMantras',
  sheetStudio: 'btnOpenStudio',
  sheetAnalytics: 'btnOpenAnalytics',
  sheetSettings: 'btnOpenSettings',
};

let state = null;
let canvas = null;
let audio = null;

let activeSheetId = null;
let dhyanaActive = false;
let confirmCallback = null;
let editingMantraId = null;

let mantraSearchQuery = '';
let selectedDeityFilter = 'all';
let analyticsPeriodDays = 7;
let lastAutoManualDate = null;

let lastTapTs = 0;
let detentUntilTs = 0;
let autoChantActive = false;
let autoChantTimerId = null;
let keepScreenTimerId = null;
let keepScreenEngaged = false;
let toastTimerId = null;
let dhyanaHoldRafId = null;
let dhyanaHoldStartTs = 0;

const recentTapTimestamps = [];

/* -------------------------------------------------------------------------- */
/*  DOM, Localization & State Helpers                                         */
/* -------------------------------------------------------------------------- */

function byId(id) {
  return document.getElementById(id);
}

function getLang() {
  return getSetting('language', 'en') || 'en';
}

function safeT(key, fallback, vars = null) {
  try {
    const val = t(key, getLang(), vars);
    return val && val !== key ? val : fallback;
  } catch {
    return fallback;
  }
}

function safeFmt(n) {
  const num = Number.isFinite(Number(n)) ? Number(n) : 0;
  try {
    return formatNumber(num, getLang());
  } catch {
    return String(num);
  }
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

function getAllMantrasList() {
  return getAllMantras(state?.customMantras || []);
}

function getActiveMantra() {
  return getMantraById(state?.activeMantraId || 'ram', state?.customMantras || []);
}

function getMantraPrimaryText(m) {
  if (!m) return '';
  const script = getSetting('script', 'devanagari');
  return m.scripts?.[script] || m.scripts?.devanagari || m.scripts?.iast || m.id;
}

function getMantraSubText(m) {
  if (!m) return '';
  const script = getSetting('script', 'devanagari');
  if (script === 'iast') {
    return m.scripts?.devanagari || m.deity || '';
  }
  return m.scripts?.iast || m.deity || '';
}

function getMantraMeaningText(m) {
  if (!m?.meaning) return '';
  if (typeof m.meaning === 'string') return m.meaning;
  const lang = getLang();
  return m.meaning[lang] || m.meaning.en || m.meaning.hi || '';
}

function getBeadsPerMala() {
  const n = Number(state?.settings?.malaLength || 108);
  return [27, 54, 108].includes(n) ? n : 108;
}

function getTodayRecord() {
  const iso = getTodayIso();
  return state?.daily?.[iso] || { japs: 0, malas: 0 };
}

function syncAudioConfig() {
  if (!audio) return;
  const soundMode = getSetting('soundMode', 'bead');
  const engineMode = soundMode === 'mute' ? 'silent' : soundMode === 'bell' ? 'chime' : soundMode;
  audio.setConfig({
    soundMode: engineMode,
    volume: Number(getSetting('volume', 0.75)),
    bgVolume: Number(getSetting('bgVolume', 0.65)),
    beadMaterial: getSetting('beadMaterial', 'rudraksha'),
    droneEnabled: Boolean(getSetting('droneEnabled', false)),
    droneShruti: getSetting('shruti', 'bell_bg'),
  });
}

/* -------------------------------------------------------------------------- */
/*  Toast & Confirmation Modal                                                */
/* -------------------------------------------------------------------------- */

function showToast(message, durationMs = 2400) {
  const toastEl = byId('toast');
  if (!toastEl || !message) return;
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimerId);
  toastTimerId = setTimeout(() => {
    toastEl.hidden = true;
  }, durationMs);
}

function openConfirmModal(title, message, onConfirm) {
  const modal = byId('confirmModal');
  if (!modal) {
    if (typeof window.confirm === 'function' && window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }

  confirmCallback = onConfirm;
  const titleEl = byId('confirmTitle');
  const msgEl = byId('confirmMessage');
  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  modal.hidden = false;
  syncBackIntercept();
}

function closeConfirmModal() {
  const modal = byId('confirmModal');
  confirmCallback = null;
  if (modal) modal.hidden = true;
  syncBackIntercept();
}

function isConfirmModalOpen() {
  const modal = byId('confirmModal');
  return Boolean(modal && !modal.hidden);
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

function syncBackIntercept() {
  const modalOrSheet = Boolean(activeSheetId || isConfirmModalOpen());
  const anyOverlayOpen = Boolean(modalOrSheet || dhyanaActive);
  setBackInterceptEnabled(anyOverlayOpen);
  if (modalOrSheet) {
    setVolumeCountMode('off');
  } else {
    setVolumeCountMode(getSetting('volumeKeyMode', 'both_plus'));
  }
}

/* -------------------------------------------------------------------------- */
/*  Theme & Language Sync                                                     */
/* -------------------------------------------------------------------------- */

function getThemeMeta(themeId) {
  return THEMES[themeId] || THEMES.dhyana;
}

function applyTheme(themeId) {
  const meta = getThemeMeta(themeId);
  const resolvedId = meta.id;
  document.documentElement.dataset.theme = resolvedId;

  const isDark = Boolean(meta.isDark);
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  const bgHex = meta.bg || '#000000';
  setSystemBarTheme(isDark, bgHex);
  canvas?.setTheme(resolvedId);
}

function applyLanguage(langCode) {
  const lang = langCode || getSetting('language', 'en');
  document.documentElement.lang = lang;
  try {
    applyTranslations(lang, document);
  } catch {
    // Non-fatal in partial DOM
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
  const dailySankalpa = Math.max(1, Number(getSetting('dailySankalpaMalas', 1)) || 1);
  const paceJpm = computeCurrentPaceJpm();

  const activeTextEl = byId('activeMantraText');
  if (activeTextEl) activeTextEl.textContent = getMantraPrimaryText(mantra);

  const activeSubEl = byId('activeMantraSub');
  if (activeSubEl) activeSubEl.textContent = getMantraSubText(mantra);

  const malaLbl = safeT('mala_label', 'Mala');
  const badgeEl = byId('sessionMalaBadge');
  if (badgeEl) {
    badgeEl.textContent = `${malaLbl} ${safeFmt(today.malas || 0)} · ${safeFmt(currentBead)}/${safeFmt(beadsPerMala)}`;
  }

  const barEl = byId('topSankalpaBar');
  if (barEl) {
    const pct = Math.min(100, Math.round(((today.malas || 0) / dailySankalpa) * 100));
    barEl.style.width = `${pct}%`;
  }

  const beadEl = byId('beadCountDisplay');
  if (beadEl) beadEl.textContent = safeFmt(currentBead);

  const targetEl = byId('beadTargetDisplay');
  if (targetEl) targetEl.textContent = safeFmt(beadsPerMala);

  const paceEl = byId('sessionPaceDisplay');
  if (paceEl) {
    paceEl.textContent = paceJpm > 0
      ? safeT('pace_label', `${safeFmt(paceJpm)} / min`, { pace: safeFmt(paceJpm) })
      : safeT('tap_to_chant', 'Tap or glide bead');
  }

  const dhyanaCountEl = byId('dhyanaCount');
  if (dhyanaCountEl) dhyanaCountEl.textContent = `${safeFmt(currentBead)} / ${safeFmt(beadsPerMala)}`;

  const dhyanaMalaEl = byId('dhyanaMalaCount');
  if (dhyanaMalaEl) {
    dhyanaMalaEl.textContent = safeT('dhyana_malas_completed', `Malas today: ${safeFmt(today.malas || 0)}`, {
      count: safeFmt(today.malas || 0),
    });
  }

  const btnAuto = byId('btnAutoChant');
  if (btnAuto) {
    btnAuto.classList.toggle('is-active', autoChantActive);
    btnAuto.setAttribute('aria-pressed', String(autoChantActive));
  }

  const btnDrone = byId('btnDroneToggle');
  const droneOn = Boolean(getSetting('droneEnabled', false));
  if (btnDrone) {
    btnDrone.classList.toggle('is-active', droneOn);
    btnDrone.setAttribute('aria-pressed', String(droneOn));
  }
}

/* -------------------------------------------------------------------------- */
/*  Core Bead Advancement Flow (Debounce + 450ms Reverent Detent)             */
/* -------------------------------------------------------------------------- */

function spawnDhyanaRipple(x, y) {
  const container = byId('dhyanaRippleContainer');
  if (!container || typeof x !== 'number' || typeof y !== 'number') return;
  const ripple = document.createElement('span');
  ripple.className = 'dhyana-ripple';
  ripple.style.left = `${x}px`;
  ripple.style.top = `${y}px`;
  container.appendChild(ripple);
  setTimeout(() => ripple.remove(), 780);
}

function handleChant(tapX = null, tapY = null) {
  const now = Date.now();
  const minDebounce = Math.max(0, Number(getSetting('minTapDebounceMs', 120)) || 0);

  if (now < detentUntilTs) return false;
  if (now - lastTapTs < minDebounce) return false;

  lastTapTs = now;
  touchActivity();
  recordPaceSample(now);

  const beadsPerMala = getBeadsPerMala();
  const result = recordChant(state, 1);
  if (result?.state) state = result.state;

  const newBead = Number(state.currentBead) || 0;
  const isMalaComplete = Boolean(result?.completedMalas > 0);
  const q1 = Math.round(beadsPerMala * 0.25);
  const q2 = Math.round(beadsPerMala * 0.5);
  const q3 = Math.round(beadsPerMala * 0.75);
  const isQuarter = !isMalaComplete && newBead > 0 && (newBead === q1 || newBead === q2 || newBead === q3);

  const mantra = getActiveMantra();
  if (!dhyanaActive) {
    canvas?.advanceBead(1, {
      isQuarter,
      isMalaComplete,
      mantraText: getMantraPrimaryText(mantra),
      tapX,
      tapY,
    });
  } else if (tapX !== null && tapY !== null) {
    spawnDhyanaRipple(tapX, tapY);
  }

  const soundMode = getSetting('soundMode', 'bead');
  const droneEnabled = Boolean(getSetting('droneEnabled', false));
  const hapticsEnabled = Boolean(getSetting('hapticsEnabled', true));
  const beadMaterial = getSetting('beadMaterial', 'rudraksha');

  if (soundMode !== 'mute' || droneEnabled) {
    audio?.unlock();
    audio?.preloadDefaults();
  }
  syncAudioConfig();

  if (isMalaComplete) {
    detentUntilTs = now + MALA_COMPLETION_DETENT_MS;
    if (soundMode !== 'mute') audio?.playMalaComplete();
    if (hapticsEnabled) haptic('mala_complete');
    const today = getTodayRecord();
    showToast(`${safeT('toast_mala_complete', 'Mala Complete!')} (${safeFmt(today.malas)})`);
  } else if (isQuarter) {
    if (soundMode !== 'mute') audio?.playQuarterChime();
    if (hapticsEnabled) haptic('quarter');
  } else {
    if (soundMode === 'om') {
      audio?.playOmChant();
    } else if (soundMode === 'bell') {
      audio?.playBellTap();
    } else if (soundMode === 'bowl') {
      audio?.playBowlTap();
    } else if (soundMode === 'bead') {
      audio?.playBead(beadMaterial);
    }
    if (hapticsEnabled) haptic('bead');
  }

  updateHud();
  return true;
}

function handleUndo() {
  touchActivity();
  const result = undoChant(state);
  if (!result?.undone) return;
  state = result.state;

  canvas?.advanceBead(-1);
  canvas?.setProgress(state.currentBead, getBeadsPerMala());

  if (getSetting('hapticsEnabled', true)) {
    haptic('undo');
  }
  updateHud();
}

function handleInstantMala() {
  touchActivity();
  detentUntilTs = Date.now() + MALA_COMPLETION_DETENT_MS;

  const result = completeMalaInstant(state);
  if (result?.state) state = result.state;

  canvas?.triggerPushpanjali();
  canvas?.setProgress(state.currentBead, getBeadsPerMala());

  audio?.unlock();
  syncAudioConfig();
  if (getSetting('soundMode', 'bead') !== 'mute') {
    audio?.playMalaComplete();
  }
  if (getSetting('hapticsEnabled', true)) {
    haptic('mala_complete');
  }

  const today = getTodayRecord();
  const added = result?.addedBeads ?? getBeadsPerMala();
  showToast(`+${safeFmt(added)} · ${safeT('mala_label', 'Mala')} ${safeFmt(today.malas)}`);
  updateHud();
}

/* -------------------------------------------------------------------------- */
/*  Auto-Chant Pacer & Sacred Tanpura Drone                                   */
/* -------------------------------------------------------------------------- */

function scheduleNextAutoChant() {
  if (!autoChantActive) return;
  const bpm = Math.max(15, Math.min(120, Number(getSetting('autoChantBpm', 40)) || 40));
  const baseIntervalMs = Math.round(60000 / bpm);
  const waitMs = Math.max(baseIntervalMs, detentUntilTs - Date.now() + 40);

  clearTimeout(autoChantTimerId);
  autoChantTimerId = setTimeout(() => {
    if (!autoChantActive) return;
    handleChant();
    scheduleNextAutoChant();
  }, waitMs);
}

function syncAutoChantUi() {
  const btn = byId('btnAutoChant');
  const pill = byId('autoChantPill');
  const live = byId('autoBpmLive');
  const bpm = Number(getSetting('autoChantBpm', 40)) || 40;
  if (live) live.textContent = `${bpm} BPM`;
  if (pill) pill.hidden = !autoChantActive;
  if (btn) {
    const svg = btn.querySelector('svg');
    if (svg) {
      svg.innerHTML = autoChantActive
        ? '<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/>'
        : '<polygon points="8,5 19,12 8,19" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>';
    }
  }
}

function startAutoChant() {
  if (autoChantActive) return;
  autoChantActive = true;
  touchActivity();
  audio?.unlock();
  updateHud();
  syncAutoChantUi();
  scheduleNextAutoChant();
  showToast(`Auto-chant (${getSetting('autoChantBpm', 40)} BPM)`);
}

function stopAutoChant(silent = false) {
  const wasActive = autoChantActive;
  autoChantActive = false;
  clearTimeout(autoChantTimerId);
  autoChantTimerId = null;
  updateHud();
  syncAutoChantUi();
  if (wasActive && !silent) {
    showToast('Auto-chant paused');
  }
}

function toggleAutoChant() {
  if (autoChantActive) stopAutoChant();
  else startAutoChant();
}

function setDroneState(enabled, showFeedback = true) {
  const next = Boolean(enabled);
  updateSetting('droneEnabled', next);
  audio?.unlock();
  syncAudioConfig();

  const shruti = getSetting('shruti', 'bell_bg');
  audio?.setDrone(next, shruti);

  const studioToggle = byId('studioDroneToggle');
  if (studioToggle) studioToggle.checked = next;

  if (showFeedback) {
    const BG_LABELS = {
      bell_bg: 'Temple Bell',
      om_bg: 'Sustained Om',
      bg_shiva_vocal: 'Om Namah Shivaya (Female)',
      bg_gayatri: 'Gayatri Mantra',
      bg_mahamrityunjaya: 'Mahamrityunjaya Mantra',
      bg_guru_stotram: 'Guru Stotram',
      bg_singing_bowl: 'Tibetan Singing Bowl',
      bg_samaveda: 'Samaveda Vedic Chant',
    };
    const bgLabel = BG_LABELS[shruti] || `Tanpura (${shruti})`;
    showToast(next ? `${bgLabel} on` : `${bgLabel} off`);
  }
  updateHud();
}

function toggleDrone() {
  setDroneState(!Boolean(getSetting('droneEnabled', false)), true);
}

/* -------------------------------------------------------------------------- */
/*  Dhyana True-AMOLED Veil (Tap to Chant + 1.2s Hold-to-Exit Radial Ring)    */
/* -------------------------------------------------------------------------- */

function enterDhyanaVeil() {
  const veil = byId('dhyanaVeil');
  if (!veil) return;

  closeAllSheets();
  dhyanaActive = true;
  veil.hidden = false;

  setScreenDimmed(true);
  canvas?.pause();
  touchActivity();
  syncBackIntercept();
  updateHud();
}

function exitDhyanaVeil() {
  cancelDhyanaExitHold();
  const veil = byId('dhyanaVeil');
  dhyanaActive = false;
  if (veil) veil.hidden = true;

  setScreenDimmed(false);
  canvas?.setProgress(state.currentBead, getBeadsPerMala());
  canvas?.resume();
  syncBackIntercept();
}

function updateDhyanaExitRing(progress) {
  const clamped = Math.max(0, Math.min(1, progress));
  const ringCircle = byId('dhyanaExitRing');
  if (ringCircle) {
    const r = Number(ringCircle.getAttribute('r')) || 28;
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
    const progress = (now - dhyanaHoldStartTs) / DHYANA_EXIT_HOLD_MS;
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
  const openBtn = byId('btnEnterDhyana');

  openBtn?.addEventListener('click', enterDhyanaVeil);

  if (veil) {
    veil.addEventListener('pointerdown', (e) => {
      if (exitBtn && (e.target === exitBtn || exitBtn.contains(e.target))) return;
      const w = window.innerWidth || 0;
      if (w > 120 && (e.clientX < 18 || e.clientX > w - 18)) return;
      handleChant(e.clientX, e.clientY);
    });
  }

  if (exitBtn) {
    exitBtn.addEventListener('pointerdown', (e) => {
      try { if (e.pointerId !== undefined) exitBtn.setPointerCapture(e.pointerId); } catch {}
      startDhyanaExitHold(e);
    });
    exitBtn.addEventListener('pointerup', cancelDhyanaExitHold);
    exitBtn.addEventListener('pointercancel', cancelDhyanaExitHold);
    exitBtn.addEventListener('click', (e) => e.stopPropagation());
    exitBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        if (getSetting('hapticsEnabled', true)) haptic('quarter');
        exitDhyanaVeil();
      }
    });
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
      prev.classList.remove('is-open');
      prev.hidden = true;
    }
  }

  activeSheetId = sheetId;
  target.hidden = false;
  requestAnimationFrame(() => target.classList.add('is-open'));

  const backdrop = byId('sheetBackdrop');
  if (backdrop) {
    backdrop.hidden = false;
    requestAnimationFrame(() => backdrop.classList.add('is-open'));
  }

  Object.entries(SHEET_DOCK_BTN).forEach(([id, btnId]) => {
    const btn = byId(btnId);
    if (btn) btn.classList.toggle('is-active', id === sheetId);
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
      el.classList.remove('is-open');
      el.hidden = true;
    }
  });
  activeSheetId = null;

  const backdrop = byId('sheetBackdrop');
  if (backdrop) {
    backdrop.classList.remove('is-open');
    backdrop.hidden = true;
  }

  Object.values(SHEET_DOCK_BTN).forEach((btnId) => {
    byId(btnId)?.classList.remove('is-active');
  });

  syncBackIntercept();
}

function bindSheetNavigation() {
  Object.entries(SHEET_DOCK_BTN).forEach(([sheetId, btnId]) => {
    byId(btnId)?.addEventListener('click', () => {
      if (activeSheetId === sheetId) closeAllSheets();
      else openSheet(sheetId);
    });
  });

  byId('sheetBackdrop')?.addEventListener('click', closeAllSheets);
  document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
    btn.addEventListener('click', closeAllSheets);
  });
}

/* -------------------------------------------------------------------------- */
/*  Sheet 1: Sacred Mantras (Search, Deity Filter & Custom Mantra CRUD)       */
/* -------------------------------------------------------------------------- */

function renderDeityChips(mantras) {
  const chipsEl = byId('deityChips');
  if (!chipsEl) return;

  const deities = ['all', ...new Set(mantras.map((m) => m.deity || 'Custom'))];
  chipsEl.innerHTML = '';

  deities.forEach((deity) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isSelected = selectedDeityFilter === deity;
    btn.className = `chip${isSelected ? ' is-active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(isSelected));
    btn.textContent = deity === 'all' ? safeT('deity_all', 'All') : deity;
    btn.addEventListener('click', () => {
      selectedDeityFilter = deity;
      renderMantrasSheet();
    });
    chipsEl.appendChild(btn);
  });
}

function renderMantrasSheet() {
  const listEl = byId('mantraList');
  if (!listEl) return;

  const allMantras = getAllMantrasList();
  renderDeityChips(allMantras);

  const q = mantraSearchQuery.trim().toLowerCase();
  const filtered = allMantras.filter((m) => {
    if (selectedDeityFilter !== 'all' && (m.deity || 'Custom') !== selectedDeityFilter) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      m.deity,
      m.scripts?.devanagari,
      m.scripts?.iast,
      m.scripts?.kannada,
      m.scripts?.tamil,
      m.scripts?.telugu,
      getMantraMeaningText(m),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  const activeId = state?.activeMantraId;
  const builtInIds = new Set(BUILT_IN_MANTRAS.map((m) => m.id));
  listEl.innerHTML = '';

  filtered.forEach((m) => {
    const isActive = m.id === activeId;
    const isCustom = Boolean(m.isCustom || !builtInIds.has(m.id));

    const card = document.createElement('div');
    card.className = `mantra-card${isActive ? ' is-active' : ''}`;
    card.dataset.mantraId = m.id;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-pressed', String(isActive));

    const top = document.createElement('div');
    top.className = 'mantra-card-top';

    const title = document.createElement('div');
    title.className = 'mantra-card-title';
    title.textContent = getMantraPrimaryText(m);
    top.appendChild(title);

    if (m.deity) {
      const badge = document.createElement('span');
      badge.className = 'badge-deity';
      badge.textContent = m.deity;
      top.appendChild(badge);
    }

    card.appendChild(top);

    const subText = getMantraSubText(m);
    if (subText) {
      const sub = document.createElement('div');
      sub.className = 'mantra-card-sub';
      sub.textContent = subText;
      card.appendChild(sub);
    }

    const meaningText = getMantraMeaningText(m);
    if (meaningText) {
      const meaning = document.createElement('div');
      meaning.className = 'mantra-card-meaning';
      meaning.textContent = meaningText;
      card.appendChild(meaning);
    }

    const selectMantra = () => {
      state.activeMantraId = m.id;
      saveState(state);
      updateHud();
      closeAllSheets();
      showToast(getMantraPrimaryText(m));
    };
    card.addEventListener('click', selectMantra);
    card.addEventListener('keydown', (e) => {
      if (e.target !== card) return;
      if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        selectMantra();
      }
    });

    if (isCustom) {
      const actions = document.createElement('div');
      actions.className = 'mantra-card-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary';
      editBtn.textContent = safeT('btn_edit', 'Edit');
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        populateMantraForm(m);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger';
      delBtn.textContent = safeT('btn_delete', 'Delete');
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openConfirmModal(
          safeT('confirm_delete_mantra_title', 'Delete Custom Mantra?'),
          `Remove "${getMantraPrimaryText(m)}" from your library?`,
          () => {
            deleteCustomMantra(state, m.id);
            if (editingMantraId === m.id) resetMantraForm();
            renderMantrasSheet();
            updateHud();
            showToast('Custom mantra removed');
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
  const accordion = document.querySelector('.custom-mantra-accordion');
  if (accordion) accordion.open = true;

  const idInput = byId('customMantraId');
  const devInput = byId('customMantraDevanagari');
  const iastInput = byId('customMantraIast');
  const deityInput = byId('customMantraDeity');
  const beadSelect = byId('customMantraBead');
  const meaningInput = byId('customMantraMeaning');

  if (idInput) idInput.value = mantra.id;
  if (devInput) devInput.value = mantra.scripts?.devanagari || '';
  if (iastInput) iastInput.value = mantra.scripts?.iast || '';
  if (deityInput) deityInput.value = mantra.deity || '';
  if (beadSelect) beadSelect.value = mantra.recommendedBead || 'rudraksha';
  if (meaningInput) meaningInput.value = getMantraMeaningText(mantra);

  devInput?.focus();
}

function resetMantraForm() {
  editingMantraId = null;
  const idInput = byId('customMantraId');
  if (idInput) idInput.value = '';
  byId('customMantraForm')?.reset();
}

function bindMantraForm() {
  byId('mantraSearch')?.addEventListener('input', (e) => {
    mantraSearchQuery = e.target.value || '';
    renderMantrasSheet();
  });

  const form = byId('customMantraForm');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const devanagari = (byId('customMantraDevanagari')?.value || '').trim();
    const iast = (byId('customMantraIast')?.value || '').trim();
    const deity = (byId('customMantraDeity')?.value || '').trim() || 'Custom';
    const recommendedBead = byId('customMantraBead')?.value || 'rudraksha';
    const meaning = (byId('customMantraMeaning')?.value || '').trim();

    if (!devanagari && !iast) {
      showToast('Please enter mantra text');
      return;
    }

    const payload = { devanagari: devanagari || iast, iast: iast || devanagari, deity, recommendedBead, meaning };

    if (editingMantraId) {
      updateCustomMantra(state, editingMantraId, payload);
      showToast('Custom mantra updated');
    } else {
      const res = addCustomMantra(state, payload);
      if (res?.mantra?.id) {
        state.activeMantraId = res.mantra.id;
        saveState(state);
      }
      showToast('Custom mantra added');
    }

    resetMantraForm();
    renderMantrasSheet();
    updateHud();
  });

  byId('btnCancelCustomMantra')?.addEventListener('click', resetMantraForm);
}

/* -------------------------------------------------------------------------- */
/*  Sheet 2: Bead & Theme Studio                                              */
/* -------------------------------------------------------------------------- */

function renderStudioSheet() {
  const matGrid = byId('beadMaterialGrid');
  const currentMat = getSetting('beadMaterial', 'rudraksha');

  if (matGrid) {
    matGrid.innerHTML = '';
    Object.values(BEAD_MATERIALS).forEach((mat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `studio-card${mat.id === currentMat ? ' is-active' : ''}`;
      btn.dataset.materialId = mat.id;

      const swatch = document.createElement('span');
      swatch.className = 'bead-swatch';
      swatch.style.background = `radial-gradient(circle at 35% 30%, ${mat.highlightColor}, ${mat.baseColor} 60%, ${mat.shadowColor})`;

      const name = document.createElement('span');
      name.className = 'studio-card-name';
      name.textContent = mat.name;

      const sub = document.createElement('span');
      sub.className = 'studio-card-sub';
      sub.textContent = mat.sanskrit || '';

      btn.appendChild(swatch);
      btn.appendChild(name);
      btn.appendChild(sub);

      btn.addEventListener('click', () => {
        updateSetting('beadMaterial', mat.id);
        canvas?.setMaterial(mat.id);
        audio?.unlock();
        syncAudioConfig();
        if (getSetting('soundMode', 'bead') !== 'mute') {
          audio?.previewBeadMaterial(mat.id);
        }
        if (getSetting('hapticsEnabled', true)) haptic('bead');
        renderStudioSheet();
      });

      matGrid.appendChild(btn);
    });
  }

  const themeGrid = byId('themeGrid');
  const currentTheme = getSetting('theme', 'dhyana');

  if (themeGrid) {
    themeGrid.innerHTML = '';
    Object.values(THEMES).forEach((th) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `studio-card${th.id === currentTheme ? ' is-active' : ''}`;
      btn.dataset.themeId = th.id;

      const swatches = document.createElement('span');
      swatches.className = 'theme-swatches';
      (th.swatchColors || [th.bg, th.accent]).forEach((hex) => {
        const dot = document.createElement('span');
        dot.className = 'theme-dot';
        dot.style.background = hex;
        swatches.appendChild(dot);
      });

      const name = document.createElement('span');
      name.className = 'studio-card-name';
      name.textContent = th.name;

      const sub = document.createElement('span');
      sub.className = 'studio-card-sub';
      sub.textContent = th.subtitle || '';

      btn.appendChild(swatches);
      btn.appendChild(name);
      btn.appendChild(sub);

      btn.addEventListener('click', () => {
        updateSetting('theme', th.id);
        applyTheme(th.id);
        if (getSetting('hapticsEnabled', true)) haptic('bead');
        renderStudioSheet();
      });

      themeGrid.appendChild(btn);
    });
  }

  const layout = getSetting('strandLayout', 'arc');
  document.querySelectorAll('[data-layout]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.layout === layout);
  });

  const malaLen = String(getBeadsPerMala());
  document.querySelectorAll('[data-mala-length]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.malaLength === malaLen);
  });

  const soundMode = getSetting('soundMode', 'bead');
  document.querySelectorAll('[data-sound-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.soundMode === soundMode);
  });

  const vol = Number(getSetting('volume', 0.75));
  const volSlider = byId('volumeSlider');
  if (volSlider) volSlider.value = String(vol);
  const volOut = byId('volumeValue');
  if (volOut) volOut.textContent = `${Math.round(vol * 100)}%`;

  const bgVol = Number(getSetting('bgVolume', 0.65));
  const bgVolSlider = byId('bgVolumeSlider');
  if (bgVolSlider) bgVolSlider.value = String(bgVol);
  const bgVolOut = byId('bgVolumeValue');
  if (bgVolOut) bgVolOut.textContent = `${Math.round(bgVol * 100)}%`;

  const droneToggle = byId('studioDroneToggle');
  if (droneToggle) droneToggle.checked = Boolean(getSetting('droneEnabled', false));

  const currentShruti = getSetting('shruti', 'bell_bg');
  const shrutiSelect = byId('shrutiSelect');
  if (shrutiSelect) shrutiSelect.value = currentShruti;

  const bgTrackGrid = byId('bgTrackGrid');
  if (bgTrackGrid) {
    const BG_TRACKS = [
      { id: 'bell_bg', title: 'Temple Bell', sub: 'Bronze Sanctum' },
      { id: 'bg_bansuri', title: 'Bansuri Flute', sub: 'Bamboo Alap' },
      { id: 'om_bg', title: 'Sustained Om', sub: 'Deep Dhyana' },
      { id: 'bg_shiva_vocal', title: 'Om Namah Shivaya', sub: 'Devotional Vocal' },
      { id: 'bg_gayatri', title: 'Gayatri Mantra', sub: 'Vedic Svara' },
      { id: 'bg_mahamrityunjaya', title: 'Mahamrityunjaya', sub: 'Vedic Svara' },
      { id: 'bg_guru_stotram', title: 'Guru Stotram', sub: 'Sanskrit Chant' },
      { id: 'bg_samaveda', title: 'Samaveda Chant', sub: 'Aajya Stotram' },
      { id: 'bg_singing_bowl', title: 'Singing Bowl', sub: 'Tibetan Sustain' },
      { id: 'C3', title: 'Tanpura C3', sub: 'Safed 1 Drone' },
      { id: 'C#3', title: 'Tanpura C#3', sub: 'Kali 1 Drone' },
      { id: 'D3', title: 'Tanpura D3', sub: 'Safed 2 Drone' },
      { id: 'G2', title: 'Tanpura G2', sub: 'Mandra Pa' },
    ];
    bgTrackGrid.textContent = '';
    for (const tr of BG_TRACKS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'bg-track-card' + (tr.id === currentShruti ? ' is-active' : '');
      card.setAttribute('role', 'radio');
      card.setAttribute('aria-checked', tr.id === currentShruti ? 'true' : 'false');
      const t = document.createElement('span');
      t.className = 'bg-track-title';
      t.textContent = tr.title;
      const s = document.createElement('span');
      s.className = 'bg-track-sub';
      s.textContent = tr.sub;
      card.append(t, s);
      card.addEventListener('click', () => {
        updateSetting('shruti', tr.id);
        updateSetting('droneEnabled', true);
        if (shrutiSelect) shrutiSelect.value = tr.id;
        audio?.unlock();
        syncAudioConfig();
        audio?.setDrone(true, tr.id);
        if (getSetting('hapticsEnabled', true)) haptic('bead');
        renderStudioSheet();
        updateHud();
        showToast(`BG Audio: ${tr.title}`);
      });
      bgTrackGrid.appendChild(card);
    }
  }

  const hapticsToggle = byId('hapticsToggle');
  if (hapticsToggle) hapticsToggle.checked = Boolean(getSetting('hapticsEnabled', true));
}

function bindStudioControls() {
  document.querySelectorAll('[data-layout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.layout === 'vertical' ? 'vertical' : 'arc';
      updateSetting('strandLayout', next);
      canvas?.setLayout(next);
      renderStudioSheet();
    });
  });

  document.querySelectorAll('[data-mala-length]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const len = Number(btn.dataset.malaLength) || 108;
      state.undoStack = [];
      updateSetting('malaLength', len);
      if (state.currentBead >= len) {
        state.currentBead = state.currentBead % len;
        saveState(state);
      }
      canvas?.setBeadsPerMala(len);
      canvas?.setProgress(state.currentBead, len);
      renderStudioSheet();
      updateHud();
    });
  });

  document.querySelectorAll('[data-sound-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.soundMode || 'bead';
      updateSetting('soundMode', mode);
      audio?.unlock();
      syncAudioConfig();
      if (mode === 'om') audio?.playOmChant();
      else if (mode === 'bell') audio?.playBellTap();
      else if (mode === 'bowl') audio?.playBowlTap();
      else if (mode === 'bead') audio?.playBead(getSetting('beadMaterial', 'rudraksha'));
      renderStudioSheet();
    });
  });

  byId('volumeSlider')?.addEventListener('input', (e) => {
    const vol = Math.min(1, Math.max(0, Number(e.target.value) || 0));
    const volOut = byId('volumeValue');
    if (volOut) volOut.textContent = `${Math.round(vol * 100)}%`;
    if (state) {
      state.settings = state.settings || {};
      state.settings.volume = vol;
      scheduleSaveState(state, 400);
    }
    syncAudioConfig();
  });

  byId('bgVolumeSlider')?.addEventListener('input', (e) => {
    const bgVol = Math.min(1, Math.max(0, Number(e.target.value) || 0));
    const bgOut = byId('bgVolumeValue');
    if (bgOut) bgOut.textContent = `${Math.round(bgVol * 100)}%`;
    if (state) {
      state.settings = state.settings || {};
      state.settings.bgVolume = bgVol;
      scheduleSaveState(state, 400);
    }
    syncAudioConfig();
  });

  byId('studioDroneToggle')?.addEventListener('change', (e) => {
    setDroneState(Boolean(e.target.checked), true);
  });

  byId('shrutiSelect')?.addEventListener('change', (e) => {
    const shruti = e.target.value || 'C3';
    updateSetting('shruti', shruti);
    syncAudioConfig();
    if (getSetting('droneEnabled', false)) {
      audio?.unlock();
      audio?.setDrone(true, shruti);
    }
  });

  byId('hapticsToggle')?.addEventListener('change', (e) => {
    updateSetting('hapticsEnabled', Boolean(e.target.checked));
    if (e.target.checked) haptic('bead');
  });
}

/* -------------------------------------------------------------------------- */
/*  Sheet 3: Sadhana Analytics, Sankalpa, Manual Log & Offline Backup         */
/* -------------------------------------------------------------------------- */

function renderPurashcharana(containerEl, list, mantras) {
  if (!containerEl) return;
  containerEl.innerHTML = '';

  const mantraMap = new Map(mantras.map((m) => [m.id, m]));
  const items = Array.isArray(list) ? list.slice(0, 5) : [];

  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = 'Begin chanting to track your 1,00,000 Purashcharana journey.';
    empty.style.opacity = '0.7';
    empty.style.fontSize = '0.84rem';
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
    top.style.fontSize = '0.84rem';
    top.style.marginBottom = '4px';

    const name = document.createElement('strong');
    name.textContent = meta ? getMantraPrimaryText(meta) : p.mantraId;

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
    fill.style.background = 'linear-gradient(90deg, var(--accent, #E39B3E), #F59E0B)';
    track.appendChild(fill);

    const eta = document.createElement('div');
    eta.style.fontSize = '0.74rem';
    eta.style.opacity = '0.72';
    eta.style.marginTop = '3px';
    if (p.completed) {
      eta.textContent = 'Purashcharana complete!';
    } else if (p.etaDateIso) {
      eta.textContent = `Est. completion: ${p.etaDateIso} (${safeFmt(p.dailyPace30d)}/day)`;
    } else {
      eta.textContent = 'Chant regularly to calculate ETA';
    }

    row.appendChild(top);
    row.appendChild(track);
    row.appendChild(eta);
    containerEl.appendChild(row);
  });
}

function renderAnalyticsSheet() {
  const mantras = getAllMantrasList();
  const summary = computeSummary(state, analyticsPeriodDays, 'all', new Date());

  document.querySelectorAll('[data-period]').forEach((btn) => {
    const days = Number(btn.dataset.period);
    btn.classList.toggle('is-active', days === analyticsPeriodDays);
  });

  const todayIso = getTodayIso();
  const manualDate = byId('manualLogDate');
  if (manualDate && (!manualDate.value || manualDate.value === lastAutoManualDate)) {
    manualDate.value = todayIso;
    lastAutoManualDate = todayIso;
  }

  const manualMantra = byId('manualLogMantra');
  if (manualMantra) {
    const selected = manualMantra.value || state.activeMantraId;
    manualMantra.innerHTML = '';
    mantras.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = getMantraPrimaryText(m);
      manualMantra.appendChild(opt);
    });
    if (selected) manualMantra.value = selected;
  }

  const sankalpaEl = byId('sankalpaValue');
  if (sankalpaEl) sankalpaEl.textContent = safeFmt(summary.dailySankalpa);

  const kpiToday = byId('kpiTodayMalas');
  if (kpiToday) kpiToday.textContent = safeFmt(summary.todayMalas);

  const kpiStreak = byId('kpiStreak');
  if (kpiStreak) kpiStreak.textContent = safeFmt(summary.currentStreak);

  const kpiLifeMalas = byId('kpiLifetimeMalas');
  if (kpiLifeMalas) kpiLifeMalas.textContent = safeFmt(summary.lifetimeMalas);

  const kpiLifeJaps = byId('kpiLifetimeJaps');
  if (kpiLifeJaps) kpiLifeJaps.textContent = safeFmt(summary.lifetimeJaps);

  const themeMeta = getThemeMeta(getSetting('theme', 'dhyana'));
  const accentColor = themeMeta.accent || '#E39B3E';

  const lang = getLang();
  renderSankalpaRing(byId('sankalpaRingSvg'), summary.todayMalas, summary.dailySankalpa, accentColor, lang);
  renderDailyBarChart(byId('dailyBarCanvas'), summary.seriesDays, summary.targetJaps, { accent: accentColor }, lang);
  renderHeatmap(byId('heatmapGrid'), summary.heatmapDays, (day) => {
    showToast(`${day.label}: ${safeFmt(day.japs)} ${safeT('beads_label', 'Beads')} (${safeFmt(day.malas)} ${safeT('mala_label', 'Mala')})`);
  }, lang);
  renderMantraBreakdown(byId('mantraBreakdown'), summary.mantraBreakdown, mantras, lang);
  renderMuhurtaChart(byId('muhurtaBreakdown'), summary.muhurtaBreakdown, lang);
  renderPurashcharana(byId('purashcharanaList'), summary.purashcharana, mantras);
}

function syncRuntimeAfterStateReplace() {
  stopAutoChant(true);
  recentTapTimestamps.length = 0;
  mantraSearchQuery = '';
  selectedDeityFilter = 'all';
  const searchInput = byId('mantraSearch');
  if (searchInput) searchInput.value = '';
  resetMantraForm();

  const keepOn = Boolean(getSetting('keepScreenOn', true));
  if (!keepOn) releaseKeepScreenOn();
  else touchActivity();

  const droneOn = Boolean(getSetting('droneEnabled', false));
  audio?.setDrone(droneOn, getSetting('shruti', 'bell_bg'));
  const studioToggle = byId('studioDroneToggle');
  if (studioToggle) studioToggle.checked = droneOn;

  applyTheme(getSetting('theme', 'dhyana'));
  applyLanguage(getSetting('language', 'en'));
  setVolumeCountMode(getSetting('volumeKeyMode', 'both_plus'));
  canvas?.setMaterial(getSetting('beadMaterial', 'rudraksha'));
  canvas?.setLayout(getSetting('strandLayout', 'arc'));
  canvas?.setBeadsPerMala(getBeadsPerMala());
  canvas?.setProgress(Number(state.currentBead) || 0, getBeadsPerMala());
  syncAudioConfig();
  updateHud();

  if (activeSheetId === 'sheetMantras') renderMantrasSheet();
  else if (activeSheetId === 'sheetStudio') renderStudioSheet();
  else if (activeSheetId === 'sheetAnalytics') renderAnalyticsSheet();
  else if (activeSheetId === 'sheetSettings') renderSettingsSheet();
}

function handleImportedJson(jsonString) {
  if (!jsonString || typeof jsonString !== 'string') return;
  try {
    state = importStateJson(jsonString);
  } catch {
    showToast('Invalid backup file');
    return;
  }
  syncRuntimeAfterStateReplace();
  showToast(safeT('toast_imported', 'Backup restored'));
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

  const adjustSankalpa = (delta) => {
    const curr = Number(getSetting('dailySankalpaMalas', 1)) || 1;
    const next = Math.max(1, Math.min(108, curr + delta));
    updateSetting('dailySankalpaMalas', next);
    renderAnalyticsSheet();
    updateHud();
  };
  byId('sankalpaMinus')?.addEventListener('click', () => adjustSankalpa(-1));
  byId('sankalpaPlus')?.addEventListener('click', () => adjustSankalpa(1));

  const manualForm = byId('manualLogForm');
  if (manualForm) {
    const dateInput = byId('manualLogDate');
    if (dateInput && !dateInput.value) {
      lastAutoManualDate = getTodayIso();
      dateInput.value = lastAutoManualDate;
    }

    manualForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const date = byId('manualLogDate')?.value || getTodayIso();
      const mantraId = byId('manualLogMantra')?.value || state.activeMantraId;
      const malas = Math.max(0, Number(byId('manualLogMalas')?.value || 0));
      const extraBeads = Math.max(0, Number(byId('manualLogExtra')?.value || 0));
      const muhurta = byId('manualLogMuhurta')?.value || getCurrentMuhurta();

      if (malas <= 0 && extraBeads <= 0) {
        showToast('Enter at least 1 mala or bead');
        return;
      }

      const res = logManualEntry(state, { date, mantraId, malas, extraBeads, muhurta });
      if (res?.state) state = res.state;
      renderAnalyticsSheet();
      updateHud();
      showToast('Physical mala logged');
    });
  }

  byId('btnExportJson')?.addEventListener('click', () => {
    const payload = exportStateJson(state);
    exportFile(`bhakti-mala-backup-${getTodayIso()}.json`, 'application/json', payload);
    if (!isNativeAndroid()) showToast(safeT('toast_exported', 'Backup exported'));
  });

  byId('btnExportCsv')?.addEventListener('click', () => {
    const csv = generateCsvReport(state, getAllMantrasList());
    exportFile(`bhakti-mala-sadhana-${getTodayIso()}.csv`, 'text/csv', csv);
    if (!isNativeAndroid()) showToast(safeT('toast_exported', 'Backup exported'));
  });

  byId('btnImportJson')?.addEventListener('click', () => {
    requestImportJson();
  });
}

/* -------------------------------------------------------------------------- */
/*  Sheet 4: Settings                                                         */
/* -------------------------------------------------------------------------- */

function renderSettingsSheet() {
  const langSelect = byId('langSelect');
  if (langSelect) {
    if (langSelect.options.length === 0) {
      SUPPORTED_LANGUAGES.forEach((lang) => {
        const opt = document.createElement('option');
        opt.value = lang.code;
        opt.textContent = lang.nativeName || lang.name || lang.code;
        langSelect.appendChild(opt);
      });
    }
    langSelect.value = getSetting('language', 'en');
  }

  const scriptSelect = byId('scriptSelect');
  if (scriptSelect) scriptSelect.value = getSetting('script', 'devanagari');

  const volSelect = byId('volumeKeyModeSelect');
  if (volSelect) volSelect.value = getSetting('volumeKeyMode', 'both_plus');

  const keepScreenToggle = byId('keepScreenOnToggle');
  if (keepScreenToggle) keepScreenToggle.checked = Boolean(getSetting('keepScreenOn', true));

  const debounceSlider = byId('debounceSlider');
  if (debounceSlider) debounceSlider.value = String(getSetting('minTapDebounceMs', 120));

  const bpmSlider = byId('autoChantBpmSlider');
  if (bpmSlider) bpmSlider.value = String(getSetting('autoChantBpm', 40));

  const graceToggle = byId('graceDayToggle');
  if (graceToggle) graceToggle.checked = Boolean(getSetting('graceDayEnabled', true));
}

function bindSettingsControls() {
  byId('langSelect')?.addEventListener('change', (e) => {
    const lang = e.target.value || 'en';
    updateSetting('language', lang);
    applyLanguage(lang);
    updateHud();
    if (activeSheetId === 'sheetAnalytics') renderAnalyticsSheet();
  });

  byId('scriptSelect')?.addEventListener('change', (e) => {
    updateSetting('script', e.target.value || 'devanagari');
    updateHud();
    if (activeSheetId === 'sheetMantras') renderMantrasSheet();
  });

  byId('volumeKeyModeSelect')?.addEventListener('change', (e) => {
    const mode = e.target.value || 'both_plus';
    updateSetting('volumeKeyMode', mode);
    setVolumeCountMode(mode);
  });

  byId('keepScreenOnToggle')?.addEventListener('change', (e) => {
    const enabled = Boolean(e.target.checked);
    updateSetting('keepScreenOn', enabled);
    if (!enabled) releaseKeepScreenOn();
    else touchActivity();
  });

  byId('debounceSlider')?.addEventListener('input', (e) => {
    const debOut = byId('debounceValue');
    if (debOut) debOut.textContent = `${Number(e.target.value) || 0} ms`;
    const ms = Math.max(0, Math.min(500, Number(e.target.value) || 0));
    if (state) {
      state.settings = state.settings || {};
      state.settings.minTapDebounceMs = ms;
      scheduleSaveState(state, 400);
    }
  });

  byId('autoChantBpmSlider')?.addEventListener('input', (e) => {
    const bpmOut = byId('autoChantBpmValue');
    if (bpmOut) bpmOut.textContent = `${Number(e.target.value) || 40} BPM`;
    const liveOut = byId('autoBpmLive');
    if (liveOut) liveOut.textContent = `${Number(e.target.value) || 40} BPM`;
    const bpm = Math.max(15, Math.min(120, Number(e.target.value) || 40));
    if (state) {
      state.settings = state.settings || {};
      state.settings.autoChantBpm = bpm;
      scheduleSaveState(state, 400);
    }
  });

  byId('graceDayToggle')?.addEventListener('change', (e) => {
    updateSetting('graceDayEnabled', Boolean(e.target.checked));
    if (activeSheetId === 'sheetAnalytics') renderAnalyticsSheet();
  });

  byId('btnResetAllData')?.addEventListener('click', () => {
    openConfirmModal(
      safeT('confirm_reset_title', 'Reset All Sadhana Data?'),
      safeT('confirm_reset_message', 'This permanently clears your local mala history, custom mantras, and preferences.'),
      () => {
        state = resetAllData();
        syncRuntimeAfterStateReplace();
        closeAllSheets();
        showToast(safeT('toast_reset', 'All data cleared'));
      }
    );
  });
}

/* -------------------------------------------------------------------------- */
/*  Quick Controls, Confirm Modal, Keyboard & Hardware Volume Keys            */
/* -------------------------------------------------------------------------- */

function bindQuickControls() {
  byId('btnUndo')?.addEventListener('click', handleUndo);
  byId('btnInstantMala')?.addEventListener('click', () => {
    openConfirmModal(
      'Log +1 Completed Mala?',
      `Add 1 full mala (${getBeadsPerMala()} beads) to today\'s count?`,
      () => handleInstantMala()
    );
  });
  byId('btnAutoChant')?.addEventListener('click', toggleAutoChant);

  // Tap BG Audio toggles playback; long-press (450ms) jumps straight to BG Soundtrack picker
  const droneBtn = byId('btnDroneToggle');
  if (droneBtn) {
    let droneHoldTimer = null;
    let droneLongPressed = false;
    droneBtn.addEventListener('pointerdown', () => {
      droneLongPressed = false;
      clearTimeout(droneHoldTimer);
      droneHoldTimer = setTimeout(() => {
        droneLongPressed = true;
        if (getSetting('hapticsEnabled', true)) haptic('bead');
        openSheet('sheetStudio');
        setTimeout(() => {
          byId('bgTrackGrid')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
      }, 450);
    });
    const clearDroneHold = () => clearTimeout(droneHoldTimer);
    droneBtn.addEventListener('pointerup', clearDroneHold);
    droneBtn.addEventListener('pointercancel', clearDroneHold);
    droneBtn.addEventListener('pointerleave', clearDroneHold);
    droneBtn.addEventListener('click', () => {
      if (droneLongPressed) {
        droneLongPressed = false;
        return;
      }
      toggleDrone();
    });
  }

  // Floating Auto-Chant live BPM +/- pill
  const stepAutoBpm = (delta) => {
    const cur = Number(getSetting('autoChantBpm', 40)) || 40;
    const next = Math.min(120, Math.max(15, cur + delta));
    updateSetting('autoChantBpm', next);
    const slider = byId('autoChantBpmSlider');
    if (slider) slider.value = String(next);
    const out = byId('autoChantBpmValue');
    if (out) out.textContent = `${next} BPM`;
    syncAutoChantUi();
  };
  byId('btnAutoBpmMinus')?.addEventListener('click', () => stepAutoBpm(-5));
  byId('btnAutoBpmPlus')?.addEventListener('click', () => stepAutoBpm(5));

  // Swipe-down-to-close on bottom sheet handle bars
  document.querySelectorAll('.sheet-handle-bar').forEach((bar) => {
    let startY = null;
    bar.addEventListener('pointerdown', (e) => {
      startY = e.clientY;
    });
    bar.addEventListener('pointerup', (e) => {
      if (startY !== null && e.clientY - startY > 42) {
        closeAllSheets();
      }
      startY = null;
    });
    bar.addEventListener('pointercancel', () => { startY = null; });
  });

  byId('btnResetBead')?.addEventListener('click', () => {
    openConfirmModal(
      'Reset current mala?',
      'Reset bead count back to 0 without erasing completed malas?',
      () => {
        state = resetCurrentMala(state);
        canvas?.setProgress(0, getBeadsPerMala());
        updateHud();
        showToast('Current mala reset to 0');
      }
    );
  });

  byId('confirmOk')?.addEventListener('click', () => {
    const cb = confirmCallback;
    closeConfirmModal();
    if (typeof cb === 'function') cb();
  });
  byId('confirmCancel')?.addEventListener('click', closeConfirmModal);
}

let lastDhyanaBackAt = 0;

function handleVolumeKey(dir) {
  if (activeSheetId || isConfirmModalOpen()) return false;
  const mode = getSetting('volumeKeyMode', 'both_plus');
  if (mode === 'both_plus') {
    if (dir === 'up' || dir === 'down') {
      handleChant();
      return true;
    }
  } else if (mode === 'up_plus_down_undo') {
    if (dir === 'up') {
      handleChant();
      return true;
    }
    if (dir === 'down') {
      handleUndo();
      return true;
    }
  }
  return false;
}

function handleBackPressed() {
  if (isConfirmModalOpen()) {
    closeConfirmModal();
    return true;
  }
  if (dhyanaActive) {
    const now = Date.now();
    if (now - lastDhyanaBackAt < 1500) {
      lastDhyanaBackAt = 0;
      exitDhyanaVeil();
    } else {
      lastDhyanaBackAt = now;
      showToast('Swipe back again to exit Dhyana', 1500);
    }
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
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      tag === 'BUTTON' ||
      tag === 'A' ||
      tag === 'SUMMARY' ||
      e.target?.isContentEditable
    ) {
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
  cancelDhyanaExitHold();
  audio?.suspend();
  canvas?.pause();
  releaseKeepScreenOn();
  if (state) flushSaveState(state);
}

function handleResume() {
  if (!dhyanaActive) {
    canvas?.resume();
  }
  if (dhyanaActive) setScreenDimmed(true);
  audio?.resume();
  touchActivity();
  updateHud();
}

function bindLifecycleHygiene() {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) handlePause();
    else handleResume();
  });
  window.addEventListener('pagehide', handlePause);
  window.addEventListener('beforeunload', () => {
    if (state) flushSaveState(state);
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
        // Non-fatal in restricted contexts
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
  syncAudioConfig();

  const canvasEl = byId('malaCanvas');
  if (canvasEl) {
    canvas = new MalaCanvasEngine(canvasEl, {
      onTapBead: ({ x, y } = {}) => {
        if (activeSheetId || dhyanaActive || isConfirmModalOpen()) return;
        handleChant(x, y);
      },
      onSwipeAdvance: (dir) => {
        if (activeSheetId || dhyanaActive || isConfirmModalOpen()) return;
        if (dir > 0) handleChant();
      },
    });
    canvas.setTheme(getSetting('theme', 'dhyana'));
    canvas.setMaterial(getSetting('beadMaterial', 'rudraksha'));
    canvas.setLayout(getSetting('strandLayout', 'arc'));
    canvas.setBeadsPerMala(getBeadsPerMala());
    canvas.setProgress(Number(state.currentBead) || 0, getBeadsPerMala());
  }

  registerHostHandlers({
    onVolumeKey: handleVolumeKey,
    onBackPressed: handleBackPressed,
    onLifecycle: (eventName) => {
      if (eventName === 'pause' || eventName === 'stop') handlePause();
      else if (eventName === 'resume' || eventName === 'start') handleResume();
    },
    onImportResult: handleImportedJson,
    onExportResult: (success) => {
      showToast(success ? safeT('toast_exported', 'Backup exported') : 'Export cancelled');
    },
  });

  applyTheme(getSetting('theme', 'dhyana'));
  applyLanguage(getSetting('language', 'en'));
  setVolumeCountMode(getSetting('volumeKeyMode', 'both_plus'));

  bindQuickControls();
  bindDhyanaVeil();
  bindSheetNavigation();
  bindMantraForm();
  bindStudioControls();
  bindAnalyticsControls();
  bindSettingsControls();
  bindKeyboardShortcuts();
  bindLifecycleHygiene();

  audio?.preloadRawDefaults();
  syncAutoChantUi();

  // Wire Android AudioFocus & edge-to-edge Safe Area Insets hooks
  if (typeof window !== 'undefined') {
    window.BhaktiMalaHost = window.BhaktiMalaHost || {};
    window.BhaktiMalaHost.onAudioFocus = (focusState) => {
      audio?.onAudioFocus?.(focusState);
    };
    window.BhaktiMalaHost.setSafeAreaInsets = (topPx, bottomPx) => {
      const root = document.documentElement;
      if (Number.isFinite(Number(topPx))) root.style.setProperty('--safe-top', `${Math.max(0, Number(topPx))}px`);
      if (Number.isFinite(Number(bottomPx))) root.style.setProperty('--safe-bottom', `${Math.max(0, Number(bottomPx))}px`);
    };
  }

  updateHud();
  registerPwaServiceWorker();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
  initApp();
}

// --- About & Audio Credits (v0.3.0) ---
let cachedAudioCredits = null;
async function loadAndRenderAudioCredits() {
  const container = byId('audioCreditsList');
  if (!container || container.dataset.loaded === '1') return;
  try {
    if (!cachedAudioCredits) {
      const res = await fetch('./audio/credits.json');
      if (!res.ok) return;
      cachedAudioCredits = await res.json();
    }
    const assets = Array.isArray(cachedAudioCredits?.assets) ? cachedAudioCredits.assets : [];
    container.textContent = '';
    for (const item of assets) {
      const card = document.createElement('div');
      card.className = 'credit-card';
      card.setAttribute('role', 'listitem');

      const top = document.createElement('div');
      top.className = 'credit-card-top';
      const title = document.createElement('span');
      title.className = 'credit-title';
      title.textContent = item.title || item.id;
      const badge = document.createElement('span');
      badge.className = 'license-badge';
      badge.textContent = item.license || 'CC0';
      top.append(title, badge);

      const meta = document.createElement('div');
      meta.className = 'credit-meta';
      meta.textContent = item.licenseNotes
        ? `By ${item.artist} · ${item.licenseNotes}`
        : `By ${item.artist}`;

      card.append(top, meta);

      if (item.sourceDisplay) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'credit-copy-btn';
        copyBtn.textContent = item.sourceDisplay;
        copyBtn.addEventListener('click', async () => {
          const fullUrl = ['https', '://', item.sourceDisplay].join('');
          try {
            await navigator.clipboard.writeText(fullUrl);
          } catch {
            const ta = document.createElement('textarea');
            ta.value = fullUrl;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          showToast('Source link copied');
        });
        card.appendChild(copyBtn);
      }
      container.appendChild(card);
    }
    container.dataset.loaded = '1';
  } catch (_) {}
}

document.addEventListener('DOMContentLoaded', () => {
  const acc = document.getElementById('audioCreditsAccordion');
  if (acc) {
    acc.addEventListener('toggle', () => {
      if (acc.open) loadAndRenderAudioCredits();
    });
  }
});
