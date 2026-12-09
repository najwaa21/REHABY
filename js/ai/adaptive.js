// Adaptive difficulty ("المدرب الذكي").
//
// Two independent knobs, adapted from *why* the patient failed, not just
// whether they failed:
//   level  (0..1)   — motor-control demand: item speed, target size, spawn rate,
//                     time limits, finger-independence strictness.
//   demand (0.25..1.15) — range-of-motion demand: what fraction of the
//                     patient's calibrated range a grip/pinch/rotation must cover.
//                     >1 means "beyond what you showed at calibration".
//
// Rules (a staircase controller targeting ~75% success, the "challenge point"
// used in motor-learning research):
//   success          → demand × 1.05 (+5% ROM), every 2nd success → level +0.06
//   fail, reason=grip → demand −0.07 (hand reached the target but didn't close enough)
//   fail, reason=reach→ level −0.08 (didn't get there in time → slower, bigger)
//   3 fails in a row → extra easing on both
//   reaction-time drift >50% above the patient's own early baseline → fatigue,
//                      ease off and suggest a short rest.
// Every change produces a human-readable explanation, shown to the patient
// and kept in their progress log — the AI is never a black box.

import { clamp, clamp01, lerp } from '../cv/filters.js';
import { t as trI18n } from '../i18n.js';

export class AdaptiveCoach {
  constructor(id, { level = 0.25, demand = 0.55, track = 'hand' } = {}) {
    this.id = id;
    this.track = track; // 'hand' | 'face' — only changes the wording of messages
    this.level = level;
    this.demand = demand;
    this.streak = 0;
    this.failStreak = 0;
    this.successRate = 0.75; // EMA
    this.rtBase = [];
    this.rtEMA = null;
    this.lastFatigueAt = -1e9;
    this.timeline = [];
    this.onMessage = () => {};
  }

  get params() {
    const L = this.level;
    const d01 = clamp01((this.demand - 0.25) / 0.9);
    return {
      speed: lerp(0.045, 0.17, L), // screen-heights per second
      targetScale: lerp(1.7, 0.85, L),
      spawnEvery: lerp(3.6, 1.3, L),
      maxItems: L < 0.35 ? 1 : L < 0.7 ? 2 : 3,
      timeLimit: lerp(25, 10, L), // seconds per task (tea / key / money)
      othersMin: lerp(0.35, 0.7, L), // finger independence: how straight the other fingers must stay
      rollTarget: lerp(15, 75, d01), // degrees of wrist rotation required
    };
  }

  /** Thresholds in calibrated units (see tracker.js). */
  get thresholds() {
    const gripOn = 1 - this.demand;
    const gripOff = Math.min(0.92, gripOn + Math.max(0.15, 0.45 * this.demand));
    return { gripOn, gripOff, pinchOn: gripOn, pinchOff: gripOff };
  }

  report({ success, reason = 'reach', rtMs = null, t = performance.now() / 1000 }) {
    this.successRate = 0.8 * this.successRate + 0.2 * (success ? 1 : 0);
    let msg = null;
    const tr = (k) => trI18n(this.track === 'face' ? k + '.face' : k);
    if (success) {
      this.streak++;
      this.failStreak = 0;
      const before = this.demand;
      this.demand = clamp(this.demand * 1.05, 0.25, 1.15);
      if (this.streak % 2 === 0 && this.level < 1) {
        this.level = clamp01(this.level + 0.06);
        msg = tr('coach.harder');
      } else if (this.demand > before) {
        msg = null; // silent +5% — don't spam
      }
    } else {
      this.failStreak++;
      this.streak = 0;
      if (reason === 'grip') {
        this.demand = clamp(this.demand - 0.07, 0.25, 1.15);
        msg = tr('coach.gripEasier');
      } else {
        this.level = clamp01(this.level - 0.08);
        msg = tr('coach.slower');
      }
      if (this.failStreak >= 3) {
        this.level = clamp01(this.level - 0.08);
        this.demand = clamp(this.demand - 0.05, 0.25, 1.15);
        this.failStreak = 0;
        msg = tr('coach.noWorries');
      }
    }

    // Fatigue detection from reaction-time drift
    if (rtMs != null && success) {
      if (this.rtBase.length < 3) this.rtBase.push(rtMs);
      this.rtEMA = this.rtEMA == null ? rtMs : 0.7 * this.rtEMA + 0.3 * rtMs;
      const base = this.rtBase.reduce((a, b) => a + b, 0) / this.rtBase.length;
      if (this.rtBase.length >= 3 && this.rtEMA > base * 1.5 && t - this.lastFatigueAt > 30) {
        this.lastFatigueAt = t;
        this.level = clamp01(this.level - 0.05);
        msg = tr('coach.fatigue');
      }
    }

    this.timeline.push({ t, level: this.level, demand: this.demand, success, reason: success ? null : reason });
    if (msg) this.onMessage(msg);
    return msg;
  }
}
