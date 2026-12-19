// 게임 상태: 생성, 파생 스탯, 함선 강화·동료 영입/편성/승급 명령, 저장 직렬화 (DOM 없음)
// 상태는 순수 데이터(JSON 직렬화 가능). 원정 진행 상태(s.exp)는 저장하지 않는다.
var G = globalThis.G = globalThis.G || {};

G.Gear = {
  names: { base: '기본포', light: '별빛 경포', heavy: '월식 중포' },
  clean(raw) {
    const g = { equipped: 'base', shards: 0, bought: 0, recovery: {} };
    for (const id of ['light', 'heavy']) {
      const r = raw?.recovery?.[id];
      const used = r?.used != null && r.used !== false;
      g.recovery[id] = { used, credits: !used && [1, 2].includes(r?.credits) ? r.credits : 0 };
      if (Number.isInteger(raw?.[id]) && raw[id] >= 0 && raw[id] <= 5) g[id] = raw[id];
    }
    if (['light', 'heavy'].includes(raw?.equipped) && g[raw.equipped] != null) g.equipped = raw.equipped;
    if (Number.isInteger(raw?.shards)) g.shards = Math.max(0, Math.min(20, raw.shards));
    if (raw?.bought != null) g.bought = Number.isInteger(raw.bought) && raw.bought >= 0 ? Math.min(4, raw.bought) : 4;
    return g;
  },
  stats(g, id = g?.equipped) {
    if (!['light', 'heavy'].includes(id)) return { fire: 1, reload: 1 };
    return { fire: (id === 'light' ? .9 : 1.55) + .1 * (g[id] || 0), reload: id === 'light' ? .75 : 1.25 };
  },
  quote(s, id) {
    if (!['light', 'heavy'].includes(id)) return null;
    const tier = (s.gear[id] ?? -1) + 1;
    if (tier > 5) return null;
    return { tier, gold: [150,100,200,350,500,800][tier], metal: tier >= 3 ? 2 : 1,
      shards: tier === 0 || tier >= 3 ? 1 : 0, chance: [100,100,100,75,60,50][tier] };
  },
  act(s, port, command, confirmed = false) {
    const g = s.gear, v = s.voyage;
    if (!s.settings.manual || !v.docked || v.sailing || v.pirate || v.riskFish || s.exp ||
        !port || G.Sim.dockPort(s) !== port || typeof command !== 'string') return false;
    if (command === 'buy') {
      if (g.bought >= 4 || g.shards >= 20 || s.gold < 250) return false;
      s.gold -= 250; g.bought++; g.shards++;
      return '별조각 구매 완료';
    }
    const id = command.split('-')[1];
    if (command === 'equip-' + id && (id === 'base' || (['light','heavy'].includes(id) && g[id] != null))) {
      g.equipped = id;
      return this.names[id] + ' 장착';
    }
    const q = this.quote(s, id);
    if (q && command === 'restore-' + id) {
      const r = g.recovery[id];
      if (port !== 'nagasaki' || g[id] !== 0 || r.used || r.credits !== 2 ||
          !(s.gold >= 650 && s.hold.metal?.qty >= 3 && s.hold.fish?.qty >= 2)) return false;
      G.Market.removeCargo(s, 'metal', 3);
      G.Market.removeCargo(s, 'fish', 2);
      s.gold -= 650;
      r.credits = 0;
      r.used = true;
      g[id] = 4;
      return this.names[id] + ' +4 복구 완료';
    }
    if (!q || command !== 'make-' + id + '-' + q.tier || (q.tier === 5 && confirmed !== true) ||
        !(s.gold >= q.gold && g.shards >= q.shards && s.hold.metal?.qty >= q.metal && s.hold.fish?.qty >= 1)) return false;
    G.Market.removeCargo(s, 'metal', q.metal);
    G.Market.removeCargo(s, 'fish', 1);
    s.gold -= q.gold; g.shards -= q.shards;
    if (q.chance === 100 || G.State.rand(s) * 100 < q.chance) {
      g[id] = q.tier;
      return this.names[id] + ' +' + q.tier + ' 완성';
    }
    if (q.tier < 5) return '강화 실패 · 비용 소모, 장비 유지';
    const r = g.recovery[id];
    if (!r.used) r.credits = Math.min(2, r.credits + 1);
    delete g[id];
    if (g.equipped === id) g.equipped = 'base';
    g.shards++;
    return this.names[id] + ' 파괴 · 별조각 1 회수';
  },
};

