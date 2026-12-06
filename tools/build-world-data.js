// TopoJSON(world-atlas countries-110m) → src/data/world.js 변환기
// 사용법: node tools/build-world-data.js <countries-110m.json> [출력 경로]
// 데이터 출처: Natural Earth (퍼블릭 도메인), world-atlas 2.0.2 (ISC License, Mike Bostock)
const fs = require('fs');
const path = require('path');

const input = process.argv[2];
const output = process.argv[3] || path.join(__dirname, '..', 'src', 'data', 'world.js');
if (!input) { console.error('usage: node tools/build-world-data.js <countries-110m.json> [out.js]'); process.exit(1); }

const topo = JSON.parse(fs.readFileSync(input, 'utf8'));
const [sx, sy] = topo.transform.scale;
const [tx, ty] = topo.transform.translate;

// 양자화·델타 인코딩된 arc 디코딩
const arcs = topo.arcs.map(arc => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
});

function ring(indices) {
  const out = [];
  indices.forEach((i, k) => {
    const pts = i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
    (k === 0 ? pts : pts.slice(1)).forEach(p => out.push(p));
  });
  return out;
}

const r2 = v => Math.round(v * 100) / 100;
const countries = [];
for (const g of topo.objects.countries.geometries) {
  const name = g.properties && g.properties.name;
  if (name === 'Antarctica') continue; // 게임 맵 범위(남위 58° 이북) 밖
  const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
  const p = polys.map(poly => poly.map(r => ring(r).flatMap(([lon, lat]) => [r2(lon), r2(lat)])));
  if (p.length) countries.push({ n: name, p });
}

const js = `// 자동 생성 파일 — 직접 수정하지 말 것 (tools/build-world-data.js)
// 출처: Natural Earth 1:110m (퍼블릭 도메인) via world-atlas 2.0.2 countries-110m (ISC License, Copyright 2013-2019 Michael Bostock)
// 형식: countries[].p = 폴리곤 목록, 폴리곤 = 링 목록, 링 = [lon, lat, lon, lat, ...]
var G = globalThis.G = globalThis.G || {};
G.WORLD = ${JSON.stringify({ source: 'Natural Earth 110m via world-atlas 2.0.2', countries })};
`;
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, js);
const pts = countries.reduce((n, c) => n + c.p.reduce((m, poly) => m + poly.reduce((k, r) => k + r.length / 2, 0), 0), 0);
console.log(`wrote ${output}: ${countries.length} countries, ${pts} points, ${(js.length / 1024).toFixed(0)} KB`);
