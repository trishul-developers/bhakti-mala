#!/usr/bin/env node
/**
 * Zero-dependency 4x supersampled PNG icon generator for Bhakti Mala.
 * Renders the Trishul Developers + Bhakti Mala fusion emblem (official Trishul
 * trident SVG geometry encircled by a 12-bead sacred japa mala ring & Sumeru
 * bead on a deep temple maroon/obsidian backdrop) matching ic_launcher_foreground.xml.
 * Uses pure Node.js (`node:zlib`, `node:fs`, `node:path`).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Official Trishul Developers brand trident path (viewBox 0 0 64 64)
// Sourced verbatim from trishul-developers/trishul-dev/public/favicon.svg
const TRISHUL_PATH_D =
  'M57 24.6C54 17.4 44.8 8.7 44.8 8.7s3 7.4.8 17.3l3.5-3s3.3 1.4 3.7 5c.5 4.4-2 10.6-2 10.6s-5.5-1.7-13.9-1.6l-3-19.6l7.2 4.7L32 2l-9 19.9l7.2-4.7l-3 19.6c-8.4-.1-13.9 1.6-13.9 1.6s-2.5-6.2-2-10.6c.4-3.5 3.7-5 3.7-5l3.5 3c-2.2-9.8.8-17.3.8-17.3S10 17.4 7 24.6C3.9 32 2 40.8 2 40.8l6.4 5.9s5.6-1.7 10-2c4.1-.3 8.9-.4 8.9-.4l-.6 8.7l5.3 9l5.3-9l-.6-8.7s4.8.1 8.9.4c4.3.3 10 2 10 2l6.4-5.9s-1.9-8.8-5-16.2Z';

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

// Parse an SVG path (M/L/C/S/Z, absolute & relative) into a flattened 2D polygon
function flattenSvgPath(d, curveSteps = 16) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  const pts = [];
  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let lastCtrlX = 0;
  let lastCtrlY = 0;
  let prevCmd = '';

  const readNum = () => parseFloat(tokens[idx++]);
  const isCmd = (tok) => /^[a-zA-Z]$/.test(tok);

  const pushCubic = (x0, y0, x1, y1, x2, y2, x3, y3) => {
    for (let i = 1; i <= curveSteps; i++) {
      const t = i / curveSteps;
      const mt = 1 - t;
      const x =
        mt * mt * mt * x0 +
        3 * mt * mt * t * x1 +
        3 * mt * t * t * x2 +
        t * t * t * x3;
      const y =
        mt * mt * mt * y0 +
        3 * mt * mt * t * y1 +
        3 * mt * t * t * y2 +
        t * t * t * y3;
      pts.push([x, y]);
    }
  };

  while (idx < tokens.length) {
    if (isCmd(tokens[idx])) {
      cmd = tokens[idx++];
    }

    if (cmd === 'M' || cmd === 'm') {
      const x = readNum() + (cmd === 'm' ? cx : 0);
      const y = readNum() + (cmd === 'm' ? cy : 0);
      cx = x;
      cy = y;
      startX = x;
      startY = y;
      pts.push([x, y]);
      prevCmd = cmd;
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      const x = readNum() + (cmd === 'l' ? cx : 0);
      const y = readNum() + (cmd === 'l' ? cy : 0);
      cx = x;
      cy = y;
      pts.push([x, y]);
      prevCmd = cmd;
    } else if (cmd === 'C' || cmd === 'c') {
      const rel = cmd === 'c';
      const x1 = readNum() + (rel ? cx : 0);
      const y1 = readNum() + (rel ? cy : 0);
      const x2 = readNum() + (rel ? cx : 0);
      const y2 = readNum() + (rel ? cy : 0);
      const x = readNum() + (rel ? cx : 0);
      const y = readNum() + (rel ? cy : 0);
      pushCubic(cx, cy, x1, y1, x2, y2, x, y);
      lastCtrlX = x2;
      lastCtrlY = y2;
      cx = x;
      cy = y;
      prevCmd = cmd;
    } else if (cmd === 'S' || cmd === 's') {
      const rel = cmd === 's';
      const hasPrevCubic =
        prevCmd === 'C' || prevCmd === 'c' || prevCmd === 'S' || prevCmd === 's';
      const x1 = hasPrevCubic ? 2 * cx - lastCtrlX : cx;
      const y1 = hasPrevCubic ? 2 * cy - lastCtrlY : cy;
      const x2 = readNum() + (rel ? cx : 0);
      const y2 = readNum() + (rel ? cy : 0);
      const x = readNum() + (rel ? cx : 0);
      const y = readNum() + (rel ? cy : 0);
      pushCubic(cx, cy, x1, y1, x2, y2, x, y);
      lastCtrlX = x2;
      lastCtrlY = y2;
      cx = x;
      cy = y;
      prevCmd = cmd;
    } else if (cmd === 'Z' || cmd === 'z') {
      if (pts.length > 0) {
        const last = pts[pts.length - 1];
        if (last[0] !== startX || last[1] !== startY) {
          pts.push([startX, startY]);
        }
      }
      cx = startX;
      cy = startY;
      prevCmd = cmd;
    }
  }

  return pts;
}

// Build a Y-bucketed edge accelerator for fast exact point-in-polygon tests
function buildPolygonIndex(pts, minY = 0, maxY = 64, buckets = 128) {
  const edges = [];
  let bbMinX = Infinity;
  let bbMaxX = -Infinity;
  let bbMinY = Infinity;
  let bbMaxY = -Infinity;

  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    if (x1 < bbMinX) bbMinX = x1;
    if (x1 > bbMaxX) bbMaxX = x1;
    if (y1 < bbMinY) bbMinY = y1;
    if (y1 > bbMaxY) bbMaxY = y1;
    if (y1 === y2) continue;
    const loY = y1 < y2 ? y1 : y2;
    const hiY = y1 < y2 ? y2 : y1;
    edges.push({ x1, y1, x2, y2, loY, hiY, invDy: 1 / (y2 - y1) });
  }

  const grid = Array.from({ length: buckets }, () => []);
  const scale = buckets / (maxY - minY);
  for (const e of edges) {
    const b0 = Math.max(0, Math.min(buckets - 1, Math.floor((e.loY - minY) * scale)));
    const b1 = Math.max(0, Math.min(buckets - 1, Math.floor((e.hiY - minY) * scale)));
    for (let b = b0; b <= b1; b++) {
      grid[b].push(e);
    }
  }

  return {
    bbMinX,
    bbMaxX,
    bbMinY,
    bbMaxY,
    contains(px, py) {
      if (px < bbMinX || px > bbMaxX || py < bbMinY || py > bbMaxY) return false;
      const b = Math.max(0, Math.min(buckets - 1, Math.floor((py - minY) * scale)));
      const list = grid[b];
      let inside = false;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if ((e.y1 > py) !== (e.y2 > py)) {
          const xInt = e.x1 + (py - e.y1) * (e.x2 - e.x1) * e.invDy;
          if (px < xInt) inside = !inside;
        }
      }
      return inside;
    }
  };
}

const TRISHUL_POLY = buildPolygonIndex(flattenSvgPath(TRISHUL_PATH_D, 18));

// Precompute the 12 mala bead positions in 108x108 adaptive-icon viewport space
// Matches ic_launcher_foreground.xml identically (R = 27.5 centered at 54,54)
const RING_R = 27.5;
const MALA_BEADS = [];
for (let i = 0; i < 12; i++) {
  const deg = i * 30;
  const rad = (deg * Math.PI) / 180;
  const bx = 54 + RING_R * Math.cos(rad);
  const by = 54 + RING_R * Math.sin(rad);
  const isSumeru = deg === 90;
  MALA_BEADS.push({ bx, by, br: isSumeru ? 4.3 : 3.1, isSumeru });
}

// Evaluate Trishul Developers + Bhakti Mala fusion icon at normalized (u, v) in [-1, 1]
// Maps into the same 108x108 adaptive viewport space as ic_launcher_foreground.xml.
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

  // Deep temple maroon / obsidian radial backdrop (#3B131C center -> #240B11 mid -> #120609 edge)
  const bgT = clamp01(distCenter / 1.25);
  let r = lerp(59, 18, bgT);
  let g = lerp(19, 6, bgT);
  let b = lerp(28, 9, bgT);

  // Subtle warm temple amber aura behind trident center
  const auraDist = Math.hypot(u, v + 0.03);
  const aura = Math.exp(-auraDist * auraDist * 4.5) * 0.24;
  r = lerp(r, 245, aura);
  g = lerp(g, 158, aura);
  b = lerp(b, 11, aura);

  // Map normalized [-1, 1] into 108x108 adaptive viewport space centered at (54, 54).
  // At motifScale = 1.0, full [-1, 1] spans [0, 108]; smaller motifScale adds safe padding.
  // For standard square icons (motifScale ~ 1.32), the 66dp safe zone fills ~81% of the square.
  const vx = 54 + (u * 54) / motifScale;
  const vy = 54 + (v * 54) / motifScale;

  // 1. Sacred antique-gold mala thread ring (R = 27.5, stroke 1.4)
  const ringDist = Math.abs(Math.hypot(vx - 54, vy - 54) - RING_R);
  if (ringDist < 0.85) {
    const rt = clamp01(1.0 - ringDist / 0.85);
    r = lerp(r, 166, rt * 0.92);
    g = lerp(g, 124, rt * 0.92);
    b = lerp(b, 46, rt * 0.92);
  }

  // 2. Antique gold Sumeru crown cap above 6 o'clock Sumeru bead (y in [74.8, 77.2])
  if (vy >= 74.8 && vy <= 77.2) {
    const t = (vy - 74.8) / 2.4;
    const halfW = lerp(2.0, 3.4, t);
    if (Math.abs(vx - 54) <= halfW) {
      const shade = 0.78 + 0.22 * (1.0 - Math.abs(vx - 54) / halfW);
      r = 201 * shade;
      g = 146 * shade;
      b = 42 * shade;
    }
  }

  // 3. 12-bead Bhakti Mala ring (11 rudraksha/gold beads + 1 larger 6 o'clock Sumeru bead)
  for (let i = 0; i < MALA_BEADS.length; i++) {
    const bead = MALA_BEADS[i];
    const dx = vx - bead.bx;
    const dy = vy - bead.by;
    const d2 = dx * dx + dy * dy;
    const br2 = bead.br * bead.br;
    if (d2 <= br2) {
      const nx = dx / bead.br;
      const ny = dy / bead.br;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const diff = clamp01(nx * -0.42 + ny * -0.52 + nz * 0.74);
      const spec = Math.pow(clamp01(nx * -0.35 + ny * -0.45 + nz * 0.82), 14);
      const baseR = bead.isSumeru ? 236 : 216;
      const baseG = bead.isSumeru ? 186 : 158;
      const baseB = bead.isSumeru ? 74 : 54;
      const shade = 0.42 + 0.58 * diff;
      r = Math.min(255, baseR * shade + spec * 130);
      g = Math.min(255, baseG * shade + spec * 118);
      b = Math.min(255, baseB * shade + spec * 78);
      break;
    }
  }

  // 4. Official Trishul Developers brand trident (scale 0.60, translate 34.8, 33.3)
  const tx = (vx - 34.8) / 0.60;
  const ty = (vy - 33.3) / 0.60;

  // Subtle drop shadow behind trident
  if (TRISHUL_POLY.contains(tx, ty - 1.35)) {
    r *= 0.58;
    g *= 0.58;
    b *= 0.58;
  }

  if (TRISHUL_POLY.contains(tx, ty)) {
    // Official vertical saffron-gold gradient (#FBBF24 -> #F59E0B -> #D97706)
    const gt = clamp01((ty - 2) / 60);
    if (gt < 0.48) {
      const k = gt / 0.48;
      r = lerp(251, 245, k);
      g = lerp(191, 158, k);
      b = lerp(36, 11, k);
    } else {
      const k = (gt - 0.48) / 0.52;
      r = lerp(245, 217, k);
      g = lerp(158, 119, k);
      b = lerp(11, 6, k);
    }
  }

  return [r, g, b, alpha * 255];
}

function renderIconPng(size, { circular = false, motifScale = 1.32 } = {}) {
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
  { relPath: 'www/icons/icon-192.png', size: 192, circular: false, motifScale: 1.32 },
  { relPath: 'www/icons/icon-512.png', size: 512, circular: false, motifScale: 1.32 },
  { relPath: 'www/icons/icon-maskable-512.png', size: 512, circular: false, motifScale: 1.04 },
  { relPath: 'www/icons/apple-touch-icon-180.png', size: 180, circular: false, motifScale: 1.32 },
  // Store icon
  { relPath: 'store-assets/icon-512.png', size: 512, circular: false, motifScale: 1.32 },
  // Android legacy / fallback mipmap icons
  { relPath: 'android/app/src/main/res/mipmap-mdpi/ic_launcher.png', size: 48, circular: false, motifScale: 1.32 },
  { relPath: 'android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png', size: 48, circular: true, motifScale: 1.24 },
  { relPath: 'android/app/src/main/res/mipmap-hdpi/ic_launcher.png', size: 72, circular: false, motifScale: 1.32 },
  { relPath: 'android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png', size: 72, circular: true, motifScale: 1.24 },
  { relPath: 'android/app/src/main/res/mipmap-xhdpi/ic_launcher.png', size: 96, circular: false, motifScale: 1.32 },
  { relPath: 'android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png', size: 96, circular: true, motifScale: 1.24 },
  { relPath: 'android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png', size: 144, circular: false, motifScale: 1.32 },
  { relPath: 'android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png', size: 144, circular: true, motifScale: 1.24 },
  { relPath: 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png', size: 192, circular: false, motifScale: 1.32 },
  { relPath: 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png', size: 192, circular: true, motifScale: 1.24 }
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
