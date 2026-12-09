// 앱 패키징용 웹 파일 모으기: index.html·src·manifest·아이콘만 www/로 복사 (Capacitor webDir). 의존성 없음.
// 사용: node tools/build-www.js  →  www/ (git에 넣지 않음)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
const copy = rel => {
  const from = path.join(root, rel), to = path.join(out, rel);
  if (fs.statSync(from).isDirectory()) { for (const f of fs.readdirSync(from)) copy(path.join(rel, f)); return; }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};
for (const rel of ['index.html', 'src', 'assets', 'manifest.webmanifest', 'icon.svg', 'icons']) copy(rel);
let n = 0; (function count(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? count(p) : n++; } })(out);
console.log(`www/ 준비 완료: 파일 ${n}개`);
