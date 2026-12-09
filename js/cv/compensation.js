// Detects compensatory movements ("الغش الحركي") with MediaPipe Pose:
// stroke patients often hike the shoulder or lean the trunk instead of
// moving the fingers/wrist. We compare each frame with a baseline taken
// during calibration.
//
// Pose landmarks used: 0 nose, 7/8 ears, 11/12 shoulders.

const VIS = 0.5;

export function poseFeatures(poseResult, aspect) {
  const pl = poseResult && poseResult.landmarks && poseResult.landmarks[0];
  if (!pl) return null;
  const L = pl[11];
  const R = pl[12];
  if ((L.visibility ?? 1) < VIS || (R.visibility ?? 1) < VIS) return null;
  const eL = pl[7];
  const eR = pl[8];
  const nose = pl[0];
  // Work in "height units": x scaled by aspect so distances are isotropic.
  const sw = Math.hypot((L.x - R.x) * aspect, L.y - R.y);
  if (sw < 0.05) return null;
  const refL = (eL.visibility ?? 1) > 0.3 ? eL : nose;
  const refR = (eR.visibility ?? 1) > 0.3 ? eR : nose;
  return {
    elevL: (L.y - refL.y) / sw, // shrinks when the left shoulder is hiked toward the ear
    elevR: (R.y - refR.y) / sw,
    tilt: (Math.atan2(L.y - R.y, (L.x - R.x) * aspect) * 180) / Math.PI,
    midX: (((L.x + R.x) / 2) * aspect) / sw,
    sw,
  };
}

import { t } from '../i18n.js';

export const COMP_TYPES = ['shoulder', 'lean', 'shift', 'forward'];
export const compMessage = (type) => t('comp.' + type);

export class CompensationMonitor {
  constructor() {
    this.baseline = null;
    this.status = 'unknown';
    this.pending = null;
    this.pendingSince = 0;
    this.okSince = 0;
    this.events = 0;
    this.byType = { shoulder: 0, lean: 0, shift: 0, forward: 0 };
    this.onEvent = () => {};
  }

  setBaseline(b) {
    this.baseline = b;
    this.status = b ? 'ok' : 'unknown';
  }

  classify(f) {
    const b = this.baseline;
    if (Math.max(b.elevL - f.elevL, b.elevR - f.elevR) > 0.09) return 'shoulder';
    if (Math.abs(f.tilt - b.tilt) > 8) return 'lean';
    if (Math.abs(f.midX - b.midX) > 0.3) return 'shift';
    if (f.sw / b.sw > 1.18) return 'forward';
    return 'ok';
  }

  /** @returns current status: 'ok' | 'unknown' | one of COMP_MESSAGES keys */
  update(f, t) {
    if (!this.baseline) return (this.status = 'unknown');
    if (!f) return (this.status = 'unknown');
    const c = this.classify(f);
    if (c === 'ok') {
      this.pending = null;
      if (this.status !== 'ok' && t - this.okSince > 0.5) this.status = 'ok';
      if (this.status === 'ok') this.okSince = t;
      return this.status;
    }
    this.okSince = t;
    // debounce: a compensation must persist 350 ms before we flag it
    if (this.pending !== c) {
      this.pending = c;
      this.pendingSince = t;
    } else if (t - this.pendingSince > 0.35 && this.status !== c) {
      this.status = c;
      this.events++;
      this.byType[c]++;
      this.onEvent(c);
    }
    return this.status;
  }
}
