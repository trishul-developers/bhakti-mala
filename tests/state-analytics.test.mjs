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
  exportStateJson,
  importStateJson,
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
