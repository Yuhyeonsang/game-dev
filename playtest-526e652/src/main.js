// 진입점: 저장 불러오기 → 오프라인 보상 → 게임 루프(근해 방치 + 원정) → 자동 저장
var G = globalThis.G = globalThis.G || {};

// 저장 어댑터 (웹: localStorage → 앱: Capacitor Preferences 등으로 교체)
// 저장할 때 직전 저장을 백업 키에 남겨, 본 저장이 깨지면 백업으로 불러온다.
// 앱(Capacitor)에서 Preferences 플러그인이 있으면 그쪽에도 같이 써 두고, 시작 시 localStorage가 비어 있으면 거기서 복구
G.Preview = globalThis.document?.querySelector('meta[name="isolated-playtest"]')?.content || null;
G.Storage = {
  KEY: G.Preview ? 'sail-preview.' + G.Preview + '.v1' : 'sail-idle-mvp.save.v1',
  BAK: G.Preview ? 'sail-preview.' + G.Preview + '.v1.bak' : 'sail-idle-mvp.save.v1.bak',
  prefs() { if (G.Preview) return null; try { return globalThis.Capacitor && Capacitor.Plugins && Capacitor.Plugins.Preferences; } catch (e) { return null; } },
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 저장 불가 환경 */ } },
  load() { return this.get(this.KEY); },
  loadBackup() { return this.get(this.BAK); },
  save(str) {
    const prev = this.get(this.KEY);
    if (prev && prev !== str) this.set(this.BAK, prev);
    this.set(this.KEY, str);
    const P = this.prefs(); if (P) P.set({ key: this.KEY, value: str }).catch(() => {});
  },
  // 앱 시작 전: localStorage가 비어 있고 Preferences에 저장이 있으면 옮겨 옴 (웹뷰 저장소가 지워진 경우)
  async restore() {
    const P = this.prefs();
    if (!P || this.get(this.KEY)) return;
    try { const r = await P.get({ key: this.KEY }); if (r && r.value) this.set(this.KEY, r.value); } catch (e) { /* 무시 */ }
  },
};

