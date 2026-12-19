// 선원 3D 캐릭터(Kenney Mini Characters, CC0)를 쿼터뷰로 찍어 2D 그림으로 씀. 게임은 2D 그대로, 이 파일만 three.js 사용
// 선원마다 o.look 번호로 머리 모델 × 몸 모델을 섞고, 피부·머리색·옷색(시대풍)을 다시 칠하고, 모자(삼각모·밀짚·터번·두건)·수염·안대를 붙임
// 나이: 38세부터 머리가 세고, 55세부터 허리가 굽음. 2026-12-09
import * as THREE from '../vendor/three/three.module.min.js';
import { GLTFLoader } from '../vendor/three/GLTFLoader.js';

const G = globalThis.G = globalThis.G || {};
const DIR = 'assets/kenney/crew/';
// 현대풍 모자·안경이 없는 머리, 몸은 옷을 다시 칠하므로 거의 다 씀
const HEADS = ['female-a', 'female-b', 'female-c', 'female-d', 'female-e', 'female-f', 'male-b', 'male-d', 'male-f', 'male-g', 'raider'];
const BODIES = ['male-a', 'male-b', 'male-c', 'male-d', 'male-e', 'male-f', 'male-g', 'raider', 'worker', 'female-b', 'female-c', 'female-d', 'female-e', 'female-f'];
const SKIN = ['#f3d2b0', '#e0b48a', '#c18b5e', '#8a5a3a'];
const HAIRC = ['#1b1510', '#3b2414', '#6b3e1e', '#a8642a', '#c9a050', '#5a1e14'];
// 시대풍 옷: [윗옷, 조끼·외투, 바지, 신발]
const OUTFIT = [
  ['#e8dcc0', '#7a2a2a', '#4a3a2a', '#2a1e14'], // 리넨 셔츠 + 붉은 조끼
  ['#d8cfb8', '#2a3a5a', '#5a4a36', '#1e1a16'], // 남색 외투
  ['#c9b894', '#3a5a3a', '#3a3a3a', '#2a1e14'], // 초록 조끼
  ['#e4e0d4', '#6a4a8a', '#4a4040', '#1e1a16'], // 보라 비단 (동방 상인)
  ['#b8a07a', '#8a6a2a', '#5a3e26', '#2a1e14'], // 가죽 조끼
  ['#e8e0c8', '#3a3a3a', '#2e2e34', '#141414'], // 검은 외투 (항해사풍)
];
const HATC = ['#2a2420', '#3a2a1a', '#d8c690', '#e8e0d0', '#9a2a2a'];

const hex = h => new THREE.Color(h);
const mix = (a, b, k) => a.clone().lerp(b, k);

