// Face rehabilitation exercises. One engine, six themes:
//   smile  → make the flowers bloom   (affected-side mouth corner)
//   brow   → lift the balloon          (affected-side eyebrow)
//   eye    → put the moon to sleep     (close the eyes tight — audio-guided)
//   pucker → blow out the candles      (kiss / pucker lips)
//   jaw    → eat the falafel           (open the mouth wide, "Aaah")
//   puff   → blow up the balloon       (puff the cheeks)
//
// Each repetition: relax → contract to the target → hold → relax.
// target = coach.demand × the patient's own calibrated maximum, so the
// adaptive coach (+5% per success, eased on misses) works exactly as in the
// hand games. For one-sided muscles we also measure symmetry (weak side ÷
// strong side) — the main facial-palsy outcome.

import { BaseGame } from './base.js';
import { text, ring } from '../ui/draw.js';
import { sprite } from '../ui/sprites.js';
import { FACE_DRAW } from '../cv/face.js';
import { t, fmt } from '../i18n.js';
import { lerp, clamp01 } from '../cv/filters.js';

const THEMES = {
  smile: { metric: 'smile', sided: true },
  brow: { metric: 'brow', sided: true },
  eye: { metric: 'eye', sided: true, eyesClosed: true },
  pucker: { metric: 'pucker' },
  jaw: { metric: 'jaw' },
  puff: { metric: 'puff' },
};

export class FaceGame extends BaseGame {
  constructor(app, coach, { id }) {
    super(app, coach);
    this.id = id;
    this.cfg = THEMES[id];
    this.phase = 'rest';
    this.relaxT = 0;
    this.repT = 0;
    this.hold = 0;
    this.peak = 0;
    this.firstReach = null;
    this.sym = [];
    this.lastTick = 0;
    this.garden = []; // flowers / candles already done
    this.anim = 0; // success animation timer
    this.v = 0;
    this.target = null; // (finger highlight not used here)
  }

  get affected() {
    return this.app.face.affected;
  }
  get healthy() {
    return this.affected === 'right' ? 'left' : 'right';
  }
  get goal() {
    return this.coach.demand;
  }
  get holdTime() {
    return lerp(0.7, 1.8, this.coach.level);
  }
  get timeLimit() {
    return lerp(14, 7, this.coach.level);
  }

  value(f = this.app.face.state) {
    if (!f || !f.present) return null;
    const n = f.norm[this.cfg.metric];
    if (!this.cfg.sided) return n;
    return n[this.affected];
  }
  other(f = this.app.face.state) {
    if (!f || !f.present || !this.cfg.sided) return null;
    return f.norm[this.cfg.metric][this.healthy];
  }

  update(dt) {
    this.elapsed += dt;
    this.fx.update(dt);
    this.anim = Math.max(0, this.anim - dt);
    const v = this.value();
    this.v = v == null ? this.v * 0.9 : this.v + (v - this.v) * Math.min(1, dt * 14);
    if (v == null) {
      this.prompt = t('face.show');
      return;
    }
    const goal = this.goal;
    if (this.phase === 'rest') {
      this.prompt = t('face.relax');
      this.relaxT = v < goal * 0.35 ? this.relaxT + dt : 0;
      if (this.relaxT > 0.45) {
        this.phase = 'go';
        this.repT = 0;
        this.hold = 0;
        this.peak = 0;
        this.firstReach = null;
        this.prompt = t(`face.${this.id}.go`);
        if (this.app.voice) this.app.say(this.prompt);
        this.app.sound.tick();
      }
      return;
    }
    // phase 'go'
    this.repT += dt;
    this.prompt = t(`face.${this.id}.go`);
    this.peak = Math.max(this.peak, v);
    if (v >= goal) {
      if (this.firstReach == null) this.firstReach = this.repT;
      this.hold += dt;
      this.prompt = t('face.hold');
      if (this.elapsed - this.lastTick > 0.35) {
        this.lastTick = this.elapsed;
        this.app.sound.tick(); // audible progress — essential when the eyes are closed
      }
    } else this.hold = Math.max(0, this.hold - dt * 1.5);

    const c = this.center();
    if (this.hold >= this.holdTime) {
      const o = this.other();
      let quality = null;
      if (o != null) {
        quality = clamp01(Math.min(v, o) / Math.max(v, o, 1e-3));
        this.sym.push(quality);
      }
      this.succeed(c.x, c.y, { rtMs: (this.firstReach ?? this.repT) * 1000, quality });
      this.garden.push(this.successes);
      this.anim = 1;
      this.phase = 'rest';
      this.relaxT = 0;
    } else if (this.repT > this.timeLimit) {
      // "grip" = moved but not enough (strength) → easier range; "reach" = barely moved → slower/longer
      this.failed(c.x, c.y, this.peak >= goal * 0.5 ? 'grip' : 'reach');
      this.phase = 'rest';
      this.relaxT = 0;
    }
  }

