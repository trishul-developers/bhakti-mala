import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getTodayIso,
  getCurrentMuhurta,
  createInitialState,
  recordChant,
  undoChant,
  completeMalaInstant,
  logManualEntry,
  resetCurrentMala,
  addCustomMantra,
  updateCustomMantra,
  deleteCustomMantra,
  STORAGE_KEY,
  loadState,
  scheduleSaveState,
  flushSaveState,
  exportStateJson,
  importStateJson,
  resetAllData,
} from '../www/js/state.js';
import {
  computeSummary,
  generateCsvReport,
} from '../www/js/analytics.js';
import {
  SUPPORTED_LANGUAGES,
  t,
  formatNumber,
} from '../www/js/i18n.js';
import {
  BUILT_IN_MANTRAS,
  BEAD_MATERIALS,
  THEMES,
  getAllMantras,
  getMantraById,
} from '../www/js/mantras.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function installMemoryStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
    get length() {
      return store.size;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
  };
  return store;
}

test('repository metadata, zero-permission manifest, and PhonePe 12-locale listings', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'bhakti-mala');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.dependencies, undefined, 'package.json must have zero runtime dependencies');

  const manifest = fs.readFileSync(
    path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
    'utf8'
  );
  const stripped = manifest.replace(/<!--[\s\S]*?-->/g, '');
  assert.equal(
    (stripped.match(/<uses-permission\b/gi) || []).length,
    0,
    'AndroidManifest.xml must declare zero permissions'
  );

  const phonepe = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'store-assets', 'phonepe-metadata.json'), 'utf8')
  );
  assert.equal(phonepe.packageName, 'com.trishul.bhaktimala');
  const langs = Object.keys(phonepe.listings);
  assert.ok(langs.length >= 12, 'Expected English + 11 Indian languages');
  for (const [lang, entry] of Object.entries(phonepe.listings)) {
    assert.ok([...entry.title].length <= 30, `[${lang}] title exceeds 30 chars`);
    assert.ok([...entry.fullDescription].length <= 4000, `[${lang}] fullDescription exceeds 4000 chars`);
  }
});

test('state.js: getTodayIso, initial state, chant recording, undo, 108-bead mala completion, manual log, custom mantras, JSON roundtrip', () => {
  installMemoryStorage();

  // 1. Real local YYYY-MM-DD date
  const today = getTodayIso();
  assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
  const now = new Date();
  const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  assert.equal(today, expected);

  // Muhurta classification
  assert.equal(getCurrentMuhurta(new Date(2026, 0, 1, 5, 0)), 'brahma');
  assert.equal(getCurrentMuhurta(new Date(2026, 0, 1, 7, 30)), 'pratah');
  assert.equal(getCurrentMuhurta(new Date(2026, 0, 1, 13, 0)), 'madhyahna');
  assert.equal(getCurrentMuhurta(new Date(2026, 0, 1, 18, 0)), 'sayahna');
  assert.equal(getCurrentMuhurta(new Date(2026, 0, 1, 22, 0)), 'nishitha');

  // 2. Clean 0-count initial state
  const state = createInitialState();
  assert.equal(state.currentBead, 0);
  assert.equal(state.totals.lifetimeJaps, 0);
  assert.equal(state.totals.lifetimeMalas, 0);
  assert.deepEqual(state.daily, {});

  // 3. Chant recording & undo
  const r1 = recordChant(state, 1);
  assert.equal(r1.state.currentBead, 1);
  assert.equal(r1.completedMalas, 0);
  assert.equal(r1.state.totals.lifetimeJaps, 1);

  const u1 = undoChant(r1.state);
  assert.equal(u1.undone, true);
  assert.equal(u1.state.currentBead, 0);
  assert.equal(u1.state.totals.lifetimeJaps, 0);

  // 4. Mala completion across 108 beads
  let working = createInitialState();
  let completedCount = 0;
  for (let i = 0; i < 108; i++) {
    const step = recordChant(working, 1);
    completedCount += step.completedMalas;
    working = step.state;
  }
  assert.equal(completedCount, 1, '108 chants must complete exactly 1 mala');
  assert.equal(working.currentBead, 0, 'Bead count wraps to 0 on mala completion');
  assert.equal(working.totals.lifetimeMalas, 1);
  assert.equal(working.totals.lifetimeJaps, 108);
  assert.equal(working.daily[today].malas, 1);
  assert.equal(working.daily[today].japs, 108);

  // Instant mala & reset current bead
  recordChant(working, 5);
  assert.equal(working.currentBead, 5);
  resetCurrentMala(working);
  assert.equal(working.currentBead, 0);
  const inst = completeMalaInstant(working);
  assert.equal(inst.state.totals.lifetimeMalas, 2);

  // 5. Manual physical mala entry
  const manualState = createInitialState();
  const logged = logManualEntry(manualState, {
    date: today,
    mantraId: 'shiva',
    malas: 2,
    extraBeads: 12,
    muhurta: 'brahma',
  });
  assert.ok(logged.entry);
  assert.equal(manualState.daily[today].japs, 228);
  assert.equal(manualState.daily[today].malas, 2);
  assert.equal(manualState.daily[today].byMuhurta.brahma, 228);

  // 6. Custom mantra CRUD
  const customState = createInitialState();
  const added = addCustomMantra(customState, {
    devanagari: 'ॐ नमो भगवते वासुदेवाय',
    iast: 'Om Namo Bhagavate Vasudevaya',
    deity: 'Vishnu',
    recommendedBead: 'tulsi',
    meaning: 'Salutations to Lord Vasudeva',
  });
  assert.ok(added.mantra && added.mantra.id);
  assert.equal(customState.customMantras.length, 1);

  const updated = updateCustomMantra(customState, added.mantra.id, { deity: 'Narayana' });
  assert.equal(updated.mantra.deity, 'Narayana');

  deleteCustomMantra(customState, added.mantra.id);
  assert.equal(customState.customMantras.length, 0);

  // 7. JSON export / import roundtrip
  const jsonStr = exportStateJson(working);
  assert.equal(typeof jsonStr, 'string');
  const imported = importStateJson(jsonStr);
  assert.ok(imported && typeof imported === 'object');
  assert.equal(imported.totals.lifetimeMalas, 2);
  assert.equal(imported.totals.lifetimeJaps, 221);
});