G.App = {
  s: null,
  view: {
    scene: 'sail', offline: null, tab: 'voyage', selected: null, edit: null, fx: [], expLv: {},
    panel: null, layers: [], market: null,
    get sheetOpen() { return !!this.panel; },
    get tab() { return this.panel; },
  },

  boot() {
    const now = Date.now();
    const main = G.Storage.load(), bak = G.Storage.loadBackup();
    this.s = (main && G.State.deserialize(main)) || (bak && G.State.deserialize(bak)) || G.State.create(now);
    this.view.scene = this.s.voyage.riskFish ? 'map' : 'sail';
    if (G.Art) G.Art.load();
    G.Render.setup(document.getElementById('cv'));
    G.Input.init(document.getElementById('cv'), this);
    G.Hud.init(this);
    G.MarketUI.bindSheet(this);
    G.Sfx.on = !(this.s.settings && this.s.settings.sound === false);
    // 브라우저는 사용자가 한 번 터치한 뒤에야 소리를 허용 → 터치할 때마다 깨움
    window.addEventListener('pointerdown', () => G.Sfx.unlock(), true);
    new ResizeObserver(() => {
      G.Input.reset();
      G.Render.resize();
      G.MarketUI.refresh(this.s, this.view);
    }).observe(document.getElementById('stage'));

    this.grantOffline(G.Sim.elapsed(this.s, now));
    if (this.s.exp) this.act('pause');
    // 업데이트 소식: 전에 하던 저장에만 한 번 (새 게임은 첫 원정 안내가 있음)
    const N = G.DATA.notes;
    if ((this.s.notesSeen || 0) < N.ver) {
      if (main) {
        const lg = (this.s.legacyNote || []).length ? `<p style="text-align:left">⚓ 예전 동료 <b>${this.s.legacyNote.join(', ')}</b>은(는) 같은 이름의 선원이 됐어요. 승급했던 만큼 능력치가 높고, 상인은 회계사·전투원은 포술장 자리에 먼저 앉았어요</p>` : '';
        const html = `<h2>📜 새 소식</h2>${lg}${N.items.map(t => `<p style="text-align:left">· ${t}</p>`).join('')}`;
        if (document.getElementById('modal').classList.contains('on')) this.view.queue = [html]; else G.Hud.modal(html, '좋아요');
      }
      this.s.notesSeen = N.ver;
    }
    this.save();
    if (G.Cloud && !G.Preview) G.Cloud.init(() => this.onCloudUser());

    // 앱 전환·화면 꺼짐: 저장 / 복귀: 오프라인 보상 또는 밀린 시간만큼 근해 진행 (원정은 일시정지)
    document.addEventListener('visibilitychange', () => {
      if (G.Sfx.ctx) try { document.hidden ? G.Sfx.ctx.suspend() : G.Sfx.ctx.resume(); } catch (e) { /* 무시 */ } // 백그라운드에선 오디오 정지 (배터리)
      if (document.hidden) { this.save(true); this.hiddenAt = this.s.savedAt; if (this.s.exp && !this.view.paused) this.act('pause'); return; } // 앱 전환 시 원정은 멈춤 창
      this.hiddenAt = null;
      this.resume(G.Sim.elapsed(this.s, Date.now()));
    });
    window.addEventListener('pagehide', () => this.save(true));
    // 폰 '뒤로 가기': 앱을 나가지 않고 창 닫기 → 원정 멈춤 → 항로 편집 취소 → 시트 접기 순 (Capacitor에선 @capacitor/app backButton으로 같은 함수 연결)
    try { history.pushState({ game: 1 }, ''); } catch (e) { /* file:// 등 */ }
    window.addEventListener('popstate', () => { this.back(); try { history.pushState({ game: 1 }, ''); } catch (e) { /* 무시 */ } });
    // 앱(Capacitor): 하드웨어 뒤로 가기. 닫을 게 없으면 앱을 끄지 않고 백그라운드로 (방치형이라 실수로 꺼져도 손해는 없지만)
    try {
      const CA = globalThis.Capacitor && Capacitor.Plugins && Capacitor.Plugins.App;
      if (CA) CA.addListener('backButton', () => { if (!this.back()) { this.save(); CA.minimizeApp(); } });
    } catch (e) { /* 웹 */ }
    setInterval(() => { if (!document.hidden) this.save(); }, 5000);

    this.last = performance.now();
    this.slowT = 0;
    this.nextFrame = t => this.loop(t);
    requestAnimationFrame(this.nextFrame);
  },

  back() {
    const v = this.view, s = this.s;
    if (document.getElementById('modal').classList.contains('on')) { this.act('modal-close'); return true; }
    if (s.exp) { this.act('pause'); return true; }
    if (v.market?.good) { this.act('market-order-close'); return true; }
    if (G.Tavern.on || v.market || v.panel) { this.closeLayer(); return true; }
    if (v.edit) { this.act('route-cancel'); return true; }
    if (v.scene === 'map' && v.selected) { v.selected = null; G.Hud.slow(s, v); return true; }
    if (v.scene !== 'sail') { this.act('scene', v.scene === 'map' ? v.mapFrom || 'sail' : 'sail'); return true; }
    return false;
  },

  walkScene() {
    if (this.s.exp) return null;
    if (this.view.scene === 'deck') return G.Deck;
    if (this.view.scene === 'town' && G.Town.canEnter(this.s)) return G.Town;
    return null;
  },

  inputBlocked() {
    return !!(this.view.panel || this.view.market || this.view.paused || G.Tavern.on ||
      G.Hud.$('modal').classList.contains('on'));
  },

  rememberLayer() {
    const v = this.view;
    v.layers.push({ panel: v.panel, focus: G.Hud.trigger || document.activeElement,
      opener: v.opener, scroll: G.Hud.sheetScroll().map(el => el.scrollTop) });
    v.panel = null;
  },

  closeLayer() {
    const v = this.view;
    const opener = v.opener;
    if (G.Tavern.on) G.Tavern.close();
    v.market = null;
    v.panel = null;
    const previous = v.layers.pop();
    if (previous) { v.panel = previous.panel; v.opener = previous.opener; }
    G.Hud.slow(this.s, v);
    if (previous) G.Hud.sheetScroll().forEach((el, i) => { el.scrollTop = previous.scroll[i] || 0; });
    G.Hud.restoreFocus(previous?.focus || opener);
  },

  showPanel(panel) {
    const v = this.view, H = G.Hud;
    if (this.s.exp || !H.panelTitles[panel]) return;
    if (v.panel === panel) { this.closeLayer(); return; }
    this.rememberLayer();
    const trigger = H.trigger || document.activeElement;
    if (trigger && !H.$('sheet').contains(trigger)) v.opener = trigger;
    v.panel = panel;
    G.Input.reset();
    if (panel === 'news' || panel === 'bulletin') v.newsRead = this.s.news;
    if (panel === 'alerts') {
      v.offlineRead = v.offline;
      v.fleetRead = v.fleetReport;
      v.eventsRead = v.events?.length || 0;
    }
    H.slow(this.s, v);
    H.sheetScroll().forEach(el => { el.scrollTop = 0; });
    H.$('sheet-close').focus({ preventScroll: true });
  },

  clearLayers() {
    this.view.panel = this.view.market = null;
    this.view.layers.length = 0;
    if (G.Tavern.on) G.Tavern.close();
  },

  report(message) {
    const v = this.view;
    v.events ||= [];
    v.events.push(message);
    if (v.events.length > 8) { v.events.shift(); v.eventsRead = Math.max(0, (v.eventsRead || 0) - 1); }
    G.Hud.toast(message);
  },

  retired(list) {
    if (!list?.length) return;
    const messages = list.map(r => r.post
      ? `${r.name}(${r.age}세) 은퇴 · ${G.Officer.post(r.post).name} 직책이 비었어요`
      : `${r.name}(${r.age}세) 은퇴`);
    this.view.retirements = [...(this.view.retirements || []), ...messages].slice(-8);
    for (const message of messages) this.report(message);
  },

  save(force) {
    this.s.savedAt = this.hiddenAt ?? Date.now();
    if (this.s.settings.manual) this.s.offlineThrough = Math.max(this.s.offlineThrough ?? 0, this.s.savedAt);
    G.Storage.save(G.State.serialize(this.s));
    if (G.Cloud && !G.Preview && !this.view.cloudCandidate) {
      G.Cloud.push(this.s, force);
      if (this.view.cloudReadyUid === G.Cloud.user?.uid) G.Cloud.postFame(this.s);
    }
  },

  async onCloudUser(review = false) {
    const user = G.Cloud.user;
    const c = await G.Cloud.pull();
    if (user !== G.Cloud.user) return;
    this.view.cloudReadyUid = user?.uid;
    if (c?.save && (review || (c.savedAt || 0) > (this.s.savedAt || 0) + 60e3)) {
      const state = G.State.deserialize(c.save);
      if (state) {
        this.view.cloudCandidate = { user, state, savedAt: c.savedAt, review };
        this.offerCloudLoad();
        return;
      }
    }
    if (review) G.Hud.toast('불러올 클라우드 저장이 없어요');
    else G.Cloud.push(this.s, true);
  },

  offerCloudLoad() {
    const H = G.Hud, candidate = this.view.cloudCandidate;
    if (!candidate || this.s.exp || H.$('modal').classList.contains('on')) return;
    if (candidate.user !== G.Cloud.user) { this.view.cloudCandidate = null; return; }
    const { state, savedAt } = candidate;
    H.modal(`<h2>클라우드 저장 불러오기</h2><p>이 기기의 진행 상황을 선택한 클라우드 저장으로 교체할까요?</p>
      <p class="muted">클라우드: 금화 ${H.num(state.gold)} · ${new Date(savedAt).toLocaleString()}<br>이 기기: 금화 ${H.num(this.s.gold)} · ${new Date(this.s.savedAt).toLocaleString()}</p>
      <button class="btn gold" data-act="cloud-load">클라우드 불러오기</button>`, '이 기기 유지');
  },

  grantOffline(sec) {
    const manual = this.s.settings.manual, wasSailing = this.s.voyage.sailing;
    const r = G.Sim.applyOffline(this.s, sec, true);
    if (manual) {
      this.view.offline = null;
      if (r?.inspection?.caught) this.inspectionNotice(r.inspection);
      if (r?.fished) this.fishNotice();
      if (wasSailing && this.s.voyage.docked) G.Hud.toast(`⚓ ${G.Hud.port(G.Sim.dockPort(this.s))} 입항 · 교역소에서 거래하세요`);
      if (r) this.save();
      return r;
    }
    if (r) {
      this.view.offline = r;
      this.save();
    }
    return r;
  },

  resume(sec) {
    if (this.s.exp?.practice) return;
    if (this.s.settings.manual || sec >= G.BAL.offline.minSec) this.grantOffline(sec);
    else if (sec > 0) {
      for (const e of G.Sim.tick(this.s, sec, true, 'offline')) {
        if (e.type === 'pirate' && e.fee !== undefined) this.pirateNotice(e);
        if (e.type === 'fish') this.fishNotice();
      }
    }
    if (sec > 0) this.retired(G.Officer.tick(this.s, Math.min(sec, G.BAL.offline.maxHours * 3600))); // 간부도 일한 만큼 성장
    this.last = performance.now();
  },

  loop(t) {
    let dt = (t - this.last) / 1000;
    this.last = t;
    if (document.hidden) { requestAnimationFrame(this.nextFrame); return; }
    if (dt > 3) { this.resume(dt); dt = 0; } // 탭 비활성 등으로 프레임이 크게 밀린 경우
    dt = Math.min(dt, 0.1);
    const s = this.s, view = this.view;

    // 근해 방치는 원정 중에도 계속 진행
    let news = null;
    for (const e of s.exp?.practice ? [] : G.Sim.tick(s, dt, true)) {
      if (e.type === 'trade') {
        const p = G.DATA.portById[e.port], sold = e.entry.sold;
        if (sold && sold.profit > 0 && !s.exp) G.Sfx.play('coin');
        if (sold) view.fx.push({ x: p.x, y: p.y, text: `${sold.profit >= 0 ? '+' : '−'}${G.Hud.num(Math.abs(sold.profit))}💰`, color: sold.profit >= 0 ? '#ffd27a' : '#ff8a7a', t: 0, life: 1.8 });
        if (sold && !s.exp) this.mapTalk(s, view, e.port, sold);
        if (e.entry.friendUp) { view.fx.push({ x: p.x, y: p.y, dy: 32, text: `🤝 우호도 ${'★'.repeat(e.entry.friendUp)} (판매가 +${Math.round(e.entry.friendUp * G.BAL.friend.per * 100)}%)`, color: '#9fe8c0', t: -0.7, life: 2.6 }); if (!s.exp) G.Sfx.play('up'); }
        if (e.entry.contract) { const K = e.entry.contract; view.fx.push({ x: p.x, y: p.y, dy: 48, text: `📜 계약 완료! +${G.Hud.num(K.gold)}💰 +${K.supplies}📦 명성+${K.fame}`, color: '#ffe08a', t: -0.5, life: 3.2 }); G.Sfx.play('up'); G.Hud.toast(`📜 ${G.DATA.portById[K.port].name} 계약 완료! 금화 ${G.Hud.num(K.gold)} · 물자 ${K.supplies} · 상회 명성 +${K.fame}`); this.save(); }
        if (e.entry.supplies) view.fx.push({ x: p.x, y: p.y, dy: 16, text: `+${e.entry.supplies}📦`, color: '#bfe6ff', t: -0.35, life: 1.8 }); // 금화 뒤에 살짝 늦게
      } else if (e.type === 'fish') {
        this.fishNotice();
        this.save();
      } else if (e.type === 'risk-fish') {
        G.Hud.toast(e.sunk ? '침몰 · 배와 금화는 유지, 선적 화물은 유실 · 나가사키에서 구조'
          : `⚓ ${G.Hud.port(e.port)} 입항 · 어획 ${e.count}마리 판매 +${e.gold}G` + (e.shard ? ' · 별조각 +1' : ''));
        this.save();
      } else if (e.type === 'pirate') {
        if (e.fee !== undefined) { this.pirateNotice(e); this.save(); }
        else view.fx.push({ x: e.pos.x, y: e.pos.y, text: `해적 격퇴 +${e.gold}`, color: '#8fe0a0', t: 0, life: 1.8 });
      } else if (e.type === 'inspection') {
        this.inspectionNotice(e);
        this.save();
      } else if (e.type === 'fleet-round') {
        this.save();
      } else if (e.type === 'news') {
        news = e.news;
      }
    }
    if (!s.exp?.practice) {
      this.flotsam(s, view, dt);
      this.retired(G.Officer.tick(s, dt));
      const ce = G.Trade.contractTick(s, dt);
      if (ce && ce.failed) G.Hud.toast(ce.failed.trial ? '📜 첫 납품 기한 종료 · 화물은 일반 판매할 수 있어요'
        : `📜 ${G.DATA.portById[ce.failed.port].name} 계약 기한이 지났어요 (벌금은 없어요)`);
    }
    G.Hud.fameNotice(G.Fame.drain(s));
    if (news && news === s.news && !s.exp && !(s.settings && s.settings.quiet)) {
      view.say = { name: "📰 상인 신문", text: `${G.DATA.portById[news.port].name}에서 ${G.DATA.goodById[news.good].icon}${G.DATA.goodById[news.good].name} 값이 ×${news.mul}로 뛰었대요!`, t: 0 };
      G.Sfx.play("up"); view.mapTalkAt = Math.max(view.mapTalkAt || 0, performance.now() + 8000);
    }
    for (const f of view.fx) f.t += dt;
    if (!s.exp && view.say && (view.say.t += dt) > 3.2) view.say = null;
    for (let i = view.fx.length - 1; i >= 0; i--) if (view.fx[i].t >= view.fx[i].life) view.fx.splice(i, 1);
    if (view.fx.length > 12) view.fx.splice(0, view.fx.length - 12); // 화면 혼잡 방지: 떠오르는 글자는 최근 12개만 (예: 오프라인 복귀 직후)

    if (s.exp && !this.inputBlocked()) {
      let sdt = dt; if (s.exp.slowmo > 0) { s.exp.slowmo -= dt; sdt = dt * 0.3; } // 기함 격침 슬로모션
      G.Exp.step(s, sdt, G.Input.read());
      if (s.exp.hurt !== view.hurt) { // 피격 진동 (지원하는 폰만)
        if (view.hurt != null) G.Sfx.play('hurt');
        if (view.hurt != null && navigator.vibrate && !(s.settings && s.settings.vibrate === false)) try { navigator.vibrate(50); } catch (e) { /* 무시 */ }
        view.hurt = s.exp.hurt;
      }
      G.Sfx.expFx(s.exp);
      this.crewTalk(s, view, dt);
      if (s.exp.done) this.endExpedition(s.exp.done);
    }

    G.Sfx.amb(dt, !!s.exp);
    if (view.scene === 'town' && !s.exp && (!G.Town.canEnter(s) || G.Town.port !== G.Sim.dockPort(s))) this.act('scene', 'sail');
    this.walkScene()?.step(dt);
    if (!G.Tavern.on) G.Render.draw(s, view, t / 1000);
    this.slowT -= dt;
    if (this.slowT <= 0) { this.slowT = 0.25; G.Hud.slow(s, view); }
    else G.Hud.frame(s, view);
    requestAnimationFrame(this.nextFrame);
  },

  // 근해 지도 상관 동료 한마디 (G.DATA.mapLines): 정산 때 40~70초에 한 번
  mapTalk(s, view, port, sold) {
    if ((view.mapTalkAt || 0) > performance.now()) return;
    view.mapTalkAt = performance.now() + 40000 + Math.random() * 30000;
    const ids = Object.keys(G.DATA.mapLines).filter(k => k !== '_'), id = ids[Math.floor(Math.random() * ids.length)] || '_', off = (s.officers || {}).purser || (s.officers || {}).nav;
    const L = G.DATA.mapLines[id] || G.DATA.mapLines._, dm = G.Trade.demand(s, port, sold.good);
    const k = sold.profit < 0 ? 'loss' : dm < 0.7 ? 'sat' : sold.profit > 0 && Math.random() < 0.5 ? 'good' : 'idle';
    const text = Array.isArray(L[k]) ? L[k][Math.floor(Math.random() * L[k].length)] : L[k];
    view.say = { name: off ? off.name : '항해사', text, t: 0 }; // 말투는 옛 동료 대사에서, 말하는 사람은 내 회계사·항해사
  },

  // 떠다니는 화물: 근해 지도 항로 위에 가끔 떠오름 (저장 안 함, 지도를 볼 때만 시간이 흐름)
  flotsam(s, view, dt) {
    if (s.exp || view.scene !== 'map' || view.edit || (s.settings && s.settings.quiet)) return; // 조용히 모드: 화물 안 띄움
    const F = G.BAL.flotsam, f = view.flot;
    if (f) { if ((f.t += dt) > f.life) view.flot = null; return; }
    if (view.flotIn == null) view.flotIn = F.every[0] * 0.5; // 첫 번째는 조금 빨리
    if ((view.flotIn -= dt) > 0) return;
    view.flotIn = F.every[0] + Math.random() * (F.every[1] - F.every[0]);
    const LS = G.DATA.lanes.filter(l => G.Routes.isOpen(l.a) && G.Routes.isOpen(l.b)), L = LS[Math.floor(Math.random() * LS.length)];
    const si = Math.floor(Math.random() * (L.pts.length - 1)), a = L.pts[si], b = L.pts[si + 1], k = 0.3 + Math.random() * 0.4; // 항로 꺾은선 위 한 점
    G.Sfx.play('chime');
    view.flot = { x: a.x + (b.x - a.x) * k + (Math.random() - 0.5) * 0.02, y: a.y + (b.y - a.y) * k + (Math.random() - 0.5) * 0.015, t: 0, life: F.life };
  },

  // 원정 중 동료 한마디: 상황마다 한 번씩, 승선 동료가 돌아가며 말함 (G.DATA.lines)
  crewTalk(s, view, dt) {
    const X = s.exp, P = X.p;
    if (view.talkX !== X) { view.talkX = X; view.talkDone = {}; view.say = null; view.talkN = 0; }
    if (view.say && (view.say.t += dt) > 2.6) view.say = null;
    const when = { start: X.t > 0.6, flag: X.flagSpawned, low: P.hp / P.maxHp < 0.3, kill3: X.kills >= 3, flagdown: X.flagDown };
    for (const k in when) {
      if (!when[k] || view.talkDone[k]) continue;
      view.talkDone[k] = true;
      const O = s.officers || {}, crew = ['gunner', 'carpenter', 'nav', 'purser'].map(p => O[p]).filter(Boolean).concat(s.roster || []);
      const ids = Object.keys(G.DATA.lines).filter(x => x !== '_'), n = view.talkN++, who = crew.length ? crew[n % crew.length] : null;
      const id = who ? ids[(who.name.length + n) % ids.length] : '_';
      view.say = { name: who ? who.name : '갑판장', text: G.DATA.lines[id][k], t: 0 };
      break; // 한 번에 하나
    }
  },

  onMapTap(x, y) {
    const v = this.view;
    if (this.inputBlocked() || this.s.exp || v.scene !== 'map') return;
    if (v.flot && !v.edit) { // 떠다니는 화물 줍기
      const q = G.Render.mapXY(v.flot);
      if (Math.hypot(q.x - x, q.y - y) < 30) {
        const r = G.Trade.flotsam(this.s), f = v.flot;
        this.s.gold += r.gold; this.s.supplies += r.supplies; v.flot = null; this.s.stats.flotsam = (this.s.stats.flotsam || 0) + 1;
        v.fx.push({ x: f.x, y: f.y, text: `+${G.Hud.num(r.gold)}💰${r.supplies ? ` +${r.supplies}📦` : ""}`, color: "#ffe9a8", t: 0, life: 1.8 });
        G.Sfx.play("coin"); this.save();
        return;
      }
    }
    const hit = G.Render.hitNode(x, y);
    if (!hit) { v.selected = null; G.Hud.slow(this.s, v); return; }
    v.selected = hit.id;
    if (hit.kind !== 'port') {
      if (!v.edit) this.showPanel('expedition');
      return;
    }
    if (v.edit && G.Routes.isOpen(hit.id) && v.edit.at(-1) !== hit.id) v.edit.push(hit.id);
    G.Hud.slow(this.s, v);
    G.MarketUI.revealPort(v);
  },

  inspectionNotice(event) {
    G.Hud.toast(`${G.Hud.port(event.port)} 단속 · 금제 화물 몰수 (원가 ${G.MarketUI.gold(event.cost)})`);
  },

  pirateNotice(event) {
    this.report(G.Hud.pirateText(event));
  },

  fishNotice() {
    this.report('🎣 작은 물고기를 낚아 바다로 돌려보냈어요.');
  },

  endExpedition(how) {
    const s = this.s, p = s.voyage.pirate;
    const r = G.Exp.finish(s, how, G.State.dayKey());
    if (r.practice) {
      this.view.hurt = null;
      G.Input.reset();
      this.showPanel('expedition');
      const dodge = r.avoided ? '회피 성공' : '회피 미완료 · 점선 원 밖으로 이동하세요.';
      const counter = r.result === 'counter' ? '현측 반격 명중' : '반격 미완료 · 회피 후 적을 배 옆에 두세요.';
      const lv = s.ship.cannon;
      const next = lv < G.BAL.upgrade.maxLv
        ? ' · 대포 강화 시 ' + G.State.power({ ...s, ship: { ...s.ship, cannon: lv + 1 } }) : '';
      G.Hud.modal(`<h2>회피·반격 훈련 · 보상 없음</h2>
        <p>${dodge}<br>${counter}</p>
        <p>훈련은 1척, 실전은 여러 척이 차례로 몰려와요.</p>
        <p>현재 전투력 ${G.State.power(s)}${next}<br>실전 위험도 1 권장 ${G.Exp.recPower(1)} · 낮아도 도전 가능</p>
        <div class="btns"><button class="btn" data-act="practice-retry">다시 훈련</button>
        <button class="btn gray" data-act="practice-port">항구로</button></div>`, '실전 원정 선택으로');
      return;
    }
    if (p && p.fighting) {
      if (r.result === 'clear') {
        s.clear[p.lane] = G.BAL.pirate.clearDepartures;
        s.voyage.pirate = null;
        G.Hud.toast(`☠ 해적 소탕 — 다음 ${G.BAL.pirate.clearDepartures}회 출항 위협도 감소`);
      } else this.pirateNotice(G.Sim.passPirate(s));
    }
    this.view.hurt = null;
    G.Input.reset();
    G.Sfx.play(r.result === 'clear' ? 'win' : r.result === 'fail' ? 'lose' : 'tap');
    const title = { clear: `🏆 위험도 ${r.lv} 원정 성공!`, escape: '⛵ 탈출', fail: '💥 침몰… 원정 실패', retreat: '⚓ 귀환' }[r.result];
    const note = { clear: '해적 기함 격침!', escape: '기함을 놓쳤지만 노획물은 모두 챙겼습니다. 기함을 격침해야 완료 보너스와 다음 위험도가 열려요', fail: `노획물의 ${Math.round(G.BAL.exp.failKeep * 100)}%만 건졌습니다. 전투력 ${G.State.power(this.s).toLocaleString()} / 권장 ${G.Exp.recPower(r.lv).toLocaleString()} — 대포·선체 강화나 주점에서 선원을 더 고용한 뒤 다시 도전하세요`, retreat: '노획물을 모두 가지고 돌아왔습니다' }[r.result];
    const intro = r.firstEncounter && r.result !== "clear" ? "기함을 격침하지 못해 전리품은 확보하지 못했어요." : note;
    let html = `<h2>${title}</h2><p class="muted">${intro} · ${Math.round(r.time)}초 · 격침 ${r.kills}척${r.barrels ? ` · 보급 통 ${r.barrels}개` : ''}${r.fixed ? ` · 🔨 수리 ${r.fixed}` : ''}</p><p style="font-size:18px">💰 +${r.gold} &nbsp; 📦 +${r.supplies}</p>`;
    if (r.firstEncounter && r.result !== 'clear') {
      const e = r.firstEncounter;
      const next = !e.flagshipReached ? '호위선에 다가가기보다 첫 포격을 피하며 기함을 기다려 보세요.'
        : !e.avoided ? '적 포격 신호가 보이면 위험선 밖으로 틀어 보세요.'
        : !e.countered ? '회피 직후 기함을 배의 옆에 두고 측면포로 반격해 보세요.'
        : '회피와 반격은 성공했어요. 기함이 선회할 때 측면 각도를 한 번 더 잡아 보세요.';
      html += '<p><b>' + (r.result === 'fail' ? '침몰' : r.result === 'escape' ? '시간 초과' : '귀환') + '</b> · ' + next
        + '<br>출항 전 화물과 배는 그대로예요. 첫 실전 전리품은 기함을 제압하면 확보해요.</p>'
        + '<div class="btns"><button type="button" class="btn gold" data-act="exp-back-trade">항구에서 무역 계속</button></div>';
    }
    if (r.newSafety) html += `<p>🛡 위험도 ${r.lv} 제압 · 근해 항로 안전도 +${Math.round(G.State.safetyGain(r.lv) * 100)}% (방치 교역 수익 영구 증가)${r.unlocked ? `<br>위험도 ${r.unlocked} 개방!` : ''}</p>`;
    if (r.daily) html += `<p>☀ 오늘의 첫 기함 격침 보너스 +${G.Hud.num(r.daily.gold)}💰 +${r.daily.supplies}📦</p>`;
    if (r.newCrew) html += `<p>🎉 명인 선원 <b>${G.DATA.crewById[r.newCrew].name}</b>이(가) 합류했어요! ([함대] 탭에서 직책에 앉혀 보세요)</p>`;
    // 바로 다음 원정: 새로 열린 위험도가 있으면 그 단계, 아니면 같은 단계 다시
    const nextLv = r.unlocked || r.lv;
    html += `<div class="btns" style="justify-content:center"><button class="btn red" data-act="exp-again" data-arg="${r.zone}:${nextLv}" style="min-width:150px">☠ 위험도 ${nextLv} ${r.unlocked ? '도전' : '다시'}</button></div>`;
    G.Hud.modal(html, '항구로');
    this.view.battleReturned = true;
    this.save();
  },

  act(a, arg) {
    const s = this.s, v = this.view, H = G.Hud;
    const res = r => { if (r && !r.ok) H.toast(r.reason); else this.save(); };
    if (a.startsWith('fleet-')) {
      G.FleetUI.act(this, a, Number(arg));
      H.slow(this.s, v);
      return;
    }
    if (a.startsWith('market-')) {
      G.MarketUI.act(this, a, arg);
      H.slow(this.s, v);
      return;
    }
    switch (a) {
      case 'map-fish-toggle':
        if (v.scene !== 'map' || this.inputBlocked() || v.edit || !G.RiskFish.canStart(s)) return;
        v.mapFishOpen = !v.mapFishOpen;
        G.MarketUI.refresh(s, v);
        G.Hud.restoreFocus(G.Hud.$('trade-map-actions').querySelector('[data-act=map-fish-toggle]'));
        return;
      case 'risk-fish':
        if (v.scene !== 'map' || this.inputBlocked()) return;
        if (arg === 'start') v.edit = null;
        res(arg === 'start' ? G.RiskFish.start(s) : G.RiskFish.action(s, arg));
        break;
      case 'guide-next': G.Guide.next(this); return;
      case 'guide-tip-close': G.Guide.tip = null; break;
      case 'map-zoom':
        G.Render.zoomAt(G.Render.w / 2, G.Render.h / 2, arg === 'in' ? 1.25 : 1 / 1.25);
        break;
      case 'map-ship': {
        const p = G.Sim.shipPos(s), world = G.Render.world(), cam = G.Render.camera();
        cam.x = p.x * world.W;
        cam.y = p.y * world.H;
        G.Render.camera().fit = false;
        G.Render.clampCam();
        break;
      }
      case 'map-back':
        this.act('scene', v.mapFrom || 'sail');
        return;
      case 'panel':
        if (arg === 'context' && G.Town.canEnter(s)) {
          if (v.panel) this.closeLayer();
          if (v.scene !== 'town') this.act('scene', 'town');
        } else if (arg === 'context' && v.panel === 'info') this.closeLayer();
        else this.showPanel(arg === 'context' ? 'info' : arg);
        return;
      case 'tab':
      case 'deck-tab':
        this.showPanel(arg === 'voyage' ? 'expedition' : arg);
        return;
      case 'sheet-open': this.showPanel('info'); return;
      case 'sheet-close': this.closeLayer(); return;
      case 'walk-open': this.walkScene()?.open(); return;
      case 'walk-market': {
        if (this.walkScene() !== G.Town || this.inputBlocked()) return;
        const market = G.Town.stations.find(station => station.action === 'market-open');
        if (market && !G.Town.near(market)) G.Town.routeTo(market.x, market.y + 12);
        return;
      }
      case 'deck-fish': {
        if (this.walkScene() !== G.Deck || this.inputBlocked() ||
            !G.Deck.near(G.Deck.stations.find(station => station.action === a))) return;
        const result = G.Sim.fish(s);
        if (!result.ok) { H.toast(result.reason); return; }
        H.toast('낚싯줄을 던졌어요. 입질을 기다리는 중…');
        this.save();
        break;
      }
      case 'scene':
        if (s.exp || !['sail', 'map', 'deck', 'town'].includes(arg)) return;
        if (arg === 'town' && !G.Town.canEnter(s)) {
          if (v.scene === 'map' && v.mapFrom === 'town') this.act('scene', 'sail');
          return;
        }
        if (arg === 'map' && v.scene !== 'map') v.mapFrom = v.scene;
        this.clearLayers();
        G.Input.reset();
        if (arg === 'deck') {
          if (!G.Deck.player) G.Deck.enter();
          v.edit = null;
        } else if (arg === 'town') {
          const port = G.Sim.dockPort(s);
          if (v.scene !== 'map' || v.mapFrom !== 'town' || G.Town.port !== port) G.Town.enter(port);
          v.edit = null;
        } else {
          s.settings.scene = arg;
          this.save();
        }
        v.scene = arg;
        if (arg === 'town' || arg === 'deck') {
          H.slow(s, v);
          H.restoreFocus(H.$('cv'));
          return;
        }
        break;
      case 'voyage-card': this.showPanel(arg); return;
      case 'route-edit':
        this.act('scene', 'map');
        if (!s.settings.manual) { v.edit = []; v.selected = null; }
        break;
      case 'route-undo': if (v.edit) v.edit.pop(); break;
      case 'route-best': v.edit = G.Trade.bestRoute(s).slice(); H.toast('지금 함선·선원 기준 예상 수익이 가장 큰 항로예요'); break;
      case 'route-cancel': v.edit = null; v.selected = null; break;
      case 'news-map':
        if (G.Routes.isOpen(arg)) { v.selected = arg; this.act('scene', 'map'); }
        break;
      case 'hire': { const o = s.tavern[+arg]; const r = G.Officer.hire(s, +arg); res(r); if (r.ok) { G.Sfx.play('up'); H.toast(`${o.name}을(를) 고용했어요 (−${H.num(r.fee)}💰). [함대] 탭에서 직책에 배치하세요`); } break; }
      case 'assign': { const [i, post] = String(arg).split(':'); const o = s.roster[+i]; const r = G.Officer.assign(s, +i, post); res(r); if (r.ok) H.toast(`${G.Officer.post(post).icon} ${o.name}을(를) ${G.Officer.post(post).name}로 배치했어요`); break; }
      case 'unassign': res(G.Officer.unassign(s, arg)); break;
      case 'dismiss': {
        const o = s.roster[+arg];
        if (o) {
          v.dismissTarget = o;
          H.modal(`<h2>동료 해임</h2><p>${H.esc(o.name)}을(를) 해임할까요?</p>
            <button class="btn red" data-act="dismiss-yes">해임</button>`, '취소');
        }
        break;
      }
      case 'dismiss-yes': {
        const i = s.roster.indexOf(v.dismissTarget);
        v.dismissTarget = null;
        H.closeModal();
        if (i >= 0) { G.Officer.dismiss(s, i); this.save(); H.toast('동료를 해임했어요'); }
        break;
      }
      case 'fire': res(G.Officer.unassign(s, arg)); break;
      case 'regatta-start':
        H.toast(G.Regatta.begin(s, arg) ? '기록전 출발! 지정한 화물을 직접 운송해 판매하세요.' : '닝보에 정박한 상태에서 기록전을 시작하세요.');
        break;
      case 'regatta-cancel':
        if (G.Regatta.cancel()) H.toast('기록전을 중단했어요.');
        break;
      case 'rank-open': if (!G.Preview) H.rankModal(s, arg === 'battle' ? 'battle' : 'trade'); break;
      case 'fame-rank': if (!G.Preview) H.fameModal(s); break;
      case 'craft-open': {
        if (v.scene !== 'town' || this.inputBlocked() || !G.Town.canEnter(s) || G.Sim.dockPort(s) !== G.Town.port) return;
        const station = G.Town.stations.find(p => p.action === 'craft-open' && p.arg === arg);
        if (!G.Town.near(station)) return;
        v.craft = { port: G.Town.port, type: arg };
        this.showPanel('craft');
        return;
      }
      case 'craft-start':
      case 'craft-collect': {
        if (v.panel !== 'craft') return;
        const { port, type } = v.craft, now = G.Market.now();
        const r = a === 'craft-start' ? G.Craft.start(s, port, type, arg, now) : G.Craft.collect(s, port, type, Number(arg), now);
        res(r);
        if (r.ok) {
          if (a === 'craft-start') H.toast('제작을 맡겼어요');
          else {
            G.Sfx.play('coin');
            H.toast(`${r.quality ? '고급 ' : ''}${G.DATA.goodById[r.good].name} ${r.qty}개를 화물칸에 실었어요`);
          }
        }
        break;
      }
      case 'nick': { const v = window.prompt('랭킹에 보일 이름 (1~12자)', s.nick || G.Cloud.nick(s)); if (v != null) { const n = v.replace(/\s+/g, ' ').trim().slice(0, 12); s.nick = n; this.save(true); H.toast(n ? `이름을 "${n}"(으)로 바꿨어요` : '기본 이름으로 돌렸어요'); } break; }
      case 'town-tavern':
        if (s.quest < G.BAL.officer.afterQuest) { H.toast('첫 목표를 마치면 주점이 열려요.'); return; }
        this.act('tavern');
        return;
      case 'tavern':
        if (s.quest >= G.BAL.officer.afterQuest && !s.exp) { this.rememberLayer(); G.Tavern.open(this); }
        break;
      case 'tavern-close': this.closeLayer(); return;
      case 'reroll': { const r = G.Officer.reroll(s); res(r); if (r.ok) { G.Sfx.play('up'); G.Tavern.enter(); } break; }
      case 'cloud-load': {
        if (G.Preview) return;
        const candidate = v.cloudCandidate;
        v.cloudCandidate = null;
        H.closeModal();
        if (candidate && candidate.user === G.Cloud.user) {
          const modeChanged = this.s.settings.manual !== candidate.state.settings.manual;
          this.s = candidate.state;
          if (modeChanged) { this.clearLayers(); v.scene = 'sail'; v.edit = v.selected = null; }
          v.fleetReport = null;
          v.events = []; v.retirements = []; v.eventsRead = 0;
          G.Sfx.on = this.s.settings.sound !== false;
          this.grantOffline(G.Sim.elapsed(this.s, Date.now()));
          this.save();
          H.toast('클라우드 저장을 불러왔어요');
        }
        break;
      }
      case 'cloud-push': if (G.Preview) return; if (v.cloudCandidate) { this.offerCloudLoad(); break; } G.Cloud.push(s, true).then(ok => H.toast(ok ? '클라우드에 저장했어요' : '클라우드 저장 실패: ' + (G.Cloud.err || '연결 안 됨'))); break;
      case 'cloud-google': if (G.Preview) return; G.Cloud.linkGoogle().then(r => H.toast(r.ok ? (r.switched ? '그 구글 계정으로 들어갔어요' : '구글 계정을 연결했어요. 다른 기기에서도 이어서 할 수 있어요') : '연결 실패: ' + r.reason)); break;
      case 'contract-take': {
        const contract = s.contracts[+arg];
        if (!contract || contract.left <= 0 || (H.trigger && H.trigger.dataset.offer !== H.contractKey(contract))) {
          H.toast('계약 목록이 바뀌었어요. 게시판을 다시 확인하세요');
          break;
        }
        const r = G.Trade.contractTake(s, +arg); res(r); if (r.ok) { G.Sfx.play('up'); if (s.settings.manual) { this.act('contract-route'); break; } const R = G.Trade.contractRoute(s); if (R && R.join() !== s.voyage.route.join()) { this.act('scene', 'map'); v.edit = R; H.toast('계약을 이루는 항로를 편집란에 넣었어요. 저장하면 출항해요'); } else H.toast('지금 항로로 배달할 수 있어요'); this.save(); } break; }
      case 'contract-route': { if (s.settings.manual && s.contract) { v.selected = s.contract.port; this.act('scene', 'map'); break; } const R = G.Trade.contractRoute(s); if (R) { this.act('scene', 'map'); v.edit = R; } break; }
      case 'contract-drop':
        if (s.contract?.left > 0) { G.Trade.contractDrop(s); H.toast('계약을 포기했어요'); this.save(); }
        break;
      case 'route-save':
        if (s.voyage.pirate || s.voyage.pirateDelay > 0) { H.toast('해적 조우 처리가 끝난 뒤 항로를 바꿀 수 있어요'); break; }
        if (v.edit && G.Sim.setRoute(s, v.edit)) {
          v.edit = null; H.toast('새 항로로 출항합니다');
          if (s.settings.manual) this.save();
          else this.act('scene', 'sail');
        }
        else H.toast('항구를 2곳 이상, 같은 항구가 연달아 오지 않게');
        break;
      case 'exp-lv': { // 위험도 고르기 (arg = 'zone:±1')
        const [z, dl] = arg.split(':'), max = G.Exp.maxLv(s, z);
        v.expLv[z] = Math.max(1, Math.min(max, (v.expLv[z] || max) + Number(dl)));
        break;
      }
      case 'pirate-pass':
        if (s.voyage.pirate && !s.voyage.pirate.fighting) {
          this.pirateNotice(G.Sim.passPirate(s));
          this.save();
        }
        break;
      case 'pirate-fight': {
        const p = s.voyage.pirate;
        if (!p || p.fighting || s.exp) break;
        const zone = 'pirate_sea', lv = Math.max(1, G.Exp.maxLv(s, zone) - 2 + p.threat);
        this.act('exp-start', `${zone}:${lv}`);
        if (s.exp) { p.fighting = true; this.save(); }
        break;
      }
      case 'pirate-mode':
        s.settings.pirateMode = s.settings.pirateMode === 'auto' ? 'alert' : 'auto';
        if (s.settings.pirateMode === 'auto' && s.voyage.pirate && !s.voyage.pirate.fighting) this.pirateNotice(G.Sim.passPirate(s));
        this.save();
        break;
      case 'exp-back-trade': H.closeModal(); v.paused = false; v.battleReturned = false; this.act('scene', 'town'); return;
      case 'exp-again': H.closeModal(); v.paused = false; v.battleReturned = false; this.act('exp-start', arg); return;
      case 'practice-port':
        H.closeModal();
        this.clearLayers();
        v.scene = 'sail';
        break;
      case 'practice-retry':
        H.closeModal();
        // fall through
      case 'exp-practice':
        if (G.Exp.startPractice(s)) {
          this.clearLayers();
          G.Input.reset();
        }
        break;
      case 'exp-start': {
        if (s.exp) break;
        const [z, lv] = arg.split(':');
        v.edit = null; G.Input.reset();
        G.Exp.start(s, z, Number(lv), false, { firstEncounter: true });
        if (s.exp) { this.clearLayers(); G.Input.reset(); this.save(); }
        break;
      }
      case 'pause': // 원정 멈춤 창: 계속 / 귀환
        if (!s.exp || v.paused) break;
        if (H.$('modal').classList.contains('on')) { v.paused = true; v.reopenPause = true; break; }
        v.paused = true; G.Input.reset();
        if (s.exp.practice) {
          H.modal('<h2>훈련 일시 정지</h2><div class="btns"><button class="btn gray" data-act="retreat">훈련 종료</button></div>', '계속');
          break;
        }
        H.modal(`<h2>⏸ 원정 멈춤</h2><p class="muted">귀환하면 지금까지의 노획물(💰 ${s.exp.loot.gold} · 📦 ${s.exp.loot.supplies})만 가지고 돌아갑니다. 완료 보너스·다음 위험도는 기함을 격침해야 얻어요.</p>
          <div class="btns" style="justify-content:center"><button class="btn red" data-act="retreat" style="min-width:110px">⚓ 귀환</button></div>`, '▶ 계속');
        break;
      case 'retreat': if (s.exp) { H.closeModal(); v.paused = false; this.endExpedition('retreat'); } break;
      case 'gear': {
        if (!H.atYard(s, v) || typeof arg !== 'string') break;
        const id = arg.split('-')[1], q = G.Gear.quote(s,id);
        const high = q?.tier === 5 && arg === 'make-' + id + '-5';
        if (high && !window.confirm(G.Gear.names[id] + ' +5 강화 (성공 ' + q.chance + '% / 파괴 ' + (100-q.chance) + '%)\n' +
          q.gold + 'G, 금속 공예품 ' + q.metal + ', 건어물 1, 별조각 ' + q.shards + ' 소모. 실패하면 이 함포만 사라지고 별조각 1을 회수합니다. 다른 보유 함포는 그대로 남습니다. ' +
          (s.gear.equipped === id ? '기본포로 돌아갑니다.' : '현재 장착한 함포는 바뀌지 않습니다.') + '\n한 번 시도할까요?')) break;
        const result = G.Gear.act(s, G.Town.port, arg, high);
        if (result) { this.save(); H.toast(result); }
        else H.toast('입항 상태와 재료를 확인하세요.');
        break;
      }
      case 'upgrade': {
        const t0 = G.DATA.shipTier(s), r = G.State.upgradeShip(s, arg); res(r);
        if (r && r.ok) {
          const t1 = G.DATA.shipTier(s), T = G.DATA.shipTiers[t1];
          if (t1 > t0) { // 개장: 배 급수가 오르면 축하 창
            G.Sfx.play('win');
            H.modal(`<h2>⚓ ${T.name}(으)로 개장!</h2><p>${T.desc}</p><p class="muted">근해 지도와 원정에서 배 모습이 바뀌었어요${G.DATA.shipTiers[t1 + 1] ? ` · 다음: ${G.DATA.shipTiers[t1 + 1].name} (강화 합 ${G.DATA.shipTiers[t1 + 1].at})` : ''}</p>`);
          } else { G.Sfx.play('up'); H.toast(`${G.DATA.upgrades.find(u => u.id === arg).name} ${s.ship[arg]}단계!`); }
        }
        break;
      }
      case 'reset':
        H.modal(`<h2>처음부터 다시?</h2><p class="muted">금화·선원·강화·위험도 기록이 모두 지워지고 되돌릴 수 없어요.</p>
          <div class="btns" style="justify-content:center"><button class="btn red" data-act="reset-yes">지우고 새로 시작</button></div>`, '취소');
        break;
      case 'reset-yes':
        G.Regatta?.cancel();
        H.closeModal(); this.s = G.State.create(Date.now()); v.scene = 'sail'; v.offline = null; v.fleetReport = null; v.edit = null; v.expLv = {}; this.clearLayers(); G.Render.cam = null; G.Deck.enter(); v.selected = null; v.events = []; v.retirements = []; v.eventsRead = 0; v.paused = false; G.Sfx.on = true;
        this.save(); H.toast('새 항해를 시작합니다');
        break;
      case 'sound': s.settings = s.settings || {}; s.settings.sound = s.settings.sound === false; G.Sfx.on = s.settings.sound; this.save(); break;
      case 'vibrate': s.settings = s.settings || {}; s.settings.vibrate = s.settings.vibrate === false; this.save(); break;
      case 'quiet': s.settings = s.settings || {}; s.settings.quiet = !s.settings.quiet; if (s.settings.quiet) v.flot = null; this.save(); break;
      case 'auto-sail': s.settings = s.settings || {}; s.settings.autoSail = !s.settings.autoSail; this.save(); break;
      case 'modal-close':
        if (v.market) v.market.pending = null;
        if (H.$('modal-box').querySelector('[data-act="cloud-load"]')) {
          const candidate = v.cloudCandidate;
          v.cloudCandidate = null;
          if (candidate && !candidate.review) this.save(true);
        }
        H.closeModal();
        if (v.battleReturned) {
          v.battleReturned = false;
          H.restoreFocus(H.$('port-actions').querySelector('[data-arg="more"]'));
        }
        v.paused = !!v.reopenPause; this.last = performance.now();
        if (v.queue && v.queue.length) { H.modal(v.queue.shift(), '좋아요'); break; } // 밀린 창 (예: 오프라인 보상 뒤 새 소식)
        if (v.reopenPause) { v.reopenPause = false; v.paused = false; this.act('pause'); }
        this.offerCloudLoad();
        if (s.exp && !this.inputBlocked()) H.$('cv').focus({ preventScroll: true });
        break;
      case 'save-now':
        this.save(true);
        H.toast('이 기기에 저장했어요');
        break;
      case 'cloud-review':
        if (G.Preview) return;
        this.onCloudUser(true);
        break;
      case 'goal': this.showPanel('goal'); return;
      case 'goal-claim': {
        const r = G.Quest.claim(s);
        if (r.ok) { G.Sfx.play('up'); H.toast(`목표 보상 +${r.reward.gold}💰 +${r.reward.supplies}📦`); this.save(); }
        break;
      }
      case 'goal-go': {
        const c = G.Quest.current(s);
        if (!c || c.ready) break;
        if (G.Quest.list[c.i]?.id === 'route' && !s.settings.manual) { this.act('route-edit'); return; }
        if (c.tab && c.tab !== 'map') { this.showPanel(c.tab === 'voyage' ? 'expedition' : c.tab); return; }
        this.act('scene', 'map');
        if (!c.tab && !v.flot) v.flotIn = Math.min(v.flotIn ?? 3, 3);
        break;
      }
    }
    H.slow(this.s, v);
  },
};

window.addEventListener('DOMContentLoaded', () => G.Storage.restore().then(() => G.App.boot()));
