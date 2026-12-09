#!/usr/bin/env node
/**
 * Atomic SemVer version bumper for Bhakti Mala.
 * Updates package.json and www/sw.js cache version in lockstep.
 *
 * Usage:
 *   npm run set-version -- 1.1.0
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const newVersion = process.argv[2]?.trim();
if (!newVersion || !/^\d+\.\d+\.\d+$/.test(newVersion)) {
  console.error('Usage: node scripts/set-version.mjs <major.minor.patch>');
  process.exit(1);
}

const [major, minor, patch] = newVersion.split('.').map(Number);
const versionCode = major * 1_000_000 + minor * 1_000 + patch;

// 1. Update package.json
const pkgPath = path.join(ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const prevVersion = pkg.version;
pkg.version = newVersion;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
console.log(`Updated package.json: ${prevVersion} -> ${newVersion} (Android versionCode: ${versionCode})`);

// 2. Update www/sw.js if present
const swPath = path.join(ROOT, 'www', 'sw.js');
if (fs.existsSync(swPath)) {
  const original = fs.readFileSync(swPath, 'utf8');
  let updated = original.replace(
    /(bhakti-mala-v)(\d+\.\d+\.\d+)/g,
    `$1${newVersion}`
  );
  updated = updated.replace(
    /(APP_VERSION\s*=\s*['"])(\d+\.\d+\.\d+)(['"])/g,
    `$1${newVersion}$3`
  );
  if (updated !== original) {
    fs.writeFileSync(swPath, updated, 'utf8');
    console.log(`Updated www/sw.js cache version -> v${newVersion}`);
  } else {
    console.warn('Warning: www/sw.js exists but no version token was matched.');
  }
} else {
  console.log('Note: www/sw.js not found yet; skipped service worker update.');
}
