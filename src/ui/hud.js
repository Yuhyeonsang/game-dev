// DOM UI: 상단 바, 하단 탭 시트 3개, 원정 버튼, 모달·토스트. 상태를 읽고 명령은 app.act()로 보낸다.
var G = globalThis.G = globalThis.G || {};

G.Hud = {
  init(app) {
    this.app = app;
    this.$ = id => document.getElementById(id);
    this.lastSheet = '';
    // 탭·시트·모달 버튼: data-act / data-arg 위임
    document.getElementById('app').addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (b && !b.disabled) app.act(b.dataset.act, b.dataset.arg);
    });
    // 원정 버튼은 누르는 즉시 반응 (pointerdown)
    const press = (id, fn) => this.$(id).addEventListener('pointerdown', e => { e.preventDefault(); fn(); });
    press('b-dash', () => { G.Input.once.dash = true; });
    press('b-volley', () => { G.Input.once.volley = true; });
    press('b-retreat', () => app.act('retreat'));
  },

  fmtTime(sec) {
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
    return h ? `${h}시간 ${m}분` : m ? `${m}분 ${sec % 60}초` : `${sec}초`;
  },
  good(id) { const g = G.DATA.goodById[id]; return `${g.icon}${g.name}`; },
  port(id) { return G.DATA.portById[id].name; },

  // 매 프레임 호출해도 가벼운 부분
  frame(s, view) {
    const $ = this.$;
    $('t-gold').textContent = '💰 ' + Math.floor(s.gold).toLocaleString();
    $('t-sup').textContent = '📦 ' + s.supplies;
    $('app').classList.toggle('exp', !!s.exp);
    if (s.exp) {
      const P = s.exp.p, E = G.BAL.exp;
      $('b-dash').querySelector('.cd').style.setProperty('--cd', P.dashCd / E.dash.cd);
      $('b-volley').querySelector('.cd').style.setProperty('--cd', P.volleyCd / E.volley.cd);
      $('b-volley').classList.toggle('ready', P.volleyCd <= 0);
      $('volley-label').textContent = P.volleyCd > 0 ? `💥 ${Math.ceil(P.volleyCd)}초` : '💥 일제 포격';
    }
  },

  // 시트·상단 수익 표시 (0.25초마다). 내용이 바뀔 때만 DOM 교체 → 누르는 도중 버튼이 사라지지 않게
  slow(s, view) {
    const r = G.Trade.estimate(s);
    this.$('t-rate').textContent = `근해 수익 ≈ ${Math.round(r.goldPerSec * 60)}/분`;
    for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.arg === view.tab && view.sheetOpen);
    const sheet = this.$('sheet');
    sheet.classList.toggle('closed', !view.sheetOpen);
    const html = view.sheetOpen ? this[view.tab](s, view) : '';
    if (html !== this.lastSheet) { sheet.innerHTML = html; this.lastSheet = html; }
  },

  // ── [항해/원정] ──
  voyage(s, view) {
    const V = s.voyage, d = G.State.derived(s);
    let h = '';
    if (view.edit) {
      const names = view.edit.map(id => this.port(id)).join(' → ') || '(지도에서 항구를 탭)';
      const ok = G.Routes.validRoute(view.edit);
      h += `<div class="card"><h3>항로 편집</h3><div>${names}${view.edit.length ? ' → (처음으로)' : ''}</div>
        <div class="muted">항구를 순서대로 탭하면 배가 그 순서대로 돌며 자동 매매합니다. 연결되지 않은 항구는 최단 항로로 경유.</div>
        <div class="btns"><button class="btn gold" data-act="route-save" ${ok ? '' : 'disabled'}>저장</button>
        <button class="btn gray" data-act="route-undo" ${view.edit.length ? '' : 'disabled'}>되돌리기</button>
        <button class="btn gray" data-act="route-cancel">취소</button></div></div>`;
    } else {
      const status = V.sailing ? `${this.port(V.route[V.leg])} → ${this.port(G.Sim.nextStop(s))} 항해 중` : `${this.port(V.route[V.leg])} 정박·정산 중`;
      const legs = V.route.map((id, i) => {
        const nx = V.route[(i + 1) % V.route.length], b = G.Trade.bestGood(id, nx);
        return `<div class="muted">${this.port(id)} → ${this.port(nx)} : ${b ? `${this.good(b.good)} (단위당 +${b.margin})` : '실을 품목 없음'}</div>`;
      }).join('');
      h += `<div class="card"><div class="row"><div class="grow"><h3>근해 자동 항해</h3>
        <div>${V.route.map(id => this.port(id)).join(' → ')} → (반복)</div><div class="muted">${status}</div></div>
        <button class="btn" data-act="route-edit">항로 편집</button></div>${legs}
        <div class="muted" style="margin-top:6px">적재량 ${d.capacity} · 상인 보너스 +${Math.round(d.tradeBonus * 100)}% · 앱을 꺼도 최대 ${G.BAL.offline.maxHours}시간 수익이 쌓여요</div></div>`;
    }
    for (const z of G.DATA.zones) {
      const sel = view.selected === z.id;
      const crew = G.DATA.crewById[z.firstClearCrew];
      h += `<div class="card" style="${sel ? 'box-shadow:0 0 0 2px #ff7a66 inset' : ''}"><div class="row"><div class="grow">
        <h3>☠ ${z.name}</h3>
        <div class="muted">1~1.5분 직접 원정 · 해적선의 붉은 예고선을 피하고 암초 뒤에 숨으며, 일제 포격으로 전방을 쓸어버리세요. 해적 기함을 격침하면 즉시 완료.</div>
        <div class="muted">내 함선: 내구도 ${d.maxHp} · 화력 ${d.fire} · 속도 ${d.speed}</div>
        <div class="muted">보상: 격침 금화·물자 + 완료 보너스 ${G.BAL.exp.clear.gold}💰 ${G.BAL.exp.clear.supplies}📦${s.firstClear[z.id] ? '' : ` + <b>첫 돌파: 특수 동료 ${crew.name}</b>`}</div>
        </div></div><div class="btns"><button class="btn red" data-act="exp-start" data-arg="${z.id}" style="flex:1">원정 출발</button></div></div>`;
    }
    return h;
  },

  // ── [함대/동료] ──
  crew(s) {
    const C = G.BAL.crew, d = G.State.derived(s);
    let h = `<div class="card"><h3>편성 ${s.party.length}/${C.slots}</h3>
      <div class="muted">주인공 항해사 + 편성한 동료만 능력이 적용됩니다. 영입한 동료는 영구 소장 (은퇴·사망 없음)</div>
      <div class="muted">현재: 화력 ${d.fire} · 내구도 ${d.maxHp} · 교역 보너스 +${Math.round(d.tradeBonus * 100)}%</div></div>`;
    for (const c of G.DATA.crew) {
      const own = s.crew[c.id], lv = own ? own.lv : 1;
      const role = G.DATA.roleName[c.role];
      const eff = c.role === 'merchant' ? `교역 차익 +${Math.round(c.trade * lv * 100)}%` : `화력 +${c.fire * lv} · 내구도 +${c.hp * lv}`;
      let btns = '';
      if (own) {
        const inParty = s.party.includes(c.id), pc = G.State.promoteCost(own.lv), max = own.lv >= C.maxLv;
        btns = `<button class="btn ${inParty ? 'gray' : ''}" data-act="party" data-arg="${c.id}" ${!inParty && s.party.length >= C.slots ? 'disabled' : ''}>${inParty ? '해제' : '편성'}</button>
          <button class="btn gold" data-act="promote" data-arg="${c.id}" ${max || !G.State.canPay(s, pc) ? 'disabled' : ''}>${max ? '최대' : `승급 ${pc.gold}💰 ${pc.supplies}📦`}</button>`;
      } else if (c.special) {
        btns = `<span class="muted">🔒 원정 보상</span>`;
      } else {
        btns = `<button class="btn gold" data-act="recruit" data-arg="${c.id}" ${s.gold < c.cost ? 'disabled' : ''}>영입 ${c.cost}💰</button>`;
      }
      h += `<div class="card" style="${own ? '' : 'opacity:.8'}"><div class="row"><div class="grow">
        <b>${c.name}</b> <span class="tag normal">${role}</span> ${own ? `Lv.${own.lv}` : ''} ${s.party.includes(c.id) ? '<span class="tag cheap">승선</span>' : ''}
        <div class="muted">${c.desc} · ${eff}</div></div></div><div class="btns">${btns}</div></div>`;
    }
    return h;
  },

  // ── [함선/교역] ──
  ship(s, view) {
    const d = G.State.derived(s), U = G.BAL.upgrade;
    const val = { hull: `내구도 ${d.maxHp}`, cannon: `화력 ${d.fire}`, sail: `속도 ${d.speed} · 항해 ×${(d.daysPerSec / G.BAL.voyage.daysPerSec).toFixed(1)}`, hold: `적재량 ${d.capacity}` };
    let h = `<div class="card"><h3>소형 범선 강화</h3>`;
    for (const u of G.DATA.upgrades) {
      const lv = s.ship[u.id], c = G.State.upgradeCost(lv), max = lv >= U.maxLv;
      h += `<div class="row" style="margin:6px 0"><div class="grow"><b>${u.name}</b> Lv.${lv}<div class="muted">${val[u.id]}</div></div>
        <button class="btn gold" data-act="upgrade" data-arg="${u.id}" ${max || !G.State.canPay(s, c) ? 'disabled' : ''}>${max ? '최대' : `${c.gold}💰 ${c.supplies}📦`}</button></div>`;
    }
    h += `</div><div class="card"><h3>특산품 시세</h3><table><tr><th></th>${G.DATA.goods.map(g => `<th>${g.icon}${g.name}</th>`).join('')}</tr>`;
    for (const p of G.DATA.ports) {
      h += `<tr><th style="text-align:left">${p.name}</th>${G.DATA.goods.map(g => {
        const t = G.Trade.tag(p.id, g.id);
        return `<td>${G.Trade.price(p.id, g.id)} <span class="tag ${t}">${t === 'cheap' ? '싼 곳' : t === 'dear' ? '비쌈' : '보통'}</span></td>`;
      }).join('')}</tr>`;
    }
    h += `</table></div><div class="card log"><h3>정산 내역</h3>`;
    h += s.log.slice(0, 8).map(e => {
      const sold = e.sold ? `${this.good(e.sold.good)} ${e.sold.qty}개 판매 <span class="${e.sold.profit >= 0 ? 'pos' : 'neg'}">${e.sold.profit >= 0 ? '+' : ''}${e.sold.profit}</span>` : '';
      const bought = e.bought ? `${this.good(e.bought.good)} ${e.bought.qty}개 매입(@${e.bought.price})` : '';
      return `<div><b>${this.port(e.port)}</b> ${[sold, bought].filter(Boolean).join(' · ') || '거래 없음'}</div>`;
    }).join('') || '<div class="muted">아직 없음</div>';
    h += `<div class="muted" style="margin-top:6px">누적 교역 차익 ${s.stats.tradeProfit} · 근해 해적 현상금 ${s.stats.bounty}</div></div>`;
    return h;
  },

  modal(html) {
    this.$('modal-box').innerHTML = html + `<div class="btns" style="justify-content:center"><button class="btn gold" data-act="modal-close" style="min-width:120px">확인</button></div>`;
    this.$('modal').classList.add('on');
  },
  closeModal() { this.$('modal').classList.remove('on'); },

  toast(msg) {
    const t = this.$('toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('on'), 1600);
  },
};
