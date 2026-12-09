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
        if (!u) { this.auth.signInAnonymously().catch(e => { this.err = e.code || String(e); }); return; }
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
      return true;
    } catch (e) { this.err = e.code || String(e); return false; }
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
