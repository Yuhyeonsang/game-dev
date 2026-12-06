// 게임 규칙 수치. 밸런스 조정은 이 파일만 수정한다. (DOM 의존 없음)
var G = globalThis.G = globalThis.G || {};

G.CONFIG = {
  // 세계지도: 등장방형 투영(경도·위도를 그대로 x·y로), 1° = unitsPerDeg 월드 단위, 지형 격자 1칸 = 1°
  // ※ 투영법은 SPEC 9장 미결 사항에 대한 임시안
  map: { lonMin: -180, lonMax: 180, latMin: -58, latMax: 84, unitsPerDeg: 10 }, // 3600 x 1420 월드 단위

  // 루트: 도시 간 육로/해로. 루트 위 이동 속도 배율, 루트 밖 도보 허용 거리
  route: {
    landSpeed: 1.25,     // 육로(도로) 속도 배율, 지형 감속은 roadMinTerrain까지만
    roadMinTerrain: 0.75,
    landUnitMult: 0.6,   // 육상 이동(육로·도보·추격) 전체 감속: 전술 판단·잠복·조우전 대응 여유 확보 (SPEC 3.8)
    seaSpeed: 2.2,       // 해로(선박) 속도 배율: 육로(1.25×0.6=0.75)의 약 3배
    walkCost: 0.8,       // 경로 탐색 시 루트 밖 도보의 속도 가정치
    offRouteMax: 120,    // 루트 밖 도보 최대 거리 (12°) — 이보다 멀면 루트를 타야 함
    snap: 10,            // 이 거리 안이면 도시에 있는 것으로 간주
  },

  // 보급: 아군 도시에서 루트로 이어진(적 도시를 거치지 않는) 도시·루트 근처에 있어야 보급됨
  supply: {
    cityRange: 60,       // 보급 도시 반경
    routeRange: 20,      // 보급 루트 양옆 거리
    unsuppliedDmg: 0.75, // 보급이 끊기면 피해 ×0.75
    attritionSec: 10,    // 보급이 끊기면 이 시간마다 1명씩 이탈
  },

  squadSize: 20, // 시작 부대 인원

  unitTypes: {
    sword:  { name: '칼병', hpPer: 10, dmgPer: 0.35, range: 8,  speed: 14, vision: 60 },
    archer: { name: '활병', hpPer: 7,  dmgPer: 0.28, range: 40, speed: 12, vision: 70 },
  },

  // 건물 자동 충원: 건물이 interval초마다 batch명을 거점 예비 병력에 채운다 (병사당 식량 소모)
  // ※ 수치는 SPEC 9장 미결 사항에 대한 임시 값
  buildings: {
    barracks: { name: '병영',   unit: 'sword',  cost: { food: 80, gold: 40 }, buildTime: 8,  interval: 6, batch: 4, foodPerSoldier: 2, reserveCap: 30 },
    range:    { name: '궁술장', unit: 'archer', cost: { food: 60, gold: 80 }, buildTime: 10, interval: 7, batch: 3, foodPerSoldier: 2, reserveCap: 24 },
  },
  baseSlots: { capital: 3, normal: 2 },

  // 장군: 충원 때마다 인재의 성장력(0~99)을 굴려 높은 성장력이면 승격, 아니면 낮은 확률로 랜덤 승격
  general: {
    promoteGrowth: 92,     // 성장력이 이 값 이상이면 장군으로 승격
    randomChance: 0.04,    // 그 외 랜덤 승격 확률
    maxPerFaction: 4,
    startGrowth: 60,       // 시작 장군 성장력
    baseCap: 30,           // 부대 최대 병력 = baseCap + (레벨-1)×capPerLevel + 성장력×capPerGrowth
    capPerLevel: 8,
    capPerGrowth: 0.3,
    expPerSec: 0.6,        // 시간 경험치 (성장력이 높을수록 빠름)
    expPerDamage: 0.15,    // 전투 경험치
    expPerLevel: 40,       // 레벨업 필요 경험치 = 레벨 × expPerLevel
    maxLevel: 10,
    dmgPerLevel: 0.05,     // 레벨당 부대 피해 +5%
    sizePerGrowth: 0.006,  // 몸집 배율 = 1 + 성장력×sizePerGrowth + (레벨-1)×sizePerLevel
    sizePerLevel: 0.1,
    maxScale: 2.4,
  },

  // 장군 대기 집결: 대기 중인 장군에게 거점 예비 병력이 조금씩 이동해 합류
  // range는 루트 경로 비용(거리/속도 배율) 기준
  rally: { interval: 1.5, batch: 3, range: 600, speed: 18 },

  // 공격 병과 → 대상 병과 피해 배율
  counters: {
    sword:  { archer: 1.5 },
    archer: { sword: 1.2 },
  },

  combat: {
    acquireRange: 45,        // 대기 중 부대가 적을 자동 인식·추격하는 거리
    archerMeleeDist: 10,     // 이 거리 안에서는 활병 피해 감소
    archerMeleePenalty: 0.5,
  },

  // 지형: 잠복(conceal), 이동, 시야/사거리, 도시 주변 칸에 따른 자원 수급(food/gold per cell)
  terrain: {
    ocean:    { name: '바다', speed: 0.4 },
    plain:    { name: '평원', speed: 1.0, food: 0.06 },
    coast:    { name: '해안', speed: 1.0, food: 0.03, gold: 0.1 },
    forest:   { name: '숲',   speed: 0.6, conceal: true, food: 0.03, gold: 0.02 },
    mountain: { name: '산악', speed: 0.5, conceal: true, visionBonus: 25, rangeBonus: 10, gold: 0.08 },
  },

  ambush: {
    setupTime: 2,            // 숲·산악에서 정지한 채 이 시간이 지나면 은신
    triggerRange: 35,        // 은신한 칼병이 기습을 개시하는 거리 (활병은 사거리)
    launchWindow: 5,         // 기습 개시 후 이 시간 안에 첫 타격이 들어가야 보너스
    surpriseMult: 1.8,       // 기습 피해 배율
    surpriseDuration: 4,     // 기습 보너스 지속 시간
    hiddenDetectBase: 18,    // 은신 부대 탐지 거리 = base + 책사 지식 × perKnowledge
    detectPerKnowledge: 0.3,
  },

  base: {
    captureRadius: 25,
    captureTime: 8,          // 단독 점유 시 점령까지 걸리는 시간(초)
    vision: 80,
    yieldRadius: 3,          // 도시 주변 (2r+1)² 칸의 지형으로 수급량 결정
    baseYield: { food: 0.5, gold: 0.4 },
    capitalMult: 1.5,
    optimizeBonus: 0.5,      // 특산 자원에 집중하면 +50%
    offFocusBonus: 0.15,     // 특산이 아닌 자원에 집중하면 +15%
    otherPenalty: 0.7,       // 집중하지 않은 자원은 ×0.7
  },

  education: { baseCost: 40, costPerKnowledge: 1.5, gain: 10, max: 100 },

  intel: {
    defaultThreshold: 30,    // 책사 지식이 이 값 "이하"이면 인원 수 "알 수 없음"
    minAccuracy: 0.4,        // 지식 0일 때 일치율 (지식 100이면 1.0)
  },

  start: { food: 150, gold: 100, knowledge: 30 },

  // 배 무역 (※ 임시 값, SPEC 3.8). 해로가 있는 항구 도시가 주기적으로 상선을 보내 도착 시 금을 벌고 시장이 성장한다
  trade: {
    interval: 20,          // 항구 도시가 상선을 보내는 주기(초). 도시당 동시에 1척
    shipSpeed: 14,         // 상선 기본 속도 (× route.seaSpeed)
    baseCargo: 6,          // 상선 1척 기본 금
    cargoPerDist: 0.04,    // 항로 길이 1당 추가 금
    marketMax: 10,         // 시장 레벨 상한 (무역 1회 완료마다 양쪽 아군 항구 +1)
    marketBonusPer: 0.03,  // 시장 레벨당 도시 금 수입 +3% (최대 +30%)
    raidRange: 15,         // 적 부대가 이 거리 안에 오면 상선 약탈(침몰)
    rateWindow: 60,        // 도시별 해상 무역 수입(초당) 표시용 평균 기간
  },

  // 도시 현황 (※ 임시 값, SPEC 9장 미결). 세금/무역은 기존 금 수입을 나눠 보여주는 것이라 밸런스에는 영향 없음
  city: {
    intimacy: { capital: 80, start: 50, captured: 20, gain: 0.3, loss: 0.2, max: 100 }, // 친밀도: 보급 연결 시 초당 +gain, 끊기면 -loss
  },

  // 출진 조건은 대기 부대 병력 합계 기준. 아군 도시 공격은 3분 이후부터
  ai: { thinkInterval: 4, firstThink: 8, capitalAttackAfter: 180, neutralStrength: 20, attackStrength: 60 },
};