test('analytics.js: streak with/without grace day, Sankalpa %, Muhurta breakdown, Purashcharana ETA, CSV escaping', () => {
  installMemoryStorage();
  const state = createInitialState();
  state.settings.dailySankalpaMalas = 2;

  // Populate daily history across a 1-day gap: 2026-12-08, 2026-12-07, (gap 12-06), 2026-12-05
  logManualEntry(state, { date: '2026-12-08', mantraId: 'ram', malas: 1, extraBeads: 0, muhurta: 'brahma' });
  logManualEntry(state, { date: '2026-12-07', mantraId: 'ram', malas: 2, extraBeads: 0, muhurta: 'pratah' });
  logManualEntry(state, { date: '2026-12-05', mantraId: 'shiva', malas: 1, extraBeads: 0, muhurta: 'sayahna' });

  const refDate = new Date(2026, 11, 8, 10, 0, 0);

  // Strict streak (graceDayEnabled = false) stops at 2026-12-06 gap -> 2 days
  state.settings.graceDayEnabled = false;
  const strict = computeSummary(state, 30, 'all', refDate);
  assert.equal(strict.currentStreak, 2, 'Strict streak should stop at missed day');
  assert.equal(strict.todayMalas, 1);
  assert.equal(strict.todayJaps, 108);
  assert.equal(strict.sankalpaPct, 50, '1 of 2 daily Sankalpa malas = 50%');
  assert.equal(strict.lifetimeMalas, 4);
  assert.equal(strict.lifetimeJaps, 432);

  // Compassionate 1-day grace streak bridges 2026-12-06 -> 3 days
  state.settings.graceDayEnabled = true;
  const graced = computeSummary(state, 30, 'all', refDate);
  assert.equal(graced.currentStreak, 3, 'Grace-day streak should bridge a single missed day');

  // Muhurta breakdown
  assert.equal(graced.muhurtaBreakdown.brahma.japs, 108);
  assert.equal(graced.muhurtaBreakdown.pratah.japs, 216);
  assert.equal(graced.muhurtaBreakdown.sayahna.japs, 108);

  // Purashcharana 1-Lakh ETA
  const ramPura = graced.purashcharana.find((p) => p.mantraId === 'ram');
  assert.ok(ramPura, 'Expected Purashcharana entry for ram');
  assert.equal(ramPura.targetJaps, 100000);
  assert.equal(ramPura.completedJaps, 324);
  assert.ok(ramPura.etaDateIso && /^\d{4}-\d{2}-\d{2}$/.test(ramPura.etaDateIso));

  // CSV export: RFC 4180 quoting + formula injection neutralization
  const evilMantra = {
    id: 'evil',
    scripts: { devanagari: '=SUM(A1:A2), "Quote"', iast: '=SUM(A1:A2)' },
  };
  logManualEntry(state, { date: '2026-12-08', mantraId: 'evil', malas: 1, extraBeads: 0, muhurta: 'brahma' });
  const csv = generateCsvReport(state, [...BUILT_IN_MANTRAS, evilMantra]);
  assert.ok(csv.includes('Date,Mantra ID,Mantra Name,Devanagari,Japs,Malas,Brahma,Pratah,Madhyahna,Sayahna,Nishitha'), 'CSV must contain header row');
  assert.ok(!csv.includes(',=SUM('), 'CSV formula cells must be neutralized');
  assert.ok(csv.includes("'=SUM(A1:A2)"), 'Formula cell should be prefixed with apostrophe');
});

