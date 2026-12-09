// Pour tea: rotate the wrist/forearm (pronation–supination) to tilt the
// teapot and fill the glass. Hold the angle steadily — smoothness counts.

import { BaseGame } from './base.js';
import { text } from '../ui/draw.js';
import { sprite } from '../ui/sprites.js';
import { t } from '../i18n.js';

export class TeaGame extends BaseGame {
  constructor(app, coach) {
    super(app, coach);
    this.fill = 0;
    this.phase = 'reset'; // reset → ready → (pouring) → done
    this.glassT = 0;
    this.maxRoll = 0;
    this.doneT = 0;
    this.poured = [];
    this.wobble = [];
  }

  geom() {
    const { W, H } = this.app;
    const pf = this.app.playfield;
    const cx = ((pf.x0 + pf.x1) / 2) * W;
    return { pot: { x: cx - H * 0.12, y: H * 0.36, s: H * 0.11 }, glass: { x: cx + H * 0.14, y: H * 0.74, w: H * 0.1, h: H * 0.2 } };
  }

  update(dt) {
    this.elapsed += dt;
    this.fx.update(dt);
    const P = this.coach.params;
    const h = this.app.hand;
    const roll = h.present ? h.roll : 0;
    const target = P.rollTarget;
    const g = this.geom();
    this.pouring = false;

    if (this.phase === 'done') {
      this.doneT -= dt;
      if (this.doneT <= 0) {
        this.fill = 0;
        this.phase = 'reset';
      }
      return;
    }
    if (this.phase === 'reset') {
      if (roll < target * 0.45) {
        this.phase = 'ready';
        this.glassT = 0;
        this.maxRoll = 0;
        this.wobble = [];
      }
      return;
    }
    // ready / pouring
    this.glassT += dt;
    this.maxRoll = Math.max(this.maxRoll, roll);
    this.pouring = h.present && roll >= target;
    if (this.pouring) {
      this.fill = Math.min(1, this.fill + dt * 0.24);
      this.wobble.push(roll);
      if (Math.random() < 0.3) this.app.sound.pour();
    }
    if (this.fill >= 1) {
      // smoothness: low variance of the angle while pouring = steady hand
      const m = this.wobble.reduce((a, b) => a + b, 0) / Math.max(1, this.wobble.length);
      const sd = Math.sqrt(this.wobble.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, this.wobble.length));
      const quality = Math.max(0, Math.min(1, 1 - sd / 15));
      this.succeed(g.glass.x, g.glass.y - g.glass.h, { rtMs: this.glassT * 1000, quality, label: quality > 0.7 ? t('tea.perfect') : '+1' });
      this.phase = 'done';
      this.doneT = 1.4;
    } else if (this.glassT > P.timeLimit + 8) {
      this.failed(g.glass.x, g.glass.y - g.glass.h, this.maxRoll > 3 ? 'grip' : 'reach');
      this.fill = 0;
      this.phase = 'reset';
    }
  }

  drawTeapot(ctx, x, y, s, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.lineJoin = 'round';
    // spout
    ctx.fillStyle = '#c9ced6';
    ctx.beginPath();
    ctx.moveTo(s * 0.55, -s * 0.05);
    ctx.quadraticCurveTo(s * 1.0, -s * 0.15, s * 1.15, -s * 0.55);
    ctx.lineTo(s * 1.25, -s * 0.5);
    ctx.quadraticCurveTo(s * 1.05, s * 0.15, s * 0.6, s * 0.3);
    ctx.closePath();
    ctx.fill();
    // handle
    ctx.strokeStyle = '#9aa3ad';
    ctx.lineWidth = s * 0.14;
    ctx.beginPath();
    ctx.arc(-s * 0.75, 0, s * 0.35, Math.PI * 0.5, Math.PI * 1.5);
    ctx.stroke();
    // body
    const grd = ctx.createLinearGradient(-s, -s, s, s);
    grd.addColorStop(0, '#eef1f5');
    grd.addColorStop(1, '#8d96a3');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.75, s * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    // lid
    ctx.fillStyle = '#b8c0ca';
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.58, s * 0.38, s * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -s * 0.72, s * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // spout tip in world coords (for the tea stream)
    const tx = s * 1.2,
      ty = -s * 0.52;
    return { x: x + tx * Math.cos(angle) - ty * Math.sin(angle), y: y + tx * Math.sin(angle) + ty * Math.cos(angle) };
  }

  drawGlass(ctx, g) {
    const { x, y, w, h } = g;
    const top = y - h;
    // tea
    const fh = h * 0.92 * this.fill;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x - w / 2, top);
    ctx.lineTo(x + w / 2, top);
    ctx.lineTo(x + w * 0.38, y);
    ctx.lineTo(x - w * 0.38, y);
    ctx.closePath();
    ctx.clip();
    const grd = ctx.createLinearGradient(0, y - fh, 0, y);
    grd.addColorStop(0, '#d97706');
    grd.addColorStop(1, '#7c2d12');
    ctx.fillStyle = grd;
    ctx.fillRect(x - w, y - fh, w * 2, fh);
    ctx.restore();
    // glass outline
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.fillStyle = 'rgba(255,255,255,.08)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, top);
    ctx.lineTo(x + w / 2, top);
    ctx.lineTo(x + w * 0.38, y);
    ctx.lineTo(x - w * 0.38, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // saucer
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.beginPath();
    ctx.ellipse(x, y + 6, w * 0.85, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (this.fill >= 1) sprite(ctx, 'mint', x + w * 0.2, top - 8, w * 0.5);
  }

  draw(ctx) {
    const { W, H } = this.app;
    const P = this.coach.params;
    const h = this.app.hand;
    const roll = h.present ? h.roll : 0;
    const g = this.geom();
    const visAngle = (Math.min(roll, 110) * Math.PI) / 180 * 0.9;
    const tip = this.drawTeapot(ctx, g.pot.x, g.pot.y, g.pot.s, visAngle);
    if (this.pouring) {
      ctx.save();
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.quadraticCurveTo(tip.x + 18, (tip.y + g.glass.y) / 2, g.glass.x, g.glass.y - g.glass.h * 0.92 * this.fill);
      ctx.stroke();
      ctx.restore();
    }
    this.drawGlass(ctx, g.glass);

    // angle gauge
    const gx = g.pot.x,
      gy = g.pot.y + g.pot.s * 1.6,
      gr = g.pot.s * 0.9;
    ctx.save();
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,.2)';
    ctx.beginPath();
    ctx.arc(gx, gy, gr, Math.PI, Math.PI * 2);
    ctx.stroke();
    const a = (d) => Math.PI + (Math.min(d, 120) / 120) * Math.PI;
    ctx.strokeStyle = roll >= P.rollTarget ? '#4ade80' : '#fbbf24';
    ctx.beginPath();
    ctx.arc(gx, gy, gr, Math.PI, a(roll));
    ctx.stroke();
    // target tick
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    const ta = a(P.rollTarget);
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(ta) * (gr - 16), gy + Math.sin(ta) * (gr - 16));
    ctx.lineTo(gx + Math.cos(ta) * (gr + 16), gy + Math.sin(ta) * (gr + 16));
    ctx.stroke();
    ctx.restore();
    text(ctx, `${Math.round(roll)}° / ${Math.round(P.rollTarget)}°`, gx, gy - 14, { size: 22 });

    let hint = '';
    if (!h.present) hint = t('g.showHand');
    else if (this.phase === 'reset') hint = t('tea.reset');
    else if (this.phase === 'done') hint = t('tea.done');
    else if (!this.pouring) hint = t('tea.pour');
    else hint = t('tea.hold');
    text(ctx, hint, W / 2, Math.max(H * 0.12, 172), { size: 32 }); // below the HUD
    this.fx.draw(ctx);
  }
}