G.State = {
  VERSION: 1,

  create(nowMs, { manual = this._defaultManual !== false, bulkTrade = (G.bulkTradeEnabled ?? typeof document !== "undefined") } = {}) {
    const B = G.BAL.start;
    const s = {
      bulkTrade: manual && bulkTrade ? 1 : 0,
      v: this.VERSION, gear: G.Gear.clean(),
      gold: B.gold, supplies: B.supplies, seed: B.seed,
      ship: { hull: 0, cannon: 0, sail: 0, hold: 0 },
      crew: {},          // 소장 동료: id → { lv }
      party: [],         // 승선(원정 전투) 편성 동료 id — 화력·내구도·포·재장전, 근해 해적 현상금
      office: [],        // 상관(근해 교역) 편성 동료 id — 교역 차익 보너스. 한 동료는 한 곳에만 (2026-12-08)
      voyage: null,
      log: [],           // 정산 내역 (최신이 앞)
      firstClear: {},
      settings: { manual: manual !== false, autoSail: false, vibrate: true, sound: true, pirateMode: 'alert', scene: 'sail', sheetOpen: true }, // 돛 자동 전환 (기본 수동, 비교 시험용)
      clear: {},
      quest: 0,          // 첫 세션 안내 목표 진행 (G.Quest)
      docks: 0, clockDebt: 0, // 시계를 뒤로 돌린 만큼의 초 (Sim.elapsed)
      friend: {},        // 항구 id → 그 항구에 판 누적 수량 (우호도)
      officers: { nav: null, purser: null, gunner: null, carpenter: null }, tavern: [], tavernIn: null, roster: [], // 고용 간부·주점 후보 (G.Officer)
      contracts: [], contract: null, contractIn: null, fame: 0, // 계약 게시판·상회 명성 (G.Trade.contract*)
      news: null, supplyNews: null, newsIn: null, newsNext: null, // 항구 소문 {port, good, mul, left, dur, cap} (G.Trade.newsTick)
      demand: {},        // 항구.품목 → 수요(판매가 배율, 없으면 1). 수요 포화
      zoneLv: {},        // 위험 해역별 제압한 최고 위험도 (0 = 아직 없음)          // 누적 입항 횟수 (물자 확정 주기용)    // 위험 해역 첫 클리어 여부
      stats: { tradeProfit: 0, bounty: 0, expeditions: 0, clears: 0, routeEdits: 0, sunk: 0, flotsam: 0, contracts: 0, wages: 0, officerFees: 0 },
      savedAt: nowMs || 0,
      exp: null,
    };
    G.Market.init(s);
    s.craft = G.Craft.empty();

    G.Sim.setRoute(s, B.route);

    if (s.settings.manual) G.Market.observeStart(s, nowMs > 0 ? nowMs : undefined);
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
    { // 배에 탄 내 선원 전원 (직책 + 선원실): 사람 수·포술 능력치 → 내구도·화력·포 수, 선원실 인원의 교역 능력치 → 교역 차익
      const A = G.BAL.aboard, O = s.officers || {}, posted = Object.values(O).filter(Boolean), room = s.roster || [], all = posted.concat(room);
      hp += A.hp * all.length;
      fire += A.fire * all.reduce((a, o) => a + o.st.gun, 0);
      guns += Math.floor(all.length / A.gunsEvery);
      trade += A.trade * room.reduce((a, o) => a + o.st.trade, 0);
      if (O.gunner) { guns += 1 + Math.floor(O.gunner.st.gun / A.gunnerGunsPer); gunLv += O.gunner.st.gun / A.gunnerReloadPer; }
      fire = Math.round(fire);
    }
    const ob = G.Officer ? G.Officer.bonus(s) : { nav: 0, trade: 0, gun: 0, fix: 0 };
    const gear = G.Gear.stats(s.gear);
    guns += Math.floor(s.ship.cannon / B.gunsPerCannonLv); // 대포 증설 몇 단계마다 현당 포 +1 (포수를 더 태울 수 있음)
    return {
      capacity: (s.settings?.manual ? B.manualCapacity : B.baseCapacity) + B.capacityPerLv * s.ship.hold,
      maxHp: B.baseHp + B.hpPerLv * s.ship.hull + hp,
      fire: Math.round((B.baseFire + B.firePerLv * s.ship.cannon + fire) * (1 + ob.gun) * gear.fire),
      speed: B.baseSpeed + B.speedPerLv * s.ship.sail,
      guns: Math.min(B.maxGuns, guns),                                            // 현당 동시 발사 포탄 수
      reload: Math.max(B.minReload, B.baseReload / (1 + B.reloadPerLv * gunLv)) * gear.reload,  // 현측 포 재장전(초)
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

  // ── 옛 동료 → 선원 (2026-12-09) ──
  // 예전 저장에 있던 동료를 같은 이름의 선원으로: 승급 단계가 높을수록 등급·능력치가 높음. 상관에 있던 상인은 회계사, 승선한 전투원은 포술장 자리 우선
  legacy(s) {
    const old = s.crew || {}, ids = Object.keys(old).filter(id => G.DATA.crewById[id]);
    if (!ids.length) return [];
    const out = [];
    s.roster = s.roster || []; s.officers = s.officers || {};
    ids.sort((a, b) => old[b].lv - old[a].lv);
    for (const id of ids) {
      const c = G.DATA.crewById[id], lv = Math.max(1, Math.min(5, old[id].lv || 1)), r = G.Officer.seeded('legacy' + id);
      const st = { nav: 25 + Math.floor(r() * 20), trade: 25 + Math.floor(r() * 20), gun: 25 + Math.floor(r() * 20), fix: 25 + Math.floor(r() * 20) };
      st[c.strong] = Math.min(95, 50 + lv * 9);
      const o = G.Officer.clean({ name: c.name, nation: c.nation, age: 26 + lv * 2, grade: lv >= 4 ? 2 : lv >= 2 ? 1 : 0, st });
      const post = c.role === 'merchant' ? 'purser' : 'gunner';
      if (!s.officers[post]) s.officers[post] = o; else if (s.roster.length < G.BAL.officer.rosterMax) s.roster.push(o); else s.gold += (c.cost || 2000) * lv; // 선원실이 꽉 차면 금화로 보상
      out.push(c.name);
    }
    s.crew = {}; s.party = []; s.office = [];
    return out;
  },
  // 특수 선원 (원정 첫 돌파 보상): 명인 등급
  special(s, id) {
    const c = G.DATA.crewById[id]; if (!c) return null;
    const r = G.Officer.seeded('special' + id), st = { nav: 40 + Math.floor(r() * 20), trade: 30 + Math.floor(r() * 20), gun: 40 + Math.floor(r() * 20), fix: 40 + Math.floor(r() * 20) };
    st[c.strong] = 88;
    const o = G.Officer.clean({ name: c.name, nation: c.nation, age: 30, grade: 2, st });
    s.roster = s.roster || []; s.roster.push(o);
    return o;
  },

  // ── 저장 ──
  serialize(s) {
    const settings = {
      ...s.settings,

      manual: s.settings?.manual !== false,
      scene: s.settings && s.settings.scene === 'map' ? 'map' : 'sail',
      sheetOpen: s.settings?.sheetOpen !== false,
    };
    const copy = Object.assign({}, s, { exp: null, settings });
    const p = s.voyage && s.voyage.pirate;
    if (p && p.fighting) copy.voyage = { ...s.voyage, pirate: { ...p, fighting: false, left: 0 } };
    return JSON.stringify(copy);
  },
  deserialize(str) {
    try {
      const o = JSON.parse(str);
      if (!o || o.v !== this.VERSION || !o.voyage) return null;
      const area = G.Routes.areaOf(o), previousArea = G.Routes.maxArea;
      try {
        G.Routes.maxArea = area;
        if (!G.Routes.validRoute(o.voyage.route)) return null;
      } finally { G.Routes.maxArea = previousArea; }
      if (o.settings?.manual !== false && (G.bulkTradeEnabled ?? typeof document !== "undefined") && o.bulkTrade !== 1) G.Market.migrateBulk(o);
      const base = this.create(0, { manual: false });
      const s = Object.assign(base, o, { exp: null });
      // 숫자가 깨진 저장(NaN·음수·문자열)은 기본값으로 — 금화 NaN 하나로 게임 전체가 멈추는 것 방지
      const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
      const def = this.create(0, { manual: false }); // base는 위에서 o로 덮였으니 새 기본값
      s.gold = num(o.gold, def.gold); s.supplies = Math.floor(num(o.supplies, def.supplies));
      const openPort = id => G.DATA.ports.some(p => p.id === id && (p.area || 1) <= area);
      const validNews = n => n && openPort(n.port) && G.DATA.goods.some(g => g.id === n.good);
      if (validNews(s.news) && num(s.news.mul, 0) > 0 && num(s.news.left, 0) > 0) {
        s.news.cap = Math.floor(Object.prototype.hasOwnProperty.call(s.news, 'cap') ? num(s.news.cap, 0) : this.derived(s).capacity * G.BAL.news.capMul); // 옛 저장(cap 없음)은 처음 한도로
      } else s.news = null;
      const supply = o.supplyNews;
      s.supplyNews = s.news && validNews(supply) && num(supply.left, 0) > 0
        ? { port: supply.port, good: supply.good, left: supply.left, dur: num(supply.dur, G.BAL.news.dur),
          mul: G.BAL.news.supplyMul, cap: Math.min(G.BAL.news.units, Math.floor(num(supply.cap, 0))) } : s.news && !Object.hasOwn(o, 'supplyNews') ? G.Trade.supplyPick(s, s.news) : null;
      s.newsNext = validNews(o.newsNext) ? { port: o.newsNext.port, good: o.newsNext.good } : null;
      const V = s.voyage;
      V.departedAt = num(V.departedAt, null);
      V.detour = openPort(V.detour) ? V.detour : null;
      V.detourAt = V.detour !== null && V.detourAt === true;
      const P = G.BAL.pirate;
      s.clear = {};
      for (const lane of G.DATA.lanes) {
        const key = G.Routes.laneKey(lane), count = o.clear && o.clear[key];
        if (Number.isInteger(count) && count > 0 && count <= P.clearDepartures) s.clear[key] = count;
      }
      V.pirateDelay = V.sailing === true ? Math.min(P.delaySec, num(V.pirateDelay, 0)) : 0;
      const p = V.pirate, nodes = V.path && V.path.nodes;
      const validLane = p && Array.isArray(nodes) && nodes.slice(1).some((b, i) => {
        const a = nodes[i];
        return G.Routes.lane(a, b) && G.Routes.laneKey(a, b) === p.lane;
      });
      V.pirate = V.sailing === true && validLane && p.port === nodes[0] && openPort(p.port)
        && num(p.fee, -1) >= 0 && p.delay === P.delaySec && Number.isInteger(p.threat) && p.threat >= 0 && p.threat <= 3
        && num(p.left, -1) >= 0 && p.left <= P.alertSec
        ? { lane: p.lane, port: p.port, fee: p.fee, delay: p.delay, threat: p.threat, left: p.fighting === true ? 0 : p.left, fighting: false }
        : null;
      const okC = c => c && openPort(c.port) && openPort(c.from) && c.port !== c.from
        && G.DATA.goods.some(g => g.id === c.good) && Number.isSafeInteger(c.need) && c.need > 0
        && num(c.gold, -1) >= 0 && num(c.left, 0) > 0 && num(c.supplies, -1) >= 0 && num(c.fame, -1) >= 0
        && (c.tier == null || G.Trade.deliveryTiers.some(t => t.fame === c.tier && t.need * G.Market.lotScale(o, c.good) === c.need));
      const cleanContract = ({ trial, ...c }) => trial === true
        ? { ...G.Trade.earlyOrder, need: G.Trade.earlyOrder.need * G.Market.lotScale(o, G.Trade.earlyOrder.good), left: Math.min(c.left, G.Trade.earlyOrder.left) }
        : { ...c, fame: Math.min(3, Math.floor(c.fame)) };
      const offers = Array.isArray(o.contracts) ? o.contracts.filter(okC).map(cleanContract) : [];
      s.contracts = offers.filter(c => !c.trial && c.tier == null).slice(0, G.BAL.contract.offers);
      for (const { fame } of G.Trade.deliveryTiers) {
        const offer = offers.find(c => c.tier === fame);
        if (offer) s.contracts.push(offer);
      }
      s.contract = okC(o.contract) ? { ...cleanContract(o.contract), got: Math.min(o.contract.need, Math.floor(num(o.contract.got, 0))) } : null;
      if (s.contract?.trial) {
        if (!s.settings.manual) s.contract = null;
        else s.contract.got = 0;
      }
      s.earlyOrderUsed = o.earlyOrderUsed === true || s.contract?.trial === true;
      s.contractIn = o.contractIn == null ? null : num(o.contractIn, null); s.fame = G.Fame.clean(o.fame);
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
      s.gear = G.Gear.clean(o.gear);
      s.ship = Object.assign({ hull: 0, cannon: 0, sail: 0, hold: 0 }, o.ship);
      for (const k in s.ship) s.ship[k] = Math.floor(num(s.ship[k], 0));
      s.stats = Object.assign(def.stats, o.stats); // 새로 생긴 통계 항목은 0으로
      s.settings = Object.assign(def.settings, o.settings);

      s.settings.manual = o.settings?.manual !== false;
      s.settings.pirateMode = s.settings.pirateMode === 'auto' ? 'auto' : 'alert';
      s.settings.scene = s.settings.scene === 'map' ? 'map' : 'sail';
      s.settings.sheetOpen = s.settings.sheetOpen !== false;
      s.legacyNote = this.legacy(s); // 옛 동료 → 선원 (한 번만, 바꾼 뒤엔 s.crew가 빔)

      // Earlier builds stored port observations alongside pirate discoveries.
      s.ledger = o.ledger ?? Object.fromEntries(G.DATA.ports
        .filter(p => o.seen?.[p.id]?.prices).map(p => [p.id, o.seen[p.id]]));
      s.seen = Object.fromEntries(Object.keys(G.DATA.foes)
        .filter(id => o.seen?.[id] === true).map(id => [id, true]));
      G.Market.clean(s);
      G.RiskFish.clean(s);
      s.craft = G.Craft.clean(o.craft, area, s.savedAt);
      s.party = (o.party || []).filter(id => s.crew[id] && G.DATA.crewById[id]);
      s.office = (o.office || []).filter(id => s.crew[id] && G.DATA.crewById[id] && !s.party.includes(id));
      if (!o.office) { // 2026-12-08 이전 저장: 한 편성에 있던 상인은 상관으로 옮김
        for (const id of s.party.slice()) if (G.DATA.crewById[id].role === 'merchant' && s.office.length < G.BAL.crew.officeSlots) {
          s.party.splice(s.party.indexOf(id), 1); s.office.push(id);
        }
      }
      s.contracts = s.contracts.filter(c => G.Trade.deliveryEligible(s, c));
      G.Trade.addEarlyOrder(s);
      return s;
    } catch (e) { return null; }
  },
};
