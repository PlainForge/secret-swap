// Draws the gift-box app icon and writes PNGs with no dependencies (node:zlib only).
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const BG = [200, 16, 46], BG2 = [140, 8, 30], BOX = [255, 255, 255], RIB = [244, 197, 66];

function shade(u, v) {
  // u,v in [0,1]. Returns [r,g,b].
  const inRect = (x0, y0, x1, y1) => u >= x0 && u <= x1 && v >= y0 && v <= y1;
  const inCircle = (cx, cy, r) => (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
  // bow loops (ellipses), drawn first so the lid overlaps them
  const ell = (cx, cy, rx, ry) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1;
  const ribbonV = inRect(0.455, 0.3, 0.545, 0.8);
  if (inRect(0.24, 0.3, 0.76, 0.4) || inRect(0.27, 0.4, 0.73, 0.8)) {
    if (ribbonV) return RIB;
    return inRect(0.27, 0.4, 0.73, 0.43) ? [225, 225, 230] : BOX;
  }
  if (ell(0.4, 0.25, 0.1, 0.06) || ell(0.6, 0.25, 0.1, 0.06)) {
    if (ell(0.4, 0.25, 0.05, 0.025) || ell(0.6, 0.25, 0.05, 0.025)) return BG2;
    return RIB;
  }
  if (inCircle(0.5, 0.28, 0.04)) return RIB;
  // radial background
  const d = Math.min(1, Math.hypot(u - 0.5, v - 0.4) * 1.4);
  return BG.map((c, i) => Math.round(c + (BG2[i] - c) * d));
}

function png(size) {
  const ss = 4; // supersampling for smooth edges
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const c = shade((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size);
        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
      }
      const o = y * (size * 3 + 1) + 1 + x * 3;
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(acc[i] / (ss * ss));
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0;
  });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/apple-touch-icon.png', png(180));
writeFileSync('public/icons/icon-192.png', png(192));
writeFileSync('public/icons/icon-512.png', png(512));
console.log('icons written');
