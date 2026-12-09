/**
 * Bhakti Mala — Local-First Sadhana State & Persistence
 * Clean 0-count initial state, real local YYYY-MM-DD dates, Vedic Muhurta tracking,
 * undo history, manual physical mala logging, and offline JSON export/import.
 */

export const STORAGE_KEY = 'bhakti_mala_state_v2';

const MUHURTA_KEYS = ['brahma', 'pratah', 'madhyahna', 'sayahna', 'nishitha'];
const MAX_UNDO_STACK = 60;

/**
 * Formats a Date into local YYYY-MM-DD (never UTC-shifted, never hardcoded).
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
export function getTodayIso(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Classifies the local hour into one of 5 Vedic Muhurta windows.
 * - brahma: 04:00–05:59
 * - pratah: 06:00–09:59
 * - madhyahna: 10:00–15:59
 * - sayahna: 16:00–19:59
 * - nishitha: 20:00–03:59
 * @param {Date} [date=new Date()]
 * @returns {'brahma'|'pratah'|'madhyahna'|'sayahna'|'nishitha'}
 */
export function getCurrentMuhurta(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const hour = d.getHours();
  if (hour >= 4 && hour < 6) return 'brahma';
  if (hour >= 6 && hour < 10) return 'pratah';
  if (hour >= 10 && hour < 16) return 'madhyahna';
  if (hour >= 16 && hour < 20) return 'sayahna';
  return 'nishitha';
}

function createEmptyMuhurtaMap() {
  return {
    brahma: 0,
    pratah: 0,
    madhyahna: 0,
    sayahna: 0,
    nishitha: 0,
  };
}

function ensureDailyBucket(state, isoDate) {
  if (!state.daily || typeof state.daily !== 'object') {
    state.daily = {};
  }
  if (!state.daily[isoDate]) {
    state.daily[isoDate] = {
      japs: 0,
      malas: 0,
      byMantra: {},
      byMuhurta: createEmptyMuhurtaMap(),
      manualEntries: [],
    };
  }
  const bucket = state.daily[isoDate];
  if (!bucket.byMantra) bucket.byMantra = {};
  if (!bucket.byMuhurta) bucket.byMuhurta = createEmptyMuhurtaMap();
  if (!Array.isArray(bucket.manualEntries)) bucket.manualEntries = [];
  return bucket;
}

function ensureMantraTotals(container, mantraId) {
  if (!container[mantraId]) {
    container[mantraId] = { japs: 0, malas: 0 };
  }
  return container[mantraId];
}

/**
 * Creates a pristine 0-count initial state with zero fake seed data.
 * @returns {Object}
 */
export function createInitialState() {
  return {
    version: 2,
    activeMantraId: 'ram',
    currentBead: 0,
    sessionMalas: 0,
    sessionChants: 0,
    sessionStartedAt: null,
    settings: {
      theme: 'dhyana',
      beadMaterial: 'rudraksha',
      strandLayout: 'arc',
      malaLength: 108,
      soundMode: 'bead',
      volume: 0.75,
      droneEnabled: false,
      shruti: 'bell_bg',
      hapticsEnabled: true,
      language: 'en',
      script: 'devanagari',
      volumeKeyMode: 'both_plus',
      keepScreenOn: true,
      minTapDebounceMs: 120,
      autoChantBpm: 40,
      dailySankalpaMalas: 1,
      graceDayEnabled: true,
    },
    totals: {
      lifetimeJaps: 0,
      lifetimeMalas: 0,
    },
    daily: {},
    byMantra: {},
    byMuhurta: createEmptyMuhurtaMap(),
    customMantras: [],
    undoStack: [],
  };
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function safeNonNegInt(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : fallback;
}

function sanitizeMuhurtaMap(raw) {
  const out = createEmptyMuhurtaMap();
  if (!isPlainObject(raw)) return out;
  for (const key of MUHURTA_KEYS) {
    out[key] = safeNonNegInt(raw[key], 0);
  }
  return out;
}

function sanitizeByMantraMap(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const [mId, entry] of Object.entries(raw)) {
    if (!mId || FORBIDDEN_KEYS.has(mId) || !isPlainObject(entry)) continue;
    out[mId] = {
      japs: safeNonNegInt(entry.japs, 0),
      malas: safeNonNegInt(entry.malas, 0),
    };
  }
  return out;
}

