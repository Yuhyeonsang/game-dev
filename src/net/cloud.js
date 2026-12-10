// 클라우드: Firebase 로그인(익명 → 구글 연결) + 클라우드 저장. 2026-12-09
// SDK는 src/vendor/firebase-*-compat.js (외부 CDN 없이). SDK가 없거나 오프라인이어도 게임은 로컬 저장으로 그대로 돈다.
// 저장 위치: Firestore saves/{uid} = { save: 직렬화 문자열, savedAt, v, at } — 보안 규칙은 firestore.rules (본인만 읽기·쓰기)
var G = globalThis.G = globalThis.G || {};

G.Cloud = {
  // 웹 앱 설정값: 공개돼도 되는 값 (접근 제어는 보안 규칙이 함)
  cfg: {
    apiKey: 'AIzaSyBV7gziNnpi2zuvRaxPfmyBZvLupYa7C6U',
    authDomain: 'game1-f1a85.firebaseapp.com',
    projectId: 'game1-f1a85',
    storageBucket: 'game1-f1a85.firebasestorage.app',
    messagingSenderId: '161258228253',
    appId: '1:161258228253:web:e42937a7cb5c0d58df14f4',
  },
  PUSH_EVERY: 60e3, // 클라우드에 올리는 최소 간격 (무료 쓰기 한도 아끼기)
  user: null, err: null, pushedAt: 0, lastPull: null,

  ok() { return !!(this.user && this.db); },

  // onUser(user): 로그인될 때마다 (처음 익명 로그인, 구글 연결 후 계정 전환 포함)
  init(onUser) {
    if (!globalThis.firebase || this.app) return false;
    try {
      this.app = firebase.initializeApp(this.cfg);
      this.auth = firebase.auth(); this.db = firebase.firestore();
      this.auth.onAuthStateChanged(u => {
        if (!u) { this.user = null; this.auth.signInAnonymously().catch(e => { this.err = e.code || String(e); }); return; }
        this.user = u; this.err = null;
        if (onUser) onUser(u);
      });
      return true;
    } catch (e) { this.err = String(e); return false; }
  },

  label() {
    const u = this.user;
    if (!u) return this.err ? `연결 안 됨 (${this.err})` : '연결 중…';
    return u.isAnonymous ? '게스트 (이 기기에만 묶임)' : `구글: ${u.email || u.displayName || '연결됨'}`;
  },

  // force: 간격 무시하고 바로
  async push(s, force) {
    if (!this.ok() || (!force && Date.now() - this.pushedAt < this.PUSH_EVERY)) return false;
    const str = G.State.serialize(s);
    if (str.length > 900000) return false; // 문서 1MB 한도
    this.pushedAt = Date.now();
    try {
      await this.db.collection('saves').doc(this.user.uid).set({ save: str, savedAt: s.savedAt || Date.now(), v: G.State.VERSION, at: firebase.firestore.FieldValue.serverTimestamp() });
      this.postRank(s);
      return true;
    } catch (e) { this.err = e.code || String(e); return false; }
  },

  // 주간 랭킹: weeks/{주 번호}/trade|battle/{uid} = { name, score, at }. 점수가 바뀐 것만 올림 (push와 같이 1분 간격)
  posted: {},
  nick(s) { return (s.nick || '').trim() || ('선장' + (this.user ? this.user.uid.slice(-4) : '')); },
  async postRank(s) {
    if (!this.ok() || !G.Rank) return false;
    const r = G.Rank.scores(s, Date.now()), name = this.nick(s);
    const jobs = ['trade', 'battle'].filter(t => r[t] > 0 && this.posted[t] !== r.k + ':' + r[t] + ':' + name).map(t =>
      this.db.collection('weeks').doc(String(r.k)).collection(t).doc(this.user.uid)
        .set({ name, score: r[t], at: firebase.firestore.FieldValue.serverTimestamp() })
        .then(() => { this.posted[t] = r.k + ':' + r[t] + ':' + name; }));
    try { await Promise.all(jobs); return true; } catch (e) { this.err = e.code || String(e); return false; }
  },
  async top(type, k, n) {
    if (!this.ok()) return null;
    try {
      const q = await this.db.collection('weeks').doc(String(k)).collection(type).orderBy('score', 'desc').limit(n || 50).get();
      return q.docs.map(d => Object.assign({ uid: d.id }, d.data()));
    } catch (e) { this.err = e.code || String(e); return null; }
  },

  fameOnline() {
    return this.ok() && !this.user.isAnonymous && globalThis.navigator?.onLine !== false;
  },

  fameSync: new Map(),
  async postFame(s, now = Date.now()) {
    if (!this.fameOnline()) return false;
    const user = this.user, uid = user.uid;
    const fame = G.Fame.clean(s.fame), tier = G.Fame.tier(fame).min;
    const name = this.nick(s).slice(0, 12);
    const signature = JSON.stringify([name, fame, tier]);
    let sync = this.fameSync.get(uid);
    if (!sync) {
      sync = { attempted: -Infinity, posted: null, busy: false };
      this.fameSync.set(uid, sync);
    }
    if (sync.posted === signature || sync.busy || now - sync.attempted < this.PUSH_EVERY) return false;
    sync.busy = true;
    sync.attempted = now;
    try {
      const ref = this.db.collection('rankings').doc(uid);
      if (sync.posted === null) {
        const old = (await ref.get({ source: 'server' })).data();
        if (old) {
          sync.posted = JSON.stringify([old.name, old.fame, old.tier]);
          const updatedAt = old.updatedAt?.toMillis?.();
          if (sync.posted === signature || (Number.isFinite(updatedAt) && now - updatedAt < this.PUSH_EVERY)) return false;
        }
      }
      if (this.user !== user || !this.fameOnline()) return false;
      await ref.set({ name, fame, tier, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      sync.posted = signature;
      return true;
    } catch {
      return false;
    } finally {
      sync.busy = false;
    }
  },

  async fameBoard() {
    if (!this.fameOnline()) return null;
    const user = this.user, ref = this.db.collection('rankings');
    try {
      const [top, own] = await Promise.all([
        ref.orderBy('fame', 'desc').limit(50).get({ source: 'server' }),
        ref.doc(user.uid).get({ source: 'server' }),
      ]);
      const rows = top.docs.map(d => ({ ...d.data(), uid: d.id }));
      const score = own.data()?.fame;
      let mine = null;
      if (Number.isInteger(score)) {
        mine = rows.length < 50 || score >= rows.at(-1).fame
          ? rows.filter(row => row.fame > score).length + 1
          : await this.fameRankBelowTop(user, score);
      }
      return this.user === user && this.fameOnline() ? { rows, uid: user.uid, mine } : null;
    } catch {
      return null;
    }
  },

  // The compat Query API has no aggregate count. Count only documents ahead of this score.
  async fameRankBelowTop(user, score) {
    const token = await user.getIdToken();
    const endpoint = `https://firestore.googleapis.com/v1/projects/${this.cfg.projectId}/databases/(default)/documents:runAggregationQuery`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredAggregationQuery: {
        structuredQuery: {
          from: [{ collectionId: 'rankings' }],
          where: { fieldFilter: { field: { fieldPath: 'fame' }, op: 'GREATER_THAN', value: { integerValue: String(score) } } },
        },
        aggregations: [{ count: {}, alias: 'ahead' }],
      } }),
    });
    if (!response.ok) throw new Error('Could not count fame ranks');
    const rows = await response.json();
    const ahead = Number(rows.find(r => r.result)?.result.aggregateFields.ahead.integerValue);
    if (!Number.isSafeInteger(ahead) || ahead < 0) throw new Error('Invalid fame rank');
    return ahead + 1;
  },

  async pull() {
    if (!this.ok()) return null;
    try {
      const d = await this.db.collection('saves').doc(this.user.uid).get();
      this.lastPull = d.exists ? d.data() : null;
      return this.lastPull;
    } catch (e) { this.err = e.code || String(e); return null; }
  },

  // 구글 계정 연결: 지금 익명 계정에 구글을 붙임 (저장 그대로). 그 구글이 이미 다른 기기에서 쓰이던 계정이면 그 계정으로 로그인
  async linkGoogle() {
    if (!this.auth || !this.user) return { ok: false, reason: '아직 연결 중이에요' };
    const p = new firebase.auth.GoogleAuthProvider();
    try {
      await this.user.linkWithPopup(p);
      this.user = this.auth.currentUser;
      return { ok: true, linked: true };
    } catch (e) {
      if (e.code === 'auth/credential-already-in-use' && e.credential) {
        await this.auth.signInWithCredential(e.credential); // onAuthStateChanged → 그 계정 저장 확인
        return { ok: true, switched: true };
      }
      return { ok: false, reason: e.code || String(e) };
    }
  },
};
