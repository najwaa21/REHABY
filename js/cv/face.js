// Face rehabilitation vision: per-side facial muscle activation from the
// MediaPipe Face Landmarker (478 points + 52 blendshapes).
//
// After a stroke, facial weakness is usually one-sided and mostly in the
// lower face (central facial palsy), so every unilateral measure is taken
// separately for the patient's RIGHT and LEFT side (anatomical sides — the
// raw camera image is not mirrored, so the subject's right is on image-left).
//
// All distances are divided by the inter-ocular distance, so they don't
// change when the patient moves closer/further from the camera. Every
// activation is measured *relative to the patient's own resting face*
// (calibration step 1) and normalised by *their own* maximum effort, so the
// exercises fit their face exactly — the same idea as the hand calibration.

import { OneEuro, percentile, mean, clamp } from './filters.js';

// Landmark indices per anatomical side.
const SIDE = {
  right: { corner: 61, eyeOuter: 33, lidU: 159, lidD: 145, brow: 105, browIn: 52, eyeInner: 133 },
  left: { corner: 291, eyeOuter: 263, lidU: 386, lidD: 374, brow: 334, browIn: 282, eyeInner: 362 },
};
const LIP_U = 13;
const LIP_D = 14;
const NOSE = 1;
const CHEEK_R = 234;
const CHEEK_L = 454;

/** Points used to draw the light face overlay (mouth, eyes, brows). */
export const FACE_DRAW = {
  mouth: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146, 61],
  rEye: [33, 160, 158, 133, 153, 144, 33],
  lEye: [263, 387, 385, 362, 380, 373, 263],
  rBrow: [70, 63, 105, 66, 107],
  lBrow: [300, 293, 334, 296, 336],
};

/** Metrics: unilateral ones are measured per side; the rest are bilateral. */
export const FACE_METRICS = {
  smile: { sided: true, floor: 0.035 },
  brow: { sided: true, floor: 0.025 },
  eye: { sided: true, floor: 0.3 },
  pucker: { sided: false, floor: 0.06 },
  jaw: { sided: false, floor: 0.08 },
  puff: { sided: false, floor: 0.12 },
};

const d2 = (a, b, asp) => Math.hypot((a.x - b.x) * asp, a.y - b.y);

/** Raw geometry of one frame (scale-free). */
export function faceRaw(lm, shapes, aspect) {
  const iod = d2(lm[33], lm[263], aspect) || 1e-3;
  const side = (s) => {
    const k = SIDE[s];
    return {
      smileDist: d2(lm[k.corner], lm[k.eyeOuter], aspect) / iod,
      browH: (d2(lm[k.brow], lm[k.lidU], aspect) + d2(lm[k.browIn], lm[k.eyeInner], aspect)) / 2 / iod,
      eyeGap: d2(lm[k.lidU], lm[k.lidD], aspect) / iod,
    };
  };
  const R = side('right');
  const L = side('left');
  const faceW = d2(lm[CHEEK_R], lm[CHEEK_L], aspect) || 1e-3;
  const midX = (lm[CHEEK_R].x + lm[CHEEK_L].x) / 2;
  return {
    R,
    L,
    mouthW: d2(lm[61], lm[291], aspect) / iod,
    mouthGap: d2(lm[LIP_U], lm[LIP_D], aspect) / iod,
    pucker: shapes?.mouthPucker ?? 0,
    puff: shapes?.cheekPuff ?? 0,
    jawBs: shapes?.jawOpen ?? 0,
    roll: (Math.atan2((lm[263].y - lm[33].y), (lm[263].x - lm[33].x) * aspect) * 180) / Math.PI,
    yaw: ((lm[NOSE].x - midX) * aspect) / (faceW * aspect),
    size: iod,
  };
}

