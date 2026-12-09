# 프로그램 구성 엑셀 만들기 → 프로그램구성.xlsx (저장소 루트)
# 실행: python tools/arch_doc.py
# - "파일" 시트는 자동: git에 있는 파일마다 설명(파일 첫 줄 주석 또는 아래 NOTES), 크기, 처음 추가된 날, 마지막 변경일
# - "개요"·"서버·DB" 시트는 아래 OVERVIEW·SERVER 목록을 손으로 고침 (구성이 바뀔 때만)
import subprocess, os, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment

OVERVIEW = [
    ('게임', '모바일 세로 한 손, 대항해시대풍 2D 방치형 무역 + 짧은 해전 RPG. 스토어 출시 목표'),
    ('만든 방식', '빌드 도구 없는 순수 JavaScript. index.html이 src/ 파일을 순서대로 불러옴. 화면은 Canvas 2D + HTML 카드'),
    ('구조', 'src/data(수치·데이터) → src/core(게임 계산, 화면과 분리, Node로 테스트) → src/ui(그리기·입력·소리·카드) → src/net(서버) → src/main.js(시작·루프·버튼 처리)'),
    ('저장', '폰 브라우저 localStorage(백업 한 벌 포함) + Firebase 클라우드 저장(1분마다·앱 닫을 때)'),
    ('테스트', 'node tests/core.test.js (게임 계산 자동 테스트), node tools/fuzz-core.js (무작위 3000단계), node tools/sim-journey.js 90 3 (봇이 90분 플레이하며 밸런스 확인)'),
    ('테스트 배포', 'GitHub Pages: main 브랜치를 그대로 https://yuhyeonsang.github.io/game-dev/ 로 서비스 (push 1~2분 뒤 반영)'),
    ('앱 포장(예정)', 'Capacitor로 안드로이드 앱. tools/build-www.js가 게임 파일만 www/로 모음. 절차는 docs/CAPACITOR.md'),
    ('작업 브랜치', 'claude/project-thread-odcmjl 에서 작업 → main에 합치면 폰 링크에 반영'),
    ('기록 문서', 'SPEC.md(확정 기획), HANDOFF.md(인계·현재 상태), 업데이트기록.xlsx(날짜별 변경), 이 파일(구성). 폰으로 보기: https://yuhyeonsang.github.io/game-dev/docs/ — python tools/docs_page.py 한 번이면 셋 다 갱신'),
]
SERVER = [
    ('서버', 'Firebase (구글). 프로젝트 ID game1-f1a85, 웹 앱 이름 game1', '무료(Spark) 요금제로 시작'),
    ('로그인', 'Firebase Authentication: 익명(자동) + 구글 계정 연결', '익명으로 시작한 계정에 구글을 붙이면 저장 그대로 다른 폰에서 이어 하기'),
    ('승인 도메인', 'yuhyeonsang.github.io', '폰 테스트 링크에서 로그인 허용'),
    ('DB', 'Cloud Firestore, 위치 asia-northeast3(서울), 프로덕션 모드', '무료: 하루 읽기 5만·쓰기 2만'),
    ('컬렉션 saves', '문서 ID = 로그인 uid. 필드: save(게임 상태 JSON 문자열), savedAt(저장 시각 ms), v(저장 형식 버전), at(서버 시각)', '본인만 읽기·쓰기, save는 90만 자 미만 (firestore.rules)'),
    ('컬렉션 weeks', '주간 랭킹. weeks/{주 번호}/trade/{uid}, weeks/{주 번호}/battle/{uid}. 필드: name(1~12자), score(정수), at(서버 시각). 주 번호 = 한국 시간 월요일 0시 기준 (src/core/rank.js)', '로그인하면 누구나 읽기, 본인 칸만 쓰기. 무역 = 이번 주 계약 보상 금화 합, 전투 = 최고 위험도×1000 + 제압 횟수'),
    ('보안 규칙', 'firestore.rules 파일 내용을 콘솔 Firestore → 규칙 탭에 붙여 넣고 게시', '규칙을 바꾸면 다시 붙여 넣어야 함'),
    ('SDK', 'Firebase JS SDK 13.4.0 compat (app·auth·firestore)를 src/vendor/에 그대로 둠', '외부 CDN 없이 앱에 포함하려고'),
    ('예정', '비동기 PvP용 컬렉션, 점수 부정 검사(Functions, 사용량 과금 요금제 필요)', '지금 랭킹 점수는 앱이 올린 값을 그대로 믿음'),
]
# 첫 줄 주석이 없는 파일 설명
NOTES = {
    '.gitignore': 'git에 안 올릴 파일 목록', '.nojekyll': 'GitHub Pages가 파일을 그대로 서비스하게 하는 표시',
    'CLAUDE.md': 'AI 작업 규칙 (역할 분담, "업뎃" 명령)', 'HANDOFF.md': '작업 인계 기록과 현재 상태 요약', 'SPEC.md': '확정된 기획서',
    'STUDY_NOTES.md': '학습 정리', 'capacitor.config.json': '안드로이드 앱 포장 설정 (Capacitor)', 'docs/CAPACITOR.md': '앱 포장 절차',
    'docs/STORE.md': '스토어 등록 문구 초안', 'docs/index.html': '기록 웹 페이지 (폰으로 보기, tools/docs_page.py가 만듦)', 'assets/kenney/atlas.png': '그림 에셋 모음(범선 8방향·폭발·연기·타일). Kenney CC0', 'assets/kenney/crew': '선원 3D 캐릭터 모델(Kenney Mini Characters CC0, 애니메이션 줄인 GLB) + 색 팔레트', 'src/vendor/three': 'three.js r170 (MIT): 선원 3D 모델을 2D 그림으로 찍는 데만 씀', 'assets/kenney/LICENSE.txt': '그림 에셋 라이선스(CC0) 안내', 'firestore.rules': 'Firestore 보안 규칙 (콘솔에 붙여 넣는 원본)', 'icon.svg': '앱 아이콘 원본 (임시)',
    'index.html': '게임 화면 뼈대와 스타일, 스크립트 불러오는 순서', 'manifest.webmanifest': '홈 화면에 추가할 때 앱 정보', 'push.bat': 'PC에서 GitHub에 올리는 단축 실행 파일',
    '업데이트기록.xlsx': '날짜별 업데이트 기록 (tools/update_log.py가 만듦)', '프로그램구성.xlsx': '이 파일: 프로그램·서버·DB·파일 구성 (tools/arch_doc.py가 만듦)',
    'src/vendor/firebase-app-compat.js': 'Firebase SDK (기본)', 'src/vendor/firebase-auth-compat.js': 'Firebase SDK (로그인)', 'src/vendor/firebase-firestore-compat.js': 'Firebase SDK (DB)',
}
KIND = [('src/data', '데이터'), ('src/core', '게임 계산'), ('src/ui', '화면'), ('src/net', '서버'), ('src/vendor', '외부 라이브러리'), ('src/main', '시작·루프'), ('assets', '그림'),
        ('tests', '테스트'), ('tools', '도구'), ('docs', '문서'), ('icons', '아이콘')]

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
git = lambda *a: subprocess.run(['git', '-C', root, *a], capture_output=True, text=True, encoding='utf-8').stdout.strip()

