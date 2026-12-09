// Signal-processing helpers for noisy landmark data.

const alpha = (dt, cutoff) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

/**
 * One Euro filter (Casiez et al. 2012): low jitter when the hand is still,
 * low lag when it moves fast. Ideal for tremor-prone stroke patients.
 */
export class OneEuro {
  constructor(minCutoff = 1.0, beta = 0.02, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }
  reset() {
    this.tPrev = null;
    this.xPrev = 0;
    this.dxPrev = 0;
  }
  filter(x, t) {
    if (this.tPrev === null) {
      this.tPrev = t;
      this.xPrev = x;
      this.dxPrev = 0;
      return x;
    }
    const dt = Math.max(1e-3, t - this.tPrev);
    this.tPrev = t;
    const dx = (x - this.xPrev) / dt;
    const dxHat = alpha(dt, this.dCutoff) * dx + (1 - alpha(dt, this.dCutoff)) * this.dxPrev;
    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = alpha(dt, cutoff);
    const xHat = a * x + (1 - a) * this.xPrev;
    this.xPrev = xHat;
    this.dxPrev = dxHat;
    return xHat;
  }
}

/**
 * Hysteresis switch. Becomes active when value drops below `onThr`,
 * inactive when it rises above `offThr` (offThr > onThr). Prevents
 * flicker when the patient hovers around a threshold.
 */
export class Latch {
  constructor() {
    this.reset();
  }
  reset() {
    this.active = false;
    this.justOn = false;
    this.justOff = false;
    this.since = 0;
  }
  update(value, onThr, offThr, t) {
    this.justOn = this.justOff = false;
    if (!this.active && value < onThr) {
      this.active = true;
      this.justOn = true;
      this.since = t;
    } else if (this.active && value > offThr) {
      this.active = false;
      this.justOff = true;
      this.since = t;
    }
    return this;
  }
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const clamp01 = (v) => clamp(v, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;

export function percentile(arr, p) {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  const i = clamp(Math.round((s.length - 1) * p), 0, s.length - 1);
  return s[i];
}

export const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN);
