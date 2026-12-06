// 진입점: 상태 생성, 입력/HUD 연결, 메인 루프
(function () {
  const canvas = document.getElementById('game');
  let state = G.createGame({ seed: 12345 });
  const ui = {
    selected: new Set(),     // 조종 중인 장군/부대 (명령을 내리면 해제됨)
    selectedCityId: null,    // 열려 있는 도시 정보창
    inspectId: null,         // 세부 능력치 창에 띄운 장군/부대 (조종 선택과 별개)
    targetCityId: new Map(), // 부대 id → 이동 목표 도시 id (표시용)
    board: { open: false, sort: 'gold', desc: true, filter: 'all' }, // 내 도시 전체 현황판
    dragBox: null, fx: [], multi: false,
  };
  const renderer = new G.Renderer(canvas);

  function toast(msg) { ui.fx.push({ text: msg, screen: true, x: renderer.w / 2, y: 60, color: '#fde68a', life: 1.5, max: 1.5 }); }
  function home() {
    const cap = G.Util.findBase(state, state.factions.player.capitalId);
    renderer.focus(cap.x, cap.y, 5);
  }

  const actions = {
    build(baseId, type) { const r = G.Commands.build(state, 'player', baseId, type); if (!r.ok) toast(r.msg); },
    educate() { const r = G.Commands.educate(state, 'player'); if (!r.ok) toast(r.msg); },
    restart() {
      state = G.createGame({ seed: (Math.random() * 1e6) | 0 });
      ui.selected.clear(); ui.fx.length = 0; ui.selectedCityId = null; ui.inspectId = null; ui.targetCityId.clear();
      home();
    },
    home,
    focus(x, y, zoomMult) { renderer.focus(x, y, zoomMult); },
    // 도시로 카메라 이동. 현황판이 지도 왼쪽을 가리고 있으면 보이는 영역 가운데로 오게 보정
    focusCity(b) {
      renderer.focus(b.x, b.y, 5);
      const board = document.getElementById('cityboard');
      if (ui.board.open && board && !board.hidden) {
        const cr = canvas.getBoundingClientRect(), br = board.getBoundingClientRect();
        const cover = br.right - cr.left;
        if (cover > 0 && cover < renderer.w * 0.7) renderer.pan(cover / 2, 0);
      }
    },
    cam(v) {
      if (v === 'in') renderer.zoomAt(renderer.w / 2, renderer.h / 2, 1.4);
      else if (v === 'out') renderer.zoomAt(renderer.w / 2, renderer.h / 2, 1 / 1.4);
      else if (v === 'fit') renderer.fit();
      else home();
    },
  };

  const hud = new G.HUD(() => state, ui, actions);
  G.bindInput(canvas, renderer, () => state, ui, actions);

  const resize = () => renderer.resize();
  new ResizeObserver(resize).observe(canvas);
  resize();
  home(); // 시작 시 아군 수도로 카메라 이동

  const EVENT_FX = {
    ambush: e => ({ text: '기습!', color: '#f59e0b' }),
    capture: e => ({ text: e.owner === 'player' ? '점령!' : '적 점령', color: e.owner === 'player' ? '#93c5fd' : '#fca5a5' }),
    destroyed: e => ({ text: '전멸', color: '#e5e7eb' }),
    promote: e => (e.owner === 'player' ? { text: '★ 장군 승격!', color: '#fde047' } : null), // 적 승격은 시야 정보 노출 방지
    trade: e => (e.owner === 'player' ? { text: `⛵ +${Math.round(e.gold)}`, color: '#fde68a' } : null),
    raid: e => (e.owner === 'player' ? { text: '상선 약탈!', color: '#fca5a5' } : null),
    levelup: e => (e.owner === 'player' ? { text: 'Lv UP', color: '#fde047' } : null),
  };

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    G.Sim.update(state, dt);

    // 코어 이벤트 → 화면 이펙트
    for (const e of state.events) {
      const v = EVENT_FX[e.type] && EVENT_FX[e.type](e);
      if (v) ui.fx.push({ text: v.text, color: v.color, x: e.x, y: e.y - 20, life: 1.5, max: 1.5 });
    }
    state.events.length = 0;
    for (const fx of ui.fx) fx.life -= dt;
    ui.fx = ui.fx.filter(fx => fx.life > 0);

    renderer.draw(state, ui);
    hud.update(dt);
    requestAnimationFrame(frame);
  }
  renderer.draw(state, ui);
  hud.render();
  requestAnimationFrame(frame);
})();
