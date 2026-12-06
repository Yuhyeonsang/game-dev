// 해역 노드 맵 · 특산품 · 동료 · 함선 · 밸런스 데이터 (MVP). DOM 의존 없음.
// ─────────────────────────────────────────────────────────────────────────────
// ⚠ TEMP 표시가 붙은 값은 모두 "사용자 확인 전 임시값"이다 (SPEC.md 10장 미결 사항).
//    항구·특산품·시세·거리·보상 수치를 바꿀 때는 이 파일만 고치면 된다.
// ─────────────────────────────────────────────────────────────────────────────
var G = globalThis.G = globalThis.G || {};

G.DATA = {
  // ── 특산품 3종 (TEMP) ─────────────────────────────────────────────
  // base = 기준 시세(금화 / 1단위). 항구별 실제 시세 = base × ports[].price[품목]
  goods: [
    { id: 'silk',      name: '비단',   icon: '🧵', base: 20 },
    { id: 'porcelain', name: '도자기', icon: '🏺', base: 16 },
    { id: 'pepper',    name: '후추',   icon: '🌶️', base: 12 },
  ],

  // ── 항구 4곳 (TEMP, 동아시아~동남아 근해) ─────────────────────────
  // x, y   = 노드 맵 위 위치 (0~1, 세로 화면 기준 비율)
  // price  = 기준 시세 배율. 0.7 이하 = "싼 곳(산지)", 1.4 이상 = "비싼 곳"
  ports: [
    { id: 'nagasaki', name: '나가사키', x: 0.80, y: 0.12, price: { silk: 1.6, porcelain: 1.5, pepper: 1.2 } }, // 산지 없음, 대부분 비싸게 삼
    { id: 'ningbo',   name: '닝보',     x: 0.42, y: 0.24, price: { silk: 0.6, porcelain: 1.0, pepper: 1.4 } }, // 비단 산지
    { id: 'quanzhou', name: '취안저우', x: 0.24, y: 0.47, price: { silk: 1.0, porcelain: 0.6, pepper: 1.3 } }, // 도자기 산지
    { id: 'malacca',  name: '말라카',   x: 0.26, y: 0.90, price: { silk: 1.5, porcelain: 1.6, pepper: 0.5 } }, // 후추 산지
  ],

  // ── 항로 (TEMP) ── 항구 사이 연결선. days = 항해 거리(항해일) ────────
  lanes: [
    { a: 'ningbo',   b: 'nagasaki', days: 4 },
    { a: 'ningbo',   b: 'quanzhou', days: 3 },
    { a: 'quanzhou', b: 'nagasaki', days: 5 },
    { a: 'quanzhou', b: 'malacca',  days: 8 },
  ],

  // ── 위험 해역 1곳 (TEMP) ─────────────────────────────────────────
  // links = 지도에 빨간 점선으로 이어 보여 줄 항구 (자동 항로에는 포함되지 않음)
  zones: [
    {
      id: 'pirate_sea', name: '남중국해 해적 해역', x: 0.70, y: 0.66, links: ['quanzhou', 'malacca'],
      firstClearCrew: 'heuksu', // 첫 클리어 보상: 특수 동료
      // 원정 전투 공간 (논리 좌표, BAL.exp.arenaW × arenaH 기준)
      arena: {
        reefs: [ // 암초: 적 포격을 막는 엄폐물, 부딪히면 내구도 감소
          { x: 80,  y: 170, r: 24 },
          { x: 285, y: 120, r: 18 },
          { x: 250, y: 300, r: 28 },
          { x: 100, y: 360, r: 20 },
        ],
        currents: [ // 해류: 구역 안에서 배를 (vx, vy) 방향으로 밀어 줌
          { x: 0, y: 222, w: 360, h: 44, vx: 45, vy: 0 },
        ],
      },
    },
  ],

  // ── 동료 (TEMP 이름·수치) ── 영구 소장 원칙: 영입한 동료는 사라지지 않음 ──
  // trade = 레벨당 교역 차익 보너스, fire = 레벨당 화력, hp = 레벨당 내구도
  crew: [
    { id: 'jinseo',  name: '진서',   role: 'merchant', cost: 120, trade: 0.10, desc: '꼼꼼한 장부 담당' },
    { id: 'bau',     name: '바우',   role: 'fighter',  cost: 180, fire: 3, hp: 15, desc: '힘센 포수' },
    { id: 'aya',     name: '아야',   role: 'merchant', cost: 400, trade: 0.15, desc: '항구마다 단골이 있는 상인' },
    { id: 'luis',    name: '루이스', role: 'fighter',  cost: 450, fire: 5, hp: 20, desc: '노련한 검객' },
    { id: 'heuksu',  name: '흑수',   role: 'fighter',  cost: null, special: true, fire: 7, hp: 30, desc: '해적 해역 첫 돌파 보상 (특수 동료)' },
  ],

  // ── 함선 강화 항목 ──
  upgrades: [
    { id: 'hull',   name: '선체 보강', stat: '내구도' },
    { id: 'cannon', name: '대포 증설', stat: '화력' },
    { id: 'sail',   name: '돛 개량',   stat: '속도' },
    { id: 'hold',   name: '화물칸 확장', stat: '적재량' },
  ],

  roleName: { merchant: '상인', fighter: '전투원', navigator: '항해사' },
};

