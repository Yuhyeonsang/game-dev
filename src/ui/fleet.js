var G = globalThis.G = globalThis.G || {};

G.FleetUI = {
  gold(amount) { return G.MarketUI.gold(amount); },
  signed(amount) { return (amount < 0 ? '−' : '+') + this.gold(Math.abs(amount)); },

  route(o) {
    const H = G.Hud;
    return `${H.port(o.from)} → ${H.port(o.to)} · ${o.good ? H.good(o.good) : '빈 배'}`;
  },

  status(ship) {
    const reason = {
      'buy-price': '매입가가 상한보다 높아요', 'sell-price': '매도가가 하한보다 낮아요',
      stock: '재고가 없어요', funds: '운용금이 부족해요',
    }[ship.reason];
    if (reason) return `${reason} · 10분마다 재확인`;
    return ship.dest ? `${G.Hud.port(ship.dest)}로 항해 중` : `${G.Hud.port(ship.port)} 정박`;
  },

  details(ship) {
    const cargo = Object.entries(ship.hold).map(([good, c]) => `${G.Hud.good(good)} ${c.qty}개 (원가 ${this.gold(c.cost)})`).join(' · ');
    return `<div class="muted">${this.status(ship)}${ship.stop ? ' · 귀환 후 중지' : ''}</div>
      <div>운용금 ${this.gold(ship.gold)} · ${cargo || '빈 화물칸'}</div>`;
  },

  reportLine(round) {
    return `매입 ${this.gold(round.bought)} · 매도 정산 ${this.gold(round.sold)} · 회피비 ${this.gold(round.cost)}
      · 회피 지연 ${G.Hud.fmtTime(round.delay)} · 운영비 ${this.gold(round.fee)}`;
  },

  shipyard(s) {
    if (!s.settings.manual) return '';
    const button = G.MarketUI.button;
    const count = s.fleet.length;
    return `<section class="card fleet-card"><h3>조선소</h3>
      <div>위임선 ${count}/${G.Fleet.slots(s)}척 · 척당 적재 ${G.BAL.ship.baseCapacity}칸</div>
      <div class="btns">${button('fleet-buy', `위임선 구매 · ${this.gold(G.Fleet.price)}`, {
        cls: 'gold', disabled: !s.voyage.docked || s.gold < G.Fleet.price || count >= G.Fleet.slots(s),
      })}${button('fleet-tab', '루트 관리')}</div></section>`;
  },

  panel(s) {
    if (!s.settings.manual) return '';
    const button = G.MarketUI.button, hasRoutes = Object.keys(s.routeCandidates).length > 0;
    return `<section class="card fleet-card"><h3>위임 함대</h3>
      ${s.fleet.length ? '' : '<p>함선 강화 화면의 조선소에서 위임선을 구매할 수 있어요.</p>'}
      ${hasRoutes ? '' : '<p>직접 사서 운송한 화물을 흑자로 매도하면 루트 후보가 생깁니다.</p>'}
      ${s.fleet.map(ship => `<div class="fleet-ship"><b>${ship.id}번선</b> · ${this.signed(ship.profit)} · ${ship.count}회
        ${this.details(ship)}
        ${ship.orders?.map(o => `<div>${this.route(o)}${o.good ? ` · 최대 ${o.qty}개 · 매입 ≤ ${this.gold(o.maxBuy)} · 매도 ≥ ${this.gold(o.minSell)}` : ''}</div>`).join('') || ''}
        ${ship.last ? `<div class="muted">최근 왕복 · ${this.reportLine(ship.last)}</div>` : ''}
        <div class="btns">${ship.orders ? button('fleet-config', '거래 조건 변경', { arg: ship.id })
          + button('fleet-fund', '운용금 추가', { arg: ship.id })
          + button('fleet-stop', '귀환 후 중지', { arg: ship.id, disabled: ship.stop })
          : button('fleet-config', '위임 등록', { arg: ship.id, cls: 'gold', disabled: !hasRoutes })}</div></div>`).join('')}
      </section>`;
  },

  config(s, ship) {
    const H = G.Hud, B = G.MarketUI.button, editing = !!ship.orders;
    const candidates = Object.entries(s.routeCandidates);
    const pair = s.voyage.route;
    const draft = candidates.find(([, o]) => o.from === pair[0] && o.to === pair[1]) || candidates[0];
    if (!draft) return;
    const [first, second] = ship.orders || [];
    const keyOf = o => o?.good ? [o.from, o.to, o.good].join('.') : '';
    const options = (routes, selected) => routes.map(([key, o]) =>
      `<option value="${key}" ${key === selected ? 'selected' : ''}>${this.route(o)}</option>`).join('');
    const returnOptions = key => {
      const o = s.routeCandidates[key];
      const reverse = o ? candidates.filter(([, r]) => r.from === o.to && r.to === o.from) : [];
      return '<option value="">빈 배로 복귀</option>' + options(reverse, keyOf(second));
    };
    const number = (id, label, val, extra = '') => `<label>${label}<input type="number" id="fleet-${id}" min="1" value="${val}" ${extra}></label>`;
    const fields = (id, o) => `<div class="fleet-limits">
      ${number(id + '-qty', '최대 수량', o?.qty ?? G.BAL.ship.baseCapacity, `max="${G.BAL.ship.baseCapacity}"`)}
      ${number(id + '-buy', '매입 상한가', o?.maxBuy ?? '', 'step="any"')}
      ${number(id + '-sell', '매도 하한가', o?.minSell ?? '', 'step="any"')}</div>`;
    const selected = editing ? keyOf(first) : draft[0];
    H.modal(`<h2>${ship.id}번선 ${editing ? '거래 조건 변경' : '위임 등록'}</h2>
      <div class="fleet-form">
        <label>가는 구간<select id="fleet-out" ${editing ? 'disabled' : ''}>${options(candidates, selected)}</select></label>
        ${fields('out', first)}
        <label>오는 구간<select id="fleet-back" ${editing ? 'disabled' : ''}>${returnOptions(selected)}</select></label>
        <div id="fleet-back-fields" ${second?.good ? '' : 'hidden'}>${fields('back', second)}</div>
        ${editing ? '' : number('capital', '운용금 (G)', Math.min(Math.floor(s.gold), 150))}
        <div class="muted">단위당 가격을 적용합니다. 왕복 순이익이 나면 운영비 20%를 차감합니다. 해적 조우 시 자동 회피합니다.</div>
        ${B(editing ? 'fleet-update' : 'fleet-register', editing ? '변경 저장' : '위임 시작', { cls: 'gold', arg: ship.id })}
      </div>`, '취소');
    const out = H.$('fleet-out'), back = H.$('fleet-back');
    out.addEventListener('change', () => {
      back.innerHTML = returnOptions(out.value);
      H.$('fleet-back-fields').hidden = !back.value;
    });
    back.addEventListener('change', () => { H.$('fleet-back-fields').hidden = !back.value; });
  },

  act(app, action, id) {
    const { s, view } = app, H = G.Hud, F = G.Fleet, B = G.MarketUI.button;
    if (!s.settings.manual) return;
    const ship = s.fleet.find(v => v.id === id);
    if (action === 'fleet-report' && view.fleetReport) {
      const report = view.fleetRead = view.fleetReport;
      H.modal(`<h2>위임 수익 ${this.signed(report.profit)} · ${report.count}회</h2>
        ${report.ships.map(r => `<div class="fleet-ship"><b>${r.id}번선 · ${this.signed(r.profit)} · ${r.count}회</b>
          ${r.count ? `<div>${this.reportLine(r)}</div>` : ''}${this.details(r)}</div>`).join('')}`);
      return;
    }
    if (action === 'fleet-tab') { if (view.tab !== 'crew' || !view.sheetOpen) app.act('tab', 'crew'); return; }
    if (action === 'fleet-config' && ship) { this.config(s, ship); return; }
    if (action === 'fleet-fund' && ship?.orders) {
      H.modal(`<h2>${id}번선 운용금 추가</h2><div class="fleet-form">
        <label>추가 금액 (G)<input id="fleet-deposit" type="number" min="1" max="${Math.floor(s.gold)}"></label>
        ${B('fleet-deposit', '운용금 추가', { cls: 'gold', arg: id })}</div>`, '취소');
      return;
    }
    const number = key => H.$('fleet-' + key)?.valueAsNumber;
    const order = key => {
      const candidate = H.$('fleet-' + key)?.value;
      return candidate ? { key: candidate, qty: number(key + '-qty'), maxBuy: number(key + '-buy'), minSell: number(key + '-sell') } : null;
    };
    let ok;
    switch (action) {
      case 'fleet-buy':
        ok = F.purchase(s);
        if (ok) H.toast(`${s.fleet.at(-1).id}번선을 구매했어요. 함대 탭에서 위임할 수 있어요.`);
        break;
      case 'fleet-register': ok = F.register(s, id, order('out'), order('back'), number('capital')); break;
      case 'fleet-update': ok = F.update(s, id, order('out'), order('back')); break;
      case 'fleet-stop': ok = F.requestStop(s, id); break;
      case 'fleet-deposit': ok = F.fund(s, id, number('deposit')); break;
      default: return;
    }
    if (!ok) { H.toast('수량·가격·보유 금화와 선박 상태를 확인하세요.'); return; }
    if (['fleet-register', 'fleet-update', 'fleet-deposit'].includes(action)) H.closeModal();
    app.save();
  },
};
