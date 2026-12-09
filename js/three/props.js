// Procedural low-poly 3D props (no model downloads → instant load).
// Every prop is built at unit size (~1 = radius) and scaled by the caller.

import * as THREE from 'three';

const geoCache = new Map();
const geo = (key, make) => {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
};
const matCache = new Map();
const mat = (key, opts) => {
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial(opts));
  return matCache.get(key);
};

const sphere = () => geo('sphere', () => new THREE.SphereGeometry(1, 32, 24));
const lowSphere = () => geo('lowSphere', () => new THREE.SphereGeometry(1, 16, 12));
const cyl = () => geo('cyl', () => new THREE.CylinderGeometry(1, 1, 1, 16));
const box = () => geo('box', () => new THREE.BoxGeometry(1, 1, 1));
const handleGeo = () => geo('handle', () => new THREE.TorusGeometry(1, 0.06, 8, 32, Math.PI));

function mesh(g, m, { pos = [0, 0, 0], scale = [1, 1, 1], rot = [0, 0, 0] } = {}) {
  const o = new THREE.Mesh(g, m);
  o.position.set(...pos);
  o.scale.set(...scale);
  o.rotation.set(...rot);
  return o;
}

function stemAndLeaf(group, y = 0.95) {
  group.add(mesh(cyl(), mat('stem', { color: 0x5b3a1e, roughness: 0.9 }), { pos: [0, y, 0], scale: [0.05, 0.3, 0.05], rot: [0, 0, 0.2] }));
  group.add(mesh(lowSphere(), mat('leaf', { color: 0x3fa34d, roughness: 0.6 }), { pos: [0.2, y + 0.08, 0], scale: [0.26, 0.06, 0.13], rot: [0, 0.3, -0.5] }));
}

const lathe = (key, pts, seg = 32) => geo(key, () => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg));