test('i18n.js and mantras.js data integrity', () => {
  // i18n: 11+ supported languages with non-empty translations & number formatting
  assert.ok(Array.isArray(SUPPORTED_LANGUAGES) && SUPPORTED_LANGUAGES.length >= 11);
  for (const lang of SUPPORTED_LANGUAGES) {
    const title = t('sheet_mantras_title', lang.code);
    assert.ok(title && title !== 'sheet_mantras_title', `Missing translation for ${lang.code}`);
  }
  assert.equal(formatNumber(108, 'en'), '108');

  // mantras.js: built-in mantras, materials, themes, helpers
  assert.ok(Array.isArray(BUILT_IN_MANTRAS) && BUILT_IN_MANTRAS.length >= 10);
  const ids = new Set();
  for (const m of BUILT_IN_MANTRAS) {
    assert.ok(m.id, 'Every mantra must have an id');
    assert.ok(!ids.has(m.id), `Duplicate mantra id: ${m.id}`);
    assert.ok(m.scripts?.devanagari && m.scripts?.iast, `Mantra ${m.id} missing scripts`);
    ids.add(m.id);
  }
  assert.ok(Object.keys(BEAD_MATERIALS).length >= 5);
  assert.ok(Object.keys(THEMES).length >= 4);
  assert.equal(getMantraById('shiva').id, 'shiva');
  assert.equal(getAllMantras([]).length, BUILT_IN_MANTRAS.length);
});

test('edge cases: undo across mala boundary & empty stack', () => {
  installMemoryStorage();
  const s = createInitialState();
  // Empty stack undo is a safe no-op
  const emptyRes = undoChant(s);
  assert.equal(emptyRes.undone, false);
  assert.equal(s.currentBead, 0);

  // Advance to 107, then 108 (mala completes -> currentBead wraps to 0)
  for (let i = 0; i < 108; i++) recordChant(s, 1);
  assert.equal(s.currentBead, 0);
  assert.equal(s.totals.lifetimeMalas, 1);
  assert.equal(s.totals.lifetimeJaps, 108);

  // Undo across mala boundary restores bead 107 and decrements mala count
  const u = undoChant(s);
  assert.equal(u.undone, true);
  assert.equal(s.currentBead, 107);
  assert.equal(s.totals.lifetimeMalas, 0);
  assert.equal(s.totals.lifetimeJaps, 107);
});

test('edge cases: mid-mala malaLength change + undo & resetCurrentMala + undo', () => {
  installMemoryStorage();
  const s = createInitialState();
  for (let i = 0; i < 40; i++) recordChant(s, 1);
  assert.equal(s.currentBead, 40);

  // Shrink malaLength to 27 mid-mala and undo: prevBead must clamp to < 27
  s.settings.malaLength = 27;
  const u = undoChant(s);
  assert.equal(u.undone, true);
  assert.ok(s.currentBead < 27 && s.currentBead >= 0, 'Clamped bead must stay within new malaLength');

  // resetCurrentMala clears undoStack so subsequent undo is a no-op
  recordChant(s, 1);
  resetCurrentMala(s);
  assert.equal(s.currentBead, 0);
  assert.equal(s.undoStack.length, 0);
  assert.equal(undoChant(s).undone, false);
});

