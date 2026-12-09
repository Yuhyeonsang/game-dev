# 기록 웹 페이지: 업데이트기록.xlsx + 프로그램구성.xlsx → docs/index.html (폰으로 보기)
# 실행: python tools/docs_page.py  (업데이트기록·프로그램구성 엑셀도 먼저 다시 만듦 — main에 올릴 때마다 한 번)
# 주소: https://yuhyeonsang.github.io/game-dev/docs/
import os, html, subprocess, sys
from openpyxl import load_workbook

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for s in ('update_log.py', 'arch_doc.py'):
    if subprocess.run([sys.executable, os.path.join(root, 'tools', s)]).returncode: sys.exit(1)
esc = lambda v: html.escape('' if v is None else str(v))

def table(ws, skip=()):
    rows = list(ws.iter_rows(values_only=True))
    keep = [i for i, h in enumerate(rows[0]) if h not in skip]
    out = '<table><tr>' + ''.join(f'<th>{esc(rows[0][i])}</th>' for i in keep) + '</tr>'
    for r in rows[1:]:
        out += '<tr>' + ''.join(f'<td>{esc(r[i])}</td>' for i in keep) + '</tr>'
    return out + '</table>'

log = load_workbook(os.path.join(root, '업데이트기록.xlsx'))
arch = load_workbook(os.path.join(root, '프로그램구성.xlsx'))
days = ''.join(f'<details{" open" if i == 0 else ""}><summary>{esc(ws.title)} · {ws.max_row - 1}건</summary>{table(ws, ("커밋",))}</details>'
               for i, ws in enumerate(log.worksheets[1:]))
page = f'''<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>게임 기록</title><style>
body{{font:14px/1.5 system-ui,sans-serif;margin:0;padding:12px;background:#f4f1ea;color:#222}}h1{{font-size:20px}}h2{{font-size:17px;margin-top:22px}}
nav a{{margin-right:12px}}table{{border-collapse:collapse;width:100%;background:#fff;margin:6px 0}}th,td{{border:1px solid #ddd;padding:5px;text-align:left;vertical-align:top}}
th{{background:#1f4e78;color:#fff}}details{{background:#fff;margin:6px 0;padding:6px;border-radius:6px}}summary{{font-weight:600;cursor:pointer}}
</style></head><body><h1>📜 게임 기록</h1><nav><a href="#log">업데이트 기록</a><a href="#arch">프로그램 구성</a><a href="../">게임 열기</a></nav>
<h2 id="log">업데이트 기록</h2>{days}
<h2 id="arch">프로그램 구성</h2><h3>개요</h3>{table(arch['개요'])}<h3>서버·DB</h3>{table(arch['서버·DB'])}
<details><summary>파일 {arch['파일'].max_row - 1}개</summary>{table(arch['파일'])}</details>
</body></html>'''
os.makedirs(os.path.join(root, 'docs'), exist_ok=True)
open(os.path.join(root, 'docs', 'index.html'), 'w', encoding='utf-8').write(page)
print('docs/index.html', len(page) // 1024, 'KB')