const MAKERS = {
  apple() {
    const g = new THREE.Group();
    g.add(mesh(sphere(), mat('apple', { color: 0xd7263d, roughness: 0.35 }), { scale: [1, 0.9, 1] }));
    stemAndLeaf(g, 0.88);
    return g;
  },
  orange() {
    const g = new THREE.Group();
    g.add(mesh(sphere(), mat('orange', { color: 0xf28c28, roughness: 0.75 })));
    g.add(mesh(lowSphere(), mat('leaf'), { pos: [0, 0.98, 0], scale: [0.12, 0.05, 0.12] }));
    return g;
  },
  pear() {
    const g = new THREE.Group();
    const pts = [[0, -0.95], [0.55, -0.85], [0.85, -0.45], [0.8, 0], [0.55, 0.35], [0.38, 0.65], [0.3, 0.85], [0, 0.95]];
    g.add(new THREE.Mesh(lathe('pear', pts), mat('pear', { color: 0xb5c935, roughness: 0.5 })));
    stemAndLeaf(g, 0.98);
    return g;
  },
  lemon() {
    const g = new THREE.Group();
    g.add(mesh(sphere(), mat('lemon', { color: 0xf5d42a, roughness: 0.6 }), { scale: [1.2, 0.85, 0.85] }));
    g.add(mesh(lowSphere(), mat('lemon'), { pos: [1.15, 0, 0], scale: [0.15, 0.12, 0.12] }));
    return g;
  },
  grapes() {
    const g = new THREE.Group();
    const m = mat('grape', { color: 0x6b2d8c, roughness: 0.25 });
    const rows = [[4, 0.5], [4, 0.2], [3, -0.1], [2, -0.4], [1, -0.68]];
    rows.forEach(([n, y], r) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r;
        const rad = n === 1 ? 0 : 0.18 + n * 0.06;
        g.add(mesh(sphere(), m, { pos: [Math.cos(a) * rad, y, Math.sin(a) * rad * 0.7], scale: [0.27, 0.29, 0.27] }));
      }
    });
    g.add(mesh(cyl(), mat('stem'), { pos: [0, 0.85, 0], scale: [0.05, 0.35, 0.05] }));
    return g;
  },
  cherry() {
    const g = new THREE.Group();
    const m = mat('cherry', { color: 0xb0122b, roughness: 0.2 });
    g.add(mesh(sphere(), m, { pos: [-0.38, -0.35, 0], scale: [0.48, 0.48, 0.48] }));
    g.add(mesh(sphere(), m, { pos: [0.4, -0.25, 0.05], scale: [0.48, 0.48, 0.48] }));
    const curve = (x) => new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, -0.1, 0), new THREE.Vector3(x * 0.4, 0.6, 0), new THREE.Vector3(0.05, 0.85, 0));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve(-0.38), 12, 0.035, 6), mat('stem')));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve(0.4), 12, 0.035, 6), mat('stem')));
    return g;
  },
  olive() {
    const g = new THREE.Group();
    g.add(mesh(sphere(), mat('olive', { color: 0x4a5a1c, roughness: 0.3 }), { scale: [0.7, 1, 0.7], rot: [0, 0, 0.5] }));
    return g;
  },
  flatbread() {
    const g = new THREE.Group();
    g.add(mesh(sphere(), mat('bread', { color: 0xd9a55b, roughness: 0.95 }), { scale: [1, 1, 0.16] }));
    const spot = mat('breadSpot', { color: 0x9c6227, roughness: 1 });
    [[0.4, 0.3], [-0.35, 0.45], [-0.2, -0.4], [0.45, -0.3], [0, 0]].forEach(([x, y]) =>
      g.add(mesh(lowSphere(), spot, { pos: [x, y, 0.13], scale: [0.12, 0.1, 0.03] }))
    );
    return g;
  },
  baguette() {
    const g = new THREE.Group();
    const cap = geo('cap', () => new THREE.CapsuleGeometry(0.32, 1.5, 8, 16));
    g.add(mesh(cap, mat('baguette', { color: 0xc98a3d, roughness: 0.85 }), { rot: [0, 0, 0.8] }));
    const cut = mat('breadSpot');
    for (let i = -1; i <= 1; i++) g.add(mesh(lowSphere(), cut, { pos: [i * 0.45 * 0.72, i * 0.45 * 0.7, 0.3], scale: [0.22, 0.06, 0.05], rot: [0, 0, 0.8 + 0.6] }));
    return g;
  },
  basket() {
    const g = new THREE.Group();
    const pts = [[0, -0.6], [0.7, -0.6], [0.95, -0.2], [1.1, 0.35], [1.12, 0.4]];
    const m = mat('basket', { color: 0xa86b32, roughness: 0.95, side: THREE.DoubleSide });
    g.add(new THREE.Mesh(lathe('basket', pts, 24), m));
    // woven bands
    const band = mat('basketBand', { color: 0x7a4a1f, roughness: 1 });
    [-0.35, -0.05, 0.25].forEach((y, i) => g.add(mesh(geo('torusB', () => new THREE.TorusGeometry(1, 0.05, 6, 32)), band, { pos: [0, y, 0], scale: [0.86 + i * 0.1, 0.86 + i * 0.1, 1], rot: [Math.PI / 2, 0, 0] })));
    g.add(mesh(geo('torusR', () => new THREE.TorusGeometry(1, 0.08, 8, 40)), band, { pos: [0, 0.4, 0], scale: [1.12, 1.12, 1], rot: [Math.PI / 2, 0, 0] }));
    g.add(mesh(handleGeo(), band, { pos: [0, 0.4, 0], scale: [1.05, 0.9, 1] }));
    return g;
  },
  bag() {
    const g = new THREE.Group();
    const kraft = mat('kraft', { color: 0xc49a6c, roughness: 0.95 });
    g.add(mesh(box(), kraft, { scale: [1.5, 1.4, 0.8] }));
    g.add(mesh(box(), mat('kraftIn', { color: 0x5c4025, roughness: 1 }), { pos: [0, 0.69, 0], scale: [1.44, 0.04, 0.74] }));
    const h = mat('kraftH', { color: 0x8a6440, roughness: 0.9 });
    g.add(mesh(handleGeo(), h, { pos: [0, 0.7, 0.35], scale: [0.4, 0.45, 1] }));
    return g;
  },
  bowl() {
    const g = new THREE.Group();
    const pts = [[0, -0.5], [0.55, -0.5], [0.95, -0.1], [1.15, 0.35], [1.1, 0.38]];
    g.add(new THREE.Mesh(lathe('bowl', pts), mat('bowl', { color: 0x2f7fbf, roughness: 0.25, side: THREE.DoubleSide })));
    return g;
  },
  teaGlass() {
    const g = new THREE.Group();
    const pts = [[0, -1], [0.55, -1], [0.62, 0.9], [0.66, 1]];
    g.add(new THREE.Mesh(lathe('glass', pts), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.28, side: THREE.DoubleSide })));
    g.add(mesh(cyl(), mat('tea', { color: 0x9a3412, roughness: 0.15, transparent: true, opacity: 0.92 }), { pos: [0, -0.15, 0], scale: [0.56, 1.6, 0.56] }));
    g.add(mesh(lowSphere(), mat('leaf'), { pos: [0.25, 0.75, 0], scale: [0.25, 0.06, 0.12], rot: [0.2, 0, 0.4] }));
    return g;
  },
  key() {
    const g = new THREE.Group();
    const gold = mat('gold', { color: 0xd4af37, metalness: 1, roughness: 0.25 });
    g.add(mesh(geo('torusK', () => new THREE.TorusGeometry(0.45, 0.13, 12, 32)), gold, { pos: [-0.8, 0, 0] }));
    g.add(mesh(cyl(), gold, { pos: [0.3, 0, 0], scale: [0.09, 1.4, 0.09], rot: [0, 0, Math.PI / 2] }));
    g.add(mesh(box(), gold, { pos: [0.75, -0.17, 0], scale: [0.12, 0.3, 0.08] }));
    g.add(mesh(box(), gold, { pos: [0.5, -0.13, 0], scale: [0.1, 0.22, 0.08] }));
    return g;
  },
  banknote() {
    const g = new THREE.Group();
    g.add(mesh(box(), mat('note', { color: 0x4f9d69, roughness: 0.8 }), { scale: [1.9, 0.9, 0.02] }));
    g.add(mesh(geo('ring2', () => new THREE.CircleGeometry(0.28, 24)), mat('noteInk', { color: 0x2c6a43, roughness: 0.8 }), { pos: [0.45, 0, 0.012] }));
    return g;
  },
};

export const PROP_KINDS = Object.keys(MAKERS);

const haloGeo = () => geo('halo', () => new THREE.RingGeometry(1.15, 1.32, 48));
const haloMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.85, depthTest: false });

export function makeProp(kind) {
  const g = (MAKERS[kind] || MAKERS.apple)();
  g.traverse((o) => {
    if (o.isMesh) o.castShadow = false;
  });
  const halo = new THREE.Mesh(haloGeo(), haloMat);
  halo.visible = false;
  halo.renderOrder = 10;
  g.userData.halo = halo;
  g.userData.kind = kind;
  const wrap = new THREE.Group();
  wrap.add(g);
  wrap.add(halo);
  wrap.userData.inner = g;
  return wrap;
}