test('edge cases: resetAllData() clears storage and restores clean 0-count state', () => {
  installMemoryStorage();
  const s = createInitialState();
  recordChant(s, 5);
  addCustomMantra(s, { devanagari: 'ॐ श्रीं नमः', iast: 'Om Shreem Namah' });
  assert.equal(s.totals.lifetimeJaps, 5);
  assert.equal(s.customMantras.length, 1);

  const fresh = resetAllData();
  assert.equal(fresh.currentBead, 0);
  assert.equal(fresh.totals.lifetimeJaps, 0);
  assert.equal(fresh.totals.lifetimeMalas, 0);
  assert.deepEqual(fresh.daily, {});
  assert.deepEqual(fresh.customMantras, []);
});

test('edge cases: corrupted localStorage & malformed importStateJson payloads', () => {
  installMemoryStorage();
  // Corrupted JSON in localStorage falls back cleanly
  globalThis.localStorage.setItem(STORAGE_KEY, '{not-valid-json');
  const recovered = loadState();
  assert.equal(recovered.currentBead, 0);
  assert.equal(recovered.settings.volume, 0.75);

  // Reject array & null in importStateJson
  assert.throws(() => importStateJson('[]'));
  assert.throws(() => importStateJson('null'));
  assert.throws(() => importStateJson('{"state":[]}'));

  // Malformed nested fields are sanitized safely
  const messy = JSON.stringify({
    state: {
      settings: { volume: 'bad', malaLength: 999, minTapDebounceMs: 'NaN', autoChantBpm: null, dailySankalpaMalas: -5 },
      totals: { lifetimeJaps: 'oops', lifetimeMalas: -3 },
      daily: { 'not-a-date': { japs: 10 }, '2026-12-08': 'corrupt', '2026-12-07': { japs: 108, malas: 1, byMuhurta: { brahma: 'bad' } } },
      byMantra: [],
      customMantras: [null, { id: '' }, { id: 'ok1', scripts: { devanagari: 'ॐ' } }],
    },
  });
  const sanitized = importStateJson(messy);
  assert.equal(sanitized.settings.volume, 0.75);
  assert.equal(sanitized.settings.malaLength, 108);
  assert.equal(sanitized.settings.minTapDebounceMs, 120);
  assert.equal(sanitized.settings.autoChantBpm, 40);
  assert.equal(sanitized.settings.dailySankalpaMalas, 1);
  assert.equal(sanitized.totals.lifetimeJaps, 0);
  assert.equal(sanitized.totals.lifetimeMalas, 0);
  assert.equal(sanitized.daily['not-a-date'], undefined);
  assert.equal(sanitized.daily['2026-12-08'], undefined);
  assert.equal(sanitized.daily['2026-12-07'].japs, 108);
  assert.equal(sanitized.daily['2026-12-07'].byMuhurta.brahma, 0);
  assert.deepEqual(sanitized.byMantra, {});
  assert.equal(sanitized.customMantras.length, 1);
  assert.equal(sanitized.customMantras[0].id, 'ok1');
});

test('edge cases: empty-history analytics & CSV generation', () => {
  installMemoryStorage();
  const s = createInitialState();
  const sum = computeSummary(s, 30, 'all', new Date(2026, 11, 8, 12, 0, 0));
  assert.equal(sum.todayJaps, 0);
  assert.equal(sum.todayMalas, 0);
  assert.equal(sum.currentStreak, 0);
  assert.equal(sum.longestStreak, 0);
  assert.equal(sum.lifetimeJaps, 0);
  assert.equal(sum.dailyAvg, 0);
  assert.equal(sum.peakDay, null);
  assert.deepEqual(sum.mantraBreakdown, []);

  const csv = generateCsvReport(s, BUILT_IN_MANTRAS);
  const lines = csv.trim().split(/\r?\n/);
  assert.equal(lines.length, 1, 'Empty history CSV should contain only the header row');
});

test('edge cases: midnight rollover (23:59 -> 00:01 nishitha)', () => {
  installMemoryStorage();
  const s = createInitialState();
  const lateNight = new Date(2026, 11, 8, 23, 59, 0);
  const afterMidnight = new Date(2026, 11, 9, 0, 1, 0);

  const r1 = recordChant(s, 1, lateNight);
  const r2 = recordChant(s, 1, afterMidnight);

  assert.equal(r1.isoDate, '2026-12-08');
  assert.equal(r1.muhurta, 'nishitha');
  assert.equal(r2.isoDate, '2026-12-09');
  assert.equal(r2.muhurta, 'nishitha');
  assert.equal(s.daily['2026-12-08'].japs, 1);
  assert.equal(s.daily['2026-12-09'].japs, 1);
});

