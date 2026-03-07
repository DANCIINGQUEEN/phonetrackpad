// scripts/generate-rainbow-cursor.js — Generate rainbow animated cursor frames and pack into .ani
// Run: node scripts/generate-rainbow-cursor.js

'use strict';

const fs = require('fs');
const path = require('path');

// Output path
const OUTPUT_DIR = path.join(__dirname, '..', 'assets', 'cursors');
const OUTPUT_FILE = path.join(OUTPUT_DIR, 'rainbow.ani');

const FRAME_COUNT = 16;        // 16 frames for smooth cycle
const FRAME_RATE_JIFFIES = 3;  // 3 jiffies = ~50ms per frame → full cycle ~800ms
const CURSOR_SIZE = 32;

// HSL → RGB helper
function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/**
 * Windows IDC_ARROW-like shape: tip at (0,0), arrowhead widens 1px/row,
 * shoulder gradually narrows (diagonal cut), then a 5px shaft below.
 */
function inArrow(px, py) {
  if (px < 0 || py < 0 || px >= CURSOR_SIZE || py >= CURSOR_SIZE) return false;
  // Arrowhead: grows 1px per row (45° diagonal right edge)
  if (py <= 11 && px <= py) return true;
  // Shoulder: right edge cuts diagonally from (11,11) to (4,16)
  if (py >= 12 && py <= 16) {
    const rightEdge = Math.round(11 - (py - 11) * 7 / 5);
    return px <= rightEdge;
  }
  // Shaft: 5px wide, rows 17–26
  if (py >= 17 && py <= 26 && px <= 4) return true;
  return false;
}

/** True if the arrow pixel at (px,py) is on the outer 1px edge. */
function isOutline(px, py) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      if (!inArrow(px + dx, py + dy)) return true;
    }
  }
  return false;
}

/**
 * Generate a 32x32 BGRA buffer for one animation frame.
 * - Black 1px outline (for contrast against any background)
 * - Rainbow fill: hue varies per row AND shifts each frame → flowing wave effect
 */
function generateFramePixels(frameIdx) {
  const baseHue = (frameIdx / FRAME_COUNT) * 360; // 0–360 spread across frames
  const buf = Buffer.alloc(CURSOR_SIZE * CURSOR_SIZE * 4, 0); // all transparent

  for (let y = 0; y < CURSOR_SIZE; y++) {
    for (let x = 0; x < CURSOR_SIZE; x++) {
      if (!inArrow(x, y)) continue;
      const idx = (y * CURSOR_SIZE + x) * 4;

      if (isOutline(x, y)) {
        // Black outline for visibility on any background
        buf[idx] = 0; buf[idx+1] = 0; buf[idx+2] = 0; buf[idx+3] = 255;
      } else {
        // Rainbow fill: hue shifts with row (gradient) + frame (animation)
        const hue = (baseHue + y * 14) % 360;
        const [r, g, b] = hslToRgb(hue, 95, 58);
        buf[idx] = b; buf[idx+1] = g; buf[idx+2] = r; buf[idx+3] = 255;
      }
    }
  }
  return buf;
}

/**
 * Build a Windows CUR (cursor) file buffer from a 32x32 BGRA pixel buffer.
 * Format: ICONDIR + ICONDIRENTRY + BITMAPINFOHEADER + XOR mask + AND mask
 */
