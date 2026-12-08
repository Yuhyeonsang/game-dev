// 앱 아이콘 PNG 만들기 (외부 패키지 없음): icon.svg와 같은 도형을 직접 칠해 PNG로 저장
// 사용: node tools/make-icons.js  →  icons/icon-192.png, icon-512.png, icon-1024.png
// icon.svg를 바꾸면 아래 SHAPES도 같이 바꿔야 함 (도형 몇 개짜리 임시 아이콘용)
const fs = require('fs'), path = require('path'), zlib = require('zlib');

const quad = (pts, x0, y0, cx, cy, x1, y1) => { for (let i = 1; i <= 16; i++) { const t = i / 16, u = 1 - t; pts.push([u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]); } };
const roundRect = (x, y, w, h, r) => {
  const p = [], arc = (cx, cy, a0) => { for (let i = 0; i <= 8; i++) { const a = a0 + i / 8 * Math.PI / 2; p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
  arc(x + w - r, y + r, -Math.PI / 2); arc(x + w - r, y + h - r, 0); arc(x + r, y + h - r, Math.PI / 2); arc(x + r, y + r, Math.PI);
  return p;
};
const wave = () => { const p = [[0, 380]]; quad(p, 0, 380, 128, 345, 256, 380); quad(p, 256, 380, 384, 415, 512, 380); p.push([512, 512], [0, 512]); return p; };
const sailR = () => { const p = [[262, 130]]; quad(p, 262, 130, 350, 190, 262, 300); return p; };
const sailL = () => { const p = [[250, 150]]; quad(p, 250, 150, 175, 210, 250, 300); return p; };

const SHAPES = [
  [roundRect(0, 0, 512, 512, 96), '#0b2238'],
  [wave(), '#16506d'],
  [[[120, 330], [392, 330], [360, 380], [152, 380]], '#7a4a24'],
  [[[250, 110], [262, 110], [262, 335], [250, 335]], '#5a3518'],
  [sailR(), '#efe6cf'],
  [sailL(), '#d9ceb2'],
  [[[262, 110], [320, 122], [262, 134]], '#ffd27a'],
];
// 아이콘 바깥 둥근 모서리를 잘라 내는 마스크 (wave가 모서리 밖으로 나가지 않게)
const CLIP = roundRect(0, 0, 512, 512, 96);

function cover(poly, N, SS) { // 다각형 → 픽셀별 덮인 비율 (가로·세로 SS배 표본)
  const out = new Float32Array(N * N), k = N / 512, step = 1 / SS;
  for (let sy = 0; sy < N * SS; sy++) {
    const y = (sy + 0.5) / SS / k, xs = [];
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
      if ((y0 <= y) !== (y1 <= y)) xs.push(x0 + (y - y0) / (y1 - y0) * (x1 - x0));
    }
    xs.sort((a, b) => a - b);
    const row = Math.floor(sy / SS) * N;
    for (let j = 0; j + 1 < xs.length; j += 2) {
      const a = xs[j] * k * SS, b = xs[j + 1] * k * SS;
      for (let sx = Math.max(0, Math.ceil(a - 0.5)); sx < Math.min(N * SS, b - 0.5); sx++) out[row + Math.floor(sx / SS)] += step * step;
    }
  }
  return out;
}

function render(N) {
  const SS = 4, px = new Float32Array(N * N * 4); // RGBA (A = 덮임)
  for (const [poly, hex] of SHAPES) {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), cv = cover(poly, N, SS);
    for (let i = 0; i < N * N; i++) {
      const a = Math.min(1, cv[i]); if (!a) continue;
      for (let ch = 0; ch < 3; ch++) px[i * 4 + ch] = px[i * 4 + ch] * (1 - a) + c[ch] * a;
      px[i * 4 + 3] = Math.max(px[i * 4 + 3], a);
    }
  }
  const clip = cover(CLIP, N, SS);
  const raw = Buffer.alloc(N * (N * 4 + 1));
  for (let y = 0; y < N; y++) {
    raw[y * (N * 4 + 1)] = 0;
    for (let x = 0; x < N; x++) {
      const i = y * N + x, o = y * (N * 4 + 1) + 1 + x * 4;
      for (let ch = 0; ch < 3; ch++) raw[o + ch] = Math.round(px[i * 4 + ch]);
      raw[o + 3] = Math.round(255 * Math.min(px[i * 4 + 3], Math.min(1, clip[i])));
    }
  }
  return png(N, N, raw);
}

function png(w, h, raw) {
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const dir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(dir, { recursive: true });
for (const n of [192, 512, 1024]) { const f = path.join(dir, `icon-${n}.png`); fs.writeFileSync(f, render(n)); console.log(f, fs.statSync(f).size, 'bytes'); }