  /** Screen anchor for effects: the mouth if we can see it, else screen centre. */
  center() {
    const f = this.app.face.state;
    if (f && f.lm) return this.app.toScreen(1 - f.lm[13].x, f.lm[13].y);
    return { x: this.app.W / 2, y: this.app.H * 0.45 };
  }

  // ------------------------------------------------------------ drawing
  draw(ctx) {
    const { W, H } = this.app;
    const f = this.app.face.state;
    if (f && f.lm) this.drawFaceMesh(ctx, f.lm);
    else if (f && f.sim) this.drawCartoonFace(ctx);
    this.drawTheme(ctx, W, H);
    this.drawMeter(ctx, W, H);
    text(ctx, this.prompt || '', W / 2, H - 52, { size: 30 });
    this.fx.draw(ctx);
  }

  drawFaceMesh(ctx, lm) {
    const P = (i) => this.app.toScreen(1 - lm[i].x, lm[i].y);
    const affIsRight = this.affected === 'right';
    const line = (idx, color, w = 2.5) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      idx.forEach((i, k) => {
        const p = P(i);
        k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
      });
      ctx.stroke();
    };
    ctx.save();
    ctx.lineJoin = 'round';
    const base = 'rgba(231,182,211,.85)';
    const aff = 'rgba(251,191,36,.95)';
    line(FACE_DRAW.mouth, base);
    line(FACE_DRAW.rEye, affIsRight ? aff : base);
    line(FACE_DRAW.lEye, affIsRight ? base : aff);
    line(FACE_DRAW.rBrow, affIsRight ? aff : base, 3);
    line(FACE_DRAW.lBrow, affIsRight ? base : aff, 3);
    // affected mouth corner
    const c = P(affIsRight ? 61 : 291);
    ctx.fillStyle = aff;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Simulation mode: a simple face that reacts to the "effort". */
  drawCartoonFace(ctx) {
    const { W, H } = this.app;
    const cx = W / 2;
    const cy = H * 0.42;
    const r = Math.min(W, H) * 0.2;
    const v = clamp01(this.v / 1.2);
    const affR = this.affected === 'right'; // patient's right = screen left (mirror view)
    ctx.save();
    ctx.fillStyle = '#e8b48f';
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.85, r, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b2314';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    const id = this.id;
    // eyes
    for (const sx of [-1, 1]) {
      const ex = cx + sx * r * 0.33;
      const ey = cy - r * 0.18;
      const isAff = (sx === -1) === affR;
      const k = isAff ? 0.75 : 1;
      const close = id === 'eye' ? v * k : 0;
      ctx.beginPath();
      ctx.ellipse(ex, ey, r * 0.12, Math.max(1, r * 0.09 * (1 - close)), 0, 0, Math.PI * 2);
      ctx.stroke();
      const lift = id === 'brow' ? v * k * r * 0.12 : 0;
      ctx.beginPath();
      ctx.moveTo(ex - r * 0.15, ey - r * 0.2 - lift);
      ctx.quadraticCurveTo(ex, ey - r * 0.28 - lift, ex + r * 0.15, ey - r * 0.2 - lift);
      ctx.stroke();
    }
    // mouth
    const my = cy + r * 0.45;
    const half = r * 0.32 * (id === 'pucker' ? 1 - 0.55 * v : 1);
    const lift = (sx) => (id === 'smile' ? v * ((sx === -1) === affR ? 0.75 : 1) * r * 0.2 : 0);
    if (id === 'jaw' || id === 'pucker') {
      ctx.beginPath();
      ctx.ellipse(cx, my, half, Math.max(4, (id === 'jaw' ? v * r * 0.28 : r * 0.08 * (0.5 + v))), 0, 0, Math.PI * 2);
      ctx.fillStyle = '#7f1d1d';
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - half, my - lift(-1));
      ctx.quadraticCurveTo(cx, my + r * 0.12 * (id === 'smile' ? v : 0.2), cx + half, my - lift(1));
      ctx.stroke();
    }
    if (id === 'puff') {
      ctx.fillStyle = `rgba(244,114,182,${0.25 + 0.4 * v})`;
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(cx + sx * r * 0.52, cy + r * 0.22, r * (0.12 + 0.1 * v), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawTheme(ctx, W, H) {
    const goal = this.goal;
    const p = clamp01(this.v / Math.max(0.05, goal)); // 1 = at target
    const holdF = clamp01(this.hold / this.holdTime);
    const baseY = H - 130;
    const s = Math.min(W, H) / 900;
    // themes sit on the side opposite the effort meter (which flips in RTL)
    const X = (f) => (document.dir === 'rtl' ? W * (1 - f) : W * f);
    switch (this.id) {
      case 'smile': {
        // a row of pots; the current bud grows into a sunflower
        const n = 6;
        const done = this.successes % n;
        for (let i = 0; i < n; i++) {
          const x = W / 2 + (i - (n - 1) / 2) * 92 * s * 1.2;
          sprite(ctx, 'pot', x, baseY + 10, 40 * s * 1.4);
          if (i < done || (this.anim > 0 && done === 0)) sprite(ctx, 'sunflower', x, baseY - 46 * s, 58 * s * 1.3);
          else if (i === done) sprite(ctx, p >= 1 ? 'tulip' : 'sprout', x, baseY - (20 + 30 * p) * s, (28 + 34 * p) * s * 1.3);
        }
        break;
      }
      case 'brow': {
        const top = H * 0.2;
        const y = lerp(baseY, top, clamp01(this.v / 1.15));
        const ty = lerp(baseY, top, goal / 1.15);
        dashed(ctx, X(0.15), ty, X(0.32), ty);
        sprite(ctx, 'balloon', X(0.23), y, 90 * s * 1.2, Math.sin(this.elapsed * 2) * 0.08);
        break;
      }
      case 'eye': {
        // the sky darkens as the eyes close; stars appear while holding
        ctx.fillStyle = `rgba(8,12,40,${0.55 * p})`;
        ctx.fillRect(0, 0, W, H);
        sprite(ctx, p >= 1 ? 'moon' : 'sun', X(0.82), H * 0.24, 90 * s * 1.3);
        for (let i = 0; i < Math.round(holdF * 8); i++) sprite(ctx, 'star', X(0.1 + ((i * 0.37) % 0.8)), H * (0.12 + ((i * 0.23) % 0.3)), 26 * s * 1.3);
        if (this.anim > 0) text(ctx, 'Zzz', X(0.82), H * 0.14, { size: 40, color: '#c7d2fe' });
        break;
      }
      case 'pucker': {
        // birthday cake; the flame of the current candle shrinks as you blow
        const n = 5;
        const done = this.successes % n;
        const cx = X(0.2);
        sprite(ctx, 'cake', cx, baseY, 150 * s * 1.2);
        for (let i = 0; i < n; i++) {
          const x = cx + (i - 2) * 26 * s * 1.3;
          const y = baseY - 38 * s; // candles stand on the cake top
          ctx.fillStyle = '#f9fafb';
          ctx.fillRect(x - 4, y, 8, 34 * s);
          if (i >= done) {
            const k = i === done ? 1 - 0.85 * p : 1;
            sprite(ctx, 'flame', x, y - 12 * s * k, 30 * s * 1.2 * Math.max(0.15, k), Math.sin(this.elapsed * 9 + i) * 0.15);
          }
        }
        break;
      }
      case 'jaw': {
        // a falafel flies to the mouth; when it's open wide enough, it's eaten
        const m = this.center();
        const sx = X(0.15);
        const sy = H * 0.3;
        const k = this.anim > 0 ? 1 : 0.55 * p;
        if (!(this.anim > 0.3)) sprite(ctx, 'falafel', lerp(sx, m.x, k), lerp(sy, m.y, k), 64 * s * 1.2);
        else text(ctx, t('face.yum'), m.x, m.y - 90, { size: 34, color: '#fde68a' });
        break;
      }
      case 'puff': {
        const sc = 0.5 + 0.8 * clamp01(this.v / 1.15);
        if (this.anim > 0.5) sprite(ctx, 'burst', X(0.2), H * 0.45, 140 * s * 1.2);
        else sprite(ctx, 'balloon', X(0.2), H * 0.45, 120 * s * 1.2 * sc, Math.sin(this.elapsed * 1.6) * 0.06);
        break;
      }
    }
  }

  /** Effort meter with the coach's target line + hold ring; L/R bars for one-sided muscles. */
  drawMeter(ctx, W, H) {
    const rtl = document.dir === 'rtl';
    const x = rtl ? 70 : W - 70;
    const top = this.cfg.sided ? H * 0.37 : H * 0.24;
    const h = this.cfg.sided ? H * 0.3 : H * 0.42;
    const max = 1.3;
    const fill = clamp01(this.v / max);
    ctx.save();
    ctx.fillStyle = 'rgba(52,24,45,.75)';
    roundRect(ctx, x - 22, top - 10, 44, h + 20, 16);
    ctx.fill();
    const reach = this.v >= this.goal;
    const g = ctx.createLinearGradient(0, top + h, 0, top);
    g.addColorStop(0, '#b2a6c6');
    g.addColorStop(1, reach ? '#4ade80' : '#fbbf24');
    ctx.fillStyle = g;
    roundRect(ctx, x - 12, top + h * (1 - fill), 24, h * fill, 10);
    ctx.fill();
    const ty = top + h * (1 - this.goal / max);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 26, ty);
    ctx.lineTo(x + 26, ty);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x + (rtl ? 34 : -34), ty, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ring(ctx, x, top + h + 50, 24, clamp01(this.hold / this.holdTime), '#4ade80', 6);

    if (this.cfg.sided) {
      const f = this.app.face.state;
      const a = this.value(f) ?? 0;
      const o = this.other(f) ?? 0;
      const sym = Math.round((Math.min(a, o) / Math.max(a, o, 1e-3)) * 100);
      // panel stacked above the meter (the other side of the screen is the theme's)
      const pw = 230;
      const px = rtl ? 16 : W - 16 - pw;
      const py = H * 0.2 + 12;
      ctx.save();
      ctx.fillStyle = 'rgba(52,24,45,.75)';
      roundRect(ctx, px, py - 10, pw, 92, 14);
      ctx.fill();
      ctx.restore();
      const labelX = rtl ? px + pw - 14 : px + 14;
      const barX = rtl ? px + 14 : px + pw - 14 - 110;
      const bar = (label, val, y, color) => {
        text(ctx, label, labelX, y, { size: 14, align: rtl ? 'right' : 'left', color: '#cbd5e1', stroke: null });
        ctx.fillStyle = 'rgba(255,255,255,.15)';
        ctx.fillRect(barX, y - 6, 110, 12);
        ctx.fillStyle = color;
        ctx.fillRect(rtl ? barX + 110 * (1 - clamp01(val / max)) : barX, y - 6, 110 * clamp01(val / max), 12);
      };
      bar(t('face.weak'), a, py + 10, '#fbbf24');
      bar(t('face.strong'), o, py + 34, '#e7b6d3');
      text(ctx, a > 0.15 || o > 0.15 ? t('face.sym', { n: fmt(sym) }) : '—', px + pw / 2, py + 62, { size: 15, color: '#e2e8f0', stroke: null });
    }
  }

  summary() {
    const s = super.summary();
    s.symmetry = this.sym.length ? Math.round((this.sym.reduce((a, b) => a + b, 0) / this.sym.length) * 100) : null;
    return s;
  }
}

function dashed(ctx, x0, y, x1) {
  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = 'rgba(255,255,255,.7)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, Math.max(0, h), Math.min(r, Math.max(0, h) / 2));
  else ctx.rect(x, y, w, Math.max(0, h));
}
