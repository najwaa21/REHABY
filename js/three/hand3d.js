// A 3D hand rendered from 21 landmarks: instanced spheres (joints) +
// instanced cylinders (bones) + a palm surface. Two looks:
//   'holo' — translucent teal, for the tracked real hand
//   'skin' — solid skin tone, for the mirror-therapy virtual hand / demos
// Plus `synthHand()`, a parametric hand used by the home hero and the
// mouse simulation.

import * as THREE from 'three';
import { HAND_CONNECTIONS } from '../cv/features.js';

const UP = new THREE.Vector3(0, 1, 0);
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const dir = new THREE.Vector3();
const PALM = [0, 1, 5, 9, 13, 17];
const fingerOf = (i) => (i === 0 ? -1 : Math.floor((i - 1) / 4));
const BASE_COLOR = new THREE.Color(1, 1, 1);
const HIGHLIGHT = new THREE.Color(0xfbbf24);

export class Hand3D {
  constructor(style = 'holo') {
    this.style = style;
    const skin = style === 'skin';
    this.material = new THREE.MeshStandardMaterial({
      color: skin ? 0xe0a982 : 0xf0c2dc,
      roughness: skin ? 0.55 : 0.25,
      metalness: skin ? 0.0 : 0.1,
      emissive: skin ? 0x2a0f05 : 0x7a3d6c,
      emissiveIntensity: skin ? 0.25 : 0.5,
      transparent: !skin,
      opacity: skin ? 1 : 0.82,
    });
    this.palmMat = this.material.clone();
    this.palmMat.side = THREE.DoubleSide;
    if (!skin) this.palmMat.opacity = 0.35;

    this.group = new THREE.Group();
    this.joints = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), this.material, 21);
    this.bones = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 0.9, 1, 14, 1, true), this.material, HAND_CONNECTIONS.length);
    for (const m of [this.joints, this.bones]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      for (let i = 0; i < m.count; i++) m.setColorAt(i, BASE_COLOR);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PALM.length * 3), 3));
    pg.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5]);
    this.palm = new THREE.Mesh(pg, this.palmMat);
    this.palm.frustumCulled = false;
    this.group.add(this.joints, this.bones, this.palm);
    this.group.visible = false;
    this._hl = -2;
  }

  /**
   * @param pts 21 points in THREE world coordinates
   * @param scale wrist→middle-MCP length in the same units (sets thickness)
   */
  update(pts, scale, { closed = false, highlight = -1, opacity = null } = {}) {
    this.group.visible = true;
    const r = scale * 0.085;
    for (let i = 0; i < 21; i++) {
      const tip = i % 4 === 0 && i > 0;
      const rad = i === 0 ? r * 1.3 : tip ? r * 0.85 : r * (fingerOf(i) === 0 ? 1.1 : 1);
      tmpS.setScalar(rad);
      tmpM.compose(tmpP.set(pts[i].x, pts[i].y, pts[i].z), tmpQ.identity(), tmpS);
      this.joints.setMatrixAt(i, tmpM);
    }
    HAND_CONNECTIONS.forEach(([a, b], k) => {
      const A = pts[a];
      const B = pts[b];
      dir.set(B.x - A.x, B.y - A.y, B.z - A.z);
      const len = dir.length() || 1e-6;
      tmpQ.setFromUnitVectors(UP, dir.multiplyScalar(1 / len));
      const f = fingerOf(b);
      const rad = r * (f === 0 ? 1.05 : f === 3 ? 0.85 : a === 0 || (a === 5 && b === 9) || a === 9 || a === 13 ? 0.9 : 0.95);
      tmpS.set(rad, len, rad);
      tmpM.compose(tmpP.set((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2), tmpQ, tmpS);
      this.bones.setMatrixAt(k, tmpM);
    });
    this.joints.instanceMatrix.needsUpdate = true;
    this.bones.instanceMatrix.needsUpdate = true;

    const pos = this.palm.geometry.attributes.position;
    PALM.forEach((i, k) => pos.setXYZ(k, pts[i].x, pts[i].y, pts[i].z - r * 0.2));
    pos.needsUpdate = true;
    this.palm.geometry.computeVertexNormals();

    if (highlight !== this._hl) {
      this._hl = highlight;
      for (let i = 0; i < 21; i++) this.joints.setColorAt(i, fingerOf(i) === highlight && highlight >= 0 ? HIGHLIGHT : BASE_COLOR);
      HAND_CONNECTIONS.forEach(([, b], k) => this.bones.setColorAt(k, fingerOf(b) === highlight && highlight >= 0 && b % 4 !== 1 ? HIGHLIGHT : BASE_COLOR));
      this.joints.instanceColor.needsUpdate = true;
      this.bones.instanceColor.needsUpdate = true;
    }
    const emissive = closed ? 0x15803d : this.style === 'skin' ? 0x2a0f05 : 0x7a3d6c;
    this.material.emissive.setHex(emissive);
    this.palmMat.emissive.setHex(emissive);
    if (opacity != null && this.material.transparent) this.material.opacity = opacity;
  }

  hide() {
    this.group.visible = false;
  }
}

// ---------------------------------------------------------------------------
// Parametric hand. Local space: wrist at origin, fingers along +y, palm
// facing +z (toward the viewer). Units ≈ wrist→middle-MCP = 0.88.

const FINGERS = [
  // [mcpX, mcpY, baseAngle, segment lengths]
  [0.22, 0.85, 0.1, [0.42, 0.25, 0.2]],
  [0.03, 0.88, 0.0, [0.47, 0.29, 0.21]],
  [-0.15, 0.83, -0.08, [0.43, 0.27, 0.2]],
  [-0.31, 0.74, -0.2, [0.33, 0.2, 0.18]],
];

/**
 * @param curls [thumb, index, middle, ring, pinky] in 0..1 (0 = straight)
 * @returns 21 {x,y,z} points
 */
export function synthHand(curls, spread = 1) {
  const p = new Array(21);
  p[0] = { x: 0, y: 0, z: 0 };
  // thumb
  {
    const c = curls[0];
    let pos = { x: 0.17, y: 0.22, z: 0.06 };
    p[1] = pos;
    const d0 = new THREE.Vector3(0.55, 0.8, 0.2).normalize();
    const across = new THREE.Vector3(-0.8, 0.35, 0.5).normalize();
    const lens = [0.3, 0.24, 0.2];
    lens.forEach((L, k) => {
      const d = d0.clone().lerp(across, Math.min(1, c * (0.55 + k * 0.3))).normalize();
      pos = { x: pos.x + d.x * L, y: pos.y + d.y * L, z: pos.z + d.z * L };
      p[2 + k] = pos;
    });
  }
  FINGERS.forEach(([mx, my, ang, lens], f) => {
    const c = curls[f + 1];
    const a = ang * spread * (1 - c * 0.6);
    const base = { x: mx, y: my, z: 0 };
    const idx = 5 + f * 4;
    p[idx] = base;
    const bends = [c * 1.45, c * 1.75, c * 1.15];
    let phi = 0;
    let pos = base;
    lens.forEach((L, k) => {
      phi += bends[k];
      const dx = Math.sin(a) * Math.cos(phi);
      const dy = Math.cos(a) * Math.cos(phi);
      const dz = Math.sin(phi);
      pos = { x: pos.x + dx * L, y: pos.y + dy * L, z: pos.z + dz * L };
      p[idx + 1 + k] = pos;
    });
  });
  return p;
}