function buildCurFile(pixelsBGRA) {
  const w = CURSOR_SIZE, h = CURSOR_SIZE;

  // BITMAPINFOHEADER (40 bytes)
  const bih = Buffer.alloc(40, 0);
  bih.writeUInt32LE(40, 0);       // biSize
  bih.writeInt32LE(w, 4);         // biWidth
  bih.writeInt32LE(h * 2, 8);     // biHeight (doubled for XOR+AND)
  bih.writeUInt16LE(1, 12);       // biPlanes
  bih.writeUInt16LE(32, 14);      // biBitCount (32-bit BGRA)
  // rest zeros (BI_RGB, no palette)

  // XOR mask: rows in bottom-up order, 32-bit BGRA
  const xorMask = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcRow = (h - 1 - y) * w * 4; // flip vertically
    pixelsBGRA.copy(xorMask, y * w * 4, srcRow, srcRow + w * 4);
  }

  // AND mask: rows in bottom-up order, 1-bit per pixel (0 = opaque)
  // For 32-bit cursors the AND mask is ignored, but we include it for compatibility
  const andStride = Math.ceil(w / 8); // padded to 4 bytes
  const andPadded = Math.ceil(andStride / 4) * 4;
  const andMask = Buffer.alloc(h * andPadded, 0xFF); // all transparent by default
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const pIdx = ((h - 1 - y) * w + x) * 4;
      if (pixelsBGRA[pIdx + 3] > 0) { // if pixel is not fully transparent
        const byteIdx = y * andPadded + Math.floor(x / 8);
        andMask[byteIdx] &= ~(0x80 >> (x % 8)); // clear bit = opaque
      }
    }
  }

  const imageData = Buffer.concat([bih, xorMask, andMask]);

  // ICONDIR (6 bytes)
  const iconDir = Buffer.alloc(6);
  iconDir.writeUInt16LE(0, 0);   // reserved
  iconDir.writeUInt16LE(2, 2);   // type: 2 = cursor
  iconDir.writeUInt16LE(1, 4);   // count: 1 image

  // ICONDIRENTRY (16 bytes)
  const entry = Buffer.alloc(16);
  entry.writeUInt8(w, 0);         // width
  entry.writeUInt8(h, 1);         // height
  entry.writeUInt8(0, 2);         // color count
  entry.writeUInt8(0, 3);         // reserved
  entry.writeUInt16LE(0, 4);      // x hotspot (0 = left)
  entry.writeUInt16LE(0, 6);      // y hotspot (0 = top)
  entry.writeUInt32LE(imageData.length, 8);   // size of image data
  entry.writeUInt32LE(6 + 16, 12); // offset from start of file

  return Buffer.concat([iconDir, entry, imageData]);
}

/**
 * Build a Windows ANI (animated cursor) file from an array of CUR buffers.
 * Format: RIFF ANI container with LIST FRAM chunk
 */
function buildAniFile(curBuffers, jiffies) {
  const frameCount = curBuffers.length;

  // Each 'icon' chunk: 8-byte header + data, padded to even size
  const iconChunks = curBuffers.map(buf => {
    const id = Buffer.from('icon');
    const size = Buffer.alloc(4);
    size.writeUInt32LE(buf.length, 0);
    const padding = buf.length % 2 !== 0 ? Buffer.alloc(1) : Buffer.alloc(0);
    return Buffer.concat([id, size, buf, padding]);
  });

  // LIST FRAM chunk
  const listFram = Buffer.from('fram');
  const framData = Buffer.concat(iconChunks);
  const listSize = Buffer.alloc(4);
  listSize.writeUInt32LE(framData.length + 4, 0); // +4 for 'fram' ID
  const listChunk = Buffer.concat([Buffer.from('LIST'), listSize, listFram, framData]);

  // ANIH chunk (36 bytes)
  const anih = Buffer.alloc(36 + 8);
  anih.write('anih', 0);
  anih.writeUInt32LE(36, 4);         // chunk size
  anih.writeUInt32LE(36, 8);         // cbSizeof (size of ANIHEADER)
  anih.writeUInt32LE(frameCount, 12); // cFrames
  anih.writeUInt32LE(frameCount, 16); // cSteps (= cFrames, no seq chunk)
  anih.writeUInt32LE(32, 20);         // cx (width hint)
  anih.writeUInt32LE(32, 24);         // cy (height hint)
  anih.writeUInt32LE(1, 28);          // cBitCount
  anih.writeUInt32LE(1, 32);          // cPlanes
  anih.writeUInt32LE(jiffies, 36);    // JifRate (default rate for all frames)
  anih.writeUInt32LE(0x0003, 40);     // flags: AF_ICON (0x0001) | AF_SEQUENCE implied; use 0x0003 for animated icon frames

  // RIFF ANI container
  const riffData = Buffer.concat([anih, listChunk]);
  const riffSize = Buffer.alloc(4);
  riffSize.writeUInt32LE(riffData.length + 4, 0); // +4 for 'ACON' type
  return Buffer.concat([Buffer.from('RIFF'), riffSize, Buffer.from('ACON'), riffData]);
}

async function main() {
  console.log('Generating rainbow cursor frames...');

  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  const curBuffers = [];
  for (let i = 0; i < FRAME_COUNT; i++) {
    const pixels = generateFramePixels(i);
    const cur = buildCurFile(pixels);
    curBuffers.push(cur);
    const hue = Math.round((i / FRAME_COUNT) * 360);
    console.log(`  Frame ${i + 1}/${FRAME_COUNT} — baseHue ${hue}° ok`);
  }

  const ani = buildAniFile(curBuffers, FRAME_RATE_JIFFIES);
  fs.writeFileSync(OUTPUT_FILE, ani);
  console.log(`\nRainbow cursor saved: ${OUTPUT_FILE} (${ani.length} bytes)`);
}

main().catch(err => {
  console.error('generate-rainbow-cursor error:', err.message);
  process.exit(1);
});