/** Activation (≥0 = effort) of every metric relative to the resting face. */
export function activations(raw, neutral) {
  const n = neutral || raw;
  const side = (s) => ({
    smile: n[s].smileDist - raw[s].smileDist,
    brow: raw[s].browH - n[s].browH,
    eye: (n[s].eyeGap - raw[s].eyeGap) / Math.max(0.05, n[s].eyeGap),
  });
  const R = side('R');
  const L = side('L');
  return {
    smile: { right: R.smile, left: L.smile },
    brow: { right: R.brow, left: L.brow },
    eye: { right: R.eye, left: L.eye },
    // pucker: lips narrow + forward (blendshape helps distinguish from simply closing)
    pucker: 0.6 * ((n.mouthW - raw.mouthW) / Math.max(0.3, n.mouthW)) * 2.2 + 0.4 * (raw.pucker - (n.pucker || 0)),
    jaw: raw.mouthGap - n.mouthGap,
    puff: raw.puff - (n.puff || 0),
  };
}

// ---------------------------------------------------------------- calibration

// `msg` → i18n: fcalib.<msg>.t / .s · `metric` = which maximum this step measures
export const FACE_CALIB_STEPS = [
  { msg: 'rest', metric: null },
  { msg: 'smile', metric: 'smile' },
  { msg: 'brow', metric: 'brow' },
  { msg: 'eye', metric: 'eye' },
  { msg: 'pucker', metric: 'pucker' },
  { msg: 'jaw', metric: 'jaw' },
  { msg: 'puff', metric: 'puff' },
];
const STEP_SEC = 2.6;
const SETTLE_SEC = 0.8;

export class FaceCalibrator {
  constructor() {
    this.step = 0;
    this.elapsed = 0;
    this.rest = [];
    this.acts = {}; // metric → [activation samples]
    this.done = false;
  }
  get current() {
    return FACE_CALIB_STEPS[this.step];
  }
  get progress() {
    return (this.step + Math.min(1, this.elapsed / STEP_SEC)) / FACE_CALIB_STEPS.length;
  }
  get stepProgress() {
    return Math.min(1, this.elapsed / STEP_SEC);
  }
  get neutral() {
    return this._neutral || null;
  }

  update(raw, dt) {
    if (this.done || !raw) return; // timer pauses while the face is out of view
    this.elapsed += dt;
    const s = this.current;
    if (this.elapsed > SETTLE_SEC) {
      if (!s.metric) this.rest.push(raw);
      else (this.acts[s.metric] ||= []).push(activations(raw, this._neutral)[s.metric]);
    }
    if (this.elapsed >= STEP_SEC) {
      if (!s.metric) this._neutral = averageRaw(this.rest.length ? this.rest : [raw]);
      this.step++;
      this.elapsed = 0;
      if (this.step >= FACE_CALIB_STEPS.length) this.done = true;
    }
  }

  result(affected) {
    const healthy = affected === 'right' ? 'left' : 'right';
    const max = {};
    const warnings = [];
    for (const [m, def] of Object.entries(FACE_METRICS)) {
      const samples = this.acts[m] || [];
      if (def.sided) {
        const right = Math.max(def.floor, percentile(samples.map((a) => a.right), 0.85) || 0);
        const left = Math.max(def.floor, percentile(samples.map((a) => a.left), 0.85) || 0);
        max[m] = { right, left };
      } else {
        max[m] = Math.max(def.floor, percentile(samples, 0.85) || 0);
      }
    }
    // Smile symmetry is the key facial-palsy outcome: weak side vs strong side.
    const sm = max.smile;
    const smileSym = clamp(Math.min(sm[affected], sm[healthy]) / Math.max(sm[affected], sm[healthy], 1e-3), 0, 1);
    if (sm[affected] <= FACE_METRICS.smile.floor * 1.05) warnings.push('fcalib.warn.smile');
    return {
      neutral: this._neutral,
      max,
      affected,
      smileSym: Math.round(smileSym * 100),
      warnings,
      at: Date.now(),
    };
  }
}

function averageRaw(list) {
  const avg = (f) => mean(list.map(f));
  const side = (s) => ({ smileDist: avg((r) => r[s].smileDist), browH: avg((r) => r[s].browH), eyeGap: avg((r) => r[s].eyeGap) });
  return {
    R: side('R'),
    L: side('L'),
    mouthW: avg((r) => r.mouthW),
    mouthGap: avg((r) => r.mouthGap),
    pucker: avg((r) => r.pucker),
    puff: avg((r) => r.puff),
    jawBs: avg((r) => r.jawBs),
    roll: avg((r) => r.roll),
    yaw: avg((r) => r.yaw),
    size: avg((r) => r.size),
  };
}

