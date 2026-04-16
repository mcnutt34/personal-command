// Generate icon-192.png and icon-512.png without external deps.
// Simple rounded-square dark background with "PC" glyph drawn via pixel font.
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function makePNG(size) {
  const bg = [0x0F, 0x0F, 0x0F, 0xFF];
  const fg = [0xE6, 0xE6, 0xE6, 0xFF];
  const radius = Math.round(size * 0.18);
  const data = Buffer.alloc(size * size * 4);
  // Fill bg with rounded corners (transparent outside radius for maskable safety we still keep fill)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const inCorner =
        (x < radius && y < radius && Math.hypot(radius - x, radius - y) > radius) ||
        (x >= size - radius && y < radius && Math.hypot(x - (size - radius - 1), radius - y) > radius) ||
        (x < radius && y >= size - radius && Math.hypot(radius - x, y - (size - radius - 1)) > radius) ||
        (x >= size - radius && y >= size - radius && Math.hypot(x - (size - radius - 1), y - (size - radius - 1)) > radius);
      if (inCorner) { data[i] = 0; data[i+1] = 0; data[i+2] = 0; data[i+3] = 0; }
      else { data[i] = bg[0]; data[i+1] = bg[1]; data[i+2] = bg[2]; data[i+3] = bg[3]; }
    }
  }

  // Draw "PC" using a simple 5x7 pixel font scaled.
  const font = {
    P: ['11110','10001','10001','11110','10000','10000','10000'],
    C: ['01110','10001','10000','10000','10000','10001','01110'],
  };
  const letters = ['P', 'C'];
  const charW = 5, charH = 7, gap = 1;
  const totalCols = charW * letters.length + gap * (letters.length - 1);
  const scale = Math.floor(size * 0.55 / totalCols);
  const pxW = totalCols * scale;
  const pxH = charH * scale;
  const ox = Math.floor((size - pxW) / 2);
  const oy = Math.floor((size - pxH) / 2);

  letters.forEach((ch, idx) => {
    const rows = font[ch];
    for (let r = 0; r < charH; r++) {
      for (let c = 0; c < charW; c++) {
        if (rows[r][c] !== '1') continue;
        const px = ox + (idx * (charW + gap) + c) * scale;
        const py = oy + r * scale;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const i = ((py + dy) * size + (px + dx)) * 4;
            data[i] = fg[0]; data[i+1] = fg[1]; data[i+2] = fg[2]; data[i+3] = fg[3];
          }
        }
      }
    }
  });

  // Encode to PNG
  // Add filter byte 0 at the start of each scanline
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    data.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const compressed = zlib.deflateSync(raw);

  function chunk(type, buf) {
    const len = Buffer.alloc(4); len.writeUInt32BE(buf.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, buf])), 0);
    return Buffer.concat([len, typeBuf, buf, crc]);
  }
  function crc32(buf) {
    let c;
    if (!crc32.table) {
      crc32.table = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        crc32.table[n] = c >>> 0;
      }
    }
    c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = crc32.table[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  const sig = Buffer.from([137,80,78,71,13,10,26,10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon-192.png'), makePNG(192));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), makePNG(512));
console.log('Wrote icon-192.png and icon-512.png');
