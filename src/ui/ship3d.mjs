// 배 3D 모델(Kenney Pirate Kit, CC0)을 쿼터뷰로 찍어 2D 그림으로 씀 (선원 crew3d.mjs와 같은 방식)
// 48방향(7.5°)으로 찍어 부드럽게 돌고, 돛은 위로 말려 접히고(sail 0~1), 노는 양옆에서 젓는 4프레임. 찍은 그림은 캐시
// 2026-12-09 사용자: 그림 배는 예쁘지만 8방향이라 뚝뚝 끊기고 노·돛 접기가 없음 → 3D 모델을 직접 찍음
import * as THREE from '../vendor/three/three.module.min.js';
import { GLTFLoader } from '../vendor/three/GLTFLoader.js';

const G = globalThis.G = globalThis.G || {};
const DIR = 'assets/kenney/ships/';
const DIRS = 48, PX = 200; // 방향 수, 그림 크기(px)

const S3 = G.Ship3D = {
  ready: false, models: {}, loading: {}, cache: new Map(),
  init() {
    if (this.R) return;
    try {
      const R = this.R = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      R.outputColorSpace = THREE.SRGBColorSpace; R.setSize(PX, PX, false);
      this.scene = new THREE.Scene();
      this.scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x2a3a4a, 2.0));
      const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(3, 6, 2); this.scene.add(dl);
      // 2:1 쿼터뷰, 배 길이 1을 그림 너비의 절반쯤으로
      this.cam = new THREE.OrthographicCamera(-1, 1, 1.25, -0.75, 0.1, 50);
      this.cam.position.set(5, 4.08 + 0.25, 5); this.cam.lookAt(0, 0.25, 0); this.cam.updateProjectionMatrix();
      this.loader = new GLTFLoader(); this.ready = true;
    } catch (e) { this.failed = true; }
  },
  model(name) {
    if (this.models[name]) return this.models[name];
    if (!this.loading[name]) this.loading[name] = this.loader.loadAsync(DIR + name + '.glb').then(g => { this.models[name] = this.prep(g.scene); }).catch(() => { this.models[name] = null; });
    return null;
  },
  // 크기 맞추기(선체 길이 = 1), 돛·노 준비
  prep(root) {
    const box = new THREE.Box3().setFromObject(root), sz = box.getSize(new THREE.Vector3());
    const long = Math.max(sz.x, sz.z), alongZ = sz.z >= sz.x;
    const holder = new THREE.Group(), inner = new THREE.Group(); holder.add(inner); inner.add(root);
    const k = 1 / long; root.scale.setScalar(k);
    const c = box.getCenter(new THREE.Vector3()); root.position.set(-c.x * k, -box.min.y * k - 0.06, -c.z * k); // 물에 살짝 잠기게
    if (!alongZ) inner.rotation.y = Math.PI / 2; // 뱃머리가 +Z 쪽을 보게 (아래에서 방향 보정)
    holder.updateMatrixWorld(true);
    const sails = [];
    const flags = []; let big = 0, bigH = -1;
    root.traverse(n => {
      if (/^sail/.test(n.name)) { const b = new THREE.Box3().setFromObject(n); n.userData.s0 = n.scale.y; if (b.max.y > bigH) { bigH = b.max.y; big = sails.length; } sails.push(n); }
      if (/^flag/.test(n.name)) flags.push(n);
    });
    // 노: 양옆에 6자루씩 (갈색 막대)
    const oars = [], mat = new THREE.MeshLambertMaterial({ color: 0x6b4424 }), geo = new THREE.BoxGeometry(0.018, 0.018, 0.32);
    const hullW = (alongZ ? sz.x : sz.z) * k / 2;
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
      const piv = new THREE.Group(); piv.position.set(side * hullW * 0.9, 0.07, -0.28 + i * 0.1);
      const m = new THREE.Mesh(geo, mat); m.position.set(side * 0.14, -0.03, 0); m.rotation.y = Math.PI / 2; piv.add(m);
      piv.userData.side = side; holder.add(piv); oars.push(piv);
    }
    return { holder, root, sails, flags, big, oars, len: 1 };
  },
  // 화면 각도(0 = 오른쪽, 아래가 +) → 모델 방향: 쿼터뷰에서 그 각도로 보이게 바닥 방향을 되돌려 계산
  yaw(ang) {
    const sx = Math.cos(ang), sy = Math.sin(ang) * 2; // 화면 세로는 절반으로 눌려 보임
    const wx = (sx + sy) / Math.SQRT2, wz = (sy - sx) / Math.SQRT2; // 화면 오른쪽 = (1,0,-1), 아래 = (1,0,1)
    return Math.atan2(wx, wz);
  },
  // 그림 한 장: name(모델), ang(화면 각도), sail(0 접음 ~ 1 폄), oar(-1 = 노 없음, 0~3 프레임)
  // stage: 파손 단계 0 멀쩡 · 1 돛이 찢겨 기울고 깃발이 날아감 · 2 큰 돛대가 부러져 없어짐
  sprite(name, ang, sail, oar, stage) {
    stage = stage || 0;
    if (!this.R) this.init(); if (!this.ready) return null;
    const m = this.model(name); if (!m) return null;
    const d = ((Math.round(ang / (Math.PI * 2 / DIRS)) % DIRS) + DIRS) % DIRS, sk = Math.round(Math.max(0, Math.min(1, sail)) * 4), of = oar < 0 ? -1 : oar % 4;
    const key = name + '|' + d + '|' + sk + '|' + of + '|' + stage, hit = this.cache.get(key); if (hit) return hit;
    m.holder.rotation.y = this.yaw(d * Math.PI * 2 / DIRS);
    m.sails.forEach((n, i) => { // 돛 말아 올리기 + 파손
      const k = 0.12 + 0.88 * sk / 4; n.scale.y = n.userData.s0 * k * (stage ? 0.85 : 1);
      n.visible = !(stage >= 2 && i === m.big);
      n.rotation.z = stage ? (i % 2 ? -1 : 1) * (stage === 1 ? 0.12 : 0.3) : 0;
    });
    m.flags.forEach(n => { n.visible = stage < 1; });
    m.oars.forEach((p, i) => { p.visible = of >= 0; if (of >= 0) { const ph = of / 4 * Math.PI * 2; p.rotation.y = p.userData.side * Math.sin(ph) * 0.45; p.rotation.z = p.userData.side * (0.25 + Math.cos(ph) * 0.18); } });
    this.scene.add(m.holder); this.R.render(this.scene, this.cam); this.scene.remove(m.holder);
    const cv = document.createElement('canvas'); cv.width = cv.height = PX; cv.getContext('2d').drawImage(this.R.domElement, 0, 0);
    const o = new THREE.Vector3(0, 0, 0).project(this.cam); cv.cx = (o.x + 1) / 2; cv.cy = (1 - o.y) / 2; // 선체 중심(물 높이)의 그림 속 위치
    cv.unit = PX / 2; // 선체 길이 1 = 그림 너비의 절반
    if (this.cache.size >= 3000) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, cv); return cv;
  },
};
S3.init();
