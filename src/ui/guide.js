var G = globalThis.G = globalThis.G || {};

G.Guide = {
  tips: {
    map: '항구를 탭하면 시세와 항해 시간이 나와요.\n갈 곳을 정했다면 출항을 누르세요.',
    town: '스틱을 밀어 마을을 둘러보세요.\n건물 앞에 서면 열기 버튼이 나타나요.',
    craft: '재료를 골라 제작을 맡기세요.\n완료된 물건은 이 공방에서 화물칸으로 받아요.',
    battle: '스틱으로 조타하고 적을 배 옆에 두세요.\n붉은 원이 보이면 회피로 벗어나세요.',
  },

  plan(s, v, modal) {
    const V = s.voyage, ui = v.market, hold = Object.keys(s.hold);
    const tutorial = s.settings.manual && !s.tutorial.skip && s.tutorial.step < 3;
    const task = (step, text, action, arg, selector) => ({ step: tutorial ? step : 0, text, action, arg, selector });
    const port = G.Sim.dockPort(s);
    if (modal) return ui?.pending ? task(0, '', null, null, '[data-act="market-execute"]') : null;
    if (V.pirate && !V.pirate.fighting) return v.panel ? null : task(0, '☠ 해적 조우 대응', 'panel', 'pirate', '#alerts');
    if (V.sailing) return task(7, `⛵ 도착까지 ${Math.ceil(v.leg.seconds)}초 · 갑판 구경`, 'scene', 'deck', '#tabs [data-arg="deck"]:not(.on)');
    if (!s.settings.manual) return v.panel ? null : task(0, '🗺️ 지도에서 항로 확인', 'scene', 'map', '#tabs [data-arg="map"]:not(.on)');
    if (!V.docked) return null;
    if (ui) {
      const sell = ui.tab === 'hold' || ui.side === 'sell';
      if (tutorial && s.tutorial.step === 1 && hold.length) {
        return task(4, '⛵ 배로 돌아가기', 'scene', 'sail');
      }
      if (ui.lastTrade === 'buy' && hold.length && !sell) {
        return task(5, '🗺️ 지도에서 팔 곳 골라 출항', 'market-map', null, '#trade-header [data-act="market-map"]');
      }
      const step = sell ? 8 : 3;
      const verb = sell ? '매도' : '매입';
      if (ui.good) return task(step, `${sell ? '🏘️' : '🏪'} ${verb}하고 거래 확정`, null, null,
        `[data-act="market-trade"][data-arg="${sell ? 'sell' : 'buy'}"]:enabled`);
      const row = [...G.Hud.$('trade-goods').querySelectorAll('[data-act="market-good"]')].find(button =>
        G.Market.quote(s, port, button.dataset.arg, sell ? 'sell' : 'buy', 1, ui.shop).maxQty > 0);
      return task(step, `${sell ? '🏘️' : '🏪'} ${verb}할 품목 고르기`, row ? 'market-good' : null,
        row?.dataset.arg, row && `#trade-goods [data-arg="${row.dataset.arg}"]`);
    }
    const now = G.Market.now();
    const craft = s.craft.jobs.find(job => job.port === port && job.finish <= now &&
      (v.panel !== 'craft' || job.type === v.craft?.type));
    const urgent = s.contract?.left > 0 && s.contract.left <= 60;
    if (v.panel === 'craft') return craft
      ? task(0, '🔨 공방에서 받기', null, null, '[data-act="craft-collect"]:enabled') : null;
    if (urgent) return task(0, `📜 계약 마감까지 ${Math.ceil(s.contract.left)}초`,
      v.panel === 'contracts' ? 'contract-route' : 'panel', 'contracts', v.panel === 'contracts' ? '[data-act="contract-route"]' : '#hud-menu [data-arg="contracts"]');
    if (craft) return task(0, '🔨 공방에서 받기', 'guide-craft', craft.type, '#workshop-action:not([hidden])');
    if (v.panel) return null;
    const sell = hold.length && V.lastTrip?.port === port && hold.some(good => V.lastTrip.remaining?.[good] > 0);
    if (!hold.length || sell) {
      if (v.scene !== 'town') return task(sell ? 7 : 1, sell ? '🏘️ 마을에서 팔기' : '🏪 상점에서 물건 사기',
        'scene', 'town', v.scene === 'sail' ? '#scene-action' : '#tabs [data-arg="town"]');
      return task(sell ? 8 : 2, sell ? '🏘️ 마을에서 팔기' : '🏪 상점 가기', 'market-open', sell ? 'hold' : '', '#menu-market');
    }
    if (tutorial && v.scene === 'town') return task(4, '⛵ 배로 돌아가기', 'scene', 'sail', '#tabs [data-arg="sail"]');
    if (v.scene !== 'map') return task(5, '🗺️ 지도에서 팔 곳 골라 출항', 'scene', 'map', '#tabs [data-arg="map"]');
    if (v.mapSail) return task(6, `⛵ ${G.Hud.port(v.mapSail)}으로 출항`, 'market-sail', v.mapSail, '#trade-map [data-act="market-sail"]:enabled');
    return task(6, '🗺️ 지도에서 팔 곳 고르기', 'guide-port');
  },

  refresh(s, v) {
    const H = G.Hud, $ = H.$, layer = H.activeLayer(), modal = layer === $('modal');
    const anchor = layer === $('trade-panel') ? $(v.market?.good ? 'order-guide' : 'market-guide-slot')
      : layer === $('sheet') ? $('sheet-guide') : $('task-home');
    const guide = $('trade-guide');
    if (guide.parentElement !== anchor) anchor.appendChild(guide);
    const plan = this.current = !s.exp && !G.Tavern.on ? this.plan(s, v, modal) : null;
    guide.hidden = !plan?.text || modal;
    $('task-skip').hidden = !plan?.step;
    H.text('task-action', plan?.text ? `지금 할 일 · ${plan.step ? plan.step + '/8 · ' : ''}${plan.text}` : '');
    const scope = layer || $('app');
    let target = plan?.selector ? scope.querySelector(plan.selector) : null;
    if (target?.closest('[hidden], [inert], :disabled')) target = null;
    if (!target && !guide.hidden) target = $('task-action');
    if (this.target !== target) {
      this.target?.classList.remove('trade-next');
      this.target = target;
    }
    target?.classList.add('trade-next');
    this.help(s, v, layer);
  },

  help(s, v, layer) {
    const H = G.Hud, tip = H.$('scene-tip');
    const scene = s.exp ? 'battle' : v.panel === 'craft' ? 'craft' : layer ? '' : v.scene;
    const context = layer === H.$('sheet') && scene === 'craft' ? 'sheet' : 'app';
    if (tip.parentElement.id !== context) {
      if (context === 'sheet') H.$('sheet-body').before(tip);
      else H.$('app').appendChild(tip);
    }
    if (this.helpState !== s || this.helpScene !== scene) {
      this.helpState = s;
      this.helpScene = scene;
      this.tip = null;
    }
    if (this.tips[scene] && !layer?.matches('#modal') && (s.settings.sceneTips || {})[scene] !== true) {
      this.tip = scene;
      s.settings.sceneTips = { ...s.settings.sceneTips, [scene]: true };
      H.app.save();
    }
    tip.hidden = !this.tip || layer?.matches('#modal') === true;
    H.text('scene-tip-text', this.tips[this.tip] || '');
  },

  next(app) {
    const { action, arg } = this.current || {};
    if (action === 'guide-port') {
      const from = G.Sim.dockPort(app.s);
      const candidate = G.Routes.neighbors(from, G.Market.now()).map(({ id }) => ({ id, ...G.Market.estimateTrip(app.s, id) }))
        .filter(trip => trip.sec != null).sort((a, b) => b.profit - a.profit || a.sec - b.sec)[0];
      if (candidate) {
        app.view.selected = candidate.id;
        app.act('scene', 'map');
      } else G.Hud.toast('현재 출항할 수 있는 항구가 없어요.');
    } else if (action) app.act(action, arg);
    else if (this.target && this.target.id !== 'task-action') this.target.click();
  },
};
