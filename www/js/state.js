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
      shruti: 'C3',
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

function normalizeState(raw) {
  const base = createInitialState();
  if (!raw || typeof raw !== 'object') return base;

  const merged = {
    ...base,
    activeMantraId: typeof raw.activeMantraId === 'string' && raw.activeMantraId ? raw.activeMantraId : base.activeMantraId,
    currentBead: Math.max(0, Math.floor(Number(raw.currentBead) || 0)),
    sessionMalas: Math.max(0, Math.floor(Number(raw.sessionMalas) || 0)),
    sessionChants: Math.max(0, Math.floor(Number(raw.sessionChants) || 0)),
    sessionStartedAt: typeof raw.sessionStartedAt === 'number' ? raw.sessionStartedAt : null,
    settings: {
      ...base.settings,
      ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
    },
    totals: {
      lifetimeJaps: Math.max(0, Math.floor(Number(raw.totals?.lifetimeJaps) || 0)),
      lifetimeMalas: Math.max(0, Math.floor(Number(raw.totals?.lifetimeMalas) || 0)),
    },
    daily: raw.daily && typeof raw.daily === 'object' ? raw.daily : {},
    byMantra: raw.byMantra && typeof raw.byMantra === 'object' ? raw.byMantra : {},
    byMuhurta: {
      ...createEmptyMuhurtaMap(),
      ...(raw.byMuhurta && typeof raw.byMuhurta === 'object' ? raw.byMuhurta : {}),
    },
    customMantras: Array.isArray(raw.customMantras) ? raw.customMantras : [],
    undoStack: Array.isArray(raw.undoStack) ? raw.undoStack.slice(-MAX_UNDO_STACK) : [],
  };

  const validLengths = [27, 54, 108];
  if (!validLengths.includes(Number(merged.settings.malaLength))) {
    merged.settings.malaLength = 108;
  } else {
    merged.settings.malaLength = Number(merged.settings.malaLength);
  }
  merged.settings.dailySankalpaMalas = Math.max(1, Math.floor(Number(merged.settings.dailySankalpaMalas) || 1));
  merged.settings.volume = Math.min(1, Math.max(0, Number(merged.settings.volume ?? 0.75)));
  merged.settings.minTapDebounceMs = Math.min(500, Math.max(0, Math.floor(Number(merged.settings.minTapDebounceMs ?? 120))));
  merged.settings.autoChantBpm = Math.min(120, Math.max(15, Math.floor(Number(merged.settings.autoChantBpm ?? 40))));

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

/**
 * Persists state to localStorage.
 * @param {Object} state
 * @returns {boolean}
 */
export function saveState(state) {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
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

  saveState(state);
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

  state.currentBead = Math.max(0, prevBead);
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

  saveState(state);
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
  const candidate = parsed && typeof parsed === 'object' && parsed.state ? parsed.state : parsed;
  if (!candidate || typeof candidate !== 'object' || (!candidate.settings && !candidate.totals && !candidate.daily)) {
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