function sanitizeDailyMap(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const [dateKey, bucket] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(dateKey) || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !isPlainObject(bucket)) {
      continue;
    }
    out[dateKey] = {
      japs: safeNonNegInt(bucket.japs, 0),
      malas: safeNonNegInt(bucket.malas, 0),
      byMantra: sanitizeByMantraMap(bucket.byMantra),
      byMuhurta: sanitizeMuhurtaMap(bucket.byMuhurta),
      manualEntries: Array.isArray(bucket.manualEntries)
        ? bucket.manualEntries.filter((e) => isPlainObject(e))
        : [],
    };
  }
  return out;
}

function sanitizeCustomMantras(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || !item.id || FORBIDDEN_KEYS.has(item.id)) continue;
    const scriptsObj = isPlainObject(item.scripts) ? item.scripts : {};
    const primary = String(scriptsObj.devanagari || scriptsObj.iast || item.devanagari || '').trim();
    if (!primary) continue;
    const iast = String(scriptsObj.iast || item.iast || primary).trim() || primary;
    const meaningObj = isPlainObject(item.meaning) ? item.meaning : {};
    const meaningStr = typeof item.meaning === 'string' ? item.meaning.trim() : '';
    out.push({
      id: item.id,
      isCustom: true,
      deity: String(item.deity || 'Custom').trim() || 'Custom',
      recommendedBead: String(item.recommendedBead || 'rudraksha'),
      defaultTarget: safeNonNegInt(item.defaultTarget, 108) || 108,
      scripts: {
        devanagari: primary,
        iast,
        kannada: String(scriptsObj.kannada || primary),
        tamil: String(scriptsObj.tamil || primary),
        telugu: String(scriptsObj.telugu || primary),
      },
      meaning: {
        en: String(meaningObj.en ?? meaningStr).trim(),
        hi: String(meaningObj.hi ?? meaningStr).trim(),
      },
    });
  }
  return out;
}

function sanitizeUndoStack(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry) => isPlainObject(entry) && typeof entry.isoDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.isoDate))
    .slice(-MAX_UNDO_STACK)
    .map((entry) => ({
      type: entry.type === 'instant_mala' ? 'instant_mala' : 'chant',
      delta: safeNonNegInt(entry.delta, 1) || 1,
      completedMalas: safeNonNegInt(entry.completedMalas, 0),
      prevBead: safeNonNegInt(entry.prevBead, 0),
      mantraId: typeof entry.mantraId === 'string' && entry.mantraId && !FORBIDDEN_KEYS.has(entry.mantraId) ? entry.mantraId : 'ram',
      isoDate: entry.isoDate,
      muhurta: MUHURTA_KEYS.includes(entry.muhurta) ? entry.muhurta : 'pratah',
    }));
}

