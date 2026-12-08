#!/usr/bin/env node
/**
 * PhonePe Indus Appstore metadata validator & sync utility for Bhakti Mala.
 *
 * Usage:
 *   node scripts/sync-phonepe-metadata.mjs --validate-only
 *   node scripts/sync-phonepe-metadata.mjs [--cancel-in-review]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const METADATA_PATH = path.join(ROOT, 'store-assets', 'phonepe-metadata.json');

const LIMITS = {
  title: 30,
  shortDescription: 80,
  fullDescription: 4000,
  releaseNotes: 500
};

const REQUIRED_LANGUAGES = ['en', 'hi', 'kn', 'ta', 'te', 'ml', 'mr', 'gu', 'bn', 'pa', 'or', 'as'];

const args = new Set(process.argv.slice(2));
const validateOnly = args.has('--validate-only');
const cancelInReview = args.has('--cancel-in-review');

function validateMetadata(meta) {
  const errors = [];

  if (!meta || typeof meta !== 'object') {
    return ['Metadata root must be a JSON object'];
  }
  if (meta.packageName !== 'com.trishul.bhaktimala') {
    errors.push(`Expected packageName "com.trishul.bhaktimala", got "${meta.packageName}"`);
  }
  if (!meta.listings || typeof meta.listings !== 'object') {
    errors.push('Missing "listings" object');
    return errors;
  }

  for (const lang of REQUIRED_LANGUAGES) {
    if (!meta.listings[lang]) {
      errors.push(`Missing required language listing: "${lang}"`);
    }
  }

  for (const [lang, listing] of Object.entries(meta.listings)) {
    for (const [field, maxLen] of Object.entries(LIMITS)) {
      const value = listing[field];
      if (typeof value !== 'string' || value.trim().length === 0) {
        errors.push(`[${lang}] Missing or empty "${field}"`);
        continue;
      }
      const len = [...value].length; // Unicode code point length
      if (len > maxLen) {
        errors.push(`[${lang}] "${field}" length ${len} exceeds limit of ${maxLen}`);
      }
    }
  }

  return errors;
}

async function main() {
  if (!fs.existsSync(METADATA_PATH)) {
    console.error(`Metadata file not found: ${METADATA_PATH}`);
    process.exit(1);
  }

  const meta = JSON.parse(fs.readFileSync(METADATA_PATH, 'utf8'));
  const errors = validateMetadata(meta);
  if (errors.length > 0) {
    console.error('PhonePe metadata validation FAILED:');
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const langCount = Object.keys(meta.listings).length;
  console.log(`PhonePe metadata validation PASSED (${langCount} languages, package ${meta.packageName}).`);

  if (validateOnly) {
    return;
  }

  const apiToken = process.env.PHONEPE_APPSTORE_API_TOKEN;
  const apiBase = (process.env.PHONEPE_APPSTORE_API_BASE || 'https://developer-api.indusappstore.com').replace(/\/+$/, '');

  if (!apiToken) {
    console.error('PHONEPE_APPSTORE_API_TOKEN is not set. Run with --validate-only for local verification.');
    process.exit(1);
  }

  const headers = {
    Authorization: `Bearer ${apiToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };

  if (cancelInReview) {
    console.log(`Cancelling in-review submission for ${meta.packageName}...`);
    const cancelRes = await fetch(
      `${apiBase}/v1/apps/${encodeURIComponent(meta.packageName)}/submissions/cancel`,
      { method: 'POST', headers }
    );
    if (!cancelRes.ok && cancelRes.status !== 404) {
      const body = await cancelRes.text();
      console.error(`Cancel in-review failed (${cancelRes.status}): ${body}`);
      process.exit(1);
    }
    console.log(`Cancel in-review status: ${cancelRes.status}`);
  }

  console.log(`Syncing metadata for ${meta.packageName} (${langCount} locales)...`);
  const syncRes = await fetch(
    `${apiBase}/v1/apps/${encodeURIComponent(meta.packageName)}/metadata`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify(meta)
    }
  );

  if (!syncRes.ok) {
    const body = await syncRes.text();
    console.error(`Metadata sync failed (${syncRes.status}): ${body}`);
    process.exit(1);
  }

  console.log('PhonePe Appstore metadata synced successfully.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