// ── 밸런스 수치 (전부 TEMP) ──────────────────────────────────────────
G.BAL = {
  start: { gold: 150, supplies: 0, seed: 20261206, route: ['ningbo', 'nagasaki'] },

  voyage: {
    daysPerSec: 0.4,        // 기본 항해 속도: 항해일 4일 = 10초
    sailSpeedPerLv: 0.10,   // 돛 강화 1단계당 +10%
    dockSec: 1.5,           // 항구 정박(매매) 시간
    suppliesPerPort: 1,     // 입항할 때마다 물자 +1
    encounterChance: 0.25,  // 근해 해적 조우 확률(항해 1회당) → 자동 전투로 격퇴
    bountyBase: 10, bountyPerFire: 2, // 격퇴 현상금 = base + 화력 × perFire
  },

  offline: { maxHours: 8, efficiency: 1.0, minSec: 60 }, // 오프라인 보상: 최대 8시간, 근해 수익 100%

  ship: {
    baseCapacity: 5, capacityPerLv: 2,   // 적재량(특산품 단위)
    baseHp: 120, hpPerLv: 25,            // 내구도 (원정)
    baseFire: 8, firePerLv: 3,           // 화력 (자동 포격 1발 피해, 근해 현상금)
    baseSpeed: 150, speedPerLv: 12,      // 원정 조타 속도
  },
  upgrade: { goldBase: 80, goldGrowth: 1.6, suppliesBase: 2, suppliesPerLv: 2, maxLv: 10 },
  crew: { slots: 3, promoteGold: 100, promoteSupplies: 4, maxLv: 5 },

  exp: {
    arenaW: 360, arenaH: 520,
    duration: 100,           // 최대 원정 시간(초). 기함 격침 시 조기 완료 → 실제 1~1.5분
    flagshipAt: 55,          // 해적 기함 등장 시각
    shipR: 11, turnRate: 6,  // 함선 충돌 반경, 선회 속도(rad/s)
    dash: { cd: 3, time: 0.35, speedMult: 2.6 },           // 회피(전속 기동): 무적 + 가속
    volley: { cd: 12, range: 280, halfAngleDeg: 35, dmgMult: 5, startCd: 3 }, // 일제 포격: 전방 70° 부채꼴
    autoFire: { interval: 1.0, range: 230 },                // 기본 자동 포격
    reefDmg: 6,
    waveEvery: 7, waveGrowSec: 30, maxAlive: 5,
    sloop:    { hp: 30,  r: 12, speed: 60, keepX: 110, keepY: 170, shotEvery: 3.2, warn: 1.0, dmg: 12, width: 16, len: 560, gold: 20, supplies: 1 },
    flagship: { hp: 260, r: 20, speed: 38, keepX: 40,  keepY: 210, shotEvery: 3.6, warn: 1.1, dmg: 18, width: 18, len: 600, spreadDeg: 20, gold: 150, supplies: 8 },
    clear: { gold: 250, supplies: 15 },   // 원정 완료 보너스
    failKeep: 0.3,                        // 침몰(실패) 시 노획물 30%만 귀환
  },
};

// 조회용 색인
G.DATA.portById = {}; for (const p of G.DATA.ports) G.DATA.portById[p.id] = p;
G.DATA.goodById = {}; for (const g of G.DATA.goods) G.DATA.goodById[g.id] = g;
G.DATA.zoneById = {}; for (const z of G.DATA.zones) G.DATA.zoneById[z.id] = z;
G.DATA.crewById = {}; for (const c of G.DATA.crew) G.DATA.crewById[c.id] = c;
