#!/usr/bin/env node
/**
 * make-icons.mjs — generates Furnace's PWA icons with zero dependencies.
 *
 * Renders a white-on-black flame/spark glyph (two nested kites; the inner one
 * is carved out of the bottom, splitting the tail) into raw pixel buffers and
 * encodes them as PNG by hand: signature + IHDR + IDAT (zlib deflate) + IEND,
 * with CRC32 implemented below. Also writes a matching favicon.svg.
 *
 * Outputs (public/icons/):
 *   icon-192.png          192×192   app icon / manifest
 *   icon-512.png          512×512   app icon / manifest (also maskable)
 *   apple-touch-icon.png  180×180   glyph at ~70% so iOS corner rounding doesn't clip
 *   favicon.svg           same mark as inline SVG
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')
mkdirSync(OUT_DIR, { recursive: true })

// ---------------------------------------------------------------------------
// PNG encoding
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = (CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)) >>> 0
  return (c ^ 0xffffffff) >>> 0
}

/** PNG chunk: 4-byte length, 4-byte type, data, CRC32 over type+data. */
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

/** Encode a square grayscale buffer (0=black..255=white) as an RGB PNG. */
function encodePng(size, gray) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0) // width
  ihdr.writeUInt32BE(size, 4) // height
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: truecolor RGB
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  // Raw scanlines: filter byte 0 + RGB triplets.
  const stride = 1 + size * 3
  const raw = Buffer.alloc(size * stride)
  for (let y = 0; y < size; y++) {
    const row = y * stride
    raw[row] = 0
    for (let x = 0; x < size; x++) {
      const v = gray[y * size + x]
      const o = row + 1 + x * 3
      raw[o] = v
      raw[o + 1] = v
      raw[o + 2] = v
    }
  }

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ---------------------------------------------------------------------------
// The mark — a flame/spark from two kites in a unit square (y grows downward).
// Outer kite rises from a wide waist to a sharp tip; the inner kite is carved
// out of the bottom, splitting the base into two tails.
// ---------------------------------------------------------------------------

const OUTER = [
  [0.5, 0.1], // tip
  [0.68, 0.58], // right waist
  [0.5, 0.9], // base
  [0.32, 0.58], // left waist
]
const INNER_CUT = [
  [0.5, 0.54],
  [0.585, 0.73],
  [0.5, 0.9],
  [0.415, 0.73],
]

function inConvex(px, py, pts) {
  let sign = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % pts.length]
    const cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1)
    if (cross !== 0) {
      const s = Math.sign(cross)
      if (sign === 0) sign = s
      else if (s !== sign) return false
    }
  }
  return true
}

function inGlyph(x, y) {
  return inConvex(x, y, OUTER) && !inConvex(x, y, INNER_CUT)
}

/**
 * Rasterize at `size`, glyph scaled by `scale` about the canvas center.
 * 4×4 supersampling for clean anti-aliased edges.
 */
function render(size, scale) {
  const gray = new Uint8Array(size * size) // starts all black
  const SS = 4
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hits = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const nx = (x + (sx + 0.5) / SS) / size
          const ny = (y + (sy + 0.5) / SS) / size
          // Map canvas space back into glyph space (scale about center).
          const gx = 0.5 + (nx - 0.5) / scale
          const gy = 0.5 + (ny - 0.5) / scale
          if (inGlyph(gx, gy)) hits++
        }
      }
      gray[y * size + x] = Math.round((hits / (SS * SS)) * 255)
    }
  }
  return gray
}

// ---------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------

// Glyph spans 80% of the canvas at scale 1. Apple touch icons get ~70%
// (0.875 × 0.8) so iOS's rounded-corner mask never clips the tip.
const TARGETS = [
  { file: 'icon-192.png', size: 192, scale: 1 },
  { file: 'icon-512.png', size: 512, scale: 1 },
  { file: 'apple-touch-icon.png', size: 180, scale: 0.875 },
]

for (const { file, size, scale } of TARGETS) {
  const png = encodePng(size, render(size, scale))
  writeFileSync(join(OUT_DIR, file), png)
  console.log(`wrote public/icons/${file} (${size}x${size}, ${png.length} bytes)`)
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#000"/>
  <path fill="#fff" fill-rule="evenodd"
    d="M50 10 L68 58 L50 90 L32 58 Z M50 54 L58.5 73 L50 90 L41.5 73 Z"/>
</svg>
`
writeFileSync(join(OUT_DIR, 'favicon.svg'), svg)
console.log('wrote public/icons/favicon.svg')
