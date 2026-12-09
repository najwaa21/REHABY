// WebGL layer between the camera video and the 2D HUD canvas.
// Orthographic camera in screen pixels: (x, y) px → THREE (x, -y), so game
// code keeps thinking in screen coordinates.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Hand3D, synthHand } from './hand3d.js';
import { makeProp } from './props.js';

export class Overlay3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(-0.4, 1, 1.2);
    this.scene.add(key, new THREE.HemisphereLight(0xdff6ff, 0x1e293b, 0.6));
    this.camera = new THREE.OrthographicCamera(0, 1, 0, -1, -5000, 5000);
    this.camera.position.z = 1000;
    this.holo = new Hand3D('holo');
    this.skin = new Hand3D('skin');
    this.scene.add(this.holo.group, this.skin.group);
    this.props = new Set();
    this._pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
    this._pts2 = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  }

  resize(W, H) {
    this.W = W;
    this.H = H;
    this.renderer.setSize(W, H, false);
    Object.assign(this.camera, { left: 0, right: W, top: 0, bottom: -H });
    this.camera.updateProjectionMatrix();
  }

  spawn(kind) {
    const o = makeProp(kind);
    this.scene.add(o);
    this.props.add(o);
    return o;
  }

  remove(o) {
    if (!o) return;
    this.scene.remove(o);
    this.props.delete(o);
  }

  clearProps() {
    for (const o of this.props) this.scene.remove(o);
    this.props.clear();
  }

  /** Place a prop at screen pixel (x, y) with radius `size` px. */
  place(o, x, y, size, { rx = 0, ry = 0, rz = 0, glow = false } = {}) {
    o.position.set(x, -y, 0);
    o.scale.setScalar(size);
    o.userData.inner.rotation.set(rx, ry, rz);
    o.userData.inner.userData.halo.visible = glow;
  }

  /**
   * Draw tracked hand(s).
   * @param screenPts 21 points {x,y} in screen px + z (normalised MediaPipe depth)
   * @param depthScale px per unit of MediaPipe z (≈ displayed video width)
   */
  showTrackedHand(screenPts, depthScale, style, opts) {
    const pts = style === 'skin' ? this._pts2 : this._pts;
    for (let i = 0; i < 21; i++) {
      pts[i].x = screenPts[i].x;
      pts[i].y = -screenPts[i].y;
      pts[i].z = -(screenPts[i].z || 0) * depthScale;
    }
    const scale = Math.hypot(pts[0].x - pts[9].x, pts[0].y - pts[9].y, pts[0].z - pts[9].z);
    (style === 'skin' ? this.skin : this.holo).update(pts, scale, opts);
  }

  /** Parametric hand at a screen position (mouse simulation). */
  showSynthHand(x, y, sizePx, curls, opts) {
    const local = synthHand(curls);
    const s = sizePx / 0.88;
    const pts = this._pts2;
    for (let i = 0; i < 21; i++) {
      pts[i].x = x + local[i].x * s;
      pts[i].y = -(y + 0.45 * sizePx) + local[i].y * s;
      pts[i].z = local[i].z * s;
    }
    this.skin.update(pts, sizePx, opts);
  }

  hideHands() {
    this.holo.hide();
    this.skin.hide();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
