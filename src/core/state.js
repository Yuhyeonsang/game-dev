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
      party: [],         // 승선(원정 전투) 편성 동료 id — 화력·내구도·포·재장전, 근해 해적 현상금
      office: [],        // 상관(근해 교역) 편성 동료 id — 교역 차익 보너스. 한 동료는 한 곳에만 (2026-12-08)
      voyage: null,
      log: [],           // 정산 내역 (최신이 앞)
      firstClear: {},
      settings: { autoSail: false, vibrate: true, sound: true }, // 돛 자동 전환 (기본 수동, 비교 시험용)
      quest: 0,          // 첫 세션 안내 목표 진행 (G.Quest)
      docks: 0, clockDebt: 0, // 시계를 뒤로 돌린 만큼의 초 (Sim.elapsed)
      friend: {},        // 항구 id → 그 항구에 판 누적 수량 (우호도)
      officers: { nav: null, purser: null, gunner: null, carpenter: null }, tavern: [], tavernIn: null, roster: [], // 고용 간부·주점 후보 (G.Officer)
      contracts: [], contract: null, contractIn: null, fame: 0, // 계약 게시판·상회 명성 (G.Trade.contract*)
      news: null, newsIn: null, // 항구 소문 {port, good, mul, left, dur} (G.Trade.newsTick)
      demand: {},        // 항구.품목 → 수요(판매가 배율, 없으면 1). 수요 포화
      zoneLv: {},        // 위험 해역별 제압한 최고 위험도 (0 = 아직 없음)          // 누적 입항 횟수 (물자 확정 주기용)    // 위험 해역 첫 클리어 여부
      stats: { tradeProfit: 0, bounty: 0, expeditions: 0, clears: 0, routeEdits: 0, sunk: 0, flotsam: 0, contracts: 0, wages: 0, officerFees: 0 },
      savedAt: nowMs || 0,
      exp: null,
    };
    G.Sim.setRoute(s, B.route);
    return s;
  },

  // 기기 날짜 키 (일일 보너스용, 현지 시간)
  dayKey(ms) { const d = new Date(ms == null ? Date.now() : ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; },

  // 결정적 난수 (상태에 시드 저장)
  rand(s) {
    s.seed = (Math.imul(s.seed >>> 0, 1664525) + 1013904223) >>> 0;
    return s.seed / 4294967296;
  },

  // 함선 강화 + 편성 동료로 계산되는 현재 스탯
  derived(s) {
    const B = G.BAL.ship;
    let trade = 0, fire = 0, hp = 0, guns = B.baseGuns, gunLv = 0;
    for (const id of (s.office || [])) {
      const c = G.DATA.crewById[id], lv = s.crew[id] ? s.crew[id].lv : 0;
      trade += (c.trade || 0) * lv;
    }
    for (const id of s.party) {
      const c = G.DATA.crewById[id], lv = s.crew[id] ? s.crew[id].lv : 0;
      fire += (c.fire || 0) * lv; hp += (c.hp || 0) * lv;
      if (c.role === 'fighter' && lv > 0) { guns += 1 + Math.floor((lv - 1) / 2); gunLv += lv; } // 전투원 수·능력치 → 포탄 수·재장전
    }
    const ob = G.Officer ? G.Officer.bonus(s) : { nav: 0, trade: 0, gun: 0, fix: 0 };
    guns += Math.floor(s.ship.cannon / B.gunsPerCannonLv); // 대포 증설 몇 단계마다 현당 포 +1 (포수를 더 태울 수 있음)
    return {
      capacity: B.baseCapacity + B.capacityPerLv * s.ship.hold,
      maxHp: B.baseHp + B.hpPerLv * s.ship.hull + hp,
      fire: Math.round((B.baseFire + B.firePerLv * s.ship.cannon + fire) * (1 + ob.gun)),
      speed: B.baseSpeed + B.speedPerLv * s.ship.sail,
      guns: Math.min(B.maxGuns, guns),                                            // 현당 동시 발사 포탄 수
      reload: Math.max(B.minReload, B.baseReload / (1 + B.reloadPerLv * gunLv)),  // 현측 포 재장전(초)
      daysPerSec: G.BAL.voyage.daysPerSec * (1 + G.BAL.voyage.sailSpeedPerLv * s.ship.sail) * (1 + ob.nav),
      tradeBonus: trade + this.safety(s) + ob.trade,
      safety: this.safety(s),
      repair: ob.fix || 0,                                                         // 수리공: 원정 중 초당 최대 체력 비율 회복
    };
  },

  // 항로 안전도: 제압한 위험도 단계 합 × safetyPerLv (근해 교역 차익 보너스)
  safety(s) {
    const T = G.BAL.exp.threat, base = T.hp.length; let v = 0;
    for (const k in (s.zoneLv || {})) { const n = s.zoneLv[k]; v += Math.min(n, base) * T.safetyPerLv + Math.max(0, n - base) * T.safetyPerLvAfter; }
    return v;
  },

  // 위험도 lv를 처음 제압할 때 늘어나는 안전도 (10단계까지 5%, 이후 2%)
  safetyGain(lv) { const T = G.BAL.exp.threat; return lv <= T.hp.length ? T.safetyPerLv : T.safetyPerLvAfter; },

  // 선단 전투력: √(초당 화력 × 내구도) × 10 — 원정 위험도 권장치와 비교하는 한 숫자
  power(s) {
    const d = this.derived(s);
    return Math.round(Math.sqrt(d.fire * d.guns / d.reload * d.maxHp) * 10);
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
    this.autoPlace(s, id);
    return { ok: true };
  },
  // 새 동료 자동 배치: 상인은 상관 우선, 전투원은 승선 우선 (빈 자리가 있을 때)
  autoPlace(s, id) {
    const C = G.BAL.crew, merchant = G.DATA.crewById[id].role === 'merchant';
    s.office = s.office || [];
    const order = merchant ? ['office', 'party'] : ['party', 'office'];
    for (const k of order) {
      if (s[k].length < (k === 'office' ? C.officeSlots : C.slots)) { s[k].push(id); return k; }
    }
    return null;
  },
  // 배치 전환: where = 'party'(승선) | 'office'(상관). 이미 그곳이면 해제, 다른 곳에 있으면 옮김
  assign(s, id, where) {
    if (!s.crew[id]) return { ok: false, reason: '소장하지 않은 동료' };
    if (where !== 'party' && where !== 'office') return { ok: false, reason: '알 수 없는 자리' };
    s.office = s.office || [];
    const list = s[where], other = s[where === 'party' ? 'office' : 'party'];
    const i = list.indexOf(id);
    if (i >= 0) { list.splice(i, 1); return { ok: true, on: false }; }
    const max = where === 'office' ? G.BAL.crew.officeSlots : G.BAL.crew.slots;
    if (list.length >= max) return { ok: false, reason: (where === 'office' ? '상관' : '승선') + ' 자리 없음' };
    const j = other.indexOf(id); if (j >= 0) other.splice(j, 1);
    list.push(id); return { ok: true, on: true };
  },
  toggleParty(s, id) { return this.assign(s, id, 'party'); },
  promoteCost(lv) { const C = G.BAL.crew; return { gold: Math.round(C.promoteGold * Math.pow(C.promoteGrowth, lv - 1)), supplies: C.promoteSupplies * lv }; },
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
      // 숫자가 깨진 저장(NaN·음수·문자열)은 기본값으로 — 금화 NaN 하나로 게임 전체가 멈추는 것 방지
      const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
      const def = this.create(0); // base는 위에서 o로 덮였으니 새 기본값
      s.gold = num(o.gold, def.gold); s.supplies = Math.floor(num(o.supplies, def.supplies));
      if (s.news && !(G.DATA.portById[s.news.port] && G.DATA.goodById[s.news.good] && num(s.news.mul, 0) > 0 && num(s.news.left, 0) > 0)) s.news = null;
      const okC = c => c && G.DATA.portById[c.port] && G.DATA.portById[c.from] && G.DATA.goodById[c.good] && num(c.need, 0) > 0 && num(c.gold, -1) >= 0 && num(c.left, 0) > 0;
      s.contracts = Array.isArray(o.contracts) ? o.contracts.filter(okC).slice(0, G.BAL.contract.offers) : [];
      s.contract = okC(o.contract) ? Object.assign({ got: 0 }, o.contract) : null; if (s.contract) s.contract.got = num(s.contract.got, 0);
      s.contractIn = o.contractIn == null ? null : num(o.contractIn, null); s.fame = Math.floor(num(o.fame, 0));
      const w = o.week; s.week = w && typeof w === 'object' ? { k: Math.floor(num(w.k, 0)), trade: Math.max(0, Math.floor(num(w.trade, 0))), best: Math.max(0, Math.floor(num(w.best, 0))), clears: Math.max(0, Math.floor(num(w.clears, 0))) } : null;
      s.nick = typeof o.nick === 'string' ? o.nick.slice(0, 12) : '';
      s.officers = {};
      for (const p of G.BAL.officer.posts) s.officers[p.id] = null;
      for (const k in s.officers) s.officers[k] = G.Officer.clean(o.officers && o.officers[k]);
      s.tavern = (Array.isArray(o.tavern) ? o.tavern : []).map(x => G.Officer.clean(x)).filter(Boolean).slice(0, G.BAL.officer.candidates);
      s.tavernIn = o.tavernIn == null ? null : num(o.tavernIn, null);
      s.tavernRolls = Math.max(0, Math.floor(num(o.tavernRolls, 0)));
      s.roster = (Array.isArray(o.roster) ? o.roster : []).map(x => G.Officer.clean(x)).filter(Boolean).slice(0, G.BAL.officer.rosterMax);
      s.newsIn = o.newsIn == null ? null : num(o.newsIn, null);
      s.savedAt = num(o.savedAt, 0); s.docks = Math.floor(num(o.docks, 0)); s.clockDebt = num(o.clockDebt, 0);
      s.ship = Object.assign({ hull: 0, cannon: 0, sail: 0, hold: 0 }, o.ship);
      for (const k in s.ship) s.ship[k] = Math.floor(num(s.ship[k], 0));
      s.stats = Object.assign(def.stats, o.stats); // 새로 생긴 통계 항목은 0으로
      s.settings = Object.assign(def.settings, o.settings);
      s.party = (o.party || []).filter(id => s.crew[id] && G.DATA.crewById[id]);
      s.office = (o.office || []).filter(id => s.crew[id] && G.DATA.crewById[id] && !s.party.includes(id));
      if (!o.office) { // 2026-12-08 이전 저장: 한 편성에 있던 상인은 상관으로 옮김
        for (const id of s.party.slice()) if (G.DATA.crewById[id].role === 'merchant' && s.office.length < G.BAL.crew.officeSlots) {
          s.party.splice(s.party.indexOf(id), 1); s.office.push(id);
        }
      }
      return s;
    } catch (e) { return null; }
  },
};