function normalizeState(raw) {
  const base = createInitialState();
  if (!isPlainObject(raw)) return base;

  const rawSettings = isPlainObject(raw.settings) ? raw.settings : {};
  const cleanSettings = { ...base.settings };
  for (const [k, v] of Object.entries(rawSettings)) {
    if (!FORBIDDEN_KEYS.has(k) && Object.prototype.hasOwnProperty.call(base.settings, k)) {
      cleanSettings[k] = v;
    }
  }

  const toNum = (v) => (v === null || v === '' || typeof v === 'boolean' ? NaN : Number(v));

  const validLengths = [27, 54, 108];
  const rawLen = toNum(cleanSettings.malaLength);
  cleanSettings.malaLength = Number.isFinite(rawLen) && validLengths.includes(rawLen) ? rawLen : 108;

  const rawSankalpa = toNum(cleanSettings.dailySankalpaMalas);
  cleanSettings.dailySankalpaMalas = Number.isFinite(rawSankalpa) ? Math.max(1, Math.min(108, Math.floor(rawSankalpa))) : 1;

  const rawVol = toNum(cleanSettings.volume);
  cleanSettings.volume = Number.isFinite(rawVol) ? Math.min(1, Math.max(0, rawVol)) : 0.75;

  const rawDeb = toNum(cleanSettings.minTapDebounceMs);
  cleanSettings.minTapDebounceMs = Number.isFinite(rawDeb) ? Math.min(500, Math.max(0, Math.floor(rawDeb))) : 120;

  const rawBpm = toNum(cleanSettings.autoChantBpm);
  cleanSettings.autoChantBpm = Number.isFinite(rawBpm) ? Math.min(120, Math.max(15, Math.floor(rawBpm))) : 40;

  const merged = {
    ...base,
    activeMantraId: typeof raw.activeMantraId === 'string' && raw.activeMantraId && !FORBIDDEN_KEYS.has(raw.activeMantraId)
      ? raw.activeMantraId
      : base.activeMantraId,
    currentBead: safeNonNegInt(raw.currentBead, 0),
    sessionMalas: safeNonNegInt(raw.sessionMalas, 0),
    sessionChants: safeNonNegInt(raw.sessionChants, 0),
    sessionStartedAt: typeof raw.sessionStartedAt === 'number' && Number.isFinite(raw.sessionStartedAt) ? raw.sessionStartedAt : null,
    settings: cleanSettings,
    totals: {
      lifetimeJaps: safeNonNegInt(raw.totals?.lifetimeJaps, 0),
      lifetimeMalas: safeNonNegInt(raw.totals?.lifetimeMalas, 0),
    },
    daily: sanitizeDailyMap(raw.daily),
    byMantra: sanitizeByMantraMap(raw.byMantra),
    byMuhurta: sanitizeMuhurtaMap(raw.byMuhurta),
    customMantras: sanitizeCustomMantras(raw.customMantras),
    undoStack: sanitizeUndoStack(raw.undoStack),
  };

  if (merged.currentBead >= merged.settings.malaLength) {
    merged.currentBead = merged.currentBead % merged.settings.malaLength;
  }

  return merged;
}

/**
 * Loads persisted state from localStorage, returning clean initial state if absent or invalid.
 * @returns {Object}
 */
export function loadState() {
  if (typeof localStorage === 'undefined') {
    return createInitialState();
  }
  try {
    const rawStr = localStorage.getItem(STORAGE_KEY);
    if (!rawStr) return createInitialState();
    const parsed = JSON.parse(rawStr);
    return normalizeState(parsed);
  } catch {
    return createInitialState();
  }
}

let saveDebounceTimer = null;
let pendingSaveState = null;

/**
 * Persists state to localStorage immediately, cancelling any pending debounced write.
 * @param {Object} state
 * @returns {boolean}
 */
