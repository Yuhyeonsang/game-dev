// 게임 상태 생성. 상태는 순수 데이터(직렬화 가능한 객체)로만 구성한다.
var G = globalThis.G = globalThis.G || {};

(function () {
  const C = G.CONFIG;

  G.createGame = function (opts) {
    opts = opts || {};
    const seed = opts.seed != null ? opts.seed : 12345;
    const scenario = opts.scenario || G.SCENARIO;
    const map = G.Geo.buildMap(opts.world || G.WORLD, scenario);
    const capitals = { [scenario.factions.player.capital]: 'player', [scenario.factions.enemy.capital]: 'enemy' };

    const bases = scenario.cities.map(([id, name, lat, lon]) => {
      const pos = G.Geo.project(lon, lat);
      const owner = capitals[id] || null;
      const capital = !!owner;
      const info = G.Geo.cityYields(map, pos.x, pos.y, capital);
      return {
        id, name, lat, lon, x: pos.x, y: pos.y, owner, capital,
        specialty: info.specialty, yields: info.yields, terrainMix: info.mix,
        terrain: G.Util.tileAt(map, pos.x, pos.y),
        focus: 'balanced',
        capture: { by: null, progress: 0 },
        slots: capital ? C.baseSlots.capital : C.baseSlots.normal,
        buildings: [],                     // [{type, buildLeft, progress, starved}]
        reserve: { sword: 0, archer: 0 },  // 건물이 채운 예비 병력 (장군에게 집결 대기)
      };
    });

    const state = {
      time: 0,
      speed: 1,
      paused: false,
      seed,
      scenarioName: scenario.name,
      map,
      bases,
      routes: [], adj: {},
      supplyNet: { player: new Set(), enemy: new Set() },
      squads: [],
      nextId: 1,
      factions: {
        player: { food: C.start.food, gold: C.start.gold, knowledge: C.start.knowledge, capitalId: scenario.factions.player.capital },
        enemy:  { food: C.start.food, gold: C.start.gold, knowledge: C.start.knowledge, capitalId: scenario.factions.enemy.capital },
      },
      settings: { intelThreshold: C.intel.defaultThreshold },
      visible: { player: new Set(), enemy: new Set() },
      log: [],
      events: [], // UI가 소비하는 일회성 이벤트 (기습, 점령, 승격 등)
      reinforcements: [], // 거점 → 장군으로 이동 중인 충원 병력
      ships: [],          // 항해 중인 상선 (trade.js)
      ai: { timer: C.ai.firstThink, garrisonId: null, ambusherId: null },
      result: null, // 'victory' | 'defeat'
    };
    G.Routes.build(state, scenario);

    // 수도마다 병영 1채(완공)와 칼병 장군 1명 + 일반 칼병·활병 부대로 시작
    for (const owner of ['player', 'enemy']) {
      const cap = G.Util.findBase(state, state.factions[owner].capitalId);
      cap.buildings.push({ type: 'barracks', buildLeft: 0, progress: 0, starved: false });
      const at = (dx, dy) => G.Util.nearestLand(map, cap.x + dx, cap.y + dy);
      const g = at(6, 0); G.Army.makeGeneral(state, owner, 'sword', g.x, g.y, C.squadSize, C.general.startGrowth);
      const a = at(-6, 4); G.createSquad(state, owner, 'sword', a.x, a.y);
      const b = at(0, -6); G.createSquad(state, owner, 'archer', b.x, b.y);
    }

    G.Routes.updateSupply(state);
    G.Sim.refreshVisibility(state);
    G.log(state, `게임 시작 (${scenario.name}): 주변 도시를 점령하고 적 수도 ${G.Util.findBase(state, state.factions.enemy.capitalId).name}을(를) 함락하세요.`);
    return state;
  };

  G.createSquad = function (state, owner, type, x, y, count) {
    const ut = C.unitTypes[type];
    const n = count != null ? count : C.squadSize;
    const s = {
      id: state.nextId++, owner, type, x, y,
      count: n, hp: n * ut.hpPer, maxHp: n * ut.hpPer,
      order: null,       // {kind:'move', x, y} | {kind:'attack', id}
      chaseId: null,     // 자동 교전 대상
      targetId: null,    // 이번 스텝에 겨눈 대상 (표시용)
      moving: false,
      firing: false,
      ambush: false,     // 잠복 태세 (숲에서 정지하면 은신)
      hidden: false,
      stillTime: 0,
      launchTimer: 0,    // 기습 개시 후 첫 타격까지 남은 시간
      surprise: 0,       // 기습 보너스 남은 시간
      general: null,     // 장군 부대면 {name, growth, level, exp}
      cap: n,            // 최대 병력 (장군 부대는 장군 능력에 따라 증가)
      rallyTimer: 0,
      rallying: false,   // 대기 집결 중 (표시용)
      supplied: true,    // 보급선 연결 여부
      attrition: 0,
    };
    state.squads.push(s);
    return s;
  };

  G.log = function (state, msg) {
    state.log.push({ t: state.time, msg });
    if (state.log.length > 60) state.log.shift();
  };
})();
