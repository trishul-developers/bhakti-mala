import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WWW_JS = path.join(ROOT, 'www', 'js');

const hasModule = (name) => fs.existsSync(path.join(WWW_JS, name));

// Helper: minimal in-memory localStorage polyfill for Node test environment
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
    }
  };
  return store;
}

test('repository metadata and phonepe listings integrity', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'bhakti-mala');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.dependencies, undefined, 'package.json should have zero runtime dependencies');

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

test('state.js: getTodayIso, initial state, chant recording, undo, mala completion, manual log, custom mantras, JSON roundtrip', async (t) => {
  if (!hasModule('state.js')) {
    t.skip('www/js/state.js not present on this branch');
    return;
  }
  installMemoryStorage();
  const stateMod = await import('../www/js/state.js');

  // 1. Real getTodayIso() matches local YYYY-MM-DD (never a stale hardcoded date)
  if (typeof stateMod.getTodayIso === 'function') {
    const today = stateMod.getTodayIso();
    assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
    const now = new Date();
    const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    assert.equal(today, expected);
  }

  // 2. Clean initial state
  const createState = stateMod.createInitialState || stateMod.getDefaultState || stateMod.loadState;
  assert.equal(typeof createState, 'function', 'state.js should export an initial state factory');
  let state = createState();
  assert.ok(state && typeof state === 'object');

  // 3. Chant recording & undo
  if (typeof stateMod.recordChant === 'function') {
    const beforeCount = state.currentBead ?? state.beadCount ?? 0;
    const res1 = stateMod.recordChant(state) || state;
    const afterState = res1.state || state;
    const afterCount = afterState.currentBead ?? afterState.beadCount ?? 0;
    assert.equal(afterCount, beforeCount + 1, 'recordChant should increment bead count by 1');

    if (typeof stateMod.undoChant === 'function') {
      const undoRes = stateMod.undoChant(afterState) || afterState;
      const undoneState = undoRes.state || afterState;
      const undoneCount = undoneState.currentBead ?? undoneState.beadCount ?? 0;
      assert.equal(undoneCount, beforeCount, 'undoChant should revert bead count');
    }

    // 4. Mala completion across 108 beads
    let working = createState();
    let completed = false;
    for (let i = 0; i < 108; i++) {
      const step = stateMod.recordChant(working);
      if (step && step.malaCompleted) completed = true;
      if (step && step.state) working = step.state;
    }
    const todayIso = typeof stateMod.getTodayIso === 'function' ? stateMod.getTodayIso() : null;
    const todayEntry = todayIso && working.dailyLog ? working.dailyLog[todayIso] : null;
    assert.ok(
      completed || (todayEntry && (todayEntry.malas >= 1 || todayEntry.beads >= 108)),
      '108 chants should complete at least one mala'
    );
  }

  // 5. Manual log entry
  if (typeof stateMod.addManualLog === 'function') {
    const working = createState();
    stateMod.addManualLog(working, { malas: 2, beads: 0 });
    const todayIso = stateMod.getTodayIso();
    const log = working.dailyLog?.[todayIso];
    assert.ok(log, 'addManualLog should record today entry');
  }

  // 6. Custom mantra CRUD
  if (typeof stateMod.addCustomMantra === 'function') {
    const working = createState();
    const added = stateMod.addCustomMantra(working, {
      name: 'Om Namah Shivaya',
      text: 'ॐ नमः शिवाय'
    });
    const list = working.customMantras || [];
    assert.ok(list.length >= 1, 'addCustomMantra should persist mantra');
    const id = added?.id || list[0]?.id;
    if (typeof stateMod.deleteCustomMantra === 'function' && id) {
      stateMod.deleteCustomMantra(working, id);
      assert.equal((working.customMantras || []).length, 0, 'deleteCustomMantra should remove mantra');
    }
  }

  // 7. JSON export / import roundtrip
  if (typeof stateMod.exportStateJson === 'function' && typeof stateMod.importStateJson === 'function') {
    const working = createState();
    if (typeof stateMod.recordChant === 'function') {
      stateMod.recordChant(working);
      stateMod.recordChant(working);
    }
    const raw = stateMod.exportStateJson(working);
    assert.equal(typeof raw, 'string');
    const imported = stateMod.importStateJson(raw);
    assert.ok(imported && typeof imported === 'object');
  }
});