const C3 = G.Crew3D = {
  ready: false, failed: false, cache: new Map(), parts: {}, loading: {},
  init() {
    if (this._init) return; this._init = true;
    try {
      const R = this.R = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      R.outputColorSpace = THREE.SRGBColorSpace;
      this.scene = new THREE.Scene();
      this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x4a3020, 1.9));
      const dl = new THREE.DirectionalLight(0xffffff, 2.0); dl.position.set(2, 5, 4); this.scene.add(dl);
      this.cam = new THREE.OrthographicCamera(-0.55, 0.55, 0.7, -0.62, 0.1, 50);
      this.cam.position.set(5, 4.08 + 0.5, 5); this.cam.lookAt(0, 0.5, 0); // 2:1 쿼터뷰(주점 바닥과 같은 각도)
      this.loader = new GLTFLoader();
      this.loader.loadAsync(DIR + 'anim.glb').then(g => { this.clips = {}; g.animations.forEach(a => { this.clips[a.name] = a; }); this.ready = true; })
        .catch(() => { this.failed = true; });
    } catch (e) { this.failed = true; }
  },
  part(name) { // GLB 하나 불러오기 (한 번만)
    if (this.parts[name]) return this.parts[name];
    if (!this.loading[name]) this.loading[name] = this.loader.loadAsync(DIR + name + '.glb').then(g => { this.parts[name] = g.scene; }).catch(() => { this.parts[name] = null; });
    return null;
  },

  // 선원 생김새 → 3D 설정
  spec(o) {
    const L = o.look || {}, age = o.age || 25;
    return {
      head: HEADS[((L.hair || 0) * 3 + (L.eyes || 0) + (L.skin || 0)) % HEADS.length],
      body: BODIES[((L.body || 0) * 3 + (L.build || 0)) % BODIES.length],
      skin: hex(SKIN[L.skin || 0]),
      hair: mix(hex(HAIRC[L.hc || 0]), hex('#e4e4e8'), Math.max(0, Math.min(1, (age - 38) / 24))),
      outfit: OUTFIT[(L.body || 0) % OUTFIT.length].map(hex),
      hat: L.hat || 0, hatc: hex(HATC[((L.body || 0) + (L.hc || 0)) % HATC.length]),
      beard: L.beard || 0, patch: L.eyes === 2 && L.beard === 3,
      stoop: Math.max(0, Math.min(0.35, (age - 55) / 30)), bald: age >= 45 && (L.hair || 0) === 0, wide: [0.94, 1, 1.08][L.build || 0],
    };
  },

  // 메시를 면마다 색칠(버텍스 컬러)로 바꿈: 팔레트 칸(uv)별 역할을 보고 피부·머리·옷 색을 새로 칠함
  paint(mesh, role, sp, tex) {
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const uv = g.attributes.uv, pos = g.attributes.position, n = pos.count, cols = new Float32Array(n * 3);
    const cell = i => Math.floor(uv.getX(i) * 16) + ',' + Math.floor(uv.getY(i) * 4);
    const px = i => { const x = Math.min(511, Math.floor(uv.getX(i) * 512)), y = Math.min(511, Math.floor(uv.getY(i) * 512)), k = (y * 512 + x) * 4; return new THREE.Color().setRGB(tex[k] / 255, tex[k + 1] / 255, tex[k + 2] / 255, THREE.SRGBColorSpace); };
    // 칸별 면적·높이
    const st = {}; let ymin = 1e9, ymax = -1e9;
    for (let i = 0; i < n; i++) { const y = pos.getY(i); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
    const tri = [];
    for (let i = 0; i < n; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, i), b = new THREE.Vector3().fromBufferAttribute(pos, i + 1), c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
      const area = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2, k = cell(i), cy = (a.y + b.y + c.y) / 3, cz = (a.z + b.z + c.z) / 3;
      tri.push({ k, area, cy, cz, col: px(i) });
      const s = st[k] || (st[k] = { area: 0, y: 0 }); s.area += area; s.y += cy * area;
    }
    const keys = Object.keys(st); keys.forEach(k => { st[k].y /= st[k].area; });
    const lum = c => 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
    const isSkinCol = c => { const hsl = {}; c.getHSL(hsl); return hsl.h > 0.02 && hsl.h < 0.11 && hsl.s > 0.3 && hsl.l > 0.25 && hsl.l < 0.85; };
    const skinKey = sp._skinKey;
    const H = ymax - ymin;
    const out = tri.map(t => {
      if (role === 'head' && t.cy > ymin + H * 0.64 && !(sp.bald && t.k === skinKey)) return sp.hair; // 정수리는 머리카락
      if (t.k === skinKey) return sp.skin;
      if (role === 'head') {
        const small = t.area < 0.0009, high = t.cy > ymin + H * 0.58, back = t.cz < -0.05;
        if (!small && (high || back || lum(t.col) > 0.12)) return sp.hair; // 머리카락 (작은 면은 눈·입이라 그대로)
        return t.col;
      }
      // 몸: 높이로 윗옷·조끼·바지·신발
      if (isSkinCol(t.col) && st[t.k].area < 0.02) return sp.skin; // 손
      const f = (t.cy - ymin) / H, O = sp.outfit, rank = keys.filter(k => k !== skinKey).sort((p, q) => st[q].y - st[p].y).indexOf(t.k);
      if (f < 0.1) return O[3];
      if (f < 0.42) return O[2];
      return rank % 2 ? O[1] : O[0];
    });
    out.forEach((c, j) => { for (let v = 0; v < 3; v++) { cols[(j * 3 + v) * 3] = c.r; cols[(j * 3 + v) * 3 + 1] = c.g; cols[(j * 3 + v) * 3 + 2] = c.b; } });
    const lin = new Float32Array(cols.length); // vertex color는 선형 공간
    for (let i = 0; i < cols.length; i += 3) { const c = new THREE.Color().setRGB(cols[i], cols[i + 1], cols[i + 2]); lin[i] = c.r; lin[i + 1] = c.g; lin[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(lin, 3)); g.deleteAttribute('uv');
    mesh.geometry = g; mesh.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  },

  texData() {
    if (this._tex) return this._tex;
    if (!this._texImg) { this._texImg = new Image(); this._texImg.src = DIR + 'Textures/colormap.png'; }
    if (!this._texImg.complete || !this._texImg.naturalWidth) return null;
    const cv = document.createElement('canvas'); cv.width = cv.height = 512; const c = cv.getContext('2d'); c.drawImage(this._texImg, 0, 0);
    return (this._tex = c.getImageData(0, 0, 512, 512).data);
  },

  // 선원 한 명의 3D 모형 만들기 (재료가 아직이면 null)
  build(o) {
    const sp = this.spec(o), hb = this.part(sp.head), bb = this.part(sp.body), tex = this.texData();
    if (!hb || !bb || !tex || !this.clips) return null;
    const { clone } = THREE.SkeletonUtils || {};
    const root = this.cloneSkinned(bb);
    let body, head, headSrc;
    root.traverse(m => { if (m.isSkinnedMesh && m.name === 'body-mesh') body = m; if (m.isSkinnedMesh && m.name === 'head-mesh') head = m; });
    hb.traverse(m => { if (m.isSkinnedMesh && m.name === 'head-mesh') headSrc = m; });
    if (!body || !head || !headSrc) return null;
    head.geometry = headSrc.geometry; // 다른 모델의 머리를 같은 뼈대에 (리그가 같음)
    // 피부 칸 = 머리 메시에서 가장 넓은 칸
    { const g = headSrc.geometry, uv = g.attributes.uv, idx = g.index, area = {};
      const pos = g.attributes.position, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
      const cnt = idx ? idx.count : pos.count;
      for (let t = 0; t < cnt; t += 3) {
        const i0 = idx ? idx.getX(t) : t, i1 = idx ? idx.getX(t + 1) : t + 1, i2 = idx ? idx.getX(t + 2) : t + 2;
        A.fromBufferAttribute(pos, i0); B.fromBufferAttribute(pos, i1); C.fromBufferAttribute(pos, i2);
        const k = Math.floor(uv.getX(i0) * 16) + ',' + Math.floor(uv.getY(i0) * 4);
        area[k] = (area[k] || 0) + B.sub(A).cross(C.sub(A)).length() / 2;
      }
      // 피부 칸 = 피부색으로 보이는 칸 중 머리에서 가장 넓은 칸 (머리카락이 더 넓을 수 있어서 색으로 거름)
      const colOf = k => { const [x, y] = k.split(',').map(Number), i = ((y * 128 + 64) * 512 + x * 32 + 16) * 4; return new THREE.Color().setRGB(tex[i] / 255, tex[i + 1] / 255, tex[i + 2] / 255, THREE.SRGBColorSpace); };
      const skinish = k => { const h = {}; colOf(k).getHSL(h); return h.h > 0.02 && h.h < 0.12 && h.s > 0.35 && h.l > 0.3 && h.l < 0.85; };
      const ks = Object.keys(area).sort((p, q) => area[q] - area[p]);
      // 같은 모델의 몸(손)에도 있는 칸이 진짜 피부 (주황 머리 등과 구분)
      let srcBody = null; hb.traverse(m => { if (m.isSkinnedMesh && m.name === 'body-mesh') srcBody = m; });
      const inBody = new Set(); if (srcBody) { const u2 = srcBody.geometry.attributes.uv; for (let i = 0; i < u2.count; i++) inBody.add(Math.floor(u2.getX(i) * 16) + ',' + Math.floor(u2.getY(i) * 4)); }
      sp._skinKey = ks.find(k => skinish(k) && inBody.has(k)) || ks.find(skinish) || ks[0]; }
    this.paint(head, 'head', sp, tex); this.paint(body, 'body', sp, tex);
    root.scale.set(sp.wide, 1, sp.wide);
    // 모자·수염·안대: 머리 뼈에 붙임
    let headBone = null, torso = null; root.traverse(n => { if (n.name === 'head' && !n.isMesh) headBone = n; if (n.name === 'torso' && !n.isMesh) torso = n; });
    root.updateMatrixWorld(true);
    if (headBone) {
      head.geometry.computeBoundingBox(); const bb3 = head.geometry.boundingBox, hp = new THREE.Vector3(); headBone.getWorldPosition(hp);
      const top = bb3.max.y - hp.y, w = (bb3.max.x - bb3.min.x) / 2 * 0.72, fz = bb3.max.z - hp.z, cy = (bb3.min.y + bb3.max.y) / 2 - hp.y;
      const add = (geo, col, x, y, z, rx, ry, rz) => { const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: col, flatShading: true })); m.position.set(x, y, z); m.rotation.set(rx || 0, ry || 0, rz || 0); headBone.add(m); return m; };
      if (sp.hat === 1) { // 삼각모: 낮은 삼각 기둥 챙 + 둥근 꼭대기
        add(new THREE.CylinderGeometry(w * 1.5, w * 1.5, w * 0.18, 3), sp.hatc, 0, top - w * 0.05, 0, 0, Math.PI, 0);
        add(new THREE.CylinderGeometry(w * 0.75, w * 0.95, w * 0.55, 8), sp.hatc, 0, top + w * 0.2, 0);
      } else if (sp.hat === 2) { // 밀짚 삿갓
        add(new THREE.ConeGeometry(w * 1.75, w * 0.8, 10), hex('#d8c690'), 0, top + w * 0.25, 0);
      } else if (sp.hat === 3) { // 터번
        add(new THREE.SphereGeometry(w * 1.05, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), hex('#e8e0d0'), 0, top - w * 0.35, 0).scale.set(1, 0.9, 1);
        add(new THREE.TorusGeometry(w * 0.98, w * 0.16, 6, 12), hex('#d8cfb8'), 0, top - w * 0.3, 0, Math.PI / 2);
        add(new THREE.SphereGeometry(w * 0.14, 6, 4), hex('#c0392b'), 0, top - w * 0.15, fz * 0.95);
      } else if (sp.hat === 4) { // 두건
        add(new THREE.SphereGeometry(w * 1.04, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), sp.hatc.equals(hex(HATC[2])) ? hex('#9a2a2a') : sp.hatc, 0, top - w * 0.42, 0).scale.set(1, 0.85, 1.05);
        add(new THREE.BoxGeometry(w * 0.3, w * 0.45, w * 0.12), hex('#9a2a2a'), w * 0.25, top - w * 0.6, -w * 1.0, 0.4);
      }
      if (sp.beard >= 2) { const bh = w * (sp.beard === 3 ? 0.7 : 0.4); add(new THREE.BoxGeometry(w * 1.1, bh, w * 0.3), sp.hair, 0, bb3.min.y - hp.y - bh * 0.35, fz - w * 0.12); }
      else if (sp.beard === 1) add(new THREE.BoxGeometry(w * 0.7, w * 0.12, w * 0.1), sp.hair, 0, cy - w * 0.2, fz + w * 0.02);
      if (sp.patch) add(new THREE.BoxGeometry(w * 0.4, w * 0.36, w * 0.06), hex('#141010'), w * 0.42, cy + w * 0.05, fz + w * 0.03);
    }
    const mixer = new THREE.AnimationMixer(root);
    return { root, mixer, torso, stoop: sp.stoop, act: {} };
  },
  cloneSkinned(src) { // SkeletonUtils.clone 대신 간단 복제: 뼈 이름으로 다시 연결
    const clone = src.clone(true), map = {}; clone.traverse(n => { map[n.name] = n; });
    const srcMeshes = [], cloneMeshes = []; src.traverse(n => { if (n.isSkinnedMesh) srcMeshes.push(n); }); clone.traverse(n => { if (n.isSkinnedMesh) cloneMeshes.push(n); });
    cloneMeshes.forEach((m, i) => { const sk = srcMeshes[i].skeleton; m.bind(new THREE.Skeleton(sk.bones.map(b => map[b.name]), sk.boneInverses), srcMeshes[i].bindMatrix); });
    return clone;
  },

  // 그림 한 장: pose 'idle' | 'walk' | 'face', yaw(라디안, 0 = 화면 오른쪽 아래를 봄), frame 0~
  sprite(o, pose, yaw, frame) {
    if (!this._init) this.init();
    if (!this.ready) return null;
    const nf = pose === 'walk' ? 4 : 2;
    frame %= nf;
    const d8 = ((Math.round(yaw / (Math.PI / 4)) % 8) + 8) % 8, key = [o.name, o.nation, o.age >= 38 ? Math.floor(o.age / 4) : 0, JSON.stringify(o.look), pose, d8, frame].join('|');
    const hit = this.cache.get(key); if (hit) return hit;
    const mk = (o._m3 && o._m3.k === key.split('|').slice(0, 4).join('|')) ? o._m3.m : null;
    let m = mk;
    if (!m) { m = this.build(o); if (!m) return null; Object.defineProperty(o, '_m3', { value: { k: key.split('|').slice(0, 4).join('|'), m }, configurable: true, enumerable: false, writable: true }); }
    const clipName = pose === 'walk' ? 'walk' : 'idle', clip = this.clips[clipName];
    m.mixer.stopAllAction(); const ac = m.mixer.clipAction(clip); ac.reset().play();
    m.mixer.setTime(frame / nf * clip.duration);
    if (m.torso && m.stoop) m.torso.rotation.x += m.stoop;
    m.root.rotation.y = d8 * Math.PI / 4;
    const face = pose === 'face', R = this.R, Wp = face ? 132 : 200, Hp = face ? 156 : 240;
    if (this.spriteFace !== face) {
      this.spriteFace = face;
      R.setSize(Wp, Hp, false);
      if (face) { this.cam.left = -0.3; this.cam.right = 0.3; this.cam.top = 0.42; this.cam.bottom = -0.29; }
      else { this.cam.left = -0.55; this.cam.right = 0.55; this.cam.top = 0.7; this.cam.bottom = -0.62; }
      this.cam.updateProjectionMatrix();
    }
    this.scene.add(m.root); R.render(this.scene, this.cam); this.scene.remove(m.root);
    const cv = document.createElement('canvas'); cv.width = Wp; cv.height = Hp; cv.getContext('2d').drawImage(R.domElement, 0, 0);
    const fp = new THREE.Vector3(0, 0, 0).project(this.cam); cv.foot = (1 - fp.y) / 2; // 발 위치(그림 높이 비율)
    if (this.cache.size >= 600) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, cv); return cv;
  },
};
C3.init();
