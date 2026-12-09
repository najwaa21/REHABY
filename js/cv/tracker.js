// Turns raw landmarks into a smoothed, *calibrated* hand state that games use.
// Calibrated values are expressed inside the patient's own range of motion:
//   open  = 0 → their tightest fist,   1 → their widest open hand
//   pinch = 0 → their closest pinch,   1 → their widest thumb–index gap
// So the same thresholds mean "the same effort" for every patient.

import { OneEuro, Latch, clamp } from './filters.js';
import { extractFeatures, rollFromNeutral } from './features.js';

export const DEFAULT_CAL = {
  openMin: 0.25,
  openMax: 0.85,
  pinchMin: 0.25,
  pinchMax: 1.1,
  extMin: [0.35, 0.2, 0.2, 0.2, 0.2],
  extMax: [0.9, 0.9, 0.9, 0.9, 0.9],
  neutralNormal: null,
  poseBaseline: null,
  synthetic: true,
};

const norm01 = (v, lo, hi) => clamp((v - lo) / Math.max(1e-3, hi - lo), -0.3, 1.3);

export class HandTracker {
  constructor() {
    this.cal = { ...DEFAULT_CAL };
    this.mirror = false;
    this.fx = new OneEuro(1.2, 0.03);
    this.fy = new OneEuro(1.2, 0.03);
    this.fpx = new OneEuro(1.2, 0.03);
    this.fpy = new OneEuro(1.2, 0.03);
    this.fOpen = new OneEuro(1.5, 0.5);
    this.fPinch = new OneEuro(1.5, 0.5);
    this.fRoll = new OneEuro(1.0, 0.05);
    this.fExt = [0, 1, 2, 3, 4].map(() => new OneEuro(1.5, 0.5));
    this.grip = new Latch();
    this.pinchLatch = new Latch();
    this.state = { present: false };
    this.lastSeen = 0;
    // Session range-of-motion records (raw units)
    this.records = { openMax: -Infinity, openMin: Infinity, pinchMin: Infinity, rollMax: 0 };
  }

  setCalibration(cal) {
    this.cal = { ...DEFAULT_CAL, ...cal };
    this.records = { openMax: -Infinity, openMin: Infinity, pinchMin: Infinity, rollMax: 0 };
  }

  _calibrate(raw, rollDeg, t) {
    const c = this.cal;
    const open = this.fOpen.filter(norm01(raw.open, c.openMin, c.openMax), t);
    const pinch = this.fPinch.filter(norm01(raw.pinch, c.pinchMin, c.pinchMax), t);
    const fingers = raw.ext.map((e, i) => this.fExt[i].filter(norm01(e, c.extMin[i], c.extMax[i]), t));
    const roll = this.fRoll.filter(rollDeg, t);
    return { open, pinch, fingers, roll };
  }

  /** Update from MediaPipe landmarks. */
  fromLandmarks(lm, wl, t) {
    const raw = extractFeatures(lm, wl);
    const mx = (x) => (this.mirror ? x : 1 - x); // display coords (selfie view, or mirrored for mirror-therapy)
    const rollDeg = rollFromNeutral(raw.normal, raw.axis, this.cal.neutralNormal);
    const cal = this._calibrate(raw, rollDeg, t);

    this.records.openMax = Math.max(this.records.openMax, raw.open);
    this.records.openMin = Math.min(this.records.openMin, raw.open);
    this.records.pinchMin = Math.min(this.records.pinchMin, raw.pinch);
    this.records.rollMax = Math.max(this.records.rollMax, rollDeg);

    this.lastSeen = t;
    this.state = {
      present: true,
      source: 'camera',
      x: this.fx.filter(mx(raw.palm.x), t),
      y: this.fy.filter(raw.palm.y, t),
      px: this.fpx.filter(mx(raw.pinchPt.x), t),
      py: this.fpy.filter(raw.pinchPt.y, t),
      ...cal,
      raw,
      points: lm.map((p) => ({ x: mx(p.x), y: p.y, z: p.z })),
      realPoints: lm.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })),
      virtual: this.mirror,
    };
    return this.state;
  }

  /** Mouse/keyboard simulation for devices without a camera. */
  fromMouse(sim, t) {
    const open = this.fOpen.filter(sim.down ? -0.3 : 1, t);
    const pinch = this.fPinch.filter(sim.down ? -0.3 : 1, t);
    const fingers = [0, 1, 2, 3, 4].map((i) => this.fExt[i].filter(sim.bent[i] ? -0.3 : 1, t));
    const roll = this.fRoll.filter(sim.roll, t);
    this.lastSeen = t;
    this.state = {
      present: sim.inside,
      source: 'mouse',
      x: sim.x,
      y: sim.y,
      px: sim.x,
      py: sim.y,
      open,
      pinch,
      fingers,
      roll,
      raw: null,
      points: null,
      virtual: false,
    };
    return this.state;
  }

  /**
   * Render-rate smoothing: detection arrives at ~15–30 Hz, the screen runs at
   * 60+ Hz. `view` eases toward the latest detection every frame so motion
   * looks fluid instead of stepping.
   */
  view(dt) {
    const s = this.state;
    const v = (this._view ||= {});
    const k = 1 - Math.exp(-dt * 22);
    const ease = (a, b) => (a == null ? b : a + (b - a) * k);
    v.present = s.present;
    if (!s.present) return v;
    v.x = ease(v.x, s.x);
    v.y = ease(v.y, s.y);
    v.px = ease(v.px, s.px);
    v.py = ease(v.py, s.py);
    for (const key of ['points', 'realPoints']) {
      const src = s[key];
      if (!src) {
        v[key] = null;
        continue;
      }
      if (!v[key] || v[key].length !== src.length) v[key] = src.map((p) => ({ ...p }));
      else
        for (let i = 0; i < src.length; i++) {
          const a = v[key][i];
          const b = src[i];
          a.x += (b.x - a.x) * k;
          a.y += (b.y - a.y) * k;
          a.z += ((b.z || 0) - (a.z || 0)) * k;
        }
    }
    return v;
  }

  lost(t) {
    // Keep the last state for a short grace period to survive 1–2 dropped frames.
    if (t - this.lastSeen > 0.25) {
      this.state = { ...this.state, present: false };
    }
    return this.state;
  }

  /** Update grip/pinch latches with thresholds supplied by the adaptive coach. */
  updateLatches(thr, t) {
    const s = this.state;
    if (!s.present) {
      this.grip.update(1, -1, 0, t); // force release
      this.pinchLatch.update(1, -1, 0, t);
      if (this.grip.active) this.grip.reset();
      if (this.pinchLatch.active) this.pinchLatch.reset();
      return;
    }
    this.grip.update(s.open, thr.gripOn, thr.gripOff, t);
    this.pinchLatch.update(s.pinch, thr.pinchOn, thr.pinchOff, t);
  }
}
