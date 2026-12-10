// 수동 교역 화면과 지도 하단 조작부. 거래와 항해의 확정은 Market에 맡긴다.
var G = globalThis.G = globalThis.G || {};

G.MarketUI = {
  bindSheet(app) {
    const grip = G.Hud.$('trade-grip'), panel = G.Hud.$('trade-panel');
    let drag;
    const setHeight = height => panel.style.setProperty('--trade-height', height + 'px');
    grip.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      grip.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, y: e.clientY, height: panel.clientHeight };
    });
    grip.addEventListener('pointermove', e => {
      if (drag?.id === e.pointerId) setHeight(drag.height + drag.y - e.clientY);
    });
    grip.addEventListener('pointerup', e => {
      if (drag?.id !== e.pointerId) return;
      const dismiss = e.clientY - drag.y > Math.min(100, drag.height / 3);
      grip.releasePointerCapture(e.pointerId);
      if (dismiss) requestAnimationFrame(() => app.closeLayer());
    });
    grip.addEventListener('lostpointercapture', () => { drag = null; });
    grip.addEventListener('keydown', e => {
      if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      setHeight(panel.clientHeight + (e.key === 'ArrowUp' ? 24 : -24));
    });
  },

  act(app, action, arg) {
    const { s, view } = app, V = s.voyage, M = G.Market, H = G.Hud;
    if (action === 'market-shop') {
      const town = G.Town;
      if (view.scene !== 'town' || !town.near(town.stations.find(x => x.action === action && x.arg === arg))) return;
      if (!s.settings.manual) { H.toast('전문점 거래는 수동 항해에서 열려요'); return; }
    }
    if (!s.settings.manual || s.exp) return;
    if (action === 'market-open' || action === 'market-shop') {
      if (!V.docked) { H.toast('정박한 뒤 교역할 수 있어요'); return; }
      const shop = action === 'market-shop' ? arg : null, port = G.Sim.dockPort(s);
      if (shop && !M.merchant(s, port, shop)) return;
      const tab = shop ? 'all' : arg === 'hold' ? 'hold' : s.tutorial.step >= 2 && Object.keys(s.hold).length ? 'hold' : 'local';
      app.rememberLayer();
      G.Input.reset();
      view.market = { tab, port, shop, good: null, qty: 1, side: tab === 'hold' ? 'sell' : 'buy' };
      H.$('trade-panel').style.removeProperty('--trade-height');
      H.$('trade-list').scrollTop = 0;
      H.$('trade-history').open = false;
      H.slow(s, view);
      H.$('trade-header').querySelector('[data-act="market-close"]').focus({ preventScroll: true });
      return;
    }
    if (action === 'market-close' || action === 'market-map') {
      if (action === 'market-map') {
        const ui = view.market;
        if (ui?.good && ui.side === 'buy') {
          view.saleComparison = { port: ui.port, good: ui.good, qty: ui.qty, shop: ui.shop };
          const [first] = M.saleDestinations(s, ui.good, ui.qty, ui.shop);
          if (first) view.selected = first.port;
        }
        app.act('scene', 'map');
      }
      else app.closeLayer();
      return;
    }
    if (action === 'market-skip' || action === 'market-guide') {
      s.tutorial.skip = action === 'market-skip';
      if (!s.tutorial.skip) s.tutorial.step = Object.keys(s.hold).length ? (V.lastTrip ? 2 : 1) : 0;
      app.save();
      if (action === 'market-guide' && view.panel === 'settings') app.act('scene', 'sail');
      return;
    }
    if (action === 'market-sail') {
      const result = M.sail(s, arg);
      if (!result.ok) { H.toast('이 항구로 출항할 수 없어요'); return; }
      view.market = null;
      if (result.encounter) app.pirateNotice(result.encounter);
      app.act('scene', 'sail');
      return;
    }
    const ui = view.market;
    if (!ui || !V.docked || ui.port !== G.Sim.dockPort(s)) return;
    const quoteFor = (id, side, qty) => M.quote(s, ui.port, id, side, qty, ui.shop);
    const reset = () => {
      ui.message = '';
      ui.offer = null;
      ui.ask = false;
    };
    if (action === 'market-tab') {
      ui.tab = arg;
      ui.good = null;
      H.$('trade-list').scrollTop = 0;
      reset();
      return;
    }
    if (action === 'market-order-close') {
      const row = H.$('trade-goods').querySelector(`[data-arg="${ui.good}"]`);
      ui.good = null;
      reset();
      H.slow(s, view);
      H.restoreFocus(row);
      return;
    }
    if (action === 'market-good') {
      const good = G.DATA.goods.find(g => g.id === arg);
      if (!good || (ui.shop && good.shop !== ui.shop)) return;
      ui.good = arg;
      ui.side = ui.tab === 'hold' || (!quoteFor(arg, 'buy', 1).maxQty && s.hold[arg]) ? 'sell' : 'buy';
      ui.qty = 1;
      reset();
      H.slow(s, view);
      H.$('trade-order-detail').scrollTop = 0;
      H.$('trade-order').querySelector('header button').focus({ preventScroll: true });
      return;
    }
    if (!ui.good) return;
    const quotes = this.order(s, ui);
    if (action === 'market-side' || action === 'market-qty') {
      if (action === 'market-side') ui.side = arg;
      const max = quotes[ui.side].maxQty;
      const values = { minus: ui.qty - 1, plus: ui.qty + 1, half: Math.ceil(max / 2), max };
      ui.qty = Math.max(1, Math.min(max, values[arg] ?? ui.qty));
      reset();
    } else if (action === 'market-haggle') {
      ui.ask = !ui.ask;
    } else if (action === 'market-offer') {
      const result = M.haggle(s, ui.port, ui.good, ui.side, ui.qty, Number(arg), ui.shop);
      ui.ask = false;
      ui.offer = result.result === 'reject' ? null : result.quote;
      ui.message = result.result === 'accept' ? `수락 · ${result.pct}% · 30초 안에 체결하세요`
        : result.result === 'counter' ? `역제안 · ${result.pct}% · 30초 안에 체결하세요`
        : result.reason === 'cooldown' ? '이 시장 구간의 흥정 기회를 이미 썼어요.'
        : result.reason === 'over-limit' ? '거절 · 항구 평판 −5' : '현재 견적은 흥정 조건을 충족하지 않아요.';
      app.save();
    } else if (action === 'market-trade' || action === 'market-confirm') {
      const offer = action === 'market-confirm' ? ui.offer : null;
      if (action === 'market-confirm' && !offer) return;
      const side = offer ? offer.side : arg;
      const before = ui.displayed?.[side], after = quotes[side];
      if ((!offer && !this.sameQuote(before, after)) || (offer && M.now() >= offer.expiresAt)) {
        ui.message = '견적이 바뀌었어요. 새 합계와 가능 수량을 확인하세요.';
        return;
      }
      const quote = offer || after;
      if (quote.total == null || (!offer && quote.qty > quote.maxQty)) return;
      ui.pending = { offer, side, quote: { ...after }, good: ui.good, qty: ui.qty, used: M.holdUsed(s),
        capacity: G.State.derived(s).capacity };
      H.modal(`<h2>거래 확인</h2><p>${H.good(ui.good)} ${ui.qty}개 · ${side === 'buy' ? '매입' : '매도'}</p>
        <p>총액 ${this.gold(quote.total)}</p>${this.button('market-execute', '거래 확정', { cls: 'gold' })}`, '취소');
    } else if (action === 'market-execute') {
      const pending = ui.pending;
      ui.pending = null;
      H.closeModal();
      if (!pending) return;
      const { offer, side } = pending;
      if (pending.good !== ui.good || pending.qty !== ui.qty || !this.sameQuote(pending.quote, quotes[side]) ||
          pending.used !== M.holdUsed(s) || pending.capacity !== G.State.derived(s).capacity ||
          (offer && (ui.offer !== offer || M.now() >= offer.expiresAt))) {
        ui.message = '견적이 바뀌었어요. 새 합계와 가능 수량을 다시 확인하세요.';
        return;
      }
      const result = M[side](s, ui.port, ui.good, ui.qty, offer || 0, ui.shop);
      reset();
      if (result.ok) {
        ui.message = side === 'buy' ? `매입 완료 · ${this.gold(result.total)}`
          : `매도 완료 · 거래 손익 ${this.signed(result.profit)}`;
        if (result.entry.voyageFame) ui.message += ` · 상인 명성 +${result.entry.voyageFame}`;
        if (result.entry.shopTrust) ui.message += ` · 단골 거래 ${result.entry.shopTrust}/4회`;
        if (result.entry?.contract) {
          const K = result.entry.contract;
          app.report(`계약 완료 · 금화 +${K.gold} · 물자 +${K.supplies} · 명성 +${K.fame}`);
        }
        if ((!ui.shop && side === 'buy' && !s.tutorial.skip && s.tutorial.step === 1) ||
            (ui.tab === 'hold' && !s.hold[ui.good])) {
          ui.good = null;
          H.toast(ui.message);
        }
        const max = ui.good ? quoteFor(ui.good, ui.side, 1).maxQty : 0;
        if (!max && ui.good) ui.side = ui.side === 'buy' ? 'sell' : 'buy';
        ui.qty = Math.max(1, Math.min(ui.qty, ui.good ? quoteFor(ui.good, ui.side, 1).maxQty : 0));
        G.Sfx.play('coin');
        if (!ui.good) {
          H.slow(s, view);
          H.$('trade-header').querySelector('[data-act="market-map"]').focus({ preventScroll: true });
        }
      } else if (result.reason === 'requote') {
        ui.offer = result.quote;
        ui.message = '흥정 견적이 바뀌었어요. 새 합계를 확인한 뒤 다시 체결하세요.';
      } else {
        ui.message = offer ? '흥정이 끝났어요. 기본 견적으로 거래할 수 있어요.' : '현재 거래 가능한 수량을 확인하세요.';
      }
      app.save();
    }
  },

  button(action, label, { arg = '', cls = '', disabled = false, pressed } = {}) {
    return `<button type="button" class="btn ${cls}" data-act="${action}" data-arg="${arg}" ${disabled ? 'disabled' : ''}${pressed === undefined ? '' : ` aria-pressed="${pressed}"`}>${label}</button>`;
  },

  write(id, html) { G.Hud.update(id, html); },

  sameQuote(before, after) {
    return !!before && ['version', 'total', 'unit', 'maxQty', 'qty'].every(key => before[key] === after[key]);
  },

  gold(n) {
    return n == null ? '—' : (Math.round(n) || 0).toLocaleString('ko-KR') + 'G';
  },

  signed(n) { return n == null ? '미확인' : (Math.round(n) > 0 ? '+' : '') + this.gold(n); },

  observed(info) {
    if (info.unknown) return '시세 미확인';
    const t = new Date(info.observedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    return `관측 ${t} · ${info.stale ? '오래됨 · ' : ''}${G.Hud.fmtTime(info.ageSec)} 전`;
  },

  saleComparison(good, rows) {
    if (!rows.length) return '';
    const signedRate = n => new Intl.NumberFormat('ko-KR', {
      maximumFractionDigits: 1, signDisplay: 'exceptZero',
    }).format(n);
    return `<section class="trade-comparison">
      <b>판매처 비교 · ${G.Hud.good(good)} ${rows[0].qty}개</b>
      ${rows.map(({ port, sec, profit, perMinute, info }) => `<div>${G.Hud.port(port)} · ${G.Hud.fmtTime(Math.ceil(sec))}
        ${profit == null ? '' : ` · 예상 순익 ${this.signed(profit)} · ${signedRate(perMinute)}G/분
          <small>${this.observed(info)}</small>`}</div>`).join('')}
    </section>`;
  },

  order(s, ui) {
    const M = G.Market, id = ui.good;
    const buy = M.quote(s, ui.port, id, 'buy', ui.qty, ui.shop), sell = M.quote(s, ui.port, id, 'sell', ui.qty, ui.shop);
    return { buy, sell };
  },

  refresh(s, view) {
    const $ = G.Hud.$, V = s.voyage, manual = s.settings.manual && !s.exp;
    const ui = view.market, open = manual && V.docked && !!ui && G.Sim.dockPort(s) === ui.port;
    const map = !s.exp && view.scene === 'map' && !open;
    view.mapSail = null;
    $('trade-panel').hidden = !open;
    $('trade-map-tools').hidden = !map;
    const detail = $('trade-map');
    detail.hidden = !map || !(view.edit || G.DATA.portById[view.selected]);
    if (open) this.market(s, ui);
    if (map) this.map(s, view);
    const inset = detail.hidden ? 0 : Math.max(0, G.Render.cv.getBoundingClientRect().bottom - detail.getBoundingClientRect().top);
    if (G.Render.mapBottomInset !== inset) {
      G.Render.mapBottomInset = inset;
      if (inset && view.selected) this.revealPort(view);
      else if (map && G.Render.cam) G.Render.clampCam();
    }
    this.guide(s, view, open, map);
  },

  market(s, ui) {
    const B = this.button, M = G.Market, H = G.Hud;
    H.$('trade-order').hidden = !ui.good;
    for (const id of ['trade-list', 'trade-tabs', 'trade-inspection']) H.$(id).hidden = !!ui.good;
    const merchant = M.merchant(s, ui.port, ui.shop);
    const discount = G.Fame.tier(s.fame).discount;
    const byline = merchant ? `${merchant.person} · ${merchant.style} · 매입 ${merchant.discount + discount}% 할인`
      : `${H.port(ui.port)} · 평판 ${s.rep[ui.port]}/100`;
    this.write('trade-header', `<div><h2 id="trade-title">${merchant ? merchant.icon + ' ' + merchant.name : '📦 중계상'}</h2><span>${byline}${discount ? ` · 명성 할인 ${discount}%` : ''} · ${this.gold(s.gold)}</span></div>`
      + (merchant ? '' : B('market-guide', '거래 안내', { cls: 'gray' }))
      + B('market-map', '지도') + B('market-close', '닫기', { cls: 'gray trade-close' }));
    const inspection = s.voyage.inspection;
    this.write('trade-inspection', inspection?.port === ui.port
      ? inspection.caught ? `금제 단속 · 화물 몰수 · 원가 ${this.gold(inspection.cost)}` : '금제 단속 통과'
      : '');
    const tabs = merchant ? [['all', '전문 품목'], ['local', '공급 품목'], ['hold', '내 화물']]
      : [['local', '이 항구 특산'], ['hold', '내 화물'], ['all', '전체']];
    this.write('trade-tabs', tabs
      .map(([id, name]) => B('market-tab', name, { arg: id, pressed: ui.tab === id })).join(''));
    const goods = G.DATA.goods.filter(g => {
      const supply = M.supply(ui.port, g.id);
      if (merchant && (g.shop !== ui.shop || (!supply && !s.hold[g.id]))) return false;
      return ui.tab === 'all' || (ui.tab === 'hold' ? s.hold[g.id] : supply);
    });
    const nationalClothes = ui.shop === 'clothes' ? G.DATA.portById[ui.port].nationalClothes : [];
    if (nationalClothes.length) {
      goods.sort((a, b) => Number(nationalClothes.includes(b.id)) - Number(nationalClothes.includes(a.id)));
    }
    const grade = { common: '일반', fine: '고급', rare: '희귀' };
    this.write('trade-goods', goods.length ? goods.map(g => {
        const supply = M.supply(ui.port, g.id);
        const detail = [M.isRestricted(ui.port, g.id) ? '금제' : grade[g.grade], supply === 'origin' ? '산지 공급' : supply === 'relay' ? '중계 공급' : supply === 'import' ? '수입 공급' : '',
          nationalClothes.includes(g.id) ? '자국 복식' : '',
          M.isRare(ui.port, g.id) ? '희귀 시장' : ''].filter(Boolean).join(' · ');
        return `<button type="button" class="trade-row" data-act="market-good" data-arg="${g.id}" aria-pressed="false">
          <span>${g.icon} ${g.name}<small>${detail}</small></span><span><small>매입</small><b></b></span><span><small>매도</small><b></b></span><span><small>보유</small><b></b></span></button>`;
      }).join('') : '<p>이 분류에 해당하는 품목이 없어요.</p>');
    // 시세 갱신 중에도 누르고 있는 버튼을 유지해 클릭 위임이 끊기지 않게 한다.
    for (const row of H.$('trade-goods').querySelectorAll('[data-act="market-good"]')) {
      const good = row.dataset.arg;
      const buy = M.quote(s, ui.port, good, 'buy', 1, ui.shop), sell = M.quote(s, ui.port, good, 'sell', 1, ui.shop);
      row.setAttribute('aria-pressed', ui.good === good);
      const values = [buy.stock ? this.gold(buy.total ?? buy.unit) : '—', this.gold(sell.total ?? sell.unit), String(s.hold[good]?.qty || 0)];
      values.forEach((value, i) => {
        const cell = row.children[i + 1].lastElementChild;
        if (cell.textContent !== value) cell.textContent = value;
      });
    }
    this.write('trade-history-entries', H.tradeLogEntries(
      s.log.filter(e => e.bought || e.sold).slice(0, 3), n => this.gold(n), n => this.signed(n),
    ));
    const trip = s.voyage.lastTrip;
    const terms = M.haggleTerms(s, ui.port, ui.shop);
    const perks = merchant ? `<div>흥정 ${terms.min}개·${terms.total}G부터 · 수락 상한 ${terms.cap}%${terms.noCounter ? ' · 초과 제안 거절' : ''}</div>
      <div>단골 ${merchant.visits}/4회 · 현지 산지·중계품을 제외한 타항 매입분 5개·기본 매도액 30G 이상을 한 번에 매도 시 30분 구간당 1회</div>` : '';
    const status = `<div class="trade-message" role="status">${ui.message || ''}${perks}${trip ? `<div>이번 항차 실현 손익 ${this.signed(trip.profit)} · 항해비 ${this.gold(trip.cost)}</div>` : ''}</div>`;
    if (!ui.good) {
      H.text('order-title', '주문 상세');
      this.write('trade-order-detail', status + '<div>거래할 품목을 고르세요.</div>');
      this.write('trade-order-actions', merchant ? '' : B('market-guide', '첫 거래 안내'));
      return;
    }
    H.text('order-title', H.good(ui.good) + ' 주문');
    const orders = this.order(s, ui);
    ui.displayed = orders;
    const { buy, sell } = orders, q = orders[ui.side];
    const allowed = quote => quote.total != null && quote.qty <= quote.maxQty;
    const used = M.holdUsed(s), cap = G.State.derived(s).capacity, mass = G.DATA.goodById[ui.good].w || 1;
    if (ui.offer && M.now() >= ui.offer.expiresAt) {
      ui.offer = null;
      ui.message = '흥정 시간이 끝났어요. 기본 견적으로 거래할 수 있어요.';
    }
    const offer = ui.offer;
    const held = s.hold[ui.good];
    const profit = allowed(sell) ? G.Trade.netProfit(s, sell.total, held.cost * sell.qty / held.qty) : null;
    const summary = (quote, title, direction) => {
      if (!allowed(quote)) return '';
      const change = direction < 0 ? -quote.total : Math.round(held.cost * quote.qty / held.qty + profit);
      return `<div>${title} ${this.gold(quote.total)} · 단가 ${this.gold(quote.unit ?? quote.total / quote.qty)} · 남는 금화 ${this.gold(s.gold + change)} · 적재 ${used + direction * -ui.qty * mass}/${cap}</div>`;
    };
    const compare = ui.side === 'buy' && allowed(buy) ? this.saleComparison(ui.good,
      M.saleDestinations(s, ui.good, ui.qty, ui.shop, offer?.side === 'buy' ? offer.total : buy.total)) : '';
    const limit = terms.cap;
    const offers = ui.ask && M.canHaggle(s, q)
      ? `<div>상인이 수락하는 범위 ${limit}%까지</div><div class="trade-controls">${[2, 4, 6, 8].map(pct => B('market-offer', pct + '%', { arg: pct })).join('')}</div>`
      : '';
    this.write('trade-order-detail', `<div class="trade-detail"><b>${H.good(ui.good)}</b> · 적재 ${used}/${cap}
      ${held ? ` · 평균 원가 ${this.gold(held.cost / held.qty)}` : ''}</div>
      ${buy.maxQty && sell.maxQty ? `<div class="trade-controls">${B('market-side', '매입 수량', { arg: 'buy', pressed: ui.side === 'buy' })}${B('market-side', '매도 수량', { arg: 'sell', pressed: ui.side === 'sell' })}</div>` : ''}
      <div class="trade-controls trade-qty">${B('market-qty', '−', { arg: 'minus', disabled: ui.qty <= 1 })}
      <output aria-label="거래 수량">${ui.qty}</output>${B('market-qty', '+', { arg: 'plus', disabled: ui.qty >= q.maxQty })}
      ${B('market-qty', '절반', { arg: 'half', disabled: !q.maxQty })}${B('market-qty', '최대', { arg: 'max', disabled: !q.maxQty })}</div>
      <div class="trade-totals">${summary(buy, '매입 합계', -1)}${summary(sell, '매도 합계', 1)}
      ${profit == null ? '' : `<div>매도 예상 손익 ${this.signed(profit)}</div>`}</div>
      ${compare}${status}${offers}`);
    this.write('trade-order-actions', `${B('market-trade', '매입', { arg: 'buy', cls: 'gold', disabled: !allowed(buy) })}
      ${B('market-trade', '매도', { arg: 'sell', disabled: !allowed(sell) })}
      ${offer ? B('market-confirm', `흥정 체결 · ${this.gold(offer.total)}`, { cls: 'gold' })
        : M.canHaggle(s, q) ? B('market-haggle', '흥정', { pressed: ui.ask }) : ''}`);
  },

  map(s, view) {
    const B = this.button, H = G.Hud, M = G.Market, V = s.voyage;
    const port = G.DATA.portById[view.selected];
    let details = '', sail = '';
    if (s.settings.manual && V.docked && port) {
      const trip = M.estimateTrip(s, port.id), info = M.seenInfo(s, port.id);
      const goods = Object.keys(s.hold);
      const show = goods.length ? goods : G.DATA.goods.filter(g => M.supply(G.Sim.dockPort(s), g.id)).map(g => g.id);
      const prices = show.filter(id => info.prices?.[id]).map(id => {
        const p = info.prices[id];
        return `<div>${H.good(id)} · 매입 ${this.gold(p.buy)} · 판매 ${this.gold(p.sell)}</div>`;
      }).join('');
      const scenarios = trip.scenarios.length ? trip.scenarios.map(o =>
        `${o.label} ${Math.round(o.probability * 100)}% ${this.signed(o.profit)}`).join(' · ')
        : '';
      const basis = { 'silver-base': '은 기준가 추정', 'cargo-base': '기준가 포함 추정', 'cargo-observed': '화물 관측가 추정' };
      const ready = trip.sec != null;
      let travel = '현재 정박 항구';
      if (!G.Routes.isOpen(port.id)) {
        const area = G.BAL.areas.find(a => a.id === port.area);
        travel = `🔒 해적 해역 위험도 ${area.need} 제압 후 개방`;
      } else if (ready) {
        travel = `항해 ${H.fmtTime(Math.ceil(trip.sec))} · 물자 ${trip.supplies} · 해적 조우 ${Math.round(trip.risk * 100)}%
          ${s.voyage.manualVia ? ` · ${H.port(V.manualVia)} 경유` : ''}`;
      } else if (port.id !== G.Sim.dockPort(s)) travel = '연결된 항로가 없어요';
      const from = G.Sim.dockPort(s);
      const selected = view.saleComparison?.port === from ? view.saleComparison : null;
      const fallback = G.DATA.goods.find(g => ['origin', 'relay'].includes(M.supply(from, g.id))
        && M.quote(s, from, g.id, 'buy', 1).maxQty);
      const choice = selected || (fallback && { good: fallback.id, shop: null,
        qty: Math.min(5, M.quote(s, from, fallback.id, 'buy', 1).maxQty) });
      const rows = choice ? M.saleDestinations(s, choice.good, choice.qty, choice.shop) : [];
      const comparison = this.saleComparison(choice?.good, rows);
      const news = trip.rareNews;
      details = `<b>${port.name}</b> · ${travel}
        ${trip.inspection ? `<div><b>금제 단속 ${Math.round(trip.inspection.probability * 100)}%</b> ·
          ${trip.inspection.goods.map(id => H.good(id)).join(' · ')} · 원가 ${this.gold(trip.inspection.cost)} · 적발 시 전량 몰수</div>` : ''}
        ${comparison}<div>${this.observed(info)}</div>
        ${news ? `<div>소문 · ${H.good(news.good)} 현재 판매 ${this.gold(news.unit)} ·
          ${new Date(news.expiresAt).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit', second: '2-digit' })} 만료</div>` : ''}
        ${ready && goods.length ? `<div>보유 화물 예상 손익 ${this.signed(trip.profit)} · 관측가 기준</div>` : ''}
        ${scenarios ? `<div>희귀 시장${trip.scenarioBasis ? ' · ' + basis[trip.scenarioBasis] : ''}<br>${scenarios}</div>` : ''}
        ${prices}`;
      sail = B('market-sail', '출항', { arg: port.id, cls: 'gold', disabled: !ready });
      if (ready) view.mapSail = port.id;
    } else if (!s.settings.manual && port) {
      const prices = G.DATA.goods.filter(g => G.Trade.tag(port.id, g.id) !== 'normal')
        .map(g => `${H.good(g.id)} ${this.gold(G.Trade.price(port.id, g.id))} (${G.Trade.tag(port.id, g.id) === 'cheap' ? '산지' : '고가'})`).join(' · ');
      const area = G.BAL.areas.find(a => a.id === port.area);
      const risk = Math.max(0, ...G.DATA.lanes.filter(l => l.a === port.id || l.b === port.id).map(l => G.Routes.threat(l, s)));
      details = `<b>${port.name}</b><div>${G.Routes.isOpen(port.id)
        ? `시세 ${prices || '보통'} · 인접 항로 위험도 최대 ${risk}`
        : `🔒 위험도 ${area.need} 제압 후 개방`}</div>`;
    } else if (V.sailing && port) {
      details = `<div>${H.port(G.Sim.nextStop(s))} · 남은 시간 ${G.Render.legTime(view.leg.seconds)}${V.pirate ? ' · 해적 대응 대기' : ''}</div>`;
    } else {
      details = '<div>지도에서 항구를 탭해 시세와 항해 시간을 확인하세요.</div>';
    }
    if (port && s.contract?.port === port.id) details += `<div>📜 계약 · ${H.good(s.contract.good)} ${s.contract.need - s.contract.got}개 남음</div>`;
    if (port && s.news?.port === port.id && !s.settings.manual) details += `<div>소문 · ${H.good(s.news.good)} 판매 ×${s.news.mul}</div>`;
    if (port && (V.manualVia === port.id || V.detour === port.id)) details += '<div>경유 예정</div>';
    if (view.edit) {
      const ok = G.Routes.validRoute(view.edit) && !V.pirate && !(V.pirateDelay > 0);
      details = `<div><b>항로 편집</b> · ${view.edit.map(id => H.port(id)).join(' → ') || '항구를 순서대로 탭하세요'}${ok
        ? ` · 예상 근해 수익 ${this.gold(G.Trade.estimate(s, view.edit).goldPerSec * 60)}/분` : ''}</div>`
        + details + '<div class="trade-controls">' + B('route-best', '최적 항로') + B('route-undo', '되돌리기', { disabled: !view.edit.length })
        + B('route-cancel', '취소') + '</div>';
      sail = B('route-save', '항로 저장', { cls: 'gold', disabled: !ok });
    }
    this.write('trade-map-tools', B('map-zoom', '−', { arg: 'out', cls: 'hud-icon' }) + B('map-zoom', '+', { arg: 'in', cls: 'hud-icon' }));
    this.write('trade-map-detail', details);
    this.write('trade-map-actions', sail);
  },

  revealPort(view) {
    const port = G.DATA.portById[view.selected], panel = G.Hud.$('trade-map'), R = G.Render;
    if (!port || panel.hidden || !R.w || !R.h) return;
    const node = R.mapXY(port), canvas = R.cv.getBoundingClientRect();
    const bottom = panel.getBoundingClientRect().top - canvas.top - 24;
    const targetX = Math.max(40, Math.min(R.w - 68, node.x));
    const targetY = Math.max(64, Math.min(bottom, node.y));
    if (targetX !== node.x || targetY !== node.y) {
      R.pan(targetX - node.x, targetY - node.y);
      const after = R.mapXY(port);
      if (after.y > bottom || after.x > R.w - 64 || after.x < 32 || after.y < 44) {
        const world = R.world(), camera = R.camera();
        camera.x = port.x * world.W;
        camera.y = port.y * world.H;
        R.clampCam();
      }
    }
  },

  guide(s, view, open, map) {
    const $ = G.Hud.$, guide = $('trade-guide'), t = s.tutorial;
    const active = s.settings.manual && !s.exp && t && !t.skip && t.step < 3;
    const panel = view.panel;
    const next = $(open ? (view.market.good ? 'order-guide' : 'market-guide-slot') : 'sheet-guide');
    if (guide.parentElement !== next) next.appendChild(guide);
    guide.hidden = !active || (open && !!view.market.shop) || (!open && panel !== 'port' && panel !== 'info');
    let selector = '';
    if (active && !(open && view.market.shop)) {
      const ui = view.market, docked = s.voyage.docked;
      const step = docked ? t.step : Math.max(2, t.step);
      const instructions = ['특산품의 관측가를 비교하고 매입하세요.',
        '지도에서 목적지를 골라 출항하세요.',
        docked ? '내 화물에서 판매가와 손익을 확인하세요.' : '입항하면 중계상에서 화물을 매도하세요.'];
      this.write('trade-guide', `<span><b>${step + 1}/3</b> ${instructions[step]}</span>${this.button('market-skip', '건너뛰기', { cls: 'gray' })}`);
      if (step === 1) selector = open ? '#trade-header [data-act="market-map"]' : map
        ? '#trade-map [data-act="market-sail"]:enabled' : '#tabs [data-arg="map"]';
      else if (docked) {
        if (!open) selector = '#menu-market:enabled';
        else if (step === 2 && ui.tab !== 'hold') selector = '#trade-tabs [data-arg="hold"]';
        else if (!ui.good) selector = '#trade-list [data-act="market-good"]';
        else selector = `#trade-order [data-arg="${step === 0 ? 'buy' : 'sell'}"][data-act="market-trade"]:enabled`;
      }
    }
    if (active && (panel === 'port' || panel === 'info') && s.voyage.docked) {
      selector = t.step === 1 ? '#sheet-body [data-act="scene"][data-arg="map"]'
        : `#sheet-body [data-act="market-open"][data-arg="${t.step === 2 ? 'hold' : ''}"]`;
    }
    document.querySelectorAll('.trade-next').forEach(el => el.classList.remove('trade-next'));
    if (selector) document.querySelectorAll(selector).forEach(el => el.classList.add('trade-next'));
  },
};