test('edge cases: deleting active custom mantra & MAX_UNDO_STACK eviction', () => {
  installMemoryStorage();
  const s = createInitialState();
  const { mantra } = addCustomMantra(s, { devanagari: 'ॐ ह्रीं नमः', iast: 'Om Hreem Namah' });
  s.activeMantraId = mantra.id;
  deleteCustomMantra(s, mantra.id);
  assert.equal(s.activeMantraId, 'ram', 'Deleting active custom mantra must fall back to default ram');

  // Record 75 chants (> MAX_UNDO_STACK of 60) and verify stack caps at 60
  for (let i = 0; i < 75; i++) recordChant(s, 1);
  assert.equal(s.undoStack.length, 60);
  flushSaveState(s);
});

test('storage I/O: scheduleSaveState debounces rapid calls, flushSaveState writes immediately, and mala completion flushes synchronously', async () => {
  let setItemCount = 0;
  const store = new Map();
  globalThis.localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { setItemCount += 1; store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); },
  };

  const s = createInitialState();
  s.settings.malaLength = 27;

  // 1. Rapid scheduleSaveState calls coalesce into a single write after delay
  scheduleSaveState(s, 40);
  scheduleSaveState(s, 40);
  scheduleSaveState(s, 40);
  assert.equal(setItemCount, 0, 'Debounced saves must not write synchronously');

  await new Promise((resolve) => setTimeout(resolve, 75));
  assert.equal(setItemCount, 1, 'Rapid debounced saves should coalesce into 1 write');

  // 2. flushSaveState cancels pending timer and writes immediately
  s.currentBead = 5;
  scheduleSaveState(s, 500);
  assert.equal(setItemCount, 1);
  flushSaveState(s);
  assert.equal(setItemCount, 2, 'flushSaveState must persist immediately');
  assert.equal(JSON.parse(store.get(STORAGE_KEY)).currentBead, 5);

  // 3. Normal recordChant defers write; completing a mala flushes synchronously
  const s2 = createInitialState();
  s2.settings.malaLength = 27;
  setItemCount = 0;
  recordChant(s2, 26);
  assert.equal(setItemCount, 0, 'Normal chant tap should defer persistence');
  recordChant(s2, 1);
  assert.equal(setItemCount, 1, 'Completing a mala must flush synchronously');
  assert.equal(JSON.parse(store.get(STORAGE_KEY)).totals.lifetimeMalas, 1);
});

test('audio/credits.json schema, file existence, and zero external URL literals', () => {
  const creditsPath = path.join(ROOT, 'www', 'audio', 'credits.json');
  const raw = fs.readFileSync(creditsPath, 'utf8');
  assert.equal(/https?:\/\//i.test(raw), false, 'credits.json must use scheme-less sourceDisplay');
  const data = JSON.parse(raw);
  assert.ok(Array.isArray(data.assets) && data.assets.length >= 6);
  const allowedLicenses = new Set(['CC0 1.0', 'CC-BY 4.0', 'CC BY 3.0', 'CC BY-SA 4.0', 'Free Art License', 'Original', 'MIT']);
  for (const asset of data.assets) {
    assert.ok(asset.title && asset.artist && asset.file && asset.sourceDisplay);
    assert.ok(allowedLicenses.has(asset.license), `Unexpected license: ${asset.license}`);
    assert.ok(fs.existsSync(path.join(ROOT, 'www', asset.file)), `Missing asset file: ${asset.file}`);
  }
});

test('SacredAudioEngine exposes all tap and BG methods (playBellTap, playBowlTap, playOmChant, setDrone)', async () => {
  const { SacredAudioEngine } = await import('../www/js/audio-engine.js');
  const eng = new SacredAudioEngine();
  for (const fn of ['playBead', 'playBellTap', 'playBowlTap', 'playQuarterChime', 'playMalaComplete', 'playOmChant', 'setDrone', 'preloadDefaults']) {
    assert.equal(typeof eng[fn], 'function', `Missing SacredAudioEngine.${fn}`);
  }
  eng.destroy();
});
