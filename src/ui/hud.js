// DOM HUD. 패널 HTML이 바뀔 때만 갱신하고, 클릭은 data-action 위임으로 처리한다.
var G = globalThis.G = globalThis.G || {};

(function () {
  const C = G.CONFIG;
  const OWNER_NAME = { player: '아군', enemy: '적', null: '중립' };
  const FOCUS_NAME = { balanced: '균형', food: '식량', gold: '금' };

  function fmtTime(t) {
    const m = Math.floor(t / 60), s = Math.floor(t % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  function costText(c) {
    return [c.food ? `🌾${c.food}` : '', c.gold ? `💰${c.gold}` : ''].filter(Boolean).join(' ');
  }
  const SEG_NAME = { land: '육로 이동', sea: '해로 이동', walk: '이동' };
  function squadStatus(s) {
    const sup = s.supplied ? '' : ' · <span class="warn">보급 끊김</span>';
    return squadState(s) + sup;
  }
  function squadState(s) {
    if (s.surprise > 0) return '기습 중';
    if (s.hidden) return '잠복 중';
    if (s.firing) return '교전';
    if (s.ambush) return s.stillTime > 0 ? `잠복 준비 ${Math.max(0, C.ambush.setupTime - s.stillTime).toFixed(1)}s` : '잠복 태세(숲에서 정지 시 은신)';
    if (s.moving) return SEG_NAME[s.seg] || '이동';
    if (s.general && s.rallying) return '대기 · 병력 집결 중';
    if (s.general && s.count >= s.cap) return '대기 · 병력 가득';
    return '대기';
  }

  function HUD(getState, ui, actions) {
    this.getState = getState;
    this.ui = ui;
    this.actions = actions;
    this.el = id => document.getElementById(id);
    this.cache = {};
    this.acc = 0;

    // 버튼을 누르고 있는 동안 innerHTML이 교체되면 click이 사라지므로 갱신을 멈춘다
    this.pressing = false;
    document.addEventListener('pointerdown', e => { if (e.target.closest('[data-action]')) this.pressing = true; });
    document.addEventListener('pointerup', () => { setTimeout(() => { this.pressing = false; }, 0); });
    document.addEventListener('pointercancel', () => { this.pressing = false; });

    document.body.addEventListener('click', e => {
      const btn = e.target.closest('[data-action]');
      if (!btn || btn.disabled) return;
      this.handle(btn.dataset.action, btn.dataset);
      this.render(true);
    });

    const slider = this.el('threshold');
    slider.value = getState().settings.intelThreshold;
    slider.addEventListener('input', () => {
      G.Commands.setIntelThreshold(this.getState(), Number(slider.value));
      this.render(true);
    });
  }

  HUD.prototype.handle = function (action, data) {
    const state = this.getState(), ui = this.ui, ids = [...ui.selected];
    switch (action) {
      case 'speed': G.Commands.setSpeed(state, Number(data.v)); break;
      case 'build': this.actions.build(data.base, data.type); break;
      case 'selectGeneral': if (!ui.multi) ui.selected.clear(); ui.selected.add(Number(data.id)); ui.inspectId = Number(data.id); break;
      case 'pickSquad': { // 도시 정보창에서 부대(장군) 선택 → 세부 능력치 표시
        const id = Number(data.id);
        if (ui.multi) { ui.selected.has(id) ? ui.selected.delete(id) : ui.selected.add(id); }
        else { ui.selected.clear(); ui.selected.add(id); }
        ui.inspectId = id;
        break;
      }
      case 'unpick': ui.selected.delete(Number(data.id)); break;
      case 'inspectEnemy': ui.inspectId = Number(data.id); break;
      case 'closeUnit': ui.inspectId = null; break;
      case 'educate': this.actions.educate(); break;
      case 'ambush': G.Commands.toggleAmbush(state, 'player', ids); break;
      case 'stop': G.Commands.stop(state, 'player', ids); break;
      case 'deselect': ui.selected.clear(); ui.inspectId = null; break;
      case 'selectAll': state.squads.forEach(s => s.owner === 'player' && ui.selected.add(s.id)); break;
      case 'multi': ui.multi = !ui.multi; break;
      case 'focus': G.Commands.setFocus(state, 'player', data.base, data.focus); break;
      case 'restart': this.actions.restart(); break;
      case 'focusCity': { const b = G.Util.findBase(state, data.base); ui.selectedCityId = b.id; this.actions.focusCity(b); break; }
      case 'board': ui.board.open = !ui.board.open; break;
      case 'boardSort': if (ui.board.sort === data.k) ui.board.desc = !ui.board.desc; else { ui.board.sort = data.k; ui.board.desc = data.k !== 'name'; } break;
      case 'boardFilter': ui.board.filter = data.v; break;
      case 'focusSquad': { const sq = G.Util.findSquad(state, Number(data.id)); if (sq) this.actions.focus(sq.x, sq.y); break; }
      case 'closeCity': ui.selectedCityId = null; break;
      case 'cam': this.actions.cam(data.v); break;
    }
  };

  HUD.prototype.set = function (id, html) {
    if (this.cache[id] === html) return;
    this.cache[id] = html;
    this.el(id).innerHTML = html;
  };

  HUD.prototype.update = function (dt) {
    this.acc += dt;
    if (this.acc < 0.12 || this.pressing) return;
    this.acc = 0;
    this.render(false);
  };

  HUD.prototype.render = function () {
    const state = this.getState(), ui = this.ui;
    const f = state.factions.player;
    const inc = G.Sim.incomeOf(state, 'player');

    // 상단 바
    const sp = state.paused ? 0 : state.speed;
    const speedBtn = (v, label) => `<button data-action="speed" data-v="${v}" class="${sp === v ? 'on' : ''}">${label}</button>`;
    this.set('topbar', `
      <span class="res">🌾 ${Math.floor(f.food)} <small>+${inc.food.toFixed(1)}/s</small></span>
      <span class="res">💰 ${Math.floor(f.gold)} <small>+${(inc.gold + state.bases.reduce((n, b) => n + (b.owner === 'player' ? b.tradeRate || 0 : 0), 0)).toFixed(1)}/s</small></span>
      <span class="res">📜 책사 지식 ${f.knowledge}</span>
      <span class="res">⏱ ${fmtTime(state.time)}</span>
      <span class="speed">${speedBtn(0, '⏸')}${speedBtn(1, '1x')}${speedBtn(2, '2x')}${speedBtn(4, '4x')}</span>`);

    // 교육 (병력은 건물이 자동 충원하므로 생산 버튼 없음)
    const ec = G.Commands.educationCost(f.knowledge);
    const eduOk = G.Commands.canAfford(f, ec) && f.knowledge < C.education.max;
    this.set('panel-prod', `
      <h3>교육</h3>
      <div class="row">
        <button data-action="educate" ${eduOk ? '' : 'disabled'}>교육 투자 (+${C.education.gain})<br><small>${f.knowledge >= C.education.max ? '최대' : costText(ec)}</small></button>
      </div>`);

    // 책사 보고
    const rep = G.Intel.report(state, 'player');
    const rows = Object.entries(rep.byType).map(([type, r]) => {
      const shown = r.squads === 0 ? '-' : rep.unknown ? '<b class="unk">알 수 없음</b>' : `~${r.shown}명`;
      return `<tr><td>${C.unitTypes[type].name}</td><td>${r.squads}부대</td><td>${shown}</td></tr>`;
    }).join('');
    this.set('intel-body', `
      <div>일치율 <b>${Math.round(rep.accuracy * 100)}%</b> · 은신 탐지 거리 ${Math.round(rep.detectRange)}</div>
      <div class="${rep.unknown ? 'warn' : 'ok'}">${rep.unknown
        ? `지식 ${rep.knowledge} ≤ 임계치 ${rep.threshold} → 적 인원 <b>알 수 없음</b>`
        : `지식 ${rep.knowledge} > 임계치 ${rep.threshold} → 적 인원을 축소 추정`}</div>
      <table><tr><th>병과</th><th>시야 내</th><th>추정 인원</th></tr>${rows}</table>`);
    this.set('threshold-val', String(state.settings.intelThreshold));

    // 장군
    const gens = G.Army.generalsOf(state, 'player');
    const genList = gens.map(s => {
      const g = s.general;
      const need = g.level < C.general.maxLevel ? g.level * C.general.expPerLevel : 0;
      return `<li><button data-action="selectGeneral" data-id="${s.id}" class="${ui.selected.has(s.id) ? 'on' : ''}">★ ${g.name}</button><button data-action="focusSquad" data-id="${s.id}" title="위치 보기">📍</button>
        ${C.unitTypes[s.type].name} · 성장력 <b>${g.growth}</b> · Lv.${g.level}${need ? ` <small>(${Math.floor(g.exp)}/${need})</small>` : ''}
        <br>병력 ${s.count}/${s.cap} <span class="bar"><i style="width:${Math.round(s.count / s.cap * 100)}%"></i></span>
        <small>몸집 ×${G.Army.generalScale(g).toFixed(2)} · ${squadStatus(s)}</small></li>`;
    }).join('');
    this.set('panel-generals', `<h3>장군 (${gens.length}/${C.general.maxPerFaction})</h3>
      ${gens.length ? `<ul class="gens">${genList}</ul>` : '<p class="hint">건물이 병력을 충원할 때 성장력이 높거나 운이 좋은 인재가 장군으로 승격합니다.</p>'}
      <p class="hint">장군이 대기하면 거점의 예비 병력이 장군에게 모여듭니다.</p>`);

    // 선택 부대
    for (const id of [...ui.selected]) if (!G.Util.findSquad(state, id)) ui.selected.delete(id);
    const sel = [...ui.selected].map(id => G.Util.findSquad(state, id));
    const list = sel.map(s => `<li>${s.general ? `<b>★ ${s.general.name}</b> Lv.${s.general.level} ` : ''}<b>${C.unitTypes[s.type].name}</b> ${s.count}${s.general ? '/' + s.cap : ''}명 <span class="bar"><i style="width:${Math.round(s.hp / s.maxHp * 100)}%"></i></span> <small>${squadStatus(s)} · ${C.terrain[G.Util.tileAt(state.map, s.x, s.y)].name}</small></li>`).join('');
    const allAmbush = sel.length > 0 && sel.every(s => s.ambush);
    this.set('panel-sel', `
      <h3>선택 부대 (${sel.length})</h3>
      <div class="row">
        <button data-action="ambush" ${sel.length ? '' : 'disabled'}>${allAmbush ? '잠복 해제' : '잠복 태세'}</button>
        <button data-action="stop" ${sel.length ? '' : 'disabled'}>정지</button>
        <button data-action="selectAll">전체 선택</button>
        <button data-action="deselect" ${sel.length ? '' : 'disabled'}>해제</button>
        <button data-action="multi" class="${ui.multi ? 'on' : ''}">다중 선택</button>
      </div>
      ${sel.length ? `<ul>${list}</ul>` : '<p class="hint">부대를 탭/클릭하거나 드래그로 선택하세요.</p>'}`);

    // 거점
    const ownedBases = state.bases.filter(b => b.owner === 'player');
    const bases = ownedBases.map(b => {
      const i = G.Sim.baseIncome(b);
      const own = b.owner === 'player';
      const focusBtns = own ? ['balanced', 'food', 'gold'].map(fc =>
        `<button data-action="focus" data-base="${b.id}" data-focus="${fc}" class="${b.focus === fc ? 'on' : ''}">${FOCUS_NAME[fc]}</button>`).join('') : '';
      const bonus = own && b.focus === b.specialty ? ` <span class="ok">최적화 +${C.base.optimizeBonus * 100}%</span>` : '';
      const cap = b.capture.by ? ` · <span class="warn">${OWNER_NAME[b.capture.by]} 점령 중 ${Math.round(b.capture.progress / C.base.captureTime * 100)}%</span>` : '';
      const blds = b.buildings.map(bd => {
        const bt = C.buildings[bd.type];
        const st = bd.buildLeft > 0 ? `건설 중 ${Math.ceil(bd.buildLeft)}s`
          : b.reserve[bt.unit] >= G.Army.reserveCap(b, bt.unit) ? '예비 가득'
          : bd.starved ? '<span class="warn">식량 부족</span>'
          : `충원 ${Math.round(bd.progress / bt.interval * 100)}%`;
        return `${bt.name}(${st})`;
      }).join(', ');
      const buildBtns = own && b.buildings.length < b.slots ? Object.entries(C.buildings).map(([type, bt]) =>
        `<button data-action="build" data-base="${b.id}" data-type="${type}" ${G.Commands.canAfford(f, bt.cost) ? '' : 'disabled'}>${bt.name} 건설<br><small>${costText(bt.cost)}</small></button>`).join('') : '';
      const reserve = Object.entries(b.reserve).filter(([, n]) => n > 0).map(([t, n]) => `${C.unitTypes[t].name} ${n}`).join(' · ');
      return `<li><button data-action="focusCity" data-base="${b.id}">${b.capital ? '♛ ' : ''}${b.name}</button> ${C.terrain[b.terrain].name} · 특산 ${b.specialty === 'food' ? '🌾' : '💰'}${cap}
        ${own ? `<br><small>🌾${i.food.toFixed(1)} 💰${i.gold.toFixed(1)}/s${bonus}</small><div class="row">${focusBtns}</div>
          <small>건물 ${b.buildings.length}/${b.slots}: ${blds || '없음'}</small><br><small>예비 병력: ${reserve || '없음'}</small>
          ${buildBtns ? `<div class="row">${buildBtns}</div>` : ''}` : ''}</li>`;
    }).join('');
    const nE = state.bases.filter(b => b.owner === 'enemy').length, nN = state.bases.filter(b => !b.owner).length;
    this.set('panel-bases', `<h3>보유 도시 (${ownedBases.length}) <small>· 적 ${nE} · 중립 ${nN}</small></h3><ul class="cities">${bases}</ul>`);

    // 선택 도시 (지도에서 탭)
    const sc = ui.selectedCityId && G.Util.findBase(state, ui.selectedCityId);
    if (sc) {
      const mix = Object.entries(sc.terrainMix).filter(([t]) => t !== 'ocean').sort((a, b) => b[1] - a[1])
        .map(([t, n]) => `${C.terrain[t].name} ${n}`).join(' · ') || '-';
      const links = state.adj[sc.id].map(ri => {
        const r = state.routes[ri], other = G.Util.findBase(state, r.a === sc.id ? r.b : r.a);
        return `<button data-action="focusCity" data-base="${other.id}">${r.kind === 'sea' ? '⛵' : '🛤'} ${other.name}</button>`;
      }).join('');
      const net = state.supplyNet.player.has(sc.id);
      const i = G.Sim.baseIncome(sc);
      this.set('panel-city', `<h3>도시: ${sc.capital ? '♛ ' : ''}${sc.name} <span class="own-${sc.owner}">[${OWNER_NAME[sc.owner]}]</span>
          <button data-action="closeCity" class="x">✕</button></h3>
        <div><small>위도 ${sc.lat.toFixed(1)}° · 경도 ${sc.lon.toFixed(1)}° · 도시 지형 <b>${C.terrain[sc.terrain].name}</b></small></div>
        <div><small>주변 지형: ${mix}</small></div>
        <div>수급 🌾${i.food.toFixed(1)} 💰${i.gold.toFixed(1)}/s · 특산 ${sc.specialty === 'food' ? '🌾 식량' : '💰 금'}</div>
        ${sc.owner === 'player' ? (() => { const r = G.Cities.report(state, sc); return `<div><small>금 💰${r.gold.toFixed(2)}/s = 세금 ${r.tax.toFixed(2)} + 시장 ${r.market.toFixed(2)} + ⛵해상 무역 ${r.trade.toFixed(2)} · 누적 재정 💰${Math.floor(r.treasury)}</small></div>
        <div><small>${r.port ? `⚓ 항구 (해로 ${r.port}) · 시장 Lv.${r.marketLv} (+${Math.round(r.marketLv * C.trade.marketBonusPer * 100)}%) · 상선 ${r.ships ? '운항 중' : `출항 대기 ${Math.ceil(C.trade.interval - (sc.tradeTimer || 0))}s`}` : '항구 아님 (해로 없음 → 배 무역 불가)'}</small></div>
        <div>친밀도 <b>${Math.round(r.intimacy)}</b> <span class="bar"><i style="width:${Math.round(r.intimacy)}%"></i></span></div>`; })() : ''}
        <div>${net ? '<span class="ok">아군 보급망에 연결됨</span>' : '<span class="warn">아군 보급망 밖</span>'}</div>
        ${this.garrisonHtml(state, sc)}
        <div class="row">${links}</div>
        <p class="hint">장군을 누르면 세부 능력치가 나옵니다. 장군을 선택한 채 다른 도시를 누르면 루트를 따라 그 도시로 이동합니다.</p>`);
      this.el('panel-city').hidden = false;
    } else this.el('panel-city').hidden = true;

    // 장군/부대 세부 능력치
    this.renderUnit(state);

    this.renderBoard(state);

    // 로그
    this.set('panel-log', `<h3>기록</h3><ul>${state.log.slice(-6).reverse().map(l => `<li><small>${fmtTime(l.t)}</small> ${l.msg}</li>`).join('')}</ul>`);

    // 결과
    const res = this.el('result');
    if (state.result) {
      res.hidden = false;
      this.set('result', `<div><h2>${state.result === 'victory' ? '🏆 승리' : '💀 패배'}</h2><p>${fmtTime(state.time)}</p><button data-action="restart">다시 시작</button></div>`);
    } else res.hidden = true;
  };

  // 내 도시 전체 현황판 (지도 위 오버레이, 🏯 버튼 / C 키로 토글)
  const BOARD_COLS = [
    ['name', '도시'], ['gold', '금/s'], ['food', '식량/s'], ['treasury', '누적 재정'], ['intimacy', '친밀도'], ['troops', '장군·병력'], ['reserve', '예비'],
  ];
  const BOARD_FILTERS = [['all', '전체'], ['port', '⚓ 항구'], ['gen', '장군 주둔'], ['cut', '보급 끊김'], ['low', '친밀도 40 미만']];
  HUD.prototype.renderBoard = function (state) {
    const ui = this.ui, el = this.el('cityboard'), bd = ui.board;
    document.querySelectorAll('[data-action=board]').forEach(b => b.classList.toggle('on', bd.open));
    if (!bd.open) { el.hidden = true; return; }
    el.hidden = false;
    let rows = state.bases.filter(b => b.owner === 'player').map(b => ({ b, r: G.Cities.report(state, b) }));
    const tot = rows.reduce((t, { r }) => ({ gold: t.gold + r.gold, tax: t.tax + r.tax, market: t.market + r.market, trade: t.trade + r.trade, food: t.food + r.food, treasury: t.treasury + r.treasury,
      generals: t.generals + r.generals, troops: t.troops + r.troops, reserve: t.reserve + r.reserve, ships: t.ships + r.ships }), { gold: 0, tax: 0, market: 0, trade: 0, food: 0, treasury: 0, generals: 0, troops: 0, reserve: 0, ships: 0 });
    const avgInt = rows.length ? rows.reduce((n, { r }) => n + r.intimacy, 0) / rows.length : 0;
    if (bd.filter === 'port') rows = rows.filter(x => x.r.port > 0);
    else if (bd.filter === 'gen') rows = rows.filter(x => x.r.generals > 0);
    else if (bd.filter === 'cut') rows = rows.filter(x => !x.r.supplied);
    else if (bd.filter === 'low') rows = rows.filter(x => x.r.intimacy < 40);
    const key = x => bd.sort === 'name' ? x.b.name : x.r[bd.sort];
    rows.sort((a, b) => { const A = key(a), B = key(b); const c = typeof A === 'string' ? A.localeCompare(B, 'ko') : A - B; return bd.desc ? -c : c; });
    const head = BOARD_COLS.map(([k, n]) => `<th data-action="boardSort" data-k="${k}">${n}${bd.sort === k ? (bd.desc ? ' ▼' : ' ▲') : ''}</th>`).join('');
    const body = rows.map(({ b, r }) => `<tr data-action="focusCity" data-base="${b.id}" class="${ui.selectedCityId === b.id ? 'sel' : ''}">
        <td>${b.capital ? '♛ ' : ''}${b.name}${r.port ? ` <small title="항구 · 시장 레벨">⚓${r.marketLv}</small>` : ''}${r.supplied ? '' : ' <span class="warn" title="보급 끊김">⚠</span>'}</td>
        <td>${r.gold.toFixed(1)}<br><small>세금 ${r.tax.toFixed(1)} · 시장 ${r.market.toFixed(1)} · ⛵${r.trade.toFixed(1)}</small></td>
        <td>${r.food.toFixed(1)}</td>
        <td>${Math.floor(r.treasury)}</td>
        <td>${Math.round(r.intimacy)} <span class="bar"><i style="width:${Math.round(r.intimacy)}%"></i></span></td>
        <td>${r.generals ? `★${r.generals} · ` : ''}${r.troops}명</td>
        <td>${r.reserve}</td></tr>`).join('');
    const filters = BOARD_FILTERS.map(([v, n]) => `<button data-action="boardFilter" data-v="${v}" class="${bd.filter === v ? 'on' : ''}">${n}</button>`).join('');
    this.set('cityboard', `<h3>🏯 내 도시 전체 현황 (${rows.length}/${state.bases.filter(b => b.owner === 'player').length}) <button data-action="board" class="x">✕</button></h3>
      <div class="sum">합계 금 <b>${tot.gold.toFixed(1)}</b>/s (세금 ${tot.tax.toFixed(1)} · 시장 ${tot.market.toFixed(1)} · ⛵해상 무역 ${tot.trade.toFixed(1)}, 상선 ${tot.ships}척) · 식량 <b>${tot.food.toFixed(1)}</b>/s · 누적 재정 ${Math.floor(tot.treasury)} · 평균 친밀도 ${Math.round(avgInt)} · 주둔 ★${tot.generals} ${tot.troops}명 · 예비 ${tot.reserve}</div>
      <div class="row">${filters}</div>
      <table><tr>${head}</tr>${body || '<tr><td colspan="7" class="hint">조건에 맞는 도시가 없습니다.</td></tr>'}</table>
      <p class="hint">제목을 누르면 정렬 · 도시를 누르면 지도 이동 + 도시 정보창(주둔 장군 목록)</p>`);
  };

  // 도시 정보창: 주둔 중인 장군·부대 목록
  HUD.prototype.garrisonHtml = function (state, base) {
    const ui = this.ui;
    const own = G.UIView.squadsAt(state, base, 'player')
      .sort((a, b) => (b.general ? 1 : 0) - (a.general ? 1 : 0) || (b.general && a.general ? b.general.level - a.general.level : 0));
    const foe = G.UIView.squadsAt(state, base, 'enemy');
    const ownLi = own.map(s => {
      const name = s.general ? `★ ${s.general.name} <small>Lv.${s.general.level}</small>` : `${C.unitTypes[s.type].name} 부대`;
      return `<li><button data-action="pickSquad" data-id="${s.id}" class="${ui.selected.has(s.id) ? 'on' : ''}">${name}</button>
        <small>${C.unitTypes[s.type].name} ${s.count}${s.general ? '/' + s.cap : ''}명</small></li>`;
    }).join('');
    const foeLi = foe.map(s => {
      const pr = G.Intel.perceiveSquad(state, 'player', s);
      const name = s.general ? `★ ${s.general.name}` : `${pr.typeName} 부대`;
      return `<li><button data-action="inspectEnemy" data-id="${s.id}" class="${ui.inspectId === s.id ? 'on' : ''}">${name}</button>
        <small class="own-enemy">${pr.typeName} ${pr.count == null ? '?' : '~' + pr.count}명</small></li>`;
    }).join('');
    return `<div style="margin-top:6px"><b>주둔 장군·부대 (${own.length})</b></div>
      ${own.length ? `<ul class="gens">${ownLi}</ul>` : '<p class="hint">아군 주둔 부대 없음</p>'}
      ${foe.length ? `<div><b class="own-enemy">적 부대 (${foe.length})</b></div><ul class="gens">${foeLi}</ul>` : ''}`;
  };

  // 세부 능력치 창 (ui.inspectId)
  HUD.prototype.renderUnit = function (state) {
    const ui = this.ui, panel = this.el('panel-unit');
    const s = ui.inspectId != null && G.Util.findSquad(state, ui.inspectId);
    if (!s || (s.owner === 'enemy' && !state.visible.player.has(s.id))) { ui.inspectId = null; panel.hidden = true; return; }
    panel.hidden = false;
    const ut = C.unitTypes[s.type];
    const g = s.general;
    const city = G.UIView.squadCity(state, s);
    const terr = G.Util.terrainAt(state.map, s.x, s.y);
    const where = city ? `${city.name} 주둔` : `${terr.name} (야전)`;
    const close = '<button data-action="closeUnit" class="x">✕</button>';
    const row = (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`;

    if (s.owner === 'enemy') { // 적은 책사 정보 일치율만큼만 보인다
      const pr = G.Intel.perceiveSquad(state, 'player', s);
      this.set('panel-unit', `<h3><span class="own-enemy">적</span> ${g ? '★ ' + g.name : pr.typeName + ' 부대'} ${close}</h3>
        <table>${row('병과', pr.typeName)}${row('추정 병력', pr.count == null ? '<b class="unk">알 수 없음</b>' : '~' + pr.count + '명')}
        ${g ? row('레벨', 'Lv.' + g.level) : ''}${row('위치', where)}</table>
        <p class="hint">적 세부 능력치는 알 수 없습니다. (책사 지식으로 병력 추정만 가능)</p>`);
      return;
    }

    // 이동 목표 도시 (UI 기록). 이동이 끝났으면 기록을 지운다
    if (!(s.order && s.order.kind === 'move')) ui.targetCityId.delete(s.id);
    const target = ui.targetCityId.has(s.id) && G.Util.findBase(state, ui.targetCityId.get(s.id));
    const dmgMult = (g ? 1 + (g.level - 1) * C.general.dmgPerLevel : 1) * (s.supplied ? 1 : C.supply.unsuppliedDmg);
    const dps = s.count * ut.dmgPer * dmgMult;
    const vision = ut.vision + (terr.visionBonus || 0);
    const counter = Object.entries(C.counters[s.type] || {}).map(([t, m]) => `${C.unitTypes[t].name} ×${m}`).join(', ') || '-';
    const need = g && g.level < C.general.maxLevel ? g.level * C.general.expPerLevel : 0;
    const hpPct = Math.round(s.hp / s.maxHp * 100);
    this.set('panel-unit', `<h3>${g ? `★ ${g.name}` : `${ut.name} 부대`} ${close}</h3>
      <table>
        ${row('병과', ut.name)}
        ${g ? row('레벨', `Lv.${g.level}${need ? ` <small>(경험치 ${Math.floor(g.exp)}/${need})</small>` : ' <small>(최대)</small>'}`) : ''}
        ${g ? row('성장력', `<b>${g.growth}</b>/99`) : ''}
        ${row('병력', `${s.count}${g ? '/' + s.cap : ''}명`)}
        ${row('부대 HP', `${Math.ceil(s.hp)}/${Math.round(s.maxHp)} <span class="bar"><i style="width:${hpPct}%"></i></span>`)}
        ${g && g.str != null ? row('힘 · 체력', `<b>${g.str}</b> · <b>${g.vit}</b>`) + row('지능 · 통치', `<b>${g.int}</b> · <b>${g.gov}</b>`) + row('나이', `${g.age}세`) : ''}
        ${row('공격력', `${dps.toFixed(1)}/초 <small>(병사당 ${ut.dmgPer} × ${dmgMult.toFixed(2)})</small>`)}
        ${row('상성', counter)}
        ${row('사거리', Math.round(G.Sim.rangeOf(state, s)))}
        ${row('이동 속도', `${ut.speed} <small>(현재 지형 ×${terr.speed})</small>`)}
        ${row('시야', Math.round(vision))}
        ${g ? row('몸집', '×' + G.Army.generalScale(g).toFixed(2)) : ''}
        ${row('위치', where)}
        ${row('상태', squadStatus(s) + (target ? ` → <b>${target.name}</b>` : ''))}
      </table>
      <p class="hint">${ui.selected.has(s.id)
        ? '<span class="ok">조종 중:</span> 지도에서 다른 도시를 누르면 그 도시로 이동합니다. (명령 후 자동 해제)'
        : '조종하려면 [이동할 도시 고르기]를 누른 뒤 지도에서 도시를 누르세요.'}</p>
      <div class="row">
        ${ui.selected.has(s.id)
          ? `<button data-action="unpick" data-id="${s.id}" class="on">조종 해제</button>`
          : `<button data-action="pickSquad" data-id="${s.id}">이동할 도시 고르기</button>`}
        <button data-action="focusSquad" data-id="${s.id}">📍 위치 보기</button>
      </div>`);
  };

  G.HUD = HUD;
})();