export function saveState(state) {
  if (saveDebounceTimer !== null) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  pendingSaveState = null;
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/**
 * Schedules a debounced persistence write to localStorage to coalesce rapid tap/slider I/O.
 * @param {Object} state
 * @param {number} [delayMs=600]
 */
export function scheduleSaveState(state, delayMs = 600) {
  pendingSaveState = state;
  if (saveDebounceTimer !== null) {
    clearTimeout(saveDebounceTimer);
  }
  const safeDelay = Math.max(0, Math.floor(Number(delayMs) || 0));
  saveDebounceTimer = setTimeout(() => {
    saveDebounceTimer = null;
    const toSave = pendingSaveState;
    pendingSaveState = null;
    if (toSave) saveState(toSave);
  }, safeDelay);
}

/**
 * Immediately flushes any pending debounced write (or saves `state` synchronously).
 * @param {Object} [state]
 * @returns {boolean}
 */
export function flushSaveState(state) {
  const target = state || pendingSaveState;
  if (saveDebounceTimer !== null) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  pendingSaveState = null;
  if (!target) return false;
  return saveState(target);
}

/**
 * Records `count` chants (default 1), advancing bead count, mala completions,
 * daily stats, mantra totals, muhurta stats, and undo stack.
 * @param {Object} state
 * @param {number} [count=1]
 * @param {Date} [date=new Date()]
 * @returns {{ state: Object, completedMalas: number, isoDate: string, muhurta: string }}
 */
export function recordChant(state, count = 1, date = new Date()) {
  const delta = Math.max(1, Math.floor(Number(count) || 1));
  const malaLength = Number(state.settings?.malaLength) || 108;
  const mantraId = state.activeMantraId || 'ram';
  const isoDate = getTodayIso(date);
  const muhurta = getCurrentMuhurta(date);

  const prevBead = state.currentBead || 0;
  const totalBeads = prevBead + delta;
  const completedMalas = Math.floor(totalBeads / malaLength);
  const nextBead = totalBeads % malaLength;

  if (!state.sessionStartedAt) {
    state.sessionStartedAt = date instanceof Date ? date.getTime() : Date.now();
  }

  state.currentBead = nextBead;
  state.sessionChants = (state.sessionChants || 0) + delta;
  state.sessionMalas = (state.sessionMalas || 0) + completedMalas;

  state.totals.lifetimeJaps = (state.totals.lifetimeJaps || 0) + delta;
  state.totals.lifetimeMalas = (state.totals.lifetimeMalas || 0) + completedMalas;

  const dayBucket = ensureDailyBucket(state, isoDate);
  dayBucket.japs += delta;
  dayBucket.malas += completedMalas;

  const dayMantra = ensureMantraTotals(dayBucket.byMantra, mantraId);
  dayMantra.japs += delta;
  dayMantra.malas += completedMalas;

  dayBucket.byMuhurta[muhurta] = (dayBucket.byMuhurta[muhurta] || 0) + delta;

  const lifeMantra = ensureMantraTotals(state.byMantra, mantraId);
  lifeMantra.japs += delta;
  lifeMantra.malas += completedMalas;

  state.byMuhurta[muhurta] = (state.byMuhurta[muhurta] || 0) + delta;

  if (!Array.isArray(state.undoStack)) state.undoStack = [];
  state.undoStack.push({
    type: 'chant',
    delta,
    completedMalas,
    prevBead,
    mantraId,
    isoDate,
    muhurta,
  });
  if (state.undoStack.length > MAX_UNDO_STACK) {
    state.undoStack.splice(0, state.undoStack.length - MAX_UNDO_STACK);
  }

  if (completedMalas > 0) {
    saveState(state);
  } else {
    scheduleSaveState(state);
  }
  return { state, completedMalas, isoDate, muhurta };
}

/**
 * Undoes the most recent chant or instant mala completion.
 * @param {Object} state
 * @returns {{ state: Object, undone: boolean }}
 */
export function undoChant(state) {
  if (!Array.isArray(state.undoStack) || state.undoStack.length === 0) {
    return { state, undone: false };
  }
  const action = state.undoStack.pop();
  const { delta, completedMalas, prevBead, mantraId, isoDate, muhurta } = action;

  const malaLength = Number(state.settings?.malaLength) || 108;
  state.currentBead = Math.min(malaLength - 1, Math.max(0, prevBead));
  state.sessionChants = Math.max(0, (state.sessionChants || 0) - delta);
  state.sessionMalas = Math.max(0, (state.sessionMalas || 0) - completedMalas);

  state.totals.lifetimeJaps = Math.max(0, (state.totals.lifetimeJaps || 0) - delta);
  state.totals.lifetimeMalas = Math.max(0, (state.totals.lifetimeMalas || 0) - completedMalas);

  const dayBucket = state.daily?.[isoDate];
  if (dayBucket) {
    dayBucket.japs = Math.max(0, (dayBucket.japs || 0) - delta);
    dayBucket.malas = Math.max(0, (dayBucket.malas || 0) - completedMalas);
    if (dayBucket.byMantra?.[mantraId]) {
      dayBucket.byMantra[mantraId].japs = Math.max(0, dayBucket.byMantra[mantraId].japs - delta);
      dayBucket.byMantra[mantraId].malas = Math.max(0, dayBucket.byMantra[mantraId].malas - completedMalas);
    }
    if (dayBucket.byMuhurta && muhurta in dayBucket.byMuhurta) {
      dayBucket.byMuhurta[muhurta] = Math.max(0, dayBucket.byMuhurta[muhurta] - delta);
    }
  }

  if (state.byMantra?.[mantraId]) {
    state.byMantra[mantraId].japs = Math.max(0, state.byMantra[mantraId].japs - delta);
    state.byMantra[mantraId].malas = Math.max(0, state.byMantra[mantraId].malas - completedMalas);
  }

  if (state.byMuhurta && muhurta in state.byMuhurta) {
    state.byMuhurta[muhurta] = Math.max(0, state.byMuhurta[muhurta] - delta);
  }

  scheduleSaveState(state);
  return { state, undone: true };
}

/**
 * Completes the remaining beads of the current mala (or a full mala if at 0) in one action.
 * @param {Object} state
 * @param {Date} [date=new Date()]
 * @returns {{ state: Object, completedMalas: number, addedBeads: number }}
 */
export function completeMalaInstant(state, date = new Date()) {
  const malaLength = Number(state.settings?.malaLength) || 108;
  const currentBead = state.currentBead || 0;
  const remaining = currentBead > 0 ? malaLength - currentBead : malaLength;
  const res = recordChant(state, remaining, date);
  return {
    state: res.state,
    completedMalas: res.completedMalas,
    addedBeads: remaining,
  };
}

/**
 * Logs a physical mala session manually into history for any date/mantra/muhurta.
 * @param {Object} state
 * @param {{ date?: string, mantraId?: string, malas?: number, extraBeads?: number, muhurta?: string }} entry
 * @returns {{ state: Object, entry: Object }}
 */
export function logManualEntry(state, entry = {}) {
  const malaLength = Number(state.settings?.malaLength) || 108;
  const isoDate = typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
    ? entry.date
    : getTodayIso();
  const mantraId = typeof entry.mantraId === 'string' && entry.mantraId
    ? entry.mantraId
    : (state.activeMantraId || 'ram');
  const malas = Math.max(0, Math.floor(Number(entry.malas) || 0));
  const extraBeads = Math.max(0, Math.floor(Number(entry.extraBeads) || 0));
  const totalJaps = malas * malaLength + extraBeads;
  const totalMalas = malas + Math.floor(extraBeads / malaLength);
  const muhurta = MUHURTA_KEYS.includes(entry.muhurta) ? entry.muhurta : getCurrentMuhurta();

  if (totalJaps <= 0) {
    return { state, entry: null };
  }

  const record = {
    id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    date: isoDate,
    mantraId,
    malas: totalMalas,
    extraBeads,
    totalJaps,
    muhurta,
    createdAt: Date.now(),
  };

  state.totals.lifetimeJaps = (state.totals.lifetimeJaps || 0) + totalJaps;
  state.totals.lifetimeMalas = (state.totals.lifetimeMalas || 0) + totalMalas;

  const dayBucket = ensureDailyBucket(state, isoDate);
  dayBucket.japs += totalJaps;
  dayBucket.malas += totalMalas;

  const dayMantra = ensureMantraTotals(dayBucket.byMantra, mantraId);
  dayMantra.japs += totalJaps;
  dayMantra.malas += totalMalas;

  dayBucket.byMuhurta[muhurta] = (dayBucket.byMuhurta[muhurta] || 0) + totalJaps;
  dayBucket.manualEntries.push(record);

  const lifeMantra = ensureMantraTotals(state.byMantra, mantraId);
  lifeMantra.japs += totalJaps;
  lifeMantra.malas += totalMalas;

  state.byMuhurta[muhurta] = (state.byMuhurta[muhurta] || 0) + totalJaps;

  saveState(state);
  return { state, entry: record };
}

/**
 * Resets the current in-progress bead counter back to 0 without erasing completed history.
 * @param {Object} state
 * @returns {Object}
 */
export function resetCurrentMala(state) {
  state.currentBead = 0;
  state.undoStack = [];
  saveState(state);
  return state;
}

/**
 * Adds a new custom mantra to `state.customMantras`.
 * @param {Object} state
 * @param {Object} m
 * @returns {{ state: Object, mantra: Object }}
 */
export function addCustomMantra(state, m = {}) {
  const devanagari = String(m.devanagari || m.scripts?.devanagari || '').trim();
  const iast = String(m.iast || m.scripts?.iast || devanagari).trim();
  if (!devanagari && !iast) {
    return { state, mantra: null };
  }
  const primary = devanagari || iast;
  const mantra = {
    id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    isCustom: true,
    deity: String(m.deity || 'Custom').trim() || 'Custom',
    recommendedBead: String(m.recommendedBead || 'rudraksha'),
    defaultTarget: Number(m.defaultTarget) || 108,
    scripts: {
      devanagari: primary,
      iast: iast || primary,
      kannada: String(m.scripts?.kannada || primary),
      tamil: String(m.scripts?.tamil || primary),
      telugu: String(m.scripts?.telugu || primary),
    },
    meaning: {
      en: String(m.meaning?.en ?? m.meaning ?? '').trim(),
      hi: String(m.meaning?.hi ?? m.meaning ?? '').trim(),
    },
  };

  if (!Array.isArray(state.customMantras)) state.customMantras = [];
  state.customMantras.push(mantra);
  saveState(state);
  return { state, mantra };
}

/**
 * Updates an existing custom mantra by id.
 * @param {Object} state
 * @param {string} id
 * @param {Object} patch
 * @returns {{ state: Object, mantra: Object|null }}
 */
export function updateCustomMantra(state, id, patch = {}) {
  if (!Array.isArray(state.customMantras)) return { state, mantra: null };
  const idx = state.customMantras.findIndex((item) => item.id === id);
  if (idx === -1) return { state, mantra: null };

  const existing = state.customMantras[idx];
  const nextDev = patch.devanagari !== undefined
    ? String(patch.devanagari).trim()
    : (patch.scripts?.devanagari ?? existing.scripts.devanagari);
  const nextIast = patch.iast !== undefined
    ? String(patch.iast).trim()
    : (patch.scripts?.iast ?? existing.scripts.iast);
  const nextMeaningEn = typeof patch.meaning === 'string'
    ? patch.meaning.trim()
    : (patch.meaning?.en ?? existing.meaning?.en ?? '');
  const nextMeaningHi = typeof patch.meaning === 'string'
    ? patch.meaning.trim()
    : (patch.meaning?.hi ?? existing.meaning?.hi ?? '');

  const updated = {
    ...existing,
    deity: patch.deity !== undefined ? (String(patch.deity).trim() || 'Custom') : existing.deity,
    recommendedBead: patch.recommendedBead || existing.recommendedBead,
    defaultTarget: Number(patch.defaultTarget) || existing.defaultTarget,
    scripts: {
      ...existing.scripts,
      devanagari: nextDev || existing.scripts.devanagari,
      iast: nextIast || nextDev || existing.scripts.iast,
      kannada: patch.scripts?.kannada ?? nextDev ?? existing.scripts.kannada,
      tamil: patch.scripts?.tamil ?? nextDev ?? existing.scripts.tamil,
      telugu: patch.scripts?.telugu ?? nextDev ?? existing.scripts.telugu,
    },
    meaning: {
      en: nextMeaningEn,
      hi: nextMeaningHi,
    },
  };

  state.customMantras[idx] = updated;
  saveState(state);
  return { state, mantra: updated };
}

/**
 * Deletes a custom mantra by id. Resets `activeMantraId` to 'ram' if it was active.
 * @param {Object} state
 * @param {string} id
 * @returns {{ state: Object, deleted: boolean }}
 */
export function deleteCustomMantra(state, id) {
  if (!Array.isArray(state.customMantras)) return { state, deleted: false };
  const before = state.customMantras.length;
  state.customMantras = state.customMantras.filter((item) => item.id !== id);
  const deleted = state.customMantras.length < before;
  if (deleted && state.activeMantraId === id) {
    state.activeMantraId = 'ram';
  }
  if (deleted) saveState(state);
  return { state, deleted };
}

/**
 * Serializes state into a portable JSON backup string.
 * @param {Object} state
 * @returns {string}
 */
export function exportStateJson(state) {
  const payload = {
    app: 'bhakti-mala',
    exportedAt: new Date().toISOString(),
    schemaVersion: 2,
    state,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validates and imports a JSON backup string, saving it to localStorage.
 * Throws on invalid JSON or unrecognized structure.
 * @param {string} jsonStr
 * @returns {Object}
 */
export function importStateJson(jsonStr) {
  const parsed = JSON.parse(jsonStr);
  const candidate = isPlainObject(parsed) && parsed.state !== undefined ? parsed.state : parsed;
  if (!isPlainObject(candidate) || (!candidate.settings && !candidate.totals && !candidate.daily)) {
    throw new Error('Invalid Bhakti Mala backup format.');
  }
  const normalized = normalizeState(candidate);
  saveState(normalized);
  return normalized;
}

/**
 * Clears persisted state and returns a fresh clean 0-count initial state.
 * @returns {Object}
 */
export function resetAllData() {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage removal errors in private modes.
    }
  }
  const fresh = createInitialState();
  saveState(fresh);
  return fresh;
}