// ---------------------------------------------------------------- tracker

const HEAD_ROLL_DEG = 12;
const HEAD_YAW = 0.12;
const HEAD_DEBOUNCE = 0.35;

export class FaceTracker {
  constructor() {
    this.cal = null;
    this.filters = {};
    this.state = { present: false };
    this.lastSeen = -1e9;
    this.headBadSince = null;
    this.headEvents = 0;
    this.onHeadEvent = () => {};
  }

  setCalibration(cal) {
    this.cal = cal && cal.neutral ? cal : null;
    this.filters = {};
  }

  _f(key, v, t) {
    // stronger smoothing than the hand: facial landmarks jitter at the mm scale
    return (this.filters[key] ||= new OneEuro(1.6, 0.4)).filter(v, t);
  }

  /** @returns normalized metric values (1 = the patient's calibrated max effort) */
  _normalize(act, t) {
    const max = this.cal?.max;
    const out = {};
    for (const [m, def] of Object.entries(FACE_METRICS)) {
      if (def.sided) {
        out[m] = {};
        for (const s of ['right', 'left']) {
          const v = this._f(m + s, act[m][s], t);
          out[m][s] = Math.max(0, v / (max ? max[m][s] : def.floor * 3));
        }
      } else {
        const v = this._f(m, act[m], t);
        out[m] = Math.max(0, v / (max ? max[m] : def.floor * 3));
      }
    }
    return out;
  }

  fromLandmarks(lm, shapes, aspect, t, neutralOverride = null) {
    const raw = faceRaw(lm, shapes, aspect);
    const neutral = neutralOverride || this.cal?.neutral || null;
    const act = activations(raw, neutral);
    this.lastSeen = t;
    const head = neutral ? { roll: raw.roll - neutral.roll, yaw: raw.yaw - neutral.yaw } : { roll: 0, yaw: 0 };
    // screen-space points (selfie-mirrored like the video)
    this.state = { present: true, raw, act, norm: this._normalize(act, t), head, lm, t };
    return this.state;
  }

  lost(t) {
    if (t - this.lastSeen > 0.3) this.state = { present: false };
    return this.state;
  }

  /** Head posture check (compensation for the face track). */
  headStatus(t, active) {
    const s = this.state;
    if (!active || !s.present || !this.cal) {
      this.headBadSince = null;
      return active && !s.present ? 'noface' : 'ok';
    }
    const bad = Math.abs(s.head.roll) > HEAD_ROLL_DEG || Math.abs(s.head.yaw) > HEAD_YAW;
    if (!bad) {
      this.headBadSince = null;
      this._flagged = false;
      return 'ok';
    }
    if (this.headBadSince == null) this.headBadSince = t;
    if (t - this.headBadSince < HEAD_DEBOUNCE) return 'ok';
    if (!this._flagged) {
      this._flagged = true;
      this.headEvents++;
      this.onHeadEvent();
    }
    return 'head';
  }

  /** Mouse simulation: holding the button ramps every muscle up, like a real effort. */
  fromSim(sim, dt, t) {
    const target = sim.down ? 1.15 : 0;
    this._simV = (this._simV || 0) + (target - (this._simV || 0)) * (1 - Math.exp(-dt * (sim.down ? 3.2 : 6)));
    const v = this._simV;
    const weak = 0.75; // the simulated affected side is a little weaker
    const sided = (aff) => ({ right: aff === 'right' ? v * weak : v, left: aff === 'left' ? v * weak : v });
    const aff = sim.affected || 'right';
    this.lastSeen = t;
    this.state = {
      present: true,
      sim: true,
      norm: { smile: sided(aff), brow: sided(aff), eye: sided(aff), pucker: v, jaw: v, puff: v },
      head: { roll: 0, yaw: 0 },
      lm: null,
      t,
    };
    return this.state;
  }
}
