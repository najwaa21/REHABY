// Personal range-of-motion calibration.
// The patient opens and closes the hand twice and pinches once; we take robust
// percentiles (not min/max, so a single noisy frame can't skew the range) and
// map all later measurements into *their* range.

import { percentile, mean } from './filters.js';
import { averageNormal } from './features.js';

// `msg` is an i18n key prefix: calib.<msg>.t / calib.<msg>.s
export const CALIB_STEPS = [
  { key: 'open', msg: 'open' },
  { key: 'close', msg: 'close' },
  { key: 'open', msg: 'open2' },
  { key: 'close', msg: 'close2' },
  { key: 'pinch', msg: 'pinch' },
];

const STEP_SEC = 2.4; // seconds of *hand-visible* time per step
const SETTLE_SEC = 0.7; // ignore the transition at the start of each step
const HEALTHY_OPEN_RANGE = 0.7; // typical raw open-range of an unimpaired hand (reference only)

export class Calibrator {
  constructor() {
    this.step = 0;
    this.elapsed = 0;
    this.samples = { open: [], close: [], pinch: [] };
    this.poseSamples = [];
    this.done = false;
  }

  get current() {
    return CALIB_STEPS[this.step];
  }
  get progress() {
    return (this.step + Math.min(1, this.elapsed / STEP_SEC)) / CALIB_STEPS.length;
  }
  get stepProgress() {
    return Math.min(1, this.elapsed / STEP_SEC);
  }

  /** @param raw features from extractFeatures (or null if no hand) */
  update(raw, poseF, dt) {
    if (this.done) return;
    if (poseF) this.poseSamples.push(poseF);
    if (!raw) return; // timer pauses while the hand is out of view
    this.elapsed += dt;
    if (this.elapsed > SETTLE_SEC) this.samples[this.current.key].push(raw);
    if (this.elapsed >= STEP_SEC) {
      this.step++;
      this.elapsed = 0;
      if (this.step >= CALIB_STEPS.length) this.done = true;
    }
  }

  result() {
    const { open, close, pinch } = this.samples;
    let openMax = percentile(open.map((r) => r.open), 0.85);
    let openMin = percentile(close.map((r) => r.open), 0.15);
    const warnings = [];
    if (!(openMax - openMin > 0.08)) {
      warnings.push('calib.warn.rom');
      const mid = Number.isFinite(openMax) ? openMax : 0.6;
      openMax = mid + 0.04;
      openMin = mid - 0.06;
    }
    const extMax = [0, 1, 2, 3, 4].map((i) => percentile(open.map((r) => r.ext[i]), 0.85));
    const extMin = [0, 1, 2, 3, 4].map((i) => percentile(close.map((r) => r.ext[i]), 0.15));
    for (let i = 0; i < 5; i++) {
      if (!(extMax[i] - extMin[i] > 0.08)) {
        extMax[i] = (extMax[i] || 0.8) + 0.04;
        extMin[i] = extMax[i] - 0.12;
      }
    }
    let pinchMax = percentile(open.map((r) => r.pinch), 0.85);
    let pinchMin = percentile(pinch.map((r) => r.pinch), 0.2);
    if (!(pinchMax - pinchMin > 0.1)) {
      warnings.push('calib.warn.pinch');
      pinchMax = Number.isFinite(pinchMax) ? pinchMax : 1.0;
      pinchMin = pinchMax - 0.2;
    }

    let poseBaseline = null;
    if (this.poseSamples.length > 5) {
      const keys = Object.keys(this.poseSamples[0]);
      poseBaseline = {};
      for (const k of keys) poseBaseline[k] = mean(this.poseSamples.map((s) => s[k]));
    }

    return {
      openMin,
      openMax,
      pinchMin,
      pinchMax,
      extMin,
      extMax,
      neutralNormal: open.length ? averageNormal(open.map((r) => r.normal)) : null,
      poseBaseline,
      romPercent: Math.round(Math.min(1.2, (openMax - openMin) / HEALTHY_OPEN_RANGE) * 100),
      warnings,
      synthetic: false,
      at: Date.now(),
    };
  }
}
