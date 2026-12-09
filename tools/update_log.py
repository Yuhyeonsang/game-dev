# 날마다 업데이트 기록 엑셀 만들기: git 커밋 기록 → 날짜별 시트 (토큰 없이 스크립트로 생성)
# 실행: python tools/update_log.py  → 업데이트기록.xlsx (저장소 루트)
# 시트 "요약" + 날짜마다 시트 하나(최신 날짜가 앞). "문서:"로 시작하는 커밋은 기록에서 뺌(기획·인계 문서만 바꾼 것)
import subprocess, sys, os
from collections import OrderedDict
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, '업데이트기록.xlsx')
branch = sys.argv[1] if len(sys.argv) > 1 else 'origin/main'  # 폰 링크에 올라간 것 기준

log = subprocess.run(['git', '-C', root, 'log', branch, '--no-merges', '--date=format:%Y-%m-%d|%H:%M', '--format=%ad|%h|%s'],
                     capture_output=True, text=True, encoding='utf-8').stdout.strip().splitlines()
days = OrderedDict()
for line in log:
    d, t, h, msg = line.split('|', 3)
    if msg.startswith('문서') or msg.startswith('Merge'):
        continue
    kind, _, body = msg.partition(':') if ':' in msg[:12] else ('기타', '', msg)
    days.setdefault(d, []).append((t, kind.strip(), body.strip(), h))

wb = Workbook()
head = Font(bold=True, color='FFFFFF'); fill = PatternFill('solid', fgColor='1F4E78'); wrap = Alignment(wrap_text=True, vertical='top')
ws = wb.active; ws.title = '요약'
ws.append(['날짜', '변경 수', '주요 내용'])
for d, items in days.items():
    ws.append([d, len(items), ' / '.join(f'{k}: {b}' for _, k, b, _ in items[:4])[:300]])
for d, items in days.items():
    s = wb.create_sheet(d)
    s.append(['시각', '분류', '변경 내용', '커밋'])
    for row in sorted(items):
        s.append(list(row))
    for col, w in zip('ABCD', (8, 12, 90, 10)):
        s.column_dimensions[col].width = w
for s in wb.worksheets:
    for c in s[1]:
        c.font = head; c.fill = fill
    for r in s.iter_rows(min_row=2):
        for c in r:
            c.alignment = wrap
    s.freeze_panes = 'A2'
ws.column_dimensions['A'].width = 12; ws.column_dimensions['B'].width = 8; ws.column_dimensions['C'].width = 110
try:
    wb.save(out)
except PermissionError:
    sys.exit('엑셀에서 파일이 열려 있어 저장 못 함: 엑셀을 닫고 다시 실행 → ' + out)
print(out, len(days), 'days')
