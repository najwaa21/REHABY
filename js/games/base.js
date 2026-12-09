import { FX, text, ring } from '../ui/draw.js';
import { t, fmt } from '../i18n.js';

/**
 * Shared plumbing for all exercises: scoring, logging to the session,
 * feeding the adaptive coach, and the on-screen hand cursor.
 */
export class BaseGame {
  constructor(app, coach) {
    this.app = app;
    this.coach = coach;
    this.fx = new FX();
    this.successes = 0;
    this.attempts = 0;
    this.elapsed = 0;
    this.events = [];
  }

  /** Pixel position of the palm (grip games) or thumb–index midpoint (pinch games). */
  cursor(kind = 'palm') {
    // render-rate smoothed position (see tracker.view) for fluid motion
    const h = this.app.view;
    if (!h || !h.present) return null;
    return kind === 'pinch' ? this.app.toScreen(h.px, h.py) : this.app.toScreen(h.x, h.y);
  }

  succeed(x, y, { rtMs = null, quality = null, label = '+' + fmt(1) } = {}) {
    this.successes++;
    this.attempts++;
    this.coach.report({ success: true, rtMs, t: this.app.time });
    this.events.push({ t: this.elapsed, success: true, rtMs, quality, demand: this.coach.demand, level: this.coach.level });
    this.fx.burst(x, y, '#fbbf24');
    this.fx.float(x, y - 40, label, '#fde68a');
    this.app.sound.good();
  }

  failed(x, y, reason) {
    this.attempts++;
    this.coach.report({ success: false, reason, t: this.app.time });
    this.events.push({ t: this.elapsed, success: false, reason, demand: this.coach.demand, level: this.coach.level });
    this.fx.float(x, y - 30, t('g.nevermind'), '#fca5a5');
    this.app.sound.soft();
  }

  drawCursor(ctx, p, closed, label) {
    if (!p) return;
    ctx.save();
    ctx.lineWidth = 4;
    ctx.strokeStyle = closed ? '#4ade80' : 'rgba(255,255,255,.9)';
    ctx.fillStyle = closed ? 'rgba(74,222,128,.25)' : 'rgba(255,255,255,.08)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, closed ? 18 : 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    if (label) text(ctx, label, p.x, p.y + 48, { size: 20, color: '#fff' });
  }

  /** Visual of how close the patient is to the current grip/pinch threshold. */
  drawEffortRing(ctx, p, value, thrOn) {
    if (!p) return;
    // value: 1 = open … thrOn = closed enough
    const frac = Math.max(0, Math.min(1, (1 - value) / Math.max(0.05, 1 - thrOn)));
    ring(ctx, p.x, p.y, 38, frac, frac >= 1 ? '#4ade80' : '#fbbf24', 6);
  }

  update() {}
  draw() {}

  summary() {
    return { successes: this.successes, attempts: this.attempts, events: this.events };
  }
}
