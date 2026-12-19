// 로컬 기록전: 실시간 유저 랭킹이 아니라 정해진 NPC 기록과 경쟁한다.
var G = globalThis.G = globalThis.G || {};
G.Regatta = {
  key: 'sail-regatta.v1',
  home: 'ningbo',
  maxSeconds: 300,
  units: 3,
  courses: {
    nagasaki: { port: 'nagasaki', out: 'silk', back: 'lacquer', ghost: 110 },
    quanzhou: { port: 'quanzhou', out: 'licorice', back: 'porcelain', ghost: 95 },
  },
  load() {
    try {
      const result = JSON.parse(G.Storage.get(G.Storage.KEY + '.' + this.key));
      const scores = {};
      for (const p of Object.keys(this.courses)) {
        const best = result?.scores?.[p];
        if (Number.isFinite(best) && best > 0 && best <= this.maxSeconds) scores[p] = best;
      }
      const a = result?.active;
      const active = a && Object.hasOwn(this.courses, a.port) && Number.isFinite(a.start)
        && Number.isSafeInteger(a.startTrip) && (a.phase === 0 || a.phase === 1)
        && Number.isSafeInteger(a.count) && a.count >= 0 && a.count < this.units
        && (a.saleTrip == null || Number.isSafeInteger(a.saleTrip)) ? a : null;
      return { scores, active };
    } catch { return { scores: {}, active: null }; }
  },
  current(active = this.load().active, now = Date.now()) {
    return active && now >= active.start && now - active.start <= this.maxSeconds * 1000 ? active : null;
  },
  save(o) { G.Storage.set(G.Storage.KEY + '.' + this.key, JSON.stringify(o)); },
  begin(s, course, now = Date.now()) {
    if (!Object.hasOwn(this.courses, course) || s.exp || !s.settings?.manual || !s.voyage?.docked
      || s.voyage.sailing || G.Sim.dockPort(s) !== this.home) return false;
    const o = this.load();
    if (this.current(o.active, now)) return false;
    o.active = { port: course, start: now, startTrip: s.voyage.tripId || 0, saleTrip: null, phase: 0, count: 0 };
    this.save(o);
    return true;
  },
  cancel() {
    const o = this.load();
    if (!o.active) return false;
    o.active = null;
    this.save(o);
    return true;
  },
  onSale(s, info) {
    const o = this.load(), a = o.active;
    if (!a) return null;
    const now = info.now;
    if (!Number.isFinite(now) || now < a.start) return null;
    const elapsed = Math.max(1, Math.ceil((now - a.start) / 1000));
    if (elapsed > this.maxSeconds) { this.cancel(); return null; }
    const c = this.courses[a.port], v = s.voyage;
    const from = a.phase ? c.port : this.home, to = a.phase ? this.home : c.port;
    const good = a.phase ? c.back : c.out;
    const trip = v.tripId;
    if (!v.docked || v.sailing || !Number.isSafeInteger(trip) || trip <= a.startTrip || v.lastTrip?.from !== from
      || v.lastTrip?.port !== to || info.port !== to || info.good !== good || !(info.profit > 0)) return null;
    if (a.saleTrip !== trip) { a.count = 0; a.saleTrip = trip; }
    if (!(info.transported > 0)) return null;
    let carried = info.transported, local = 0;
    for (const lot of info.soldLots || []) {
      const n = Math.min(carried, lot.qty);
      if (lot.port === from) local += n;
      carried -= n;
      if (!carried) break;
    }
    a.count += local;
    if (a.count >= this.units) {
      a.count = 0;
      a.startTrip = trip;
      if (!a.phase) a.phase = 1;
      else {
        const best = o.scores[c.port] || Infinity;
        o.scores[c.port] = Math.min(best, elapsed);
        o.active = null;
        this.save(o);
        return { finished: true, elapsed, beat: elapsed <= c.ghost, improved: elapsed < best };
      }
    }
    this.save(o);
    return null;
  },
};