def first_comment(p):
    if not p.endswith(('.js', '.py')) or '/vendor/' in p:
        return ''
    try:
        with open(os.path.join(root, p), encoding='utf-8') as f:
            line = f.readline().strip()
        return line.lstrip('/#').strip() if line.startswith(('//', '#')) else ''
    except Exception:
        return ''

files = [f for f in git('-c', 'core.quotepath=off', 'ls-files').splitlines() if not f.startswith('docs/archive') and not f.endswith('.txt')]
rows = []
for f in files:
    kind = next((k for pre, k in KIND if f.startswith(pre)), '루트')
    added = git('log', '--diff-filter=A', '--follow', '--format=%ad', '--date=short', '--', f).splitlines()
    last = git('log', '-1', '--format=%ad', '--date=short', '--', f)
    size = os.path.getsize(os.path.join(root, f)) / 1024 if os.path.exists(os.path.join(root, f)) else 0
    rows.append((kind, f, NOTES.get(f) or first_comment(f), round(size, 1), added[-1] if added else '', last))

wb = Workbook()
head = Font(bold=True, color='FFFFFF'); fill = PatternFill('solid', fgColor='1F4E78'); wrap = Alignment(wrap_text=True, vertical='top')
def sheet(ws, header, data, widths):
    ws.append(header)
    for r in data: ws.append(list(r))
    for c in ws[1]: c.font = head; c.fill = fill
    for r in ws.iter_rows(min_row=2):
        for c in r: c.alignment = wrap
    for i, w in enumerate(widths): ws.column_dimensions['ABCDEF'[i]].width = w
    ws.freeze_panes = 'A2'
ws = wb.active; ws.title = '개요'
sheet(ws, ['항목', '내용'], OVERVIEW, (14, 110))
sheet(wb.create_sheet('서버·DB'), ['항목', '내용', '비고'], SERVER, (14, 80, 50))
sheet(wb.create_sheet('파일'), ['분류', '파일', '설명', '크기(KB)', '처음 추가', '마지막 변경'], sorted(rows), (12, 38, 80, 10, 12, 12))
out = os.path.join(root, '프로그램구성.xlsx')
try:
    wb.save(out)
except PermissionError:
    sys.exit('엑셀에서 파일이 열려 있어 저장 못 함: 엑셀을 닫고 다시 실행 → ' + out)
print(out, len(rows), 'files')