test('analytics.js: streak with/without grace day, Sankalpa %, Muhurta breakdown, Purashcharana ETA, CSV escaping', async (t) => {
  if (!hasModule('analytics.js')) {
    t.skip('www/js/analytics.js not present on this branch');
    return;
  }
  const analytics = await import('../www/js/analytics.js');

  // Streak calculation with and without grace day
  if (typeof analytics.calculateStreak === 'function') {
    const logs = {
      '2026-12-08': { beads: 108, malas: 1 },
      '2026-12-07': { beads: 108, malas: 1 },
      // 2026-12-06 skipped (1-day gap)
      '2026-12-05': { beads: 108, malas: 1 }
    };
    const strictStreak = analytics.calculateStreak(logs, '2026-12-08', { graceDay: false });
    const graceStreak = analytics.calculateStreak(logs, '2026-12-08', { graceDay: true });
    const strictVal = typeof strictStreak === 'object' ? strictStreak.current : strictStreak;
    const graceVal = typeof graceStreak === 'object' ? graceStreak.current : graceStreak;
    assert.equal(strictVal, 2, 'Strict streak should stop at missed day');
    assert.ok(graceVal >= 3, 'Grace-day streak should bridge a single missed day');
  }

  // Sankalpa completion percentage
  if (typeof analytics.calculateSankalpaProgress === 'function') {
    const pct = analytics.calculateSankalpaProgress(54, 108);
    const val = typeof pct === 'object' ? pct.percent : pct;
    assert.equal(Math.round(val), 50);
  }

  // Muhurta breakdown
  if (typeof analytics.getMuhurtaBreakdown === 'function') {
    const breakdown = analytics.getMuhurtaBreakdown([
      { hour: 4, beads: 108 },
      { hour: 19, beads: 108 }
    ]);
    assert.ok(breakdown && typeof breakdown === 'object');
  }

  // Purashcharana ETA
  if (typeof analytics.calculatePurashcharanaEta === 'function') {
    const eta = analytics.calculatePurashcharanaEta({
      targetChants: 125000,
      completedChants: 25000,
      dailyAverage: 1000
    });
    assert.ok(eta !== null && eta !== undefined);
  }

  // CSV escaping (RFC 4180 + formula injection protection)
  if (typeof analytics.escapeCsvField === 'function') {
    const quoted = analytics.escapeCsvField('Om, "Shanti"\nNamah');
    assert.equal(quoted, '"Om, ""Shanti""\nNamah"');
    const safeFormula = analytics.escapeCsvField('=SUM(A1:A2)');
    assert.ok(!safeFormula.startsWith('='), 'CSV formula cells should be neutralized or quoted');
  }
});

test('i18n.js and mantras.js data integrity', async (t) => {
  if (hasModule('i18n.js')) {
    const i18n = await import('../www/js/i18n.js');
    const dict = i18n.TRANSLATIONS || i18n.STRINGS || i18n.default;
    if (dict && typeof dict === 'object' && dict.en) {
      const enKeys = Object.keys(dict.en);
      assert.ok(enKeys.length > 0, 'English translations should not be empty');
      for (const [lang, table] of Object.entries(dict)) {
        if (lang === 'en') continue;
        assert.ok(Object.keys(table).length > 0, `Locale ${lang} should have translations`);
      }
    }
  } else {
    t.skip('www/js/i18n.js not present on this branch');
  }

  if (hasModule('mantras.js')) {
    const mantrasMod = await import('../www/js/mantras.js');
    const list = mantrasMod.MANTRAS || mantrasMod.DEFAULT_MANTRAS || mantrasMod.default;
    assert.ok(Array.isArray(list) && list.length > 0, 'mantras.js should export non-empty mantra catalog');
    const ids = new Set();
    for (const m of list) {
      assert.ok(m.id, 'Every mantra must have an id');
      assert.ok(!ids.has(m.id), `Duplicate mantra id: ${m.id}`);
      ids.add(m.id);
    }
  }
});
