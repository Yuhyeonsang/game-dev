// 마우스·터치·키보드 입력 → 카메라 조작 / G.Commands 호출
// PC: 휠 확대/축소, 클릭 후 드래그(아무 버튼)로 지도 이동, Shift+드래그 범위 선택, 좌클릭 선택/명령, 우클릭(드래그 없이) 명령
// 모바일: 두 손가락 핀치 확대/축소 + 이동, 한 손가락 드래그 지도 이동, 탭 선택/명령 ([다중 선택] 켜면 드래그 범위 선택)
// 도시를 탭: 부대를 선택하지 않았으면 도시 정보창, 선택했으면 그 도시로 이동 명령
var G = globalThis.G = globalThis.G || {};

(function () {
  const DRAG_PX = 10;

  G.bindInput = function (canvas, renderer, getState, ui, actions) {
    const pointers = new Map();
    let down = null;   // 한 손가락/마우스 제스처
    let pinch = null;  // 두 손가락 제스처

    function local(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    // 화면 픽셀 기준 판정 (확대 배율과 무관하게 손가락으로 누르기 쉽게)
    function hitSquad(state, p, owner) {
      let best = null, bd = Infinity;
      for (const s of state.squads) {
        if (s.owner !== owner) continue;
        if (owner === 'enemy' && !state.visible.player.has(s.id)) continue;
        if (G.UIView.squadCity(state, s)) continue; // 도시 주둔 부대는 도시 정보창에서 선택
        const q = renderer.worldToScreen(s.x, s.y);
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d <= renderer.squadRadius(s) + 10 && d < bd) { bd = d; best = s; }
      }
      return best;
    }
    function hitCity(state, p) {
      let best = null, bd = 20;
      for (const b of state.bases) {
        const q = renderer.worldToScreen(b.x, b.y);
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < bd) { bd = d; best = b; }
      }
      return best;
    }

    // 선택(조종) 중인 부대에 명령. 명령이 들어가면 조종 선택(ui.selected)을 해제한다.
    // → 이후 도시 클릭은 단순 조회가 되어, 출발 도시를 눌러도 장군이 되돌아가지 않는다.
    //   (능력치 창 ui.inspectId 는 그대로 남아 이동 상태를 계속 볼 수 있음)
    function order(state, p, targetCity) {
      const ids = [...ui.selected];
      if (!ids.length) return false;
      const w = renderer.screenToWorld(p.x, p.y);
      const enemy = !targetCity && hitSquad(state, p, 'enemy');
      const city = targetCity || (!enemy && hitCity(state, p));
      let ok;
      if (enemy) ok = G.Commands.attack(state, 'player', ids, enemy.id);
      else ok = G.Commands.move(state, 'player', ids, city ? city.x : w.x, city ? city.y : w.y) > 0;
      const pt = city || w;
      ui.fx.push(ok ? { text: enemy ? '⚔' : city ? `→ ${city.name}` : '•', x: pt.x, y: pt.y, color: enemy ? '#fca5a5' : '#fff', life: 0.8, max: 0.8 }
        : { text: '갈 수 없음 (루트 없음)', x: w.x, y: w.y, color: '#fca5a5', life: 1, max: 1 });
      if (ok) {
        for (const id of ids) { if (city) ui.targetCityId.set(id, city.id); else ui.targetCityId.delete(id); }
        ui.selected.clear();
      }
      return true;
    }

    // 판정 우선순위: 아군 장군/부대 > 적 부대 > 도시 > 빈 땅
    function tap(state, p, shift) {
      const own = hitSquad(state, p, 'player');
      if (own) {
        if (shift || ui.multi) { ui.selected.has(own.id) ? ui.selected.delete(own.id) : ui.selected.add(own.id); }
        else { ui.selected.clear(); ui.selected.add(own.id); }
        ui.inspectId = own.id; // 도시 정보창(ui.selectedCityId)은 그대로 둔다
        return;
      }
      if (hitSquad(state, p, 'enemy')) { order(state, p); return; }
      const city = hitCity(state, p);
      if (city) {
        const sel = [...ui.selected].map(id => G.Util.findSquad(state, id)).filter(Boolean);
        // 조종 중인 부대가 있고, 이 도시가 그 부대의 현재 도시가 아니면 → 이동 명령
        if (sel.length && !sel.every(s => G.UIView.squadCity(state, s) === city)) { order(state, p, city); return; }
        ui.selectedCityId = city.id; // 그 외에는 도시 조회만
        return;
      }
      if (order(state, p)) return;
      ui.selectedCityId = null;
    }

    canvas.addEventListener('contextmenu', e => e.preventDefault());

    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        // 핀치 시작: 진행 중이던 선택 제스처 취소
        down = null; ui.dragBox = null;
        const [a, b] = [...pointers.values()];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
        return;
      }
      if (pointers.size > 2 || pinch) return;
      down = { id: e.pointerId, button: e.button, sx: p.x, sy: p.y, last: p, dragging: false, shift: e.shiftKey };
    });

    canvas.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId)) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (pinch.dist > 0) renderer.zoomAt(mid.x, mid.y, dist / pinch.dist);
        renderer.pan(mid.x - pinch.mid.x, mid.y - pinch.mid.y);
        pinch = { dist, mid };
        return;
      }
      if (!down || e.pointerId !== down.id) return;
      if (!down.dragging && Math.hypot(p.x - down.sx, p.y - down.sy) > DRAG_PX) down.dragging = true;
      if (!down.dragging) return;
      if (!(down.button === 0 && (down.shift || ui.multi))) {
        renderer.pan(p.x - down.last.x, p.y - down.last.y); // 클릭 후 드래그: 지도 이동
      } else { // Shift(또는 다중 선택 모드) + 드래그: 범위 선택
        const a = renderer.screenToWorld(down.sx, down.sy), b = renderer.screenToWorld(p.x, p.y);
        ui.dragBox = { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
      }
      down.last = p;
    });

    function end(e, cancel) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pinch) { if (pointers.size < 2) pinch = null; down = null; return; }
      if (!down || e.pointerId !== down.id) return;
      const state = getState();
      const p = local(e);
      if (!cancel) {
        if (down.button === 2 && !down.dragging) order(state, p);
        else if (down.button === 0 && down.dragging && ui.dragBox) {
          const b = ui.dragBox;
          const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
          if (!down.shift && !ui.multi) ui.selected.clear();
          for (const s of state.squads) {
            if (s.owner === 'player' && s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1) ui.selected.add(s.id);
          }
        } else if (down.button === 0 && !down.dragging) tap(state, p, down.shift);
      }
      ui.dragBox = null;
      down = null;
    }
    canvas.addEventListener('pointerup', e => end(e, false));
    canvas.addEventListener('pointercancel', e => end(e, true));

    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const p = local(e);
      renderer.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });

    window.addEventListener('keydown', e => {
      if (e.target && e.target.tagName === 'INPUT') return;
      const state = getState();
      const ids = [...ui.selected];
      switch (e.key) {
        case ' ': G.Commands.togglePause(state); e.preventDefault(); break;
        case '1': G.Commands.setSpeed(state, 1); break;
        case '2': G.Commands.setSpeed(state, 2); break;
        case '3': G.Commands.setSpeed(state, 4); break;
        case 'a': case 'A': G.Commands.toggleAmbush(state, 'player', ids); break;
        case 's': case 'S': G.Commands.stop(state, 'player', ids); break;
        case 'e': case 'E': actions.educate(); break;
        case 'g': case 'G': { // 장군 순환 선택 + 카메라 이동
          const gens = G.Army.generalsOf(state, 'player');
          if (!gens.length) break;
          const cur = gens.findIndex(s => ui.selected.has(s.id));
          const next = gens[(cur + 1) % gens.length];
          ui.selected.clear(); ui.selected.add(next.id); ui.inspectId = next.id;
          renderer.focus(next.x, next.y);
          break;
        }
        case 'ArrowLeft': renderer.pan(80, 0); e.preventDefault(); break;
        case 'ArrowRight': renderer.pan(-80, 0); e.preventDefault(); break;
        case 'ArrowUp': renderer.pan(0, 80); e.preventDefault(); break;
        case 'ArrowDown': renderer.pan(0, -80); e.preventDefault(); break;
        case '+': case '=': renderer.zoomAt(renderer.w / 2, renderer.h / 2, 1.3); break;
        case '-': case '_': renderer.zoomAt(renderer.w / 2, renderer.h / 2, 1 / 1.3); break;
        case 'Home': renderer.fit(); break;
        case 'h': case 'H': actions.home(); break;
        case 'c': case 'C': ui.board.open = !ui.board.open; break;
        case 'Escape': ui.selected.clear(); ui.selectedCityId = null; ui.inspectId = null; break;
        default: return;
      }
    });
  };
})();
