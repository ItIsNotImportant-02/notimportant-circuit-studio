/** Malá ikona (mrak) pro oznamovací oblast, vygenerovaná jako PNG bez souboru navíc. */
import zlib from 'node:zlib';

function crc32(b: Buffer): number {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function kus(typ: string, data: Buffer): Buffer {
  const d = Buffer.alloc(4);
  d.writeUInt32BE(data.length);
  const t = Buffer.concat([Buffer.from(typ, 'ascii'), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc32(t));
  return Buffer.concat([d, t, c]);
}

/** PNG n×n: modrý mrak na průhledném pozadí. */
export function ikonaMraku(n = 32): Buffer {
  const radky: Buffer[] = [];
  const kruhy = [
    [0.36, 0.58, 0.2],
    [0.56, 0.45, 0.25],
    [0.74, 0.6, 0.17],
  ];
  for (let y = 0; y < n; y++) {
    const r = Buffer.alloc(1 + n * 4);
    for (let x = 0; x < n; x++) {
      const px = (x + 0.5) / n;
      const py = (y + 0.5) / n;
      const uvnitr = kruhy.some(([cx, cy, rr]) => (px - cx) ** 2 + (py - cy) ** 2 < rr * rr) || (py > 0.58 && py < 0.77 && px > 0.2 && px < 0.88);
      if (uvnitr) r.set([0x1f, 0x4e, 0x9e, 0xff], 1 + x * 4);
    }
    radky.push(r);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(n, 0);
  ihdr.writeUInt32BE(n, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), kus('IHDR', ihdr), kus('IDAT', zlib.deflateSync(Buffer.concat(radky))), kus('IEND', Buffer.alloc(0))]);
}
