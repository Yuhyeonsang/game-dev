// 수동 교역 화면과 지도 하단 조작부. 거래와 항해의 확정은 Market에 맡긴다.
var G = globalThis.G = globalThis.G || {};

G.MarketUI = {
  bindSheet(app) {
    const B = this.button;
    this.write('trade-map-tools', B('map-zoom', '−', { arg: 'out', cls: 'hud-icon' }) + B('map-zoom', '+', { arg: 'in', cls: 'hud-icon' })
      + B('map-ship', '내 배', { cls: 'hud-icon' }));
    new ResizeObserver(() => this.syncMapInset(app.view)).observe(G.Hud.$('trade-map'));
    const grip = G.Hud.$('trade-grip'), panel = G.Hud.$('trade-panel');
    new ResizeObserver(() => {
      this.tradeBounds = panel.hidden ? null : { left: panel.offsetLeft, top: panel.offsetTop };
    }).observe(panel);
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
    if (action === 'market-open' || action === 'market-shop') {
      const town = G.Town;
      if (view.scene !== 'town' || app.inputBlocked() || town.port !== G.Sim.dockPort(s) ||
          !town.near(town.stations.find(x => x.action === action && x.arg === arg))) return;
      if (!s.settings.manual && action === 'market-shop') { H.toast('전문점 거래는 수동 항해에서 열려요'); return; }
    }
    if (!s.settings.manual || s.exp) return;
    if (action === 'market-open' || action === 'market-shop') {
      if (!V.docked) { H.toast('정박한 뒤 교역할 수 있어요'); return; }
      const shop = action === 'market-shop' ? arg : null, port = G.Sim.dockPort(s);
      if (shop && !M.merchant(s, port, shop)) return;
      const arrived = V.lastTrip?.port === port &&
        Object.keys(s.hold).some(good => V.lastTrip.remaining?.[good] > 0);
      const tab = shop ? 'all' : arrived ? 'hold' : 'local';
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
        }
        view.selected = null;
        app.act('scene', 'map');
      }
      else app.closeLayer();
      return;
    }
    if (action === 'market-skip' || action === 'market-guide') {
      s.tutorial.skip = action === 'market-skip';
      if (!s.tutorial.skip) {
        const cargo = Object.keys(s.hold);
        const arrived = V.lastTrip?.port === G.Sim.dockPort(s) && cargo.some(good => V.lastTrip.remaining?.[good] > 0);
        s.tutorial.step = V.sailing || arrived ? 2 : cargo.length ? 1 : 0;
      }
      app.save();
      if (action === 'market-guide' && view.panel === 'settings') app.act('scene', 'sail');
      if (action === 'market-guide') H.modal('<h2>첫 항차</h2><p>상륙한 뒤 교역소 중계상 앞에서 열기를 누르세요. 특산품을 고르면 판매처 두 곳을 비교할 수 있어요.</p>'
        + '<p>매입을 확정한 뒤 지도에서 목적지를 고르고 출항하세요. 입항하면 마을 교역소 중계상에게 화물을 팔 수 있어요.</p>', '닫기');
      return;
    }
    if (action === 'market-sail') {
      if (view.scene !== 'map' || view.selected !== arg || app.inputBlocked()) return;
      const cargo = Object.entries(s.hold);
      const estimate = cargo.length === 1 ? M.estimateTrip(s, arg) : null;
      const result = M.sail(s, arg);
      if (!result.ok) { H.toast('이 항구로 출항할 수 없어요'); return; }
      view.departureQuote = estimate?.profit != null ? {
        state: s, tripId: V.tripId, good: cargo[0][0], qty: cargo[0][1].qty,
        cost: cargo[0][1].cost, profit: estimate.profit, fees: estimate.fees,
      } : null;
      view.market = null;
      if (result.encounter) app.pirateNotice(result.encounter);
      app.act('scene', 'sail');
      return;
    }
    if (action === 'market-upgrades' || action === 'market-contracts') {
      H.closeModal();
      if (action === 'market-contracts') app.showPanel('contracts');
      else if (G.Town.canEnter(s)) {
        app.clearLayers();
        if (view.scene !== 'town') app.act('scene', 'town');
        H.toast('교역소 오른쪽 아래 ⚒ 조선소 앞에서 열기 → 적재 강화');
      }
      return;
    }
    if (action === 'market-return') {
      if (!V.docked || V.lastTrip?.from !== arg || !this.safeReturn(s, arg)) return;
      H.closeModal();
      view.selected = arg;
      app.act('scene', 'map');
      return;
    }
    if (action === 'market-destination') {
      if (view.scene !== 'map' || !V.docked || !G.DATA.portById[arg]) return;
      view.selected = arg;
      H.slow(s, view);
      H.restoreFocus(H.$('trade-map-actions').querySelector('button:enabled'));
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
      const values = { minus: ui.qty - 1, plus: ui.qty + 1, bulk: ui.qty + (G.Market.lotScale(s, ui.good) > 1 ? 10 : 5), half: Math.ceil(max / 2), max };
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
      if ((!offer && !M.sameQuote(before, after)) || (offer && M.now() >= offer.expiresAt)) {
        ui.message = '견적이 바뀌었어요. 새 합계와 가능 수량을 확인하세요.';
        return;
      }
      let quote = after;
      if (offer) {
        const reviewed = M.reviewOffer(s, after, offer);
        if (!reviewed.ok) {
          ui.offer = reviewed.reason === 'requote' ? reviewed.quote : null;
          ui.message = ui.offer ? '흥정 견적이 바뀌었어요. 새 합계를 확인하세요.' : '흥정이 끝났어요. 기본 견적으로 거래할 수 있어요.';
          app.save();
          return;
        }
        quote = reviewed.quote;
      }
      if (quote.total == null || (!offer && quote.qty > quote.maxQty)) return;
      const sale = side === 'sell' ? M.saleDetails(s, quote) : null;
      if (side === 'sell' && !sale) return;
      ui.pending = { offer, side, sale, quote: { ...after }, good: ui.good, qty: ui.qty, used: M.holdUsed(s),
        capacity: G.State.derived(s).capacity };
      H.modal(`<h2>거래 확인</h2><p>${H.good(ui.good)} ${ui.qty}개 · ${side === 'buy' ? '매입' : '매도'}</p>
        ${sale ? this.saleBreakdown(sale, offer?.baseTotal ?? after.total, V.lastTrip?.port === ui.port ? V.lastTrip : null) : `<p>총액 ${this.gold(quote.total)}</p>`}${this.button('market-execute', '거래 확정', { cls: 'gold' })}`, '취소');
    } else if (action === 'market-execute') {
      const pending = ui.pending;
      ui.pending = null;
      H.closeModal();
      if (!pending) return;
      const { offer, side } = pending;
      if (pending.good !== ui.good || pending.qty !== ui.qty || !M.sameQuote(pending.quote, quotes[side]) ||
          pending.used !== M.holdUsed(s) || pending.capacity !== G.State.derived(s).capacity ||
          (offer && (ui.offer !== offer || M.now() >= offer.expiresAt))) {
        ui.message = '견적이 바뀌었어요. 새 합계와 가능 수량을 다시 확인하세요.';
        return;
      }
      const transported = V.lastTrip?.remaining?.[ui.good];
      const result = M[side](s, ui.port, ui.good, ui.qty, offer || 0, ui.shop, pending);
      reset();
      if (result.ok) {
        ui.lastTrade = side;
        if (side === 'buy') view.saleComparison = { port: ui.port, good: ui.good, qty: ui.qty, shop: ui.shop };
        ui.message = side === 'buy' ? `매입 완료 · ${this.gold(result.total)}`
          : `매도 완료 · 거래 손익 ${this.signed(result.profit)}`;
        if (result.entry.voyageFame) ui.message += ` · 상인 명성 +${result.entry.voyageFame}`;
        if (result.entry.shopTrust) ui.message += ` · 단골 거래 ${result.entry.shopTrust}/4회`;
        if (result.entry?.contract) {
          const K = result.entry.contract;
          app.report(`계약 완료 · 금화 +${K.gold} · 물자 +${K.supplies} · 명성 +${K.fame}`);
        }
        if ((side === 'buy' && !s.tutorial.skip && s.tutorial.step === 1) ||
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
        if (side === 'sell') {
          H.$('trade-list').scrollTop = 0;
          H.modal(this.receipt(s, view, result, transported), '닫기');
          H.modalOpener = H.$('trade-header').querySelector('[data-act="market-map"]');
        }
      } else if (result.reason === 'quote-changed') {
        ui.message = '정산 금액이 바뀌었어요. 새 견적을 확인하세요.';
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

  gold(n) {
    return n == null ? '—' : (Math.round(n) || 0).toLocaleString('ko-KR') + 'G';
  },

  preciseGold(n) { return n.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + 'G'; },

  saleBreakdown(sale, marketTotal = sale.total, trip = null) {
    const money = n => this.preciseGold(n);
    const signed = n => (n > 0 ? '+' : '') + money(n);
    return `<p>기본 매도액 ${money(marketTotal)}
      ${marketTotal !== sale.total ? ` · 흥정 ${signed(sale.total - marketTotal)}` : ''}
      ${sale.bonus ? ` · 항차 보너스 ${signed(sale.bonus)}` : ''}
      ${sale.wage ? `<br>급료 전 합계 ${money(sale.total + sale.bonus)} · 급료 −${money(sale.wage)}` : ''}<br>
      ${sale.porcelainGold ? "천주산 자기 특별 매입" + ` +${money(sale.porcelainGold)} 확정<br>` : ''}
      ${sale.kilnGold ? `닝보 청화백자 우대금 +${money(sale.kilnGold)} 포함<br>` : ''}
      장부 원가 ${money(sale.cost)}<br>
      받는 금화 <b>${money(sale.revenue)}</b> · 거래 순익 <b>${signed(sale.net)}</b>
      ${trip?.cost > 0 ? `<br>이미 낸 호위비 ${money(trip.cost)} · 항차 장부에 별도 반영` : ''}
      ${sale.contractGold ? `<br>별도 계약 보상 +${money(sale.contractGold)}` : ''}</p>`;
  },

  safeReturn(s, port) {
    const route = G.Market.estimateTrip(s, port);
    return route.risk === 0 && !route.inspection;
  },

  holdPlan(s) {
    if (s.ship.hold) return '';
    const cost = G.State.upgradeCost(0);
    const gold = Math.max(0, cost.gold - s.gold), supplies = Math.max(0, cost.supplies - s.supplies);
    const cap = G.State.derived(s).capacity;
    return `적재량 ${G.Market.cargoMass(s, cap)}→${G.Market.cargoMass(s, cap + G.BAL.ship.capacityPerLv)} · ${this.gold(cost.gold)} + 물자 ${cost.supplies} · ${gold || supplies
      ? [gold && `${this.preciseGold(gold)} 부족`, supplies && `물자 ${supplies} 부족`].filter(Boolean).join(' · ') : `강화 후 잔액 ${this.preciseGold(s.gold - cost.gold)}`}`;
  },

  holdNext(s) {
    if (s.ship.hold) return '';
    const cost = G.State.upgradeCost(0), trip = s.voyage.lastTrip;
    const ready = G.State.canPay(s, cost);
    const plan = ready && trip?.from && trip.port === G.Sim.dockPort(s) && this.safeReturn(s, trip.from)
      && G.Market.cargoPreview(s, trip.port, trip.from, {
        budget: s.gold - cost.gold,
        free: G.Market.holdFree({ ...s, ship: { ...s.ship, hold: 1 } }),
      });
    return `<div class="trade-comparison">${this.holdPlan(s)}
      <small>${plan ? '강화 후 귀항 예시 · ' + this.cargoPlan(plan, s, trip.from)
        : ready ? '귀항 전 잔액·재고와 목적지 시세를 확인하세요.' : '자원 확보 후 강화할 수 있어요.'}</small>
      ${this.button('market-upgrades', '마을에서 조선소 찾기')} 교역소 오른쪽 아래 · 직접 걸어서 열기</div>`;
  },

  kilnNotice(s, now = G.Market.now()) {
    const { until, left } = G.Market.kilnWindow(s, now);
    if (!until) return '';
    const end = new Date(until).toLocaleTimeString('ko-KR', {hour:'2-digit', minute:'2-digit'});
    return `닝보 중개상 · 직접 만든 청화백자만 개당 +30G · 이번 시간 남은 수량 ${left}/2개 · ${end} 전 직접 매도 시 적용 (도착 시세 변동 가능)`;
  },

  demandNotice(until = G.Market.porcelainUntil(G.Market.now()), s) {
    if (!until) return '';
    const end = new Date(until).toLocaleTimeString('ko-KR', {hour:'2-digit', minute:'2-digit'});
    const { unit, left, cap } = G.Market.porcelainWindow(s ?? {}, G.Market.now());
    return `닝보 특별 매입 · 천주에서 직접 실어 온 자기만 개당 +${unit}G · ${left}/${cap}개 남음 · ${end} 전 매도`;
  },

  deadlineNotes(s, port, route, good, porcelain = true) {
    const H = G.Hud, notes = [];
    for (const [side, n] of [['sell', s.news], ['buy', s.supplyNews]]) {
      if (!n || n.port !== port || (good && (side === 'buy' || n.good !== good)) ||
          !G.Trade.newsQty(s, port, n.good, Infinity, side)) continue;
      notes.push(H.good(n.good) + ' ' + (side === 'buy' ? '공급' : '수요') + ' · ' +
        H.deadline(s, port, n.left, route, side));
    }
    if (porcelain && port === 'ningbo' && (!good || good === 'porcelain')) {
      const now = G.Market.now(), until = G.Market.porcelainUntil(now);
      if (until) notes.push(this.demandNotice(until, s) + ' · ' + H.porcelainDeadline(s, until, route, now));
    }
    return notes.map(note => '<div>' + note + '</div>').join('');
  },

  cargoPlan(q, s, to, delay = 0, from = G.Sim.dockPort(s)) {
    const supply = G.Trade.newsQty(s, from, q.good, q.qty, 'buy')
      ? '<div>공급 · ' + G.Hud.deadline(s, from, s.supplyNews.left, { to: from, sec: delay }, 'buy') + '</div>' : '';
    const sale = this.deadlineNotes(s, to, { from, to, sec: delay + q.sec, projected: true }, q.good, !!q.demandUntil);
    return `${G.Hud.good(q.good)} ${q.qty}개 · 매입 ${this.gold(q.cost)} · 편도 순익 추정 ${this.signed(q.profit)} · 약 ${G.Hud.fmtTime(Math.ceil(q.sec))}${q.demandIncluded ? ' · 닝보 수요 반영 추정' : ''}${supply}${sale}`;
  },

  earlyOrderPlan(s) {
    const c = G.Trade.earlyOrder;
    const qty = c.need * G.Market.lotScale(s, c.good);
    const quote = G.Market.cargoPreview(s, c.from, c.port, { good: c.good, qty, free: qty * G.Market.weight(s, c.good) });
    return quote ? `매입 ${this.gold(quote.cost)} · 일반 판매 순익 추정 ${this.signed(quote.profit)}
      / 계약 완료 시 ${this.signed(quote.profit + c.gold)}` : `완료 시 일반 판매에 +${c.gold}G · 매입·판매 시세 확인 필요`;
  },

  receipt(s, view, { entry, sale, marketTotal }, transported) {
    const H = G.Hud, V = s.voyage, trip = V.lastTrip?.port === entry.port ? V.lastTrip : null, sold = entry.sold;
    const quote = view.departureQuote;
    const matches = quote?.state === s && quote.tripId === V.tripId && trip?.port === entry.port &&
      quote.good === sold.good && quote.qty === sold.qty && quote.cost === sold.cost && transported === sold.qty;
    const profit = n => (n > 0 ? '+' : '') + this.preciseGold(n);
    const actual = sold.revenue - sold.cost;
    const safeReturn = trip?.from && this.safeReturn(s, trip.from);
    const hold = this.holdNext(s);
    const returned = safeReturn && G.Market.cargoPreview(s, entry.port, trip.from);
    const nextAction = (safeReturn ? this.button('market-return', '귀항 항로 보기', { arg: trip.from }) : '')
      + (!s.earlyOrderUsed ? this.button('market-contracts', '첫 납품 보기') : '');
    return `<h2>매도 정산</h2><p>${H.good(sold.good)} ${sold.qty}개</p>
      ${this.saleBreakdown(sale, marketTotal)}
      ${trip?.port === entry.port ? `<p>이번 항차 장부 손익 ${profit(trip.profit)} · 실제 호위비 ${this.preciseGold(trip.cost)}</p>` : ''}
      ${matches ? `<p>출항 전 시세 추정 ${profit(quote.profit)} · 실제와 차이 ${profit(actual - trip.cost - quote.profit)}<br>
        추정에 반영된 평균 호위비 ${this.preciseGold(quote.fees)}</p>` : ''}
      ${hold}
      ${returned ? `<p>현재 적재 기준 귀항 · ${this.cargoPlan(returned, s, trip.from)}</p>` : ''}
      ${nextAction ? `<div class="btns">${nextAction}</div>` : ''}`;
  },

  signed(n) { return n == null ? '미확인' : (Math.round(n) > 0 ? '+' : '') + this.gold(n); },

  observed(info) {
    if (info.unknown) return '시세 미확인';
    const t = new Date(info.observedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    return `관측 ${t} · ${info.stale ? '오래됨 · ' : ''}${G.Hud.fmtTime(info.ageSec)} 전`;
  },

  saleComparison(good, rows, choose = false, s) {
    if (!rows.length) return '';
    const duration = row => row.returnSec == null ? Infinity : row.sec + row.returnSec;
    const signedRate = n => new Intl.NumberFormat('ko-KR', {
      maximumFractionDigits: 1, signDisplay: 'exceptZero',
    }).format(n);
    return `<section class="trade-comparison">
      <b>판매처 비교 · ${G.Hud.good(good)} ${rows[0].qty}개</b>
      ${rows.map((row, i) => {
        const { port, sec, returnSec, risk, returnRisk, profit, delivery, info } = row;
        const quicker = returnSec != null && rows.length === 2 && duration(row) < duration(rows[1 - i]);
        return `<div>${choose
        ? this.button('market-destination', G.Hud.port(port), { arg: port }) : G.Hud.port(port)} · 약 ${G.Hud.fmtTime(Math.ceil(sec))}
        ${profit == null ? ' · 차익 미확인' : ` · 편도 순익 추정 ${this.signed(profit)}`}
        ${this.deadlineNotes(s, port, { from: G.Sim.dockPort(s), to: port, sec }, good, row.porcelainSource)}
        <small>${this.observed(info)}
          ${returnSec == null ? '' : ` · 왕복 약 ${G.Hud.fmtTime(Math.ceil(sec + returnSec))}`}
          · 해적 조우 출항 ${Math.round(risk * 100)}%${returnRisk == null ? '' : ` / 귀항 ${Math.round(returnRisk * 100)}%`}
          ${delivery ? ' · 기한 내 계약 납품 가능' : quicker ? ' · 더 짧은 왕복' : ''}
          <br>${row.returned ? `귀항 · ${this.cargoPlan(row.returned, s, G.Sim.dockPort(s), sec, port)}
            <br><b>화물 왕복 추정 ${this.signed(row.loadedProfit)} · ${signedRate(row.loadedProfit * 60 / duration(row))}G/분</b>`
            : '귀항 화물 추정 불가'}${returnSec == null ? '' : ` · 예상 왕복 호위비 ${this.preciseGold(row.fees)}${row.returned ? ' 포함' : ''}`}</small></div>`;
      }).join('')}
      <small>관측가 기준 · 도착 전 시세 변동 가능 · 계약 별도</small>
      ${s && this.holdPlan(s) ? `<div><small>${this.holdPlan(s)}</small></div>` : ''}
      ${s && !s.earlyOrderUsed ? this.button('market-contracts', '첫 납품 보기') : ''}
    </section>`;
  },

  order(s, ui) {
    const M = G.Market, id = ui.good;
    const buy = M.quote(s, ui.port, id, 'buy', ui.qty, ui.shop), sell = M.quote(s, ui.port, id, 'sell', ui.qty, ui.shop);
    return { buy, sell };
  },

  dockComparison(s, view) {
    const M = G.Market, port = G.Sim.dockPort(s);
    const recent = view.saleComparison;
    const eligible = good => ['origin', 'relay'].includes(M.supply(port, good));
    const held = recent?.port === port && eligible(recent.good) && s.hold[recent.good]
      ? recent.good : Object.keys(s.hold).find(eligible);
    if (held) return { good: held, qty: s.hold[held].qty, cost: s.hold[held].cost };
    if (recent?.port === port) return recent;
    return null;
  },

  refresh(s, view) {
    const $ = G.Hud.$, V = s.voyage, manual = s.settings.manual && !s.exp;
    const ui = view.market, open = manual && V.docked && !!ui && G.Sim.dockPort(s) === ui.port;
    const map = !s.exp && view.scene === 'map' && !open;
    view.mapSail = null;
    if ($('trade-panel').hidden === open) $('trade-panel').hidden = !open;
    if ($('trade-map-tools').hidden === map) $('trade-map-tools').hidden = !map;
    const detail = $('trade-map');
    const fishingDock = G.RiskFish.canStart(s) || (V.docked && V.fishReport?.port === G.Sim.dockPort(s));
    const dockCombat = manual && V.docked && !V.sailing && !V.pirate;
    if (!map || view.edit || !G.RiskFish.canStart(s)) view.mapFishOpen = false;
    const hidden = !map || !(V.sailing || view.edit || G.DATA.portById[view.selected] || fishingDock || dockCombat ||
      (manual && V.docked && this.dockComparison(s, view)));
    detail.classList.toggle('map-dock-compact', !!(map && dockCombat && !V.riskFish && !view.edit && !view.mapFishOpen
      && !G.DATA.portById[view.selected] && !this.dockComparison(s, view)));
    if (detail.hidden !== hidden) detail.hidden = hidden;
    if (open) this.market(s, ui);
    if (map && !hidden) this.map(s, view);
    if (!hidden && this.revealedPort !== view.selected) {
      this.revealedPort = view.selected;
      this.syncMapInset(view);
      this.revealPort(view);
    } else if (hidden) {
      this.revealedPort = null;
      if (G.Render.mapBottomInset) this.syncMapInset(view);
    }
  },

  syncMapInset(view) {
    const detail = G.Hud.$('trade-map');
    const inset = detail.hidden ? 0 : Math.max(0, G.Render.cv.getBoundingClientRect().bottom - detail.getBoundingClientRect().top);
    if (G.Render.mapBottomInset !== inset) {
      G.Render.mapBottomInset = inset;
      if (inset && view.selected) this.revealPort(view);
      else if (view.scene === 'map' && G.Render.cam) G.Render.clampCam();
    }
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
      return ui.tab === 'all' || (ui.tab === 'hold' ? s.hold[g.id] : merchant ? supply : supply === 'origin');
    });
    const notice = ['ningbo', 'quanzhou'].includes(ui.port) && !merchant ? this.demandNotice(undefined, s) : '';
    const source = G.Trade.marketNewsFor(s, s.news);
    const lead = source?.source === ui.port && G.Trade.newsQty(s, source.port, source.good, Infinity)
      ? `<p>신문 · ${H.port(source.port)}에서 ${H.good(source.good)} ${s.news.cap}개 우대 · 판매 +${Math.round((s.news.mul - 1) * 100)}%</p>` : '';
    this.write('trade-followup', lead + (notice ? `<p>${notice}</p>` : '')
      + (!merchant && !ui.good && s.tutorial.step >= 3 ? this.holdNext(s) : ''));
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
          <span>${g.icon} ${g.name}<small>${detail}</small></span><span><small>매입</small><b></b></span><span><small>기본 매도</small><b></b></span><span><small>보유</small><b></b></span></button>`;
      }).join('') : '<p>이 분류에 해당하는 품목이 없어요.</p>');
    // 시세 갱신 중에도 누르고 있는 버튼을 유지해 클릭 위임이 끊기지 않게 한다.
    for (const row of H.$('trade-goods').querySelectorAll('[data-act="market-good"]')) {
      const good = row.dataset.arg;
      const buy = M.quote(s, ui.port, good, 'buy', 1, ui.shop), sell = M.quote(s, ui.port, good, 'sell', 1, ui.shop);
      const pressed = String(ui.good === good);
      if (row.getAttribute('aria-pressed') !== pressed) row.setAttribute('aria-pressed', pressed);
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
    const used = M.holdUsed(s), cap = G.State.derived(s).capacity, mass = M.weight(s, ui.good);
    if (ui.offer && M.now() >= ui.offer.expiresAt) {
      ui.offer = null;
      ui.message = '흥정 시간이 끝났어요. 기본 견적으로 거래할 수 있어요.';
    }
    const offer = ui.offer;
    const held = s.hold[ui.good];
    const average = q.total / q.qty;
    const trend = average > q.first ? '↑' : average < q.first ? '↓' : '';
    const change = q.next > average ? '↑' : q.next < average ? '↓' : '=';
    const detail = allowed(q) ? `<b>${ui.side === 'buy' ? '매입' : '정산 전 매도'} ${this.gold(q.total)}</b>
      · 평균 ≈${this.preciseGold(average)}${trend} · ${q.next == null ? '추가 불가' : `다음 1개 ${this.gold(q.next)} ${change}`}
      ${offer?.side === ui.side && offer.baseTotal === q.total ? `<br>흥정 ${offer.pct}% · ${this.gold(offer.total)} · 평균 ≈${this.preciseGold(offer.total / q.qty)} (수량 변경 시 해제)` : ''}` : '';
    const sale = allowed(sell) ? M.saleDetails(s, sell) : null;
    const buySummary = allowed(buy)
      ? `<div>남는 금화 ${this.gold(s.gold - buy.total)} · 적재 ${M.cargoMass(s, used + ui.qty * mass)}/${M.cargoMass(s, cap)}</div>`
      : '';
    const sellSummary = sale ? `${this.saleBreakdown(sale)}<div>현재 기준가의 ${sell.demandPct}% (수요 반영) · 같은 품목을 많이 팔수록 후속 단가 하락</div><div>매도 후 금화 ${this.gold(s.gold + sale.revenue + sale.contractGold)} · 적재 ${used - ui.qty * mass}/${cap}</div>` : '';
    const rows = ui.side === 'buy' && allowed(buy) ? M.saleDestinations(s, ui.good, ui.qty, ui.shop,
      offer?.side === 'buy' && offer.baseTotal === buy.total ? offer.total : buy.total) : [];
    ui.hasSalePrice = rows.some(row => row.profit != null);
    const compare = this.saleComparison(ui.good, rows, false, s);
    const limit = terms.cap;
    const offers = ui.ask && M.canHaggle(s, q)
      ? `<div>상인이 수락하는 범위 ${limit}%까지</div><div class="trade-controls">${[2, 4, 6, 8].map(pct => B('market-offer', pct + '%', { arg: pct })).join('')}</div>`
      : '';
    this.write('trade-order-detail', `<div class="trade-detail"><b>${H.good(ui.good)}</b> · 적재량 ${M.cargoMass(s, used)}/${M.cargoMass(s, cap)}
      ${held ? ` · 평균 원가 ${this.gold(held.cost / held.qty)}` : ''}</div>
      ${buy.maxQty && sell.maxQty ? `<div class="trade-controls">${B('market-side', '매입 수량', { arg: 'buy', pressed: ui.side === 'buy' })}${B('market-side', '매도 수량', { arg: 'sell', pressed: ui.side === 'sell' })}</div>` : ''}
      <div class="trade-controls trade-qty">${B('market-qty', '−', { arg: 'minus', disabled: ui.qty <= 1 })}
      <output aria-label="거래 수량">${ui.qty}</output>${B('market-qty', '+', { arg: 'plus', disabled: ui.qty >= q.maxQty })}
      ${B('market-qty', M.lotScale(s, ui.good) > 1 ? '+10' : '+5', { arg: 'bulk', disabled: ui.qty >= q.maxQty })}${B('market-qty', '절반', { arg: 'half', disabled: !q.maxQty })}${B('market-qty', '최대', { arg: 'max', disabled: !q.maxQty })}</div>
      <div class="trade-totals">${detail}${ui.side === 'buy' ? buySummary : sellSummary}</div>
      ${offers}${ui.good === 'blue_white' ? `<small>${this.kilnNotice(s)}</small>` : ''}${notice && (ui.good === 'porcelain' || compare) ? `<small>${notice}</small>` : ''}${status}${compare}`);
    this.write('trade-order-actions', `${B('market-trade', '매입', { arg: 'buy', cls: !offer && ui.side === 'buy' ? 'gold' : '', disabled: !allowed(buy) })}
      ${B('market-trade', '매도', { arg: 'sell', cls: !offer && ui.side === 'sell' ? 'gold' : '', disabled: !allowed(sell) })}
      ${offer ? B('market-confirm', '흥정 견적 확인', { cls: 'gold' })
        : M.canHaggle(s, q) ? B('market-haggle', '흥정', { pressed: ui.ask }) : ''}`);
  },

  map(s, view) {
    const B = this.button, H = G.Hud, M = G.Market, V = s.voyage;
    if (V.riskFish) {
      view.mapSail = null;
      this.riskFishing(s);
      return;
    }
    const port = G.DATA.portById[view.selected];
    const dockCombat = s.settings.manual && V.docked && !V.sailing && !V.pirate && !view.edit;
    const openFishing = view.mapFishOpen && G.RiskFish.canStart(s) && !view.edit;
    let details = '', sail = '';
    if (s.settings.manual && V.docked && port) {
      const trip = M.estimateTrip(s, port.id), info = M.seenInfo(s, port.id);
      const goods = Object.keys(s.hold);
      const show = goods.length ? goods : G.DATA.goods.filter(g => M.supply(G.Sim.dockPort(s), g.id)).map(g => g.id);
      const prices = show.filter(id => !info.stale && info.prices?.[id]).map(id => {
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
        travel = `항해 약 ${H.fmtTime(Math.ceil(trip.sec))} · ${trip.risk ? '⚠ ' : ''}해적 조우 ${Math.round(trip.risk * 100)}%
          ${s.voyage.manualVia ? ` · ${H.port(V.manualVia)} 경유` : ''}`;
      } else if (port.id !== G.Sim.dockPort(s)) travel = '연결된 항로가 없어요';
      const news = trip.rareNews, passage = ready && M.passage(s, port.id);
      details = `<b>${port.name}</b> · ${travel}
        ${passage ? `<div>${H.passageText(passage)} · 다음 계절 출항 ${H.fmtTime(Math.ceil(passage.forecastSec))}</div>` : ''}
        ${trip.risk ? `<div>${s.settings.pirateMode === 'auto' ? '자동 호위 통과' : '조우 시 호위 통과 또는 교전'} ·
          호위비 현재 기준 ${this.preciseGold(trip.passFee)} · 지연 ${G.BAL.pirate.delaySec}초</div>` : ''}
        ${trip.inspection ? `<div><b>금제 단속 ${Math.round(trip.inspection.probability * 100)}%</b> ·
          ${trip.inspection.goods.map(id => H.good(id)).join(' · ')} · 원가 ${this.gold(trip.inspection.cost)} · 적발 시 전량 몰수</div>` : ''}
        <div>${this.observed(info)}</div>
        ${news ? `<div>소문 · ${H.good(news.good)} 현재 판매 ${this.gold(news.unit)} ·
          ${new Date(news.expiresAt).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit', second: '2-digit' })} 만료</div>` : ''}
        ${ready && goods.length ? `<div>보유 화물 예상 손익 ${this.signed(trip.profit)} · 관측가 기준</div>` : ''}
        ${scenarios ? `<div>희귀 시장${trip.scenarioBasis ? ' · ' + basis[trip.scenarioBasis] : ''}<br>${scenarios}</div>` : ''}
        ${prices}`;
      if (ready) {
        sail = B('market-sail', port.name + '으로 출항', { arg: port.id, cls: 'gold' });
        view.mapSail = port.id;
      }
    } else if (V.sailing) {
      const passage = M.passage(s);
      details = (passage ? `<div>${H.passageText(passage)}</div>` : '') + `<div>${H.port(view.leg.from)} → ${H.port(view.leg.to)} · 남은 시간 ${G.Render.legTime(view.leg.seconds)}${V.pirate ? ' · 해적 대응 대기' : ''}</div>`
        + (port && s.settings.manual ? `<div>선택한 항구 · ${port.name} · ${this.observed(M.seenInfo(s, port.id))}</div>` : '');
    }
    if (!s.settings.manual && port) {
      const passage = !V.sailing && M.passage(s, port.id);
      const prices = G.DATA.goods.filter(g => G.Trade.tag(port.id, g.id) !== 'normal')
        .map(g => `${H.good(g.id)} ${this.gold(G.Trade.price(port.id, g.id))} (${G.Trade.tag(port.id, g.id) === 'cheap' ? '산지' : '고가'})`).join(' · ');
      const area = G.BAL.areas.find(a => a.id === port.area);
      const risk = Math.max(0, ...G.DATA.lanes.filter(l => l.a === port.id || l.b === port.id).map(l => G.Routes.threat(l, s)));
      details += `<b>${port.name}</b><div>${G.Routes.isOpen(port.id)
        ? `시세 ${prices || '보통'} · 인접 항로 위험도 최대 ${risk}`
        : `🔒 위험도 ${area.need} 제압 후 개방`}</div>`
        + (passage ? `<div>${H.passageText(passage)}</div>` : '');
    } else if (!details) {
      const choice = V.docked && this.dockComparison(s, view);
      const rows = choice ? M.saleDestinations(s, choice.good, choice.qty, choice.shop, choice.cost, choice.cost != null) : [];
      details = this.saleComparison(choice?.good, rows, true, s) || (dockCombat ? '' : '<div>지도에서 항구를 탭해 시세와 항해 시간을 확인하세요.</div>');
    }
    if (port && s.contract?.port === port.id) details += `<div>📜 계약 · ${H.good(s.contract.good)} ${s.contract.need - s.contract.got}개 남음</div>`;
    if (port && s.news?.port === port.id && !s.settings.manual) details += `<div>소문 · ${H.good(s.news.good)} 판매 ×${s.news.mul}</div>`;
    if (port) details += this.deadlineNotes(s, port.id, M.passage(s, port.id));
    if (port && (V.manualVia === port.id || V.detour === port.id)) details += '<div>경유 예정</div>';
    if (view.edit) {
      const ok = G.Routes.validRoute(view.edit) && !V.pirate && !(V.pirateDelay > 0);
      details = `<div><b>항로 편집</b> · ${view.edit.map(id => H.port(id)).join(' → ') || '항구를 순서대로 탭하세요'}${ok
        ? ` · 예상 근해 수익 ${this.gold(G.Trade.estimate(s, view.edit).goldPerSec * 60)}/분` : ''}</div>`
        + details + '<div class="trade-controls">' + B('route-best', '최적 항로') + B('route-undo', '되돌리기', { disabled: !view.edit.length })
        + B('route-cancel', '취소') + '</div>';
      sail = B('route-save', '항로 저장', { cls: 'gold', disabled: !ok });
    }
    const F = G.RiskFish, report = V.fishReport;
    if (V.docked && !view.edit && report?.port === G.Sim.dockPort(s)) {
      details = (report.sunk ? `<div><b>${H.port(report.port)}에서 구조</b> · 화물·어획 유실${openFishing ? ' · 배·강화·금화 유지' : ''}</div>`
        : `<div><b>${H.port(report.port)} 입항</b> · 어획 ${report.count}마리 판매 +${report.gold}G</div>`) + details;
    }
    if (dockCombat) sail += B('panel', '전투', { arg: 'expedition', cls: 'map-combat' });
    if (!view.edit && F.canStart(s)) {
      sail += B('map-fish-toggle', openFishing ? '낚시 안내 닫기' : '위험 낚시', { pressed: !!openFishing });
    }
    if (openFishing) {
      const days = G.Routes.lane(F.near, F.mainland).days;
      const time = days / G.State.derived(s).daysPerSec;
      const example = (spot, inner) => {
        const catchLoad = { outer: true, inner };
        return `나가사키 ${Math.ceil(time * spot * 2)}초 ${F.payout(catchLoad, F.near)}G · 닝보 ${Math.ceil(time)}초 ${F.payout(catchLoad, F.mainland)}G`;
      };
      details = `<div><b>위험 낚시</b> · 적재 ${M.cargoMass(s, M.holdUsed(s))} / 여유 ${M.cargoMass(s, M.holdFree(s))} · 대기·우회 제외</div>
        <div>바깥 1칸 → ${example(F.spots.outward, false)}</div>
        <div>안쪽까지 2칸 → ${example(F.spots.deeper, true)}</div>
        <div>침몰 시 화물·어획 전량 유실, 금화·배 유지</div>` + details;
      sail += B('risk-fish', report?.sunk ? '위험 낚시 다시 출항' : '위험 낚시 출항', { arg: 'start', disabled: M.holdFree(s) < 1 });
    }
    this.write('trade-map-detail', details);
    this.write('trade-map-actions', sail);
  },

  riskFishing(s) {
    const F = G.RiskFish, V = s.voyage, r = V.riskFish;
    const free = G.Market.holdFree(s);
    const button = (arg, label, options) => this.button('risk-fish', label, { arg, ...options });
    const returning = r.phase === 'near' || r.phase === 'mainland';
    const atSpot = r.phase === 'outer' || r.phase === 'inner';
    const eta = target => `${Math.ceil(F.seconds(s, target))}초`;
    const place = {
      outward: '바깥 어장으로 이동', outer: '바깥 어장', deeper: '안쪽 어장으로 이동', inner: '안쪽 어장',
      near: '나가사키 귀항', mainland: '닝보 직항',
    }[r.phase];
    const pressure = r.exposure >= 14 ? '집중 포격' : r.exposure >= 8 ? '포격' : r.exposure >= 5 ? '순찰 경고' : '순찰 접근';
    const outside = r.phase === 'near' && V.prog < V.path.days * F.spots.outward
      || r.phase === 'mainland' && V.prog >= V.path.days * F.edge;
    const sector = p => Math.abs(p.offset) < 0.36 ? '해협' : p.offset > 0 ? '북쪽' : '남쪽';
    const patrol = F.patrolAt(r.patrol);
    const status = r.returnRoute === 'spotted'
      ? V.prog > V.path.days * F.strait ? '발각 경고 · 우회 예정' : '발각 · 우회 중'
      : r.returnRoute === 'detour' ? '외곽 우회 중' : outside ? '순찰 구간 이탈' : pressure;
    let details = `<div><b>${place}</b>${atSpot ? '' : ' · 약 ' + eta(F.target(s))}
      · 내구 ${Math.ceil(r.hp)} · ${status}</div>
      <div>어획 ${F.count(r)} · 적재 ${G.Market.cargoMass(s, G.Market.holdUsed(s))} / 여유 ${G.Market.cargoMass(s, free)} · ${returning
        ? '입항 시 ' + F.payout(r, r.phase === 'near' ? F.near : F.mainland) + 'G'
        : '대기·장거리 침몰 위험'}</div>`;
    let actions = '';
    if (!returning) {
      const prices = load => `나가사키 ${F.payout(load, F.near)}G / 닝보 ${F.payout(load, F.mainland)}G`;
      details += `<div>${r.outer ? '지금 귀항' : '일반 낚으면'} · ${prices({ ...r, outer: true })}</div>`;
      if (r.outer && !r.inner && free) details += `<div>특품 추가 시 · ${prices({ ...r, inner: true })}</div>`;
      if (r.outer) {
        const straight = F.returnPlan(s, 'near'), detour = F.returnPlan(s, 'detour');
        details += `<div>순찰 ${sector(patrol)} ${patrol.heading} · 해협 ${straight.crossing.toFixed(1)}초 뒤
          ${straight.spotted ? '발각 예상 (최대 −6·우회)' : '통과 예상'}</div>`;
        actions = button('near', `해협 ${Math.ceil(straight.eta)}초`, { cls: 'gold' })
          + button('detour', `우회 ${Math.ceil(detour.eta)}초`);
      } else actions = button('near', '나가사키로 바로 귀항', { cls: 'gold' });
      if (atSpot && !r[r.phase]) actions += button('catch', r.phase === 'outer' ? '일반 낚기' : '특품 낚기', { disabled: free < 1 });
      if (r.phase === 'outer' && r.outer) actions += button('deeper', free ? `안쪽 ${eta(V.path.days * F.spots.deeper)}` : '만선', { disabled: free < 1 });
      if (atSpot && F.count(r)) actions += button('mainland', `닝보 ${eta(V.path.days)}`);
    }
    this.write('trade-map-detail', details);
    this.write('trade-map-actions', actions);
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

};
