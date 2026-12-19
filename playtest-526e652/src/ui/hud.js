// DOM UI: 항해 상태, 탐색·관리 화면, 해전 조작, 모달·토스트. 상태를 읽고 명령은 app.act()로 보낸다.
var G = globalThis.G = globalThis.G || {};

G.Hud = {
  init(app) {
    this.app = app;
    this.$ = id => document.getElementById(id);
    this.$('app').addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled || (this.$('modal').classList.contains('on') && !b.closest('#modal'))) return;
      if (e.pointerType === 'touch' && app.s.settings.vibrate !== false) navigator.vibrate?.(10);
      G.Sfx.play('tap');
      this.trigger = b;
      try { app.act(b.dataset.act, b.dataset.arg); }
      finally { this.trigger = null; }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { if (app.back()) e.preventDefault(); return; }
      const scope = this.activeLayer();
      if (e.key !== 'Tab' || !scope) return;
      const buttons = [...scope.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [href]')]
        .filter(node => node.getClientRects().length && !node.closest('[inert]'));
      const i = buttons.indexOf(document.activeElement);
      if (i < 0 || (e.shiftKey ? i === 0 : i === buttons.length - 1)) {
        e.preventDefault();
        (e.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
      }
    });
    const press = (id, fn) => this.$(id).addEventListener('click', () => { if (!app.inputBlocked()) fn(); });
    press('b-dash', () => { G.Input.once.dash = true; });
    press('b-sail', () => { G.Input.once.sail = true; });
    press('b-retreat', () => app.act('pause'));
    press('b-focus-l', () => { G.Input.once.focusL = true; });
    press('b-focus-r', () => { G.Input.once.focusR = true; });
    this.wide = matchMedia('(orientation: landscape) and (min-aspect-ratio: 4/3)');
    this.wide.addEventListener('change', () => {
      const focus = document.activeElement;
      G.MarketUI.refresh(app.s, app.view);
      if (app.view.market?.good && !this.focusIfVisible(focus)) {
        this.restoreFocus(this.$('trade-order').querySelector('header button'));
      }
    });
  },

  fmtTime(sec) {
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
    return h ? `${h}시간 ${m}분` : m ? `${m}분 ${sec % 60}초` : `${sec}초`;
  },
  // 큰 수 줄여 쓰기 (상단 바): 1만 이상은 '12.3만', 1억 이상은 '1.2억'
  num(n) {
    n = Math.floor(n);
    if (n >= 1e8) return (n / 1e8).toFixed(n >= 1e9 ? 0 : 1) + '억';
    if (n >= 1e4) return (n / 1e4).toFixed(n >= 1e5 ? 0 : 1) + '만';
    return n.toLocaleString();
  },
  good(id) { const g = G.DATA.goodById[id]; return `${g.icon}${g.name}`; },
  port(id) { return G.DATA.portById[id].name; },
  pirateText(e) { return `☠ 해적 조우 — 호위비 ${e.fee.toLocaleString(undefined, { maximumFractionDigits: 2 })}, ${e.delay}초 지연`; },

  panelTitles: {
    craft: '공방',
    port: '항구', info: '항해 정보', more: '관리', goal: '목표', alerts: '항해 알림',
    news: '상인 신문', bulletin: '광장 게시판', pirate: '해적 대기', resources: '자원', captain: '선장 정보', contracts: '계약',
    crew: '함대', ship: '조선소', settings: '설정', storage: '저장/계정', expedition: '원정', trade: '교역 통계',
    'ship-info': '함선 정보', cargo: '화물칸',
  },

  text(id, value) {
    const el = this.$(id);
    if (el.textContent !== value) el.textContent = value;
  },

  sheetScroll() {
    const body = this.$('sheet-body');
    return [body, ...body.querySelectorAll(':scope > .panel-column')];
  },

  // 시뮬레이션 갱신 중에도 현재 요소와 키보드 초점을 유지한다.
  update(id, html) {
    const el = this.$(id);
    if (el.renderedHTML === html) return;
    const template = document.createElement('template');
    template.innerHTML = html;
    const patch = (parent, next) => {
      const key = node => node.nodeType === 1 ? [node.tagName, node.id, node.dataset.act, node.dataset.arg, node.dataset.offer, node.getAttribute('name')].join('|') : node.nodeType;
      let current = parent.firstChild;
      for (const incoming of next.childNodes) {
        let match = current;
        while (match && key(match) !== key(incoming)) match = match.nextSibling;
        if (!match) { parent.insertBefore(incoming.cloneNode(true), current); continue; }
        while (current !== match) { const dead = current; current = current.nextSibling; dead.remove(); }
        if (match.nodeType === 3) {
          if (match.data !== incoming.data) match.data = incoming.data;
        } else if (match.nodeType === 1) {
          const input = match.matches('input, select, option');
          for (const attr of [...match.attributes]) {
            if (!incoming.hasAttribute(attr.name) && !(match.tagName === 'DETAILS' && attr.name === 'open')) match.removeAttribute(attr.name);
          }
          for (const attr of incoming.attributes) {
            if (match.getAttribute(attr.name) !== attr.value && !(input && ['value', 'selected'].includes(attr.name))) match.setAttribute(attr.name, attr.value);
          }
          patch(match, incoming);
        }
        current = match.nextSibling;
      }
      while (current) { const dead = current; current = current.nextSibling; dead.remove(); }
    };
    patch(el, template.content);
    el.renderedHTML = html;
    return true;
  },

  activeLayer() {
    const $ = this.$, v = this.app.view;
    if ($('modal').classList.contains('on')) return $('modal');
    if (G.Tavern.on) return $('tavern');
    if (v.market && !$('trade-panel').hidden) return $('trade-panel');
    if (v.panel) return $('sheet');
    return null;
  },

  restoreFocus(node) {
    if (this.focusIfVisible(node)) return;
    if (node?.dataset.act) {
      const scope = this.activeLayer() || this.$('app');
      const replacement = [...scope.querySelectorAll('[data-act]')].find(b =>
        b.dataset.act === node.dataset.act && b.dataset.arg === node.dataset.arg && b.getClientRects().length && !b.closest('[inert]'));
      if (this.focusIfVisible(replacement)) return;
    }
    this.focusIfVisible(this.activeLayer()?.querySelector('button:not(:disabled)'));
  },

  focusIfVisible(node) {
    if (!node?.isConnected || node.disabled || !node.getClientRects().length || node.closest('[inert]')) return false;
    node.focus({ preventScroll: true });
    return true;
  },

  syncLayers() {
    const $ = this.$, layer = this.activeLayer();
    const covered = !!layer;
    for (const id of ['topbar', 'hud-menu', 'stage', 'tabs', 'battle-slots', 'trade-map', 'actions', 'port-actions']) {
      if ($(id).inert !== covered) $(id).inert = covered;
    }
    for (const id of ['sheet', 'trade-panel', 'tavern', 'modal']) {
      const el = $(id);
      if (el && el.inert !== (el !== layer)) el.inert = el !== layer;
    }
  },

  frame(s, view) {
    const $ = this.$, X = s.exp;
    const scene = X ? 'battle' : view.scene;
    if (this.renderedScene !== scene) {
      this.renderedScene = scene;
      $('app').classList.toggle('exp', !!X);
      for (const id of ['battle-header', 'battle-wind', 'battle-slots', 'battle-callout']) $(id).hidden = !X;
      this.sceneMotion?.cancel();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.sceneMotion = $('cv').animate([{ opacity: 0.42 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
      }
    }
    const walk = this.app.walkScene();
    const stick = $('move-stick'), joy = X ? G.Input.joy : G.Input.deckJoy;
    const hidden = !X && !walk;
    if (stick.hidden !== hidden) stick.hidden = hidden;
    if (!hidden && (this.stickX !== (joy?.dx || 0) || this.stickY !== (joy?.dy || 0))) {
      this.stickX = joy?.dx || 0;
      this.stickY = joy?.dy || 0;
      stick.style.setProperty('--stick-x', `${(joy?.dx || 0) * 18}px`);
      stick.style.setProperty('--stick-y', `${(joy?.dy || 0) * 18}px`);
    }
    if (!X) {
      const action = $('scene-action'), V = s.voyage;
      const station = walk?.near(walk.selected) ? walk.selected : null;
      const land = $('land-action');
      const market = scene === 'town' && walk?.stations.find(p => p.action === 'market-open');
      const townWalk = !!market;
      land.hidden = townWalk ? this.app.inputBlocked() || walk.near(market) || walk.player.walking : !G.Town.canEnter(s);
      const landAct = townWalk ? 'walk-market' : 'scene';
      if (land.dataset.act !== landAct) land.dataset.act = landAct;
      this.text('land-action', townWalk ? '시장으로 걷기' : '상륙/마을');
      $('risk-fish-map').hidden = scene === 'map' || !(V.riskFish || G.RiskFish.canStart(s));
      let act = 'walk-open', arg = '', label = '';
      if (V.pirate && !V.pirate.fighting) {
        act = 'panel'; arg = 'pirate'; label = '해적 대응';
      } else if (scene === 'deck' && !V.fished && walk?.near(G.Deck.stations.find(p => p.action === 'deck-fish')) && G.Sim.canFish(s)) {
        act = 'deck-fish'; label = '낚싯줄 던지기';
      } else if (station && station.action !== 'deck-fish') {
        act = 'walk-open'; arg = '';
        label = '열기 · ' + station.label;
      }
      action.hidden = !label;
      if (action.dataset.act !== act) action.dataset.act = act;
      if (action.dataset.arg !== arg) action.dataset.arg = arg;
      this.text('scene-action-label', label);
      return;
    }
    const P = X.p, E = G.BAL.exp, want = G.Exp.bestMode(X) === 'sail';
    const shot = X.balls.find(b => b.opening);
    const result = X.fx.find(f => f.type === 'opening-result');
    const counter = X.fx.find(f => f.type === 'first-counter');
    const reloading = X.enemies.some(e => e.id === X.openingShot && e.cd > 0);
    const banner = X.fx.find(f => f.type === 'banner');
    const drill = X.practice;
    const instruction = drill && {
      ready: '훈련 · 포격 예고가 뜨면 점선 원 밖으로',
      dodge: '⚠ 포격 예고 · 조타 또는 회피로 원 밖으로',
      retry: '피격 · 다음 포격 예고가 뜨면 다시 회피',
      counter: '회피 성공 · 배를 돌려 적을 옆에 두면 반격',
    }[drill.phase];
    this.text('battle-callout', drill ? instruction : shot ? '⚠ 적 포격 · 조타로 점선 원 밖으로'
      : counter ? '반격 명중 · 회피 뒤 현측 사격 성공'
        : result ? (result.hit ? '포격 피격' : result.firstOutcome === 'missed' ? '적 포격 빗나감' : '포격 회피') + (reloading ? ' · 적 재장전 중, 현측으로 반격' : '')
        : banner?.text || (X.t < 6 ? '조타해 적을 배 옆에 두면 자동 포격' : ''));
    const flag = X.enemies.find(e => e.kind === 'flagship');
    this.text('battle-status', drill ? `회피·반격 훈련 · ${Math.ceil(Math.max(0, drill.duration - X.t))}초` : `내구도 ${Math.ceil(P.hp)}/${P.maxHp} · ${Math.ceil(Math.max(0, G.Exp.duration(X.lv) - X.t))}초 · 위험도 ${X.lv}`);
    this.text('battle-flag', drill ? '소형 해적선 1척' : !X.flagSpawned
      ? (X.firstEncounter ? `첫 기함 · ${Math.ceil(Math.max(0, 35 - X.t))}초 뒤` : `기함 · ${Math.ceil(Math.max(0, E.flagshipAt - X.t))}초 / ${Math.max(0, E.flagshipKills - X.kills)}척 남음`)
      : flag ? `해적 기함 내구도 ${Math.ceil(flag.hp)}/${flag.maxHp}` : '해적 기함 격침');
    this.text('battle-loot', drill ? '보상 없음 · 실제 함선 손실 없음' : `전리품 ${this.num(X.loot.gold)}G · 물자 ${X.loot.supplies} · 격침 ${X.kills}척`);
    this.text('battle-wind', `${G.Render.windLabel(X)} · ${want ? '돛' : '노'} 권장 · 속도 ×${P.eff.toFixed(2)}`);
    $('b-dash').querySelector('.cd').style.setProperty('--cd', P.dashCd / E.dash.cd);
    this.text('dash-label', P.dashCd > 0 ? `회피 ${Math.ceil(P.dashCd)}초` : '회피');
    $('b-sail').classList.toggle('ready', want !== P.sails);
    const sailLabel = `현재 ${P.sails ? '돛' : '노'}, 전환하기 · 자동 ${s.settings.autoSail ? '켬' : '끔'}`;
    if ($('b-sail').getAttribute('aria-label') !== sailLabel) $('b-sail').setAttribute('aria-label', sailLabel);
    this.text('sail-icon', P.sails ? '⛵' : '🚣');
    this.text('sail-label', P.sails ? '돛' : '노');
  },

  slow(s, view) {
    const $ = this.$, V = s.voyage, leg = view.leg = G.Render.voyageLeg(s);
    const gold = this.num(s.gold), supplies = this.num(s.supplies);
    this.text('t-gold', '💰 ' + gold);
    this.text('t-sup', '📦 ' + supplies);
    const resources = `금화 ${gold}, 물자 ${supplies}`;
    if ($('resources').getAttribute('aria-label') !== resources) $('resources').setAttribute('aria-label', resources);
    const port = G.Town.canEnter(s);
    const fishingTrip = V.riskFish;
    const returning = fishingTrip && ['near', 'mainland'].includes(fishingTrip.phase);
    this.text('trip-port', fishingTrip && !returning ? '항해 중 · 위험 낚시' : V.sailing ? '항해 중 · ' + this.port(leg.to) + '행'
      : this.port(leg.from) + (port ? ' · 정박 중' : ' · 항해 대기'));
    const fishing = view.scene === 'deck' && G.Sim.canFish(s)
      ? V.fishingLeft > 0 ? ' · 🎣 입질 대기' : !V.fished ? ' · 🎣 난간 표식까지 걸어가기' : ''
      : '';
    this.text('trip-eta', fishingTrip && !returning ? '어장 행동은 지도에서' : V.sailing ? '도착까지 ' + G.Render.legTime(leg.seconds) + fishing
      + (V.pirate && !V.pirate.fighting ? ' · 해적 대응 대기' : '') : '');
    const race = G.Regatta?.current();
    const raceSeconds = race ? Math.max(0, Math.floor((Date.now() - race.start) / 1000)) : 0;
    const raceCourse = race && G.Regatta.courses[race.port];
    const raceLine = raceCourse && raceSeconds <= G.Regatta.maxSeconds
      ? '⏱ 기록전 · ' + this.port(race.phase ? G.Regatta.home : race.port) + ' · 화물 ' + race.count + '/' + G.Regatta.units + ' · ' + raceSeconds + '초'
        + (raceSeconds > raceCourse.ghost ? ' · 내 기록 도전' : '') : '';
    this.text('scene-context', raceLine || ({
      sail: V.sailing ? `배 밖 · 항로 진행 ${Math.floor(leg.progress * 100)}%` : '배 밖',
      deck: '갑판 · 함대/동료, 화물칸, 낚시 난간',
      town: !s.tutorial.skip && s.settings.manual && s.tutorial.step < 3
        ? '마을 · 교역소 중계상 앞에서 열기' : '마을 · 가까운 구역에서 열기',
      map: '지도',
    }[view.scene]));
    const dots = this.dots(s), c = G.Quest.current(s);
    const tc = G.Quest.titleCheck(s);
    if (tc) { this.app.report(`🎖 새 칭호: ${tc.name} (+${this.num(tc.reward.gold)}💰 +${tc.reward.supplies}📦)`); G.Sfx.play('win'); }
    const pirate = V.pirate && !V.pirate.fighting;
    const news = s.news && s.news.left > 0;
    const unread = Number(!!news && view.newsRead !== s.news) + Number(!!view.offline && view.offlineRead !== view.offline)
      + Number(!!view.fleetReport && view.fleetRead !== view.fleetReport) + (view.events?.length || 0) - (view.eventsRead || 0);
    this.badge($('alerts'), unread + Number(!!pirate), pirate ? '해적 대기' : '항해 알림');
    this.badge($('menu-crew'), Number(!!view.fleetReport && view.fleetRead !== view.fleetReport), '함대');
    this.badge($('menu-ship'), Number(dots.ship), '조선소');
    this.badge($('menu-tavern'), Number(dots.crew), '주점');
    $('goal').classList.toggle('hide', !c);
    this.badge($('goal'), Number(!!c?.ready), c?.ready ? '목표 보상 수령 가능' : '목표');
    for (const b of $('tabs').querySelectorAll('button')) {
      const selected = view.scene === b.dataset.arg;
      b.classList.toggle('on', selected);
      b.setAttribute('aria-pressed', String(selected));
    }
    const sheet = $('sheet');
    sheet.classList.toggle('closed', !view.panel || !!s.exp);
    this.text('sheet-title', this.panelTitles[view.panel] || '');
    if (view.panel) {
      const changed = this.renderedPanel !== view.panel;
      if (changed) {
        $('sheet-body').replaceChildren();
        $('sheet-body').renderedHTML = null;
        this.renderedPanel = view.panel;
      }
      const updated = this.update('sheet-body', this.panelContent(s, view));
      if (view.panel === 'crew' && updated) G.Tavern.paint($('sheet-body'));
    }
    G.MarketUI.refresh(s, view);
    this.frame(s, view);
    if (G.Tavern.on) G.Tavern.cards();
    this.syncLayers();
    G.Guide.refresh(s, view);
  },

  badge(button, count, label) {
    button.dataset.badge = count > 1 ? (count > 9 ? '9+' : String(count)) : count ? '•' : '';
    button.setAttribute('aria-label', label + (count > 1 ? ` · ${count}건` : ''));
  },

  panelContent(s, view) {
    const tile = (label, arg, action = 'panel', disabled = false) =>
      `<button class="btn" data-act="${action}" data-arg="${arg}" ${disabled ? 'disabled' : ''}>${label}</button>`;
    const buttons = (...items) => `<div class="menu-grid">${items.join('')}</div>`;
    const columns = (list, detail) => list && detail
      ? `<div class="panel-column">${list}</div><div class="panel-column">${detail}</div>` : list || detail;
    const goal = G.Quest.current(s), V = s.voyage, CL = G.Cloud;
    const hired = s.quest >= G.BAL.officer.afterQuest;
    switch (view.panel) {
      case 'resources':
        return `<div class="card">금화 ${s.gold.toLocaleString('ko-KR', { maximumFractionDigits: 8 })}G<br>물자 ${s.supplies.toLocaleString()}<br>${s.settings.manual
          ? `${G.Fame.tier(s.fame).title} · 명성 ${s.fame || 0}` : `예상 분당 수익 ${Math.round(G.Trade.estimate(s).goldPerSec * 60).toLocaleString()}G`}</div>`;
      case 'port':
      case 'info':
        return columns(buttons(
          tile('화물칸', 'cargo'), tile('상인 신문', 'news'), tile('목표', 'goal'), tile('항해 알림', 'alerts'),
          ...(s.settings.manual && (G.Regatta?.current() || (V.docked && G.Sim.dockPort(s) === 'ningbo')) ? [tile('⏱ 상인 기록전', 'captain')] : []),
          ...(V.pirate && !V.pirate.fighting ? [tile('☠ 해적 대기', 'pirate')] : []),
          ...(!s.settings.manual ? [tile('교역 통계', 'trade'), tile('항로 편집', '', 'route-edit')] : [])),
          (V.sailing ? `<p class="card">${this.port(view.leg.from)} → ${this.port(view.leg.to)} ·
            ${V.pirate ? '해적 대응 대기' : '도착까지 약 ' + G.Render.legTime(view.leg.seconds)}</p>` : '')
          + this.seasonCard() + this.reports(view));
      case 'more':
        return buttons(tile('항구 신문', 'news'), tile('원정', 'expedition'), tile('함대', 'crew'), tile('함선 정보', 'ship-info'),
          tile(goal?.ready ? '목표 · 수령 가능' : '목표', 'goal'), tile('항해 알림', 'alerts'),
          ...(!G.Preview ? [tile('🏆 명성 랭킹', '', 'fame-rank')] : []), tile('상인 기록전 · 선장 정보', 'captain'), tile('설정', 'settings'))
          + (hired ? '' : '<p class="muted">첫 목표를 마치면 주점이 열려요.</p>');
      case 'goal':
        return goal ? `<div class="card"><h3>${goal.text}</h3>
          ${goal.reward ? `<p>보상 ${goal.reward.gold}G · 물자 ${goal.reward.supplies}</p>` : ''}
          ${buttons(goal.ready ? tile('보상 수령', '', 'goal-claim') : tile('이동', '', 'goal-go'))}</div>` : '<p>모든 목표를 완료했어요.</p>';
      case 'craft': return this.workshop(s, view.craft);
      case 'alerts':
        return this.pirateCard(s) + (s.news || V.manualVia || V.detour ? buttons(tile(s.news && view.newsRead !== s.news ? '상인 신문 · 새 소식' : '상인 신문', 'news')) : '')
          + this.reports(view) + (view.events || []).slice().reverse().map(message => `<p class="card">${this.esc(message)}</p>`).join('')
          + (!(V.pirate && !V.pirate.fighting || s.news || V.manualVia || V.detour || view.offline || view.fleetReport || view.events?.length) ? '<p>현재 알림이 없어요.</p>' : '');
      case 'pirate': return this.pirateCard(s) || '<p>해적 조우가 끝났어요.</p>';
      case 'news': return this.news(s, view) || '<p>현재 시장 기사가 없어요.</p>';
      case 'bulletin': {
        const port = G.Sim.dockPort(s);
        const seen = s.settings.manual ? G.Market.seenInfo(s, port) : null;
        const rows = seen?.prices ? G.DATA.goods.filter(g => seen.prices[g.id]).map(g => {
          const price = seen.prices[g.id];
          return `<tr><td>${this.good(g.id)}</td><td>${G.MarketUI.gold(price.buy)}</td><td>${G.MarketUI.gold(price.sell)}</td></tr>`;
        }).join('') : '';
        return (this.news(s, view) || '<p>현재 시장 기사가 없어요.</p>') + (rows
          ? `<div class="card"><h3>${this.port(port)} 시세 장부</h3>
             <p class="muted">${this.fmtTime(seen.ageSec)} 전 관측${seen.stale ? ' · 오래된 시세' : ''}</p>
             <table><thead><tr><th>품목</th><th>매입가</th><th>판매가</th></tr></thead><tbody>${rows}</tbody></table></div>`
          : (s.settings.manual ? '<p>아직 관측한 시세가 없어요.</p>' : buttons(tile('교역 통계', 'trade'))));
      }
      case 'contracts': return s.quest >= G.BAL.contract.afterQuest ? this.contracts(s) : '<p>목표를 진행하면 계약이 열려요.</p>';
      case 'expedition': return this.expedition(s, view);
      case 'crew': return columns(
        G.FleetUI.panel(s),
        this.crew(s) + (view.retirements || []).slice().reverse().map(message => `<p class="card">${this.esc(message)}</p>`).join(''));
      case 'ship': return columns(G.FleetUI.shipyard(s), this.ship(s) + this.gear(s, view));
      case 'ship-info': {
        const d = G.State.derived(s);
        return `<div class="card">내구도 ${d.maxHp} · 화력 ${d.fire} · 속도 ${d.speed} · 적재량 ${G.Market.cargoMass(s, d.capacity)}</div>`;
      }
      case 'cargo': {
        if (!s.settings.manual) return this.tradeStats(s);
        const cargo = Object.entries(s.hold).map(([id, entry]) => `<div>${this.good(id)} · ${entry.qty}개</div>`);
        const fishing = V.riskFish;
        if (fishing?.outer) cargo.push(`<div>${G.RiskFish.name} 일반 · 1마리 · 입항 대기</div>`);
        if (fishing?.inner) cargo.push(`<div>${G.RiskFish.name} 특품 · 1마리 · 입항 대기</div>`);
        return `<div class="card">${cargo.join('') || '화물칸이 비어 있어요.'}</div>`;
      }
      case 'trade': return this.routeStats(s) + this.tradeStats(s);
      case 'captain': return (G.Preview ? '' : `<p class="muted">${this.esc(CL.label())}</p>`) + this.captain(s);
      case 'settings': return columns(this.settings(s), buttons(tile('저장/계정', 'storage'), tile('첫 항차 안내 다시 보기', '', 'market-guide', !s.settings.manual)));
      case 'storage': if (G.Preview) return buttons(tile('지금 저장', '', 'save-now')) + this.storage(s);
        return buttons(tile('지금 저장', '', 'save-now'), tile('클라우드 저장', '', 'cloud-push', !CL.ok()),
        tile('클라우드 불러오기', '', 'cloud-review', !CL.ok())) + this.storage(s);
    }
  },

  reports(view) {
    const r = view.offline, f = view.fleetReport;
    return (r ? `<div class="card"><h3>지난 접속 수익</h3>${this.fmtTime(r.sec)} · 금화 +${r.gold.toLocaleString()} · 물자 +${r.supplies}
      <div class="muted">${r.route.map(id => this.port(id)).join(' → ')} · 약 ${r.loops.toLocaleString()}회${r.capped ? ` · 최대 ${G.BAL.offline.maxHours}시간 적용` : ''}</div></div>` : '')
      + (f ? `<button class="btn" data-act="fleet-report">위임 수익 ${G.FleetUI.signed(f.profit)} · ${f.count}회</button>` : '');
  },

  pirateCard(s) {
    const p = s.voyage.pirate;
    if (!p || p.fighting || s.exp) return '';
    const fee = Math.min(s.gold, p.fee);
    return `<div class="card"><h3>⚠ 해적 조우 · 위협도 ${p.threat}</h3>
      <p>호위 통과 ${G.MarketUI.preciseGold(fee)} · ${p.delay}초 지연</p>
      <p>기함 격침 시 호위비 면제 · 이 항로의 다음 ${G.BAL.pirate.clearDepartures}회 출항 위협도 감소. 실패하거나 철수하면 호위 통과로 전환돼요.</p>
      ${s.settings.manual ? '<p>선택할 때까지 항해를 멈춥니다.</p>' : `<p>${Math.ceil(p.left)}초 뒤 자동 통과</p>`}
      <div class="btns"><button class="btn" data-act="pirate-fight">교전</button><button class="btn gold" data-act="pirate-pass">호위비 내고 통과</button></div></div>`;
  },

  // 탭 빨간 점: 지금 살 수 있는 강화·영입·승급이 있으면
  dots(s) {
    const U = G.BAL.upgrade;
    const ship = Object.keys(s.ship).some(k => s.ship[k] < U.maxLv && G.State.canPay(s, G.State.upgradeCost(s.ship[k])));
    // 주점에 고용할 수 있는 손님이 있고 선원실에 자리가 있으면
    const crew = (s.quest || 0) >= G.BAL.officer.afterQuest && (s.roster || []).length < G.BAL.officer.rosterMax && (s.tavern || []).some(o => s.gold >= G.Officer.hireCost(s, o));
    return { ship, crew, voyage: false };
  },

  // 계절 카드: 지금 계절, 수확철 품목, 계절풍, 다음 계절까지
  seasonCard() {
    const S = G.BAL.season, se = G.Trade.season(), i = G.Trade.seasonIdx(), nx = S.list[(i + 1) % S.list.length];
    const hv = se.harvest ? `${this.good(se.harvest)} 수확철 (산지 값 −${Math.round((1 - S.harvestMul) * 100)}%)` : '수확 없음';
    const off = S.list[(i + 2) % S.list.length].harvest;
    const wind = se.wind ? `${se.wind < 0 ? '남풍: 북쪽으로 가는 구간' : '북풍: 남쪽으로 가는 구간'} +${Math.round((S.with - 1) * 100)}%, 반대 −${Math.round((1 - S.against) * 100)}%` : '계절풍 없음';
    const hrs = G.Trade.seasonLeft() / 3600;
    return `<div class="card"><div class="row"><h3 class="grow">${se.icon} ${se.name}</h3><span class="muted">${hrs >= 1 ? `약 ${Math.floor(hrs)}시간` : `약 ${Math.max(1, Math.ceil(hrs * 60))}분`} 뒤 ${nx.icon}${nx.name}</span></div>
      <div class="muted">${hv}${off ? ` · ${this.good(off)} 철 아님 (산지 값 +${Math.round((S.offMul - 1) * 100)}%)` : ''}<br>${wind}</div></div>`;
  },

  // 간부 카드: 직책 자리 + 내 선원(배치 대기) + 주점 입구. 2026-12-09 선원을 고용해 직책에 배치하는 방식
  officers(s) {
    const O = G.BAL.officer, ob = G.Officer.bonus(s), nat = id => G.DATA.nationById[id];
    const stats = o => O.posts.map(p => `${p.icon}${Math.floor(o.st[p.stat])}`).join(' ');
    const star = o => '★'.repeat(O.grades[o.grade || 0].stars);
    const pct = (o, p) => (Math.min(100, o.st[p.stat]) / 100 * p.max * 100).toFixed(p.max < 0.05 ? 1 : 0);
    const ageTag = o => o.age >= O.decline ? ' <span style="color:#ff9a7a">노쇠</span>' : o.age >= O.peak ? ' <span class="muted">전성기 지남</span>' : '';
    let h = `<div class="card"><h3>⚓ 직책</h3><div class="muted">선원을 직책에 앉히면 그 능력치만큼 효과. 급여로 교역 차익의 ${Math.round(ob.wage * 100)}%를 떼요 · 일한 만큼 능력치가 오르고, ${O.peak}세부터 멈추고 ${O.decline}세부터 떨어지며 ${O.retire}세에 은퇴해요</div>`;
    for (const p of O.posts) {
      const o = s.officers && s.officers[p.id];
      h += `<div class="row" style="margin-top:6px">${o ? `<canvas class="pt" data-pt="p:${p.id}" style="width:44px;height:52px;border-radius:6px;margin-right:6px"></canvas>` : ''}<div class="grow"><b>${p.icon} ${p.name}</b> ${o ? `${nat(o.nation).icon}${o.name} ${star(o)} (${o.age}세${ageTag(o)}) · ${stats(o)}<div class="muted">${p.eff} +${pct(o, p)}%</div>` : `<span class="muted">비어 있음 (${p.eff} 최대 +${(p.max * 100).toFixed(p.max < 0.05 ? 1 : 0)}%)</span>`}</div>${o ? `<button class="btn gray" data-act="unassign" data-arg="${p.id}">내리기</button>` : ''}</div>`;
    }
    const R = s.roster || [];
    h += `<h3 style="margin-top:10px">👥 내 선원 ${R.length}/${O.rosterMax}</h3>`;
    if (!R.length) h += '<div class="muted">대기 중인 선원이 없어요. 주점에서 고용하세요</div>';
    R.forEach((o, i) => {
      const bp = G.Officer.bestPost(o);
      h += `<div class="row" style="margin-top:6px"><canvas class="pt" data-pt="r:${i}" style="width:44px;height:52px;border-radius:6px;margin-right:6px"></canvas><div class="grow">${nat(o.nation).icon} <b>${o.name}</b> ${star(o)} <span class="muted">${o.age}세${ageTag(o)}</span><div class="muted">${stats(o)} · ${bp.name} 적임</div>
        <div class="btns" style="margin-top:4px">${O.posts.map(p => `<button class="btn ${p.id === bp.id ? 'gold' : 'gray'}" data-act="assign" data-arg="${i}:${p.id}">${p.icon}${pct(o, p)}%</button>`).join('')}<button class="btn gray" data-act="dismiss" data-arg="${i}">✕</button></div></div></div>`;
    });
    const n = (s.tavern || []).length;
    h += `<div class="btns" style="margin-top:8px"><button class="btn gold" data-act="tavern">🍺 주점 들어가기${n ? ` (손님 ${n}명)` : ''}</button></div>`;
    const ns = G.Officer.nations(s).map(id => nat(id).icon + nat(id).name).join('·');
    h += `<div class="muted">지금 오는 나라: ${ns}. 새 나라 항구와 교역하면 그 나라 선원도 와요 (명 = 교역, 일본 = 포술, 말레이 = 항해에 강함)</div></div>`;
    return h;
  },

  // 계약 게시판 카드 (SPEC 2.5)
  contractKey(c) { return [c.from, c.port, c.good, c.need, c.gold, c.supplies, c.fame, c.tier, !!c.trial].join('-'); },

  workshop(s, selection) {
    const { port, type } = selection;
    const info = G.Craft.stations(port).find(([id]) => id === type)[1];
    const { grade, xp, slots, jobs } = G.Craft.workshop(s, port, type);
    const now = G.Market.now(), free = G.Market.holdFree(s);
    const list = G.Craft.recipes.filter(r => r.type === type).map(r => {
      const { quality, missing, margin, uplift } = G.Craft.preview(s, port, r, now);
      const inputs = r.inputs.map(g => `${this.good(g)} ${s.hold[g]?.qty || 0}/${G.Market.lotScale(s, g)}`).join(' · ');
      const locked = grade < r.level;
      const disabled = locked || missing || s.supplies < r.supplies || jobs.length >= slots;
      return `<div class="card" id="recipe-${r.good}"><b>${this.good(r.good)} ×${r.qty}</b>
        ${quality ? '<span class="tag"> 고급</span>' : ''}<div>${inputs}</div>
        <div class="muted">${Math.ceil(r.sec * (1 - (grade - 1) * .15))}초 · 물자 ${r.supplies} · ${missing ? '재료 부족' : `예상 마진 ${margin >= 0 ? '+' : ''}${Math.round(margin)}G · 재료 판매 대비 ${uplift >= 0 ? '+' : ''}${Math.round(uplift * 100)}%`}</div>
        <div class="btns"><button class="btn gold" data-act="craft-start" data-arg="${r.good}" ${disabled ? 'disabled' : ''}>${locked ? `공방 ${r.level}등급 필요` : '제작 맡기기'}</button></div></div>`;
    }).join('');
    const queue = jobs.map(j => {
      const { qty } = G.Craft.recipes.find(r => r.good === j.good);
      const full = free < qty * G.DATA.goodById[j.good].w;
      return `<div class="card" id="job-${j.finish}"><b>${this.good(j.good)} ×${qty}${j.quality ? ' · 고급' : ''}</b>
        <div class="muted">${now >= j.finish ? '제작 완료' : `${now < j.start ? '대기 중' : '제작 중'} · ${Math.ceil((j.finish - now) / 1000)}초 후 완료`}</div>
        <button class="btn gold" data-act="craft-collect" data-arg="${j.finish}" ${now < j.finish || full ? 'disabled' : ''}>${full ? '화물칸 부족' : '화물칸으로 수령'}</button></div>`;
    }).join('');
    return `<div class="panel-column"><h3>${info.icon} ${info.name}</h3>
      <p class="muted">${this.port(port)} · ${grade}등급 · 숙련 ${xp}/${grade === 1 ? 3 : 10} · 빈 화물칸 ${free}</p>
      <h3>제작 대기열 ${jobs.length}/${slots}</h3>${queue || '<p class="muted">맡긴 제작이 없어요.</p>'}</div>
      <div class="panel-column"><h3>레시피</h3>${list}</div>`;
  },

  contracts(s) {
    const K = s.contract, mins = x => Math.max(1, Math.ceil(x / 60));
    const line = c => `${this.good(c.good)} ${c.need}개 → ${this.port(c.port)} <span class="muted">(산지 ${this.port(c.from)})</span>`;
    const pay = c => `💰${this.num(c.gold)} · 📦${c.supplies} · 명성 +${c.fame}`;
    let h = `<div class="card"><div class="row"><h3 class="grow">📜 계약 게시판</h3><span class="muted">${G.Fame.tier(s.fame).title} · 명성 ${s.fame || 0}</span></div>
      <div class="muted">${G.Trade.deliveryTiers.map(t => `명성 ${t.fame} · ${t.need} 묶음 규모 ${s.fame < t.fame ? '🔒' : G.State.derived(s).capacity < t.need ? '적재량 부족' : '개방'}`).join(' / ')}</div>`;
    if (K) {
      const R = s.voyage.route, ok = G.Trade.contractRoute(s), on = ok && ok.join() === R.join();
      h += `<div><b>진행 중:</b> ${line(K)}</div><div class="bar"><i style="width:${Math.round(K.got / K.need * 100)}%"></i></div>
        ${K.trial ? '<div class="muted">닝보산 비단 6개를 한 번에 판매하세요. 만료 후에도 일반 판매가 가능해요.</div>' : ''}
        <div class="muted">${K.got}/${K.need}개 · 약 ${mins(K.left)}분 남음 · 보상 ${pay(K)}</div>
        <div class="row"><div class="grow muted">${s.settings.manual ? '계약 항구에서 해당 화물을 판매하면 납품량에 반영돼요' : on ? '지금 항로로 배달 중이에요' : '항로에 산지 → 계약 항구가 연달아 있어야 배달돼요'}</div>${s.settings.manual ? '<button class="btn gold" data-act="contract-route">납품지 보기</button>' : on ? '' : '<button class="btn gold" data-act="contract-route">항로 짜 보기</button>'}<button class="btn gray" data-act="contract-drop">포기</button></div>`;
    } else if (!(s.contracts || []).length) {
      h += `<div class="muted">곧 의뢰가 붙어요</div>`;
    } else {
      h += (s.contracts).map((c, i) => `<div class="row"><div class="grow">${c.trial ? '<b>첫 일괄 납품 · 6칸</b> ' : c.risky ? '⚔️ <b>위험 항로</b> ' : c.tier ? '<b>단계 납품</b> ' : ''}${line(c)}
        <div class="muted">기한 약 ${mins(c.left)}분 · ${c.trial ? G.MarketUI.earlyOrderPlan(s) : pay(c)}</div>
        ${c.trial && !G.Trade.deliveryEligible(s, c) ? '<div class="muted">적재 여유를 확인하세요</div>' : ''}</div>
        <button class="btn ${c.risky ? 'gold' : ''}" data-act="contract-take" data-arg="${i}" data-offer="${this.contractKey(c)}" ${c.trial && !G.Trade.deliveryEligible(s, c) ? 'disabled' : ''}>받기</button></div>`).join('');
      h += `<div class="muted">한 번에 하나만 받을 수 있어요. 기한은 앱을 켜 둔 동안만 흘러요. ${G.DATA.bestLv(s) >= G.BAL.contract.risky.minLv ? '' : `위험도 ${G.BAL.contract.risky.minLv}을 제압하면 보상이 큰 ⚔️ 위험 항로 계약이 열려요.`}</div>`;
    }
    return h + '</div>';
  },

  passageText(p) {
    const fmt = sec => this.fmtTime(Math.ceil(sec));
    const effects = p.effects.map(fx => `${fx.cause} · ${this.port(fx.from)} → ${this.port(fx.to)} ${fx.days.toFixed(1)} → ${fx.adjusted.toFixed(1)}일`);
    if (p.wind !== 1) effects.push(p.wind > 1 ? '순풍' : '역풍');
    const cause = effects.join(' · ') || '평상 항로';
    return `${cause} · ${p.underway ? '남은 시간' : '항해 시간'} ${fmt(p.sec)}${p.underway ? '' : ` (무풍 기준 ${fmt(p.calmSec)})`}`;
  },

  // UI only. Allow 15 seconds after docking for a manual transaction.
  deadline(s, port, left, route, side = 'sell') {
    const V = s.voyage, action = side === 'buy' ? '매입' : '판매';
    if (left <= 0) return '이미 만료';
    if (!route?.projected && s.settings.manual && V.docked && !V.sailing && G.Sim.dockPort(s) === port)
      return '현재 정박 · ' + action + ' 시간 내';
    if (route?.to !== port || !Number.isFinite(route.sec) || route.sec < 0) return '도착 미정';
    if (V.pirate) return '해적 대응 중 · 도착 미정';
    const status = route.sec >= left ? '도착 시점까지 만료'
      : route.sec + 15 >= left ? action + '까지 빠듯함' : action + ' 여유 예상';
    return '입항 약 ' + this.fmtTime(Math.ceil(route.sec)) + ' · ' + status;
  },

  // Display estimate only: 15 seconds covers walking to the market and confirming a sale.
  porcelainDeadline(s, until, route, now = G.Market.now()) {
    const { left } = G.Market.porcelainWindow(s, now);
    if (!(until > now)) return '특판 마감';
    if (left <= 0) return '특판 수량 소진';
    const remaining = (until - now) / 1000;
    const time = n => this.fmtTime(Math.max(0, n));
    const dock = s.voyage.docked && !s.voyage.sailing ? G.Sim.dockPort(s) : null;
    if (dock === 'ningbo' && !route?.projected)
      return '판매 마감까지 ' + time(Math.floor(remaining)) + ' · 요건을 충족한 화물만 적용';
    if (s.voyage.pirate) return '해적 대응 중 · 판매 시간 미정';
    if (route?.to !== 'ningbo' || route.from !== 'quanzhou' ||
        !Number.isFinite(route.sec) || route.sec < 0)
      return '마감까지 ' + time(Math.floor(remaining)) + ' · 천주에서 닝보로 가는 항로 기준';
    const shore = 15;
    const lead = '입항 약 ' + time(Math.ceil(route.sec)) + ' · ';
    if (route.sec >= remaining) return lead + '입항 전에 마감 예상';
    const margin = remaining - route.sec - shore;
    return lead + (margin <= 0
      ? '판매까지 빠듯함 (입항 후 ' + shore + '초 기준)'
      : '판매하고 약 ' + (margin < 1 ? '1초 미만' : time(Math.floor(margin))) + ' 여유 (입항 후 ' + shore + '초 기준 · 항해 지연 제외)');
  },

  news(s, view) {
    const now = G.Market.now();
    const selected = G.DATA.portById[view.selected] ? view.selected : null;
    const route = selected || s.voyage.sailing ? G.Market.passage(s, selected, now) : null;
    const weather = route || G.Market.passage(s, null, now);
    const expiry = sec => new Date(now + sec * 1000).toLocaleTimeString('ko-KR', {
      hour: 'numeric', minute: '2-digit', second: '2-digit',
    });
    const articles = [['buy', s.supplyNews], ['sell', s.news]].map(([side, n]) => {
      if (!n || n.left <= 0) return '';
      const buy = side === 'buy', cap = G.Trade.newsQty(s, n.port, n.good, Infinity, side);
      const pct = Math.round(Math.abs(n.mul - 1) * 100);
      const feature = buy ? null : G.Trade.marketNewsFor(s, n);
      return `<article class="paper-article"><b>${buy ? '공급 · 산지 출하 증가' : '수요 · 항구 매입 증가'}</b>
        <div>${this.port(n.port)} · ${this.good(n.good)} · ${buy ? '매입 −' : '판매 +'}${pct}%</div>
        ${feature ? `<div>산지: ${this.port(feature.source)} · 우대 물량만 싣고 남는 자리는 다른 화물에 쓸 수 있어요.</div>` : ''}
        <div class="muted">${expiry(n.left)} 만료 · ${cap ? cap + '개 남음' : '우대 소진'}</div>
        <div class="muted">${cap ? this.deadline(s, n.port, n.left, route, side) : ''}</div>
        <button class="btn" data-act="news-map" data-arg="${n.port}">지도에서 보기</button></article>`;
    }).join('');
    const sea = weather ? `<article class="paper-article"><b>항해 · ${this.port(weather.from)} → ${this.port(weather.to)}</b>
      <div>${this.passageText(weather)}</div>
      <div class="muted">${weather.underway ? '출항 때 바람 적용' :
        `${expiry((weather.until - now) / 1000)}까지 출항에 적용 · 이후 출항 예보 ${this.fmtTime(Math.ceil(weather.forecastSec))}`}</div>
      ${route && !weather.underway ? `<div class="muted">도착 예정 · ${now + route.sec * 1000 < route.until ? '현재 기상 시간 내' : '계절 전환 후'}</div>` : ''}
      </article>` : '';
    const localDemand = G.Market.porcelainUntil(now);
    const porcelainRoute = localDemand ? G.Market.passage(s, 'ningbo', now) : null;
    const extraDemand = localDemand ? `<article class="paper-article"><b>수요 · 닝보 도자기</b>
      <div>${G.MarketUI.kilnNotice(s, now)}</div>
      <div>${G.MarketUI.demandNotice(localDemand, s)}</div>
      <div class="muted">${this.porcelainDeadline(s, localDemand, porcelainRoute, now)}</div>
      <button class="btn" data-act="news-map" data-arg="ningbo">지도에서 보기</button></article>` : '';
    return articles || extraDemand || sea ? `<div class="card news" id="voyage-news">${extraDemand}${articles}${sea}</div>` : '';
  },

  routeStats(s) {
    const V = s.voyage, d = G.State.derived(s);
    let h = '';
    {
      const legs = V.route.map((id, i) => {
        const nx = V.route[(i + 1) % V.route.length], b = G.Trade.bestGood(id, nx, s);
        return `<div class="muted">${this.port(id)} → ${this.port(nx)} : ${b ? `${this.good(b.good)} (단위당 +${b.margin})` : '실을 품목 없음'}</div>`;
      }).join('');
      h += `<div class="card"><div class="row"><div class="grow"><h3>근해 자동 항해</h3>
        <div>${V.route.map(id => this.port(id)).join(' → ')} → (반복)</div></div>
        <button class="btn" data-act="route-edit">항로 편집</button></div>${legs}
        <div class="muted" style="margin-top:6px">적재량 ${G.Market.cargoMass(s, d.capacity)} · 상인 보너스 +${Math.round(d.tradeBonus * 100)}% · 물자는 입항 ${G.BAL.voyage.suppliesEvery}번마다 +1 (원정이 주 공급원) · 앱을 꺼도 최대 ${G.BAL.offline.maxHours}시간 수익이 쌓여요 (금화 ${Math.round(G.BAL.offline.efficiency * 100)}%)</div></div>`;
    }
    return h;
  },

  expedition(s, view) {
    const d = G.State.derived(s);
    let h = s.voyage.docked && !s.voyage.sailing && !s.voyage.pirate
      ? `<div class="card"><h3>회피·반격 훈련</h3>
        <p>소형 해적선 한 척의 포격을 피하고 옆으로 돌려 반격하세요. 보상과 실제 함선 손실이 없어요.</p>
        <button class="btn gray" data-act="exp-practice">훈련 시작</button></div>`
      : '';
    for (const z of [...G.DATA.zones].sort((a, b) => Number(b.id === view.selected) - Number(a.id === view.selected))) {
      const sel = view.selected === z.id;
      const crew = G.DATA.crewById[z.firstClearCrew];
      const maxLv = G.Exp.maxLv(s, z.id), lv = Math.max(1, Math.min(maxLv, view.expLv[z.id] || maxLv)), mul = G.Exp.lvMul(lv);
      const done = (s.zoneLv || {})[z.id] || 0, pw = G.State.power(s), rec = G.Exp.recPower(lv);
      h += `<div class="card" style="${sel ? 'box-shadow:0 0 0 2px #ff7a66 inset' : ''}"><div class="row"><div class="grow">
        <h3>☠ ${z.name}</h3>
        ${G.Exp.isFirstEncounter?.(s, z.id, lv) ? '<p><b>첫 실전</b> · 호위선 한 차례 뒤 기함 등장. 기함을 격침하면 전리품을 확보해요. 실패해도 기존 화물과 배는 그대로예요.</p>' : ''}
        <div class="muted">1~1.5분 직접 원정 · 배를 돌려 적을 옆구리(좌·우 현)에 두면 그쪽 포가 자동 발사. 붉은 낙하 원을 피하고 암초·섬 뒤에 숨으세요. 순풍엔 돛, 역풍엔 노. <b>해적 기함을 격침해야 완료</b> ${G.Exp.isFirstEncounter?.(s, z.id, lv) ? '' : '(시간만 버티면 노획물만 들고 탈출)'}.</div>
        <div class="row" style="margin:6px 0"><button class="btn gray" data-act="exp-lv" data-arg="${z.id}:-1" ${lv <= 1 ? 'disabled' : ''}>◀</button>
          <div class="grow" style="text-align:center"><b>위험도 ${lv}</b>${lv > done ? ' <span class="tag dear">미제압</span>' : ' <span class="tag cheap">제압</span>'}
          <div class="muted">적 내구도 ×${mul.hp} · 피해 ×${mul.dmg} · 보상 ×${mul.reward.toFixed(2)}</div>
          <div style="font-size:12px">내 전투력 <b class="${pw >= rec ? 'pos' : 'neg'}">${pw.toLocaleString()}</b> / 권장 ${rec.toLocaleString()}${pw < rec && s.voyage.docked && !s.voyage.pirate ? ' · 위에서 안전 훈련 가능' : ''}</div></div>
          <button class="btn gray" data-act="exp-lv" data-arg="${z.id}:1" ${lv >= maxLv ? 'disabled' : ''}>▶</button></div>
        <div class="muted">내 함선: 내구도 ${d.maxHp} · 화력 ${d.fire} · 속도 ${d.speed} · 현당 포 ${d.guns}문 · 재장전 ${d.reload.toFixed(1)}초</div>
        ${s.daily !== G.State.dayKey() ? `<div style="color:#ffd27a">☀ 오늘의 첫 기함 격침: 금화 ×${1 + G.BAL.exp.daily.goldMul} + 물자 ${G.BAL.exp.daily.supplies}</div>` : ''}<div class="muted">보상: 격침 금화·물자 + 완료 보너스 ${G.Exp.clearGold(s, lv, lv > done)}💰 ${G.Exp.clearSupplies(lv, lv > done)}📦${lv > done ? ` (첫 제압 ×${G.BAL.exp.clear.firstMul})` : ''}${s.firstClear[z.id] ? '' : ` + <b>첫 돌파: 특수 동료 ${crew.name}</b>`}${lv > done ? ` + 근해 항로 안전도 +${Math.round(G.State.safetyGain(lv) * 100)}%` : ''}</div>

        <div class="muted">출항 비용 없음 · 제압한 위험도 ${done}/${G.BAL.exp.threat.max} · 항로 안전도 +${Math.round(d.safety * 100)}% (근해 교역 차익)</div>
        </div></div><div class="btns"><button class="btn red" data-act="exp-start" data-arg="${z.id}:${lv}" style="flex:1">위험도 ${lv} 원정 출발</button></div></div>`;
    }
    return h;
  },

  // ── [함대/동료] ──
  crew(s) {
    const d = G.State.derived(s), A = G.BAL.aboard, n = (s.roster || []).length + Object.values(s.officers || {}).filter(Boolean).length;
    let h = `<div class="card"><h3>⚓ 선원 ${n}명 승선 중</h3>
      <div class="muted">주점에서 고용한 선원은 모두 배에 타요. 한 명마다 내구도 +${A.hp}, 포술이 높을수록 화력이 오르고, ${A.gunsEvery}명마다 현당 포 +1문. 선원실에 있는 선원은 교역 능력치만큼 교역 차익도 올려요</div>
      <div class="muted">⚔ 선단 전투력 <b>${G.State.power(s).toLocaleString()}</b> · 교역 보너스 +${Math.round(d.tradeBonus * 100)}% (항로 안전도 +${Math.round(d.safety * 100)}% 포함) · 화력 ${d.fire} · 내구도 ${d.maxHp} · 현당 포 ${d.guns}문 · 재장전 ${d.reload.toFixed(1)}초</div></div>`;
    if ((s.quest || 0) >= G.BAL.officer.afterQuest) h += this.officers(s);
    else h += '<div class="card muted">첫 목표를 마치면 주점이 열려요</div>';
    return h;
  },

  // ── [함선/교역] ──
  atYard(s, view) {
    return s.settings.manual && s.voyage.docked && view.panel === 'ship' && view.scene === 'town' && G.Town.canEnter(s) &&
      G.Town.port === G.Sim.dockPort(s) && G.Town.near(G.Town.stations.find(p => p.arg === 'ship'));
  },

  gear(s, view) {
    if (!s.settings.manual) return '';
    const g = s.gear, names = G.Gear.names;
    const card = '<section class="card"><h3>함포 · ' + names[g.equipped] + ' 장착 중</h3>';
    if (!this.atYard(s, view)) return card + '입항 후 마을 조선소 앞에서 제작·장착하세요.</section>';
    const button = (arg, text, disabled) => '<button class="btn" data-act="gear" data-arg="' + arg + '" ' +
      (disabled ? 'disabled' : '') + '>' + text + '</button>';
    const metal = s.hold.metal?.qty || 0, fish = s.hold.fish?.qty || 0;
    let html = card + '<p>금속 공예품 ' + metal + ' · 건어물 ' + fish + ' (나가사키 교역소)<br>별조각 ' +
      g.shards + '/20 · 위험 낚시 안쪽 어획 후 무사 귀항 시 1개</p>' +
      button('buy', '별조각 250G · 평생 남은 구매 ' + (4-g.bought) + '회', g.bought >= 4 || g.shards >= 20 || s.gold < 250);
    for (const id of Object.keys(names)) {
      const owned = id === 'base' || g[id] != null;
      const d = G.State.derived({...s, gear:{...g, equipped:id}});
      html += '<p><b>' + names[id] + (g[id] == null ? '' : ' +' + g[id]) + '</b> · 화력 ' + d.fire +
        ' · 재장전 ' + d.reload.toFixed(2) + '초</p>';
      if (owned) html += button('equip-' + id, g.equipped === id ? '장착 중' : '장착', g.equipped === id);
      const r = g.recovery[id];
      if (r) {
        html += r.used ? '<div>+4 복구 사용 완료</div>' :
          '<div>나가사키 조선소 · 종류별 1회 · +5 도전 중 파괴 시 복구 증표 1개 (' + r.credits +
          '/2)<br>같은 종류의 +0 재제작 후 증표 2개 · 650G · 금속 공예품 3 · 건어물 2 소모</div>' +
          button('restore-' + id, '+4 확정 복구 · +5 성공률은 50%', G.Sim.dockPort(s) !== 'nagasaki' ||
            g[id] !== 0 || r.credits !== 2 || metal < 3 || fish < 2 || s.gold < 650);
      }
      const q = G.Gear.quote(s,id);
      if (!q) continue;
      if (owned) {
        const next = G.State.derived({...s, gear:{...g, equipped:id, [id]:q.tier}});
        html += ' → 성공 시 화력 ' + next.fire;
      }
      html += '<div style="margin:8px 0">' + q.gold + 'G · 금속 공예품 ' + q.metal + ' · 건어물 1 · 별조각 ' + q.shards +
        (q.tier === 5 ? '<br>실패 50% · 이 함포만 파괴 · 별조각 1 회수 · 장착 중이면 기본포로 교체' : q.chance < 100 ? '<br>실패 시 비용 소모 · 장비 유지' : '') +
        '</div>' + button('make-' + id + '-' + q.tier, (owned ? '+' + q.tier + ' 강화' : '제작') + ' · 성공 ' + q.chance + '%',
          metal < q.metal || !fish || s.gold < q.gold || g.shards < q.shards);
    }
    return html + '</section>';
  },

  ship(s) {
    const d = G.State.derived(s), U = G.BAL.upgrade;
    const val = { hull: `내구도 ${d.maxHp}`, cannon: `화력 ${d.fire}`, sail: `속도 ${d.speed} · 항해 ×${(d.daysPerSec / G.BAL.voyage.daysPerSec).toFixed(1)}`, hold: `적재량 ${G.Market.cargoMass(s, d.capacity)}` };
    const T = G.DATA.shipTiers, ti = G.DATA.shipTier(s), sum = s.ship.hull + s.ship.cannon + s.ship.sail + s.ship.hold, nx = T[ti + 1];
    let h = `<div class="card"><h3>⛵ ${T[ti].name} 강화</h3><div class="muted">${T[ti].desc}${nx ? ` · 다음 개장 <b>${nx.name}</b>: 강화 합 ${sum}/${nx.at}` : ' · 최고 급수'}</div>`;
    for (const u of G.DATA.upgrades) {
      const lv = s.ship[u.id], c = G.State.upgradeCost(lv), max = lv >= U.maxLv;
      h += `<div class="row" style="margin:6px 0"><div class="grow"><b>${u.name}</b> Lv.${lv}<div class="muted">${val[u.id]}</div><small class="muted">${({hold:'교역품을 싣고도 낚시나 귀항 화물을 담을 공간',sail:'항해 시간이 줄어 시세 마감 전에 팔 기회',hull:'위험 해역에서 더 버티며 돌아올 여유',cannon:'기함의 옆구리를 잡았을 때 더 큰 피해'})[u.id] || ''}</small></div>
        <button class="btn gold" data-act="upgrade" data-arg="${u.id}" ${max || !G.State.canPay(s, c) ? 'disabled' : ''}>${max ? '최대' : `${this.num(c.gold)}💰 ${c.supplies}📦`}</button></div>`;
    }
    h += '</div>';
    return h;
  },

  tradeStats(s) {
    let h = '';
    if (!s.settings.manual) {
      const GS = G.DATA.goods.filter(g => G.Routes.openPorts().some(p => G.Trade.tag(p.id, g.id) !== 'normal')); // 열린 항구에서 산지·비싼 곳이 있는 품목만
      h += `<div class="card"><h3>특산품 시세</h3><div style="overflow-x:auto"><table><tr><th></th>${GS.map(g => `<th>${g.icon}${g.name}</th>`).join('')}</tr>`;
      for (const p of G.Routes.openPorts()) {
        const fl = G.Trade.friendLv(s, p.id), fn = (s.friend && s.friend[p.id]) || 0, fat = G.BAL.friend.at[fl];
        h += `<tr><th style="text-align:left">${p.name}<div class="muted" style="font-size:11px;font-weight:normal">🤝${'★'.repeat(fl) || '☆'}${fat ? ` ${this.num(fn)}/${this.num(fat)}` : ''}</div></th>${GS.map(g => {
          const t = G.Trade.tag(p.id, g.id), dm = G.Trade.demand(s, p.id, g.id);
          const sat = dm < 0.97 ? `<div class="neg" style="font-size:11px">판매 ${Math.round(G.Trade.sellPrice(s, p.id, g.id))} (수요 ${Math.round(dm * 100)}%)</div>` : '';
          return `<td>${G.Trade.price(p.id, g.id)} <span class="tag ${t}">${t === 'cheap' ? '싼 곳' : t === 'dear' ? '비쌈' : '보통'}</span>${sat}</td>`;
        }).join('')}</tr>`;
      }
      h += `</table></div><div class="muted" style="margin-top:6px">같은 항구에 같은 품목을 팔수록 수요가 줄어 판매가가 떨어지고(최저 ${Math.round(G.BAL.market.floor * 100)}%), 시간이 지나면 회복됩니다. 🤝 우호도: 한 항구에 많이 팔수록 그 항구 판매가가 ★마다 +${Math.round(G.BAL.friend.per * 100)}% (영구).</div></div>`;
      h += this.tradeLog(s);
    }
    return h;
  },

  captain(s) {
    let h = '';
    if (G.Preview) h += '<div class="card"><b>별도 테스트판 · ' + this.esc(G.Preview) + '</b><br>기존 저장과 온라인 랭킹에는 기록하지 않아요.</div>';
    if (G.Regatta) {
      const R = G.Regatta, rec = R.load(), now = Date.now();
      const active = R.current(rec.active, now);
      const portName = p => this.esc(G.DATA.portById[p].name), goodName = id => this.esc(G.DATA.goodById[id].name);
      h += '<div class="card"><h3>⏱ 상인 기록전</h3><div class="muted">닝보 출발 · NPC 기준 기록과 비교 · 5분 안에 왕복하며 두 번 판매 · 재화 보상 없음</div>';
      for (const c of Object.values(R.courses)) {
        const best = rec.scores[c.port];
        const line = portName(c.port) + ' 왕복 · ' + goodName(c.out) + ' ' + R.units + ' → ' + goodName(c.back) + ' ' + R.units;
        h += '<div style="margin-top:12px"><b>' + line + '</b><br><span class="muted">NPC ' + c.ghost + '초 · 내 기록 ' + (best ? best + '초' : '없음') + '</span>';
        if (active?.port === c.port) h += '<br><b>' + (active.phase ? '닝보에서 귀항 화물 판매' : portName(c.port) + '에서 출항 화물 판매') + ' · ' + active.count + '/' + R.units + '</b><br><span class="muted">' + Math.max(0, Math.floor((now - active.start) / 1000)) + '초 경과 · ' + (now - active.start <= c.ghost * 1000 ? '아직 NPC 기록 도전 가능' : 'NPC 기준 경과 · 내 기록에 도전') + '</span>';
        if (!active) {
          const ready = s.settings?.manual && s.voyage.docked && G.Sim.dockPort(s) === R.home;
          h += '<br><button type="button" class="btn gold" data-act="regatta-start" data-arg="' + c.port + '" ' + (ready ? '' : 'disabled') + '>도전</button>';
        }
        h += '</div>';
      }
      h += active ? '<div class="btns"><button type="button" class="btn gray" data-act="regatta-cancel">중단</button></div></div>' : '</div>';
    }
    // 주간 랭킹 (한국 시간 월요일 0시 초기화)
    if (G.Rank && !G.Preview) {
      const R = G.Rank.scores(s, Date.now()), left = Math.max(0, G.Rank.weekEnds(R.k) - Date.now()) / 1000, CL = G.Cloud;
      h += `<div class="card"><h3>🏆 이번 주 랭킹</h3><div class="muted">📜 무역: 계약 보상 <b>${this.num(R.trade)}</b>💰 · ⚔ 전투: <b>${G.Rank.battleText(R.battle)}</b><br>마감까지 ${this.fmtTime(left)} · 이름 <b>${this.esc(CL ? CL.nick(s) : '-')}</b></div>
        <div class="btns"><button class="btn gold" data-act="rank-open" data-arg="trade" ${CL && CL.ok() ? '' : 'disabled'}>랭킹 보기</button><button class="btn gray" data-act="nick">이름 바꾸기</button></div></div>`;
    }
    // 항해 일지: 지금까지 쌓은 기록 (성취감)
    const st = s.stats, best = Math.max(0, ...Object.values(s.zoneLv || {}));
    const tl = G.DATA.title(s), nt = G.DATA.titles[tl + 1];
    h += `<div class="card"><h3>📜 항해 일지 · 🎖 ${G.DATA.titles[tl].name}</h3>${nt ? `<div class="muted">다음 칭호 <b>${nt.name}</b>: ${nt.hint}</div>` : ''}<div class="muted" style="line-height:1.7">
      교역 차익 <b>${this.num(st.tradeProfit)}</b>💰 · 근해 현상금 <b>${this.num(st.bounty)}</b>💰 · 입항 <b>${(s.docks || 0).toLocaleString()}</b>번 · 화물 줍기 <b>${st.flotsam || 0}</b>번 · 계약 <b>${st.contracts || 0}</b>건 (명성 ${s.fame || 0})<br>
      원정 <b>${st.expeditions}</b>번 · 기함 격침 <b>${st.clears}</b>번 · 해적선 격침 <b>${(st.sunk || 0).toLocaleString()}</b>척 · 최고 제압 위험도 <b>${best || '-'}</b><br>만난 해적: ${Object.keys(G.DATA.foes).map(k => (s.seen || {})[k] ? G.DATA.foes[k].name : '???').join(' · ')}</div></div>`;
    return h;
  },

  storage(s) {
    if (G.Preview) return '<div class="card"><h3>이 기기의 테스트 저장</h3><p>기존 기록, 구글 로그인, 온라인 랭킹과 분리돼 있어요.</p></div>';
    let h = '';
    const CL = G.Cloud, anon = !CL || !CL.user || CL.user.isAnonymous;
    h += `<div class="card"><h3>☁ 계정·클라우드 저장</h3><div class="muted">${CL ? this.esc(CL.label()) : '사용 안 함'}</div>
      <div class="muted">1분마다, 앱을 닫을 때 클라우드에 저장돼요. ${anon ? '구글 계정을 연결하면 폰을 바꿔도 이어서 할 수 있어요.' : ''}</div>
      <div class="btns">${anon ? '<button class="btn gold" data-act="cloud-google">구글 계정 연결</button>' : ''}</div></div>`;
    return h;
  },

  settings(s) {
    let h = '';
    const vib = !(s.settings && s.settings.vibrate === false), snd = !(s.settings && s.settings.sound === false);
    const autoPirate = s.settings && s.settings.pirateMode === 'auto';
    h += `<div class="card"><h3>환경 설정</h3>
      <div class="row"><div class="grow muted">돛/노 자동 전환</div><button class="btn" data-act="auto-sail">${s.settings.autoSail ? '켬' : '끔'}</button></div>
      <div class="row"><div class="grow muted">🔊 효과음</div><button class="btn ${snd ? 'gold' : 'gray'}" data-act="sound">${snd ? '켬' : '끔'}</button></div>
      <div class="row" style="margin-top:6px"><div class="grow muted">☠ 해적 조우</div><button class="btn ${autoPirate ? 'gray' : 'gold'}" data-act="pirate-mode">${autoPirate ? '자동 통과' : '알림'}</button></div>
      <div class="row" style="margin-top:6px"><div class="grow muted">📳 터치·피격 진동</div><button class="btn ${vib ? 'gold' : 'gray'}" data-act="vibrate">${vib ? '켬' : '끔'}</button></div>
      <div class="row" style="margin-top:6px"><div class="grow muted">🤫 조용히: 떠다니는 화물·소문 말풍선 끄기 (방치 위주)</div><button class="btn ${s.settings && s.settings.quiet ? 'gold' : 'gray'}" data-act="quiet">${s.settings && s.settings.quiet ? '켬' : '끔'}</button></div>
      <div class="row" style="margin-top:6px"><div class="grow muted">테스트용: 저장을 지우고 처음부터 (되돌릴 수 없음)</div><button class="btn gray" data-act="reset">처음부터</button></div></div>`;
    return h;
  },

  esc(v) { return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); },

  tradeLog(s) {
    const gold = n => n.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + 'G';
    return `<div class="card log"><h3>정산 내역</h3>${this.tradeLogEntries(s.log.slice(0, 8), gold)}</div>`;
  },

  tradeLogEntries(entries, gold, signed = n => (n > 0 ? '+' : '') + gold(n)) {
    return entries.map(e => {
      if (e.type === 'pirate') return `<div><b>${this.port(e.port)}</b> ${this.pirateText(e)}</div>`;
      const sold = e.sold ? `${this.good(e.sold.good)} ${e.sold.qty}개 판매 · 손익 ${signed(e.sold.profit)}` : '';
      const bought = e.bought ? `${this.good(e.bought.good)} ${e.bought.qty}개 매입 · 단가 ${gold(e.bought.price)}` : '';
      return `<div><b>${this.port(e.port)}</b> ${[sold, bought].filter(Boolean).join(' · ') || '거래 없음'}</div>`;
    }).join('') || '<div class="muted">아직 없음</div>';
  },

  async fameModal(s) {
    const cloud = G.Cloud, loggedIn = cloud.fameOnline();
    const title = '<h2>🏆 명성 랭킹</h2>';
    const tier = G.Fame.tier(s.fame);
    const summary = `<p><b>${tier.title}</b> · 명성 ${this.num(s.fame)} · 매입 할인 ${tier.discount}% · 위임선 ${tier.slots}척</p>`;
    const stages = `<details><summary>명성 단계 보너스</summary><table><thead><tr><th>명성 · 칭호</th><th>할인</th><th>납품</th><th>위임선</th></tr></thead>
      <tbody>${G.Fame.tiers.map(t => `<tr><td>${t.min} · ${t.title}</td><td>${t.discount}%</td><td>${G.Trade.deliveryTiers.find(c => c.fame === t.min)?.need ?? '기본'}${t.min ? '개' : ''}</td><td>${t.slots}척</td></tr>`).join('')}</tbody></table></details>`;
    const login = '<p>로그인하면 랭킹에 올라가요</p>';
    const body = title + summary + stages;
    if (!this.modal(body + (loggedIn ? '<p>불러오는 중…</p>' : login), '닫기') || !loggedIn) return;
    const ticket = this.modalRevision;
    const board = await cloud.fameBoard();
    if (ticket !== this.modalRevision) return;
    if (!board) {
      this.setModal(body + (cloud.fameOnline() ? '<p>랭킹을 불러오지 못했어요</p>' : login), '닫기');
      return;
    }
    let rank = 0, last = null;
    const rows = board.rows.map((row, i) => {
      if (last !== row.fame) rank = i + 1;
      last = row.fame;
      return `<tr${row.uid === board.uid ? ' class="pos"' : ''}><td>${rank}</td><td>${this.esc(row.name)}</td><td>${G.Fame.tier(row.fame).title}</td><td>${this.num(row.fame)}</td></tr>`;
    }).join('');
    this.setModal(body + `<p>내 순위 · ${board.mine ? `${board.mine}위` : '등록 대기 중'}</p>
      <table aria-label="명성 상위 50명"><thead><tr><th>순위</th><th>선장</th><th>칭호</th><th>명성</th></tr></thead><tbody>${rows}</tbody></table>`, '닫기');
  },

  // 주간 랭킹 창: type = trade | battle
  async rankModal(s, type) {
    const k = G.Rank.weekKey(Date.now()), me = G.Cloud.user && G.Cloud.user.uid;
    const tabs = `<div class="btns" style="justify-content:center"><button class="btn ${type === 'trade' ? 'gold' : 'gray'}" data-act="rank-open" data-arg="trade">📜 무역</button><button class="btn ${type === 'battle' ? 'gold' : 'gray'}" data-act="rank-open" data-arg="battle">⚔ 전투</button></div>`;
    if (!this.modal(`<h2>🏆 이번 주 랭킹</h2>${tabs}<p class="muted">불러오는 중…</p>`, '닫기')) return;
    const ticket = this.modalRevision;
    await G.Cloud.postRank(s);
    const L = await G.Cloud.top(type, k, 50);
    if (ticket !== this.modalRevision) return;
    const fmt = v => type === 'trade' ? this.num(v) + '💰' : G.Rank.battleText(v);
    const rows = L == null ? `<p class="muted">불러오지 못했어요 (${this.esc(G.Cloud.err || '연결 안 됨')})</p>`
      : L.length ? `<div style="text-align:left;max-height:50vh;overflow:auto">${L.map((e, i) => `<div class="row" style="${e.uid === me ? 'font-weight:700;color:#b8860b' : ''}"><div style="width:2.2em">${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</div><div class="grow">${this.esc(e.name)}</div><div>${fmt(e.score)}</div></div>`).join('')}</div>`
      : '<p class="muted">아직 기록이 없어요. 첫 번째가 되어 보세요!</p>';
    const note = type === 'trade' ? '이번 주 완료한 계약 보상 금화 합' : '이번 주 최고 제압 위험도, 같으면 제압 횟수';
    this.setModal(`<h2>🏆 이번 주 랭킹</h2>${tabs}<p class="muted">${note} · 상위 50명</p>${rows}`, '닫기');
  },

  modal(html, okLabel) {
    const modal = this.$('modal');
    const replacingRank = this.trigger?.dataset.act === 'rank-open' && !!this.trigger.closest('#modal');
    if (modal.classList.contains('on') && !replacingRank) return false;
    if (!replacingRank) this.modalOpener = this.trigger || document.activeElement;
    this.setModal(html, okLabel);
    return true;
  },

  setModal(html, okLabel) {
    this.modalRevision = (this.modalRevision || 0) + 1;
    const box = this.$('modal-box');
    box.innerHTML = html + `<div class="btns modal-close"><button class="btn gold" data-act="modal-close">${okLabel || '확인'}</button></div>`;
    this.$('modal').classList.add('on');
    G.Input.reset();
    this.syncLayers();
    box.querySelector('[data-act="modal-close"]').focus({ preventScroll: true });
  },

  closeModal() {
    this.modalRevision = (this.modalRevision || 0) + 1;
    this.$('modal').classList.remove('on');
    this.syncLayers();
    this.restoreFocus(this.modalOpener);
    this.modalOpener = null;
  },

  toast(msg) {
    const t = this.$('toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('on'), 2500);
  },
  fameNotice(events) {
    if (!events.length) return;
    const t = this.$('fame-toast');
    const recent = t.classList.contains('on') ? [...t.children].slice(-2) : [];
    t.replaceChildren(...recent);
    for (const { delta, why, promoted } of events.slice(-4)) {
      const line = document.createElement('div');
      line.textContent = `${delta > 0 ? '+' : ''}${delta} 명성 · ${why}`;
      if (promoted) {
        line.className = 'promotion';
        line.append(` · 🎉 ${promoted.title} 승급!`);
        G.Sfx.play('up');
      }
      t.append(line);
    }
    t.classList.add('on');
    clearTimeout(this.fameTimer);
    this.fameTimer = setTimeout(() => t.classList.remove('on'), 3200);
  },
};
