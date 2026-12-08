#!/usr/bin/env node
/**
 * Zero-dependency 4x supersampled PNG icon generator for Bhakti Mala.
 * Generates PWA icons, store icon, and Android mipmap launcher icons
 * using pure Node.js (`node:zlib`, `node:fs`, `node:path`).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Precompute CRC32 table for PNG chunk encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcBuf), 0);
  return Buffer.concat([len, typeBytes, data, crc]);
}

function encodePngRgba(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Evaluate sacred Bhakti Mala emblem at normalized coordinates (u, v) in [-1, 1]
// scale adjusts padding (e.g. maskable safe zone vs full icon)
function samplePixel(u, v, circularMask, motifScale) {
  let alpha = 1.0;
  const distCenter = Math.hypot(u, v);

  if (circularMask) {
    if (distCenter > 1.0) {
      return [0, 0, 0, 0];
    }
    if (distCenter > 0.985) {
      alpha = clamp01((1.0 - distCenter) / 0.015);
    }
  }

  // Sacred maroon radial backdrop (#4A1B24 center -> #2D1116 mid -> #17080B edge)
  const bgT = clamp01(distCenter / 1.25);
  let r = lerp(74, 23, bgT);
  let g = lerp(27, 8, bgT);
  let b = lerp(36, 11, bgT);

  // Subtle warm temple aura behind flame
  const auraDist = Math.hypot(u, v + 0.14);
  const aura = Math.exp(-auraDist * auraDist * 4.2) * 0.24;
  r = lerp(r, 236, aura);
  g = lerp(g, 178, aura);
  b = lerp(b, 64, aura);

  // Subtle antique gold outer halo ring
  const ringDist = Math.abs(distCenter - 0.84);
  if (ringDist < 0.016) {
    const rt = (1.0 - ringDist / 0.016) * 0.28;
    r = lerp(r, 212, rt);
    g = lerp(g, 175, rt);
    b = lerp(b, 55, rt);
  }

  // Transform into motif space
  const x = u / motifScale;
  const y = v / motifScale;

  // 1. Curved golden mala thread arc passing through the 3 beads
  const arcCy = 0.06;
  const arcR = 0.44;
  const arcDist = Math.hypot(x, y - arcCy);
  if (y > 0.08 && Math.abs(arcDist - arcR) < 0.024 && Math.abs(x) < 0.45) {
    const t = 1.0 - Math.abs(arcDist - arcR) / 0.024;
    r = lerp(r, 178, t * 0.9);
    g = lerp(g, 134, t * 0.9);
    b = lerp(b, 48, t * 0.9);
  }

  // Helper to shade a 3D golden mala bead
  const drawBead = (bx, by, br, isSumeru) => {
    const dx = x - bx;
    const dy = y - by;
    const d = Math.hypot(dx, dy);
    if (d <= br) {
      const nx = dx / br;
      const ny = dy / br;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      // Light from top-left
      const diff = clamp01(nx * -0.42 + ny * -0.52 + nz * 0.74);
      const spec = Math.pow(clamp01(nx * -0.35 + ny * -0.45 + nz * 0.82), 14);
      const baseR = isSumeru ? 228 : 212;
      const baseG = isSumeru ? 186 : 168;
      const baseB = isSumeru ? 72 : 52;
      const shade = 0.42 + 0.58 * diff;
      r = Math.min(255, baseR * shade + spec * 125);
      g = Math.min(255, baseG * shade + spec * 115);
      b = Math.min(255, baseB * shade + spec * 75);
      return true;
    }
    return false;
  };

  // Left, Right, and Center Sumeru beads
  drawBead(-0.37, 0.25, 0.125, false);
  drawBead(0.37, 0.25, 0.125, false);
  drawBead(0.0, 0.43, 0.168, true);

  // 2. Antique gold Sumeru crown cap above center bead (y in [0.18, 0.27])
  if (y >= 0.18 && y <= 0.265) {
    const t = (y - 0.18) / 0.085;
    const halfW = lerp(0.075, 0.125, t);
    if (Math.abs(x) <= halfW) {
      const grad = 0.78 + 0.22 * (1.0 - Math.abs(x) / halfW);
      r = 205 * grad;
      g = 158 * grad;
      b = 52 * grad;
    }
  }

  // 3. Minimalist lotus base petals fanning out above Sumeru crown
  if (y >= 0.01 && y <= 0.175) {
    const ax = Math.abs(x);
    const petalY = 0.165 - Math.sin(clamp01((ax - 0.01) / 0.30) * Math.PI * 0.65) * 0.13;
    const petalHalfThick = 0.036 * (1.0 - clamp01(ax / 0.32));
    if (ax >= 0.02 && ax <= 0.31 && Math.abs(y - petalY) <= petalHalfThick) {
      r = 216;
      g = 169;
      b = 62;
    }
  }

  // 4. Sacred diya flame rising above lotus (y in [-0.52, 0.15])
  if (y >= -0.52 && y <= 0.15) {
    const fy = (y - (-0.52)) / 0.67; // 0 at tip, 1 at base
    const flameHalfW = 0.175 * Math.pow(fy, 0.72) * Math.pow(1.0 - fy, 0.46) * 2.15;
    if (Math.abs(x) <= flameHalfW) {
      const radial = Math.abs(x) / (flameHalfW + 1e-6);
      // Outer amber-gold flame
      r = lerp(252, 232, radial);
      g = lerp(208, 146, radial);
      b = lerp(92, 34, radial);

      // Inner luminous ivory-gold core
      if (y >= -0.32 && y <= 0.10) {
        const cy = (y - (-0.32)) / 0.42;
        const coreHalfW = 0.095 * Math.pow(cy, 0.72) * Math.pow(1.0 - cy, 0.48) * 2.1;
        if (Math.abs(x) <= coreHalfW) {
          const cr = Math.abs(x) / (coreHalfW + 1e-6);
          r = lerp(255, 252, cr);
          g = lerp(248, 224, cr);
          b = lerp(218, 138, cr);
        }
      }
    }
  }

  return [r, g, b, alpha * 255];
}

function renderIconPng(size, { circular = false, motifScale = 0.86 } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const offsets = [0.125, 0.375, 0.625, 0.875]; // 4x4 supersampling

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;

      for (let oy = 0; oy < 4; oy++) {
        const v = ((py + offsets[oy]) / size) * 2 - 1;
        for (let ox = 0; ox < 4; ox++) {
          const u = ((px + offsets[ox]) / size) * 2 - 1;
          const [r, g, b, a] = samplePixel(u, v, circular, motifScale);
          sr += r * (a / 255);
          sg += g * (a / 255);
          sb += b * (a / 255);
          sa += a;
        }
      }

      const idx = (py * size + px) * 4;
      const avgA = sa / 16;
      if (avgA > 0.5) {
        const inv = 16 / (sa / 255);
        rgba[idx] = Math.round(clamp01((sr * inv) / (16 * 255)) * 255);
        rgba[idx + 1] = Math.round(clamp01((sg * inv) / (16 * 255)) * 255);
        rgba[idx + 2] = Math.round(clamp01((sb * inv) / (16 * 255)) * 255);
        rgba[idx + 3] = Math.round(avgA);
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }

  return encodePngRgba(size, size, rgba);
}

const TARGETS = [
  // PWA & Web icons
  { relPath: 'www/icons/icon-192.png', size: 192, circular: false, motifScale: 0.88 },
  { relPath: 'www/icons/icon-512.png', size: 512, circular: false, motifScale: 0.88 },
  { relPath: 'www/icons/icon-maskable-512.png', size: 512, circular: false, motifScale: 0.72 },
  { relPath: 'www/icons/apple-touch-icon-180.png', size: 180, circular: false, motifScale: 0.88 },
  // Store icon
  { relPath: 'store-assets/icon-512.png', size: 512, circular: false, motifScale: 0.88 },
  // Android legacy / fallback mipmap icons
  { relPath: 'android/app/src/main/res/mipmap-mdpi/ic_launcher.png', size: 48, circular: false, motifScale: 0.88 },
  { relPath: 'android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png', size: 48, circular: true, motifScale: 0.84 },
  { relPath: 'android/app/src/main/res/mipmap-hdpi/ic_launcher.png', size: 72, circular: false, motifScale: 0.88 },
  { relPath: 'android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png', size: 72, circular: true, motifScale: 0.84 },
  { relPath: 'android/app/src/main/res/mipmap-xhdpi/ic_launcher.png', size: 96, circular: false, motifScale: 0.88 },
  { relPath: 'android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png', size: 96, circular: true, motifScale: 0.84 },
  { relPath: 'android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png', size: 144, circular: false, motifScale: 0.88 },
  { relPath: 'android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png', size: 144, circular: true, motifScale: 0.84 },
  { relPath: 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png', size: 192, circular: false, motifScale: 0.88 },
  { relPath: 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png', size: 192, circular: true, motifScale: 0.84 }
];

const cache = new Map();

for (const target of TARGETS) {
  const key = `${target.size}:${target.circular}:${target.motifScale}`;
  let png = cache.get(key);
  if (!png) {
    png = renderIconPng(target.size, target);
    cache.set(key, png);
  }
  const absPath = path.join(ROOT, target.relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, png);
  console.log(`Generated ${target.relPath} (${target.size}x${target.size}, ${png.length} bytes)`);
}

console.log(`Done: generated ${TARGETS.length} icon assets.`);
