#!/usr/bin/env node
/**
 * Static offline & zero-permission integrity audit for Bhakti Mala.
 * Verifies:
 *  1. Zero external http:// or https:// CDN/network links in www/
 *  2. Zero <uses-permission> tags in android/app/src/main/AndroidManifest.xml
 *  3. Zero hardcoded ISO dates (e.g. demo/mock dates) in www/js/
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const errors = [];

const ALLOWED_URLS = [
  'http://www.w3.org/2000/svg',
  'https://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
  'https://appassets.androidplatform.net'
];

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (!exts || exts.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

// 1. Audit www/ for external http(s) URLs
const wwwDir = path.join(ROOT, 'www');
const webExts = new Set(['.html', '.css', '.js', '.mjs', '.json', '.webmanifest', '.svg']);
const urlRegex = /https?:\/\/[^\s"'`)<>]+/gi;

if (fs.existsSync(wwwDir)) {
  const webFiles = walkFiles(wwwDir, webExts);
  for (const file of webFiles) {
    const rel = path.relative(ROOT, file);
    const content = fs.readFileSync(file, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const matches = line.match(urlRegex);
      if (!matches) return;
      for (const m of matches) {
        const cleaned = m.replace(/[;,.)]+$/, '');
        const allowed = ALLOWED_URLS.some((prefix) => cleaned.startsWith(prefix));
        if (!allowed) {
          errors.push(`External URL found in ${rel}:${idx + 1} -> ${cleaned}`);
        }
      }
    });
  }
} else {
  console.log('Note: www/ directory not present; skipping www/ external URL scan.');
}

// 2. Audit AndroidManifest.xml for ZERO <uses-permission> tags
const manifestPath = path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  errors.push('Missing android/app/src/main/AndroidManifest.xml');
} else {
  const manifestText = fs.readFileSync(manifestPath, 'utf8');
  // Strip XML comments before scanning
  const stripped = manifestText.replace(/<!--[\s\S]*?-->/g, '');
  const permMatches = stripped.match(/<uses-permission\b[^>]*>/gi);
  if (permMatches && permMatches.length > 0) {
    errors.push(
      `AndroidManifest.xml must declare ZERO <uses-permission> tags, found ${permMatches.length}: ${permMatches.join(', ')}`
    );
  }
}

// 3. Audit www/js/ for hardcoded ISO dates (YYYY-MM-DD)
const jsDir = path.join(ROOT, 'www', 'js');
const isoDateRegex = /['"]20\d{2}-\d{2}-\d{2}['"]/g;
if (fs.existsSync(jsDir)) {
  const jsFiles = walkFiles(jsDir, new Set(['.js', '.mjs']));
  for (const file of jsFiles) {
    const rel = path.relative(ROOT, file);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      const matches = line.match(isoDateRegex);
      if (matches) {
        errors.push(`Hardcoded ISO date literal in ${rel}:${idx + 1} -> ${matches.join(', ')}`);
      }
    });
  }
}

if (errors.length > 0) {
  console.error('Offline & privacy audit FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Offline & zero-permission audit PASSED.');
