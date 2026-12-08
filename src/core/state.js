// 게임 상태: 생성, 파생 스탯, 함선 강화·동료 영입/편성/승급 명령, 저장 직렬화 (DOM 없음)
// 상태는 순수 데이터(JSON 직렬화 가능). 원정 진행 상태(s.exp)는 저장하지 않는다.
var G = globalThis.G = globalThis.G || {};

G.State = {
  VERSION: 1,

  create(nowMs) {
    const B = G.BAL.start;
    const s = {
      v: this.VERSION,
      gold: B.gold, supplies: B.supplies, seed: B.seed,
      ship: { hull: 0, cannon: 0, sail: 0, hold: 0 },
      crew: {},          // 소장 동료: id → { lv }
      party: [],         // 편성(승선) 중인 동료 id
      voyage: null,
      log: [],           // 정산 내역 (최신이 앞)
      firstClear: {},
      quest: 0,          // 첫 세션 안내 목표 진행 (G.Quest)
      docks: 0,
      demand: {},        // 항구.품목 → 수요(판매가 배율, 없으면 1). 수요 포화
      zoneLv: {},        // 위험 해역별 제압한 최고 위험도 (0 = 아직 없음)          // 누적 입항 횟수 (물자 확정 주기용)    // 위험 해역 첫 클리어 여부
      stats: { tradeProfit: 0, bounty: 0, expeditions: 0, clears: 0, routeEdits: 0 },
      savedAt: nowMs || 0,
      exp: null,
    };
    G.Sim.setRoute(s, B.route);
    return s;
  },

  // 결정적 난수 (상태에 시드 저장)
  rand(s) {
    s.seed = (Math.imul(s.seed >>> 0, 1664525) + 1013904223) >>> 0;
    return s.seed / 4294967296;
  },

  // 함선 강화 + 편성 동료로 계산되는 현재 스탯
  derived(s) {
    const B = G.BAL.ship;
    let trade = 0, fire = 0, hp = 0, guns = B.baseGuns, gunLv = 0;
    for (const id of s.party) {
      const c = G.DATA.crewById[id], lv = s.crew[id] ? s.crew[id].lv : 0;
      trade += (c.trade || 0) * lv; fire += (c.fire || 0) * lv; hp += (c.hp || 0) * lv;
      if (c.role === 'fighter' && lv > 0) { guns += 1 + Math.floor((lv - 1) / 2); gunLv += lv; } // 전투원 수·능력치 → 포탄 수·재장전
    }
    return {
      capacity: B.baseCapacity + B.capacityPerLv * s.ship.hold,
      maxHp: B.baseHp + B.hpPerLv * s.ship.hull + hp,
      fire: B.baseFire + B.firePerLv * s.ship.cannon + fire,
      speed: B.baseSpeed + B.speedPerLv * s.ship.sail,
      guns: Math.min(B.maxGuns, guns),                                            // 현당 동시 발사 포탄 수
      reload: Math.max(B.minReload, B.baseReload / (1 + B.reloadPerLv * gunLv)),  // 현측 포 재장전(초)
      daysPerSec: G.BAL.voyage.daysPerSec * (1 + G.BAL.voyage.sailSpeedPerLv * s.ship.sail),
      tradeBonus: trade + this.safety(s),
      safety: this.safety(s),
    };
  },

  // 항로 안전도: 제압한 위험도 단계 합 × safetyPerLv (근해 교역 차익 보너스)
  safety(s) {
    let n = 0; for (const k in (s.zoneLv || {})) n += s.zoneLv[k];
    return n * G.BAL.exp.threat.safetyPerLv;
  },

  canPay(s, c) { return s.gold >= c.gold && s.supplies >= c.supplies; },
  pay(s, c) { s.gold -= c.gold; s.supplies -= c.supplies; },

  // ── 함선 강화 ──
  upgradeCost(lv) {
    const U = G.BAL.upgrade;
    return { gold: Math.round(U.goldBase * Math.pow(U.goldGrowth, lv)), supplies: U.suppliesBase + U.suppliesPerLv * lv };
  },
  upgradeShip(s, key) {
    if (!(key in s.ship)) return { ok: false, reason: '알 수 없는 항목' };
    const lv = s.ship[key];
    if (lv >= G.BAL.upgrade.maxLv) return { ok: false, reason: '최대 단계' };
    const c = this.upgradeCost(lv);
    if (!this.canPay(s, c)) return { ok: false, reason: '금화/물자 부족' };
    this.pay(s, c); s.ship[key]++;
    return { ok: true };
  },

  // ── 동료 ──
  recruit(s, id) {
    const c = G.DATA.crewById[id];
    if (!c || c.special || c.cost == null) return { ok: false, reason: '영입 불가' };
    if (s.crew[id]) return { ok: false, reason: '이미 영입함' };
    if (s.gold < c.cost) return { ok: false, reason: '금화 부족' };
    s.gold -= c.cost; s.crew[id] = { lv: 1 };
    if (s.party.length < G.BAL.crew.slots) s.party.push(id); // 빈 자리가 있으면 바로 편성
    return { ok: true };
  },
  toggleParty(s, id) {
    if (!s.crew[id]) return { ok: false, reason: '소장하지 않은 동료' };
    const i = s.party.indexOf(id);
    if (i >= 0) { s.party.splice(i, 1); return { ok: true, on: false }; }
    if (s.party.length >= G.BAL.crew.slots) return { ok: false, reason: '편성 자리 없음' };
    s.party.push(id); return { ok: true, on: true };
  },
  promoteCost(lv) { const C = G.BAL.crew; return { gold: C.promoteGold * lv * lv, supplies: C.promoteSupplies * lv }; },
  promote(s, id) {
    const m = s.crew[id];
    if (!m) return { ok: false, reason: '소장하지 않은 동료' };
    if (m.lv >= G.BAL.crew.maxLv) return { ok: false, reason: '최대 단계' };
    const c = this.promoteCost(m.lv);
    if (!this.canPay(s, c)) return { ok: false, reason: '금화/물자 부족' };
    this.pay(s, c); m.lv++;
    return { ok: true };
  },

  // ── 저장 ──
  serialize(s) {
    const copy = Object.assign({}, s, { exp: null });
    return JSON.stringify(copy);
  },
  deserialize(str) {
    try {
      const o = JSON.parse(str);
      if (!o || o.v !== this.VERSION || !o.voyage || !G.Routes.validRoute(o.voyage.route)) return null;
      const base = this.create(0);
      const s = Object.assign(base, o, { exp: null });
      s.ship = Object.assign({ hull: 0, cannon: 0, sail: 0, hold: 0 }, o.ship);
      s.stats = Object.assign(base.stats, o.stats);
      s.party = (o.party || []).filter(id => s.crew[id] && G.DATA.crewById[id]);
      return s;
    } catch (e) { return null; }
  },
};
