// Open the door: pinch the key, carry it to the lock, then rotate the wrist
// while *keeping* the pinch. Combines precision grip with forearm rotation.

import { BaseGame } from './base.js';
import { text, ring } from '../ui/draw.js';
import { sprite } from '../ui/sprites.js';
import { t } from '../i18n.js';

export class KeyGame extends BaseGame {
  constructor(app, coach) {
    super(app, coach);
    this.reset();
  }

  reset() {
    const g = this.geom();
    this.key = { x: g.home.x, y: g.home.y };
    this.phase = 'free'; // free → held → inserted → open
    this.t = 0;
    this.everHeld = false;
    this.turn = 0;
    this.openT = 0;
  }

  geom() {
    const { W, H } = this.app;
    const pf = this.app.playfield;
    const cx = ((pf.x0 + pf.x1) / 2) * W;
    const dw = H * 0.3;
    return {
      door: { x: cx + H * 0.12, y: H * 0.5, w: dw, h: H * 0.62 },
      hole: { x: cx + H * 0.12 - dw * 0.32, y: H * 0.52 },
      home: { x: cx - H * 0.28, y: H * 0.72 },
    };
  }

  update(dt) {
    this.elapsed += dt;
    this.fx.update(dt);
    const P = this.coach.params;
    const g = this.geom();
    const cur = this.cursor('pinch');
    const latch = this.app.tracker.pinchLatch;
    const R = this.app.H * 0.06 * P.targetScale;
    const roll = this.app.hand.present ? this.app.hand.roll : 0;

    if (this.phase === 'open') {
      this.openT += dt;
      if (this.openT > 1.6) this.reset();
      return;
    }
    this.t += dt;

    if (this.phase === 'free') {
      this.near = cur && Math.hypot(cur.x - this.key.x, cur.y - this.key.y) < R * 1.3;
      if (this.near && latch.justOn) {
        this.phase = 'held';
        this.everHeld = true;
        this.app.sound.tick();
      }
    } else if (this.phase === 'held') {
      if (!cur || !latch.active) {
        this.phase = 'free';
        this.key = { ...g.home };
      } else {
        this.key.x += (cur.x - this.key.x) * Math.min(1, dt * 18);
        this.key.y += (cur.y - this.key.y) * Math.min(1, dt * 18);
        if (Math.hypot(this.key.x - g.hole.x, this.key.y - g.hole.y) < R * 1.4) {
          this.phase = 'inserted';
          this.key = { ...g.hole };
          this.rollAtInsert = roll;
          this.app.sound.tick();
        }
      }
    } else if (this.phase === 'inserted') {
      if (!latch.active) {
        // let go of the key: it pops back, no penalty
        this.phase = 'free';
        this.key = { ...g.home };
      } else {
        this.turn = Math.max(0, roll - Math.min(this.rollAtInsert, P.rollTarget * 0.3));
        if (this.turn >= P.rollTarget * 0.85 || roll >= P.rollTarget) {
          this.phase = 'open';
          this.succeed(g.door.x, g.door.y - g.door.h * 0.3, { rtMs: this.t * 1000, label: t('key.opened') });
        }
      }
    }
    if (this.phase !== 'open' && this.t > P.timeLimit + 10) {
      this.failed(g.door.x, g.door.y, this.everHeld ? 'grip' : 'reach');
      this.reset();
    }
  }

  draw(ctx) {
    const { W, H } = this.app;
    const P = this.coach.params;
    const g = this.geom();
    const R = H * 0.06 * P.targetScale;
    const d = g.door;
    // wall + door
    ctx.save();
    const openK = this.phase === 'open' ? Math.min(1, this.openT / 0.6) : 0;
    ctx.fillStyle = 'rgba(15,23,42,.55)';
    ctx.fillRect(d.x - d.w / 2 - 14, d.y - d.h / 2 - 14, d.w + 28, d.h + 14);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(d.x - d.w / 2, d.y - d.h / 2, d.w, d.h); // light behind the door
    const dw = d.w * (1 - openK * 0.8);
    const grd = ctx.createLinearGradient(d.x - d.w / 2, 0, d.x + d.w / 2, 0);
    grd.addColorStop(0, '#7c4a2d');
    grd.addColorStop(1, '#5b3420');
    ctx.fillStyle = grd;
    ctx.fillRect(d.x + d.w / 2 - dw, d.y - d.h / 2, dw, d.h);
    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(d.x + d.w / 2 - dw + 12, d.y - d.h / 2 + 14, dw - 24, d.h * 0.4);
    ctx.strokeRect(d.x + d.w / 2 - dw + 12, d.y + 4, dw - 24, d.h * 0.4);
    if (!openK) {
      // lock plate + keyhole
      ctx.fillStyle = '#d4af37';
      ctx.fillRect(g.hole.x - 16, g.hole.y - 30, 32, 60);
      ctx.fillStyle = '#111';
      ctx.beginPath();
      ctx.arc(g.hole.x, g.hole.y - 6, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(g.hole.x - 3, g.hole.y - 6, 6, 18);
    }
    ctx.restore();

    if (this.phase === 'held') {
      ring(ctx, g.hole.x, g.hole.y, R * 1.4, 1, 'rgba(74,222,128,.8)', 3);
    }
    if (this.phase !== 'open') {
      const rot = this.phase === 'inserted' ? (Math.min(this.turn, P.rollTarget) * Math.PI) / 180 : -0.6;
      sprite(ctx, 'key', this.key.x, this.key.y, R * 2.2, rot);
      if (this.near && this.phase === 'free') ring(ctx, this.key.x, this.key.y, R * 1.2, 1, '#fbbf24', 4);
    }
    if (this.phase === 'inserted') {
      ring(ctx, g.hole.x, g.hole.y, R * 1.5, Math.min(1, this.turn / (P.rollTarget * 0.85)), '#4ade80', 8);
    }

    const cur = this.cursor('pinch');
    if (this.phase === 'free' && cur) this.drawEffortRing(ctx, cur, this.app.hand.pinch, this.coach.thresholds.pinchOn);
    this.drawCursor(ctx, cur, this.app.tracker.pinchLatch.active, '');

    let hint;
    if (!this.app.hand.present) hint = t('g.showHand');
    else if (this.phase === 'free') hint = t('key.free');
    else if (this.phase === 'held') hint = t('key.held');
    else if (this.phase === 'inserted') hint = t('key.inserted');
    else hint = t('key.open');
    text(ctx, hint, W / 2, Math.max(H * 0.12, 172), { size: 32 }); // below the HUD
    this.fx.draw(ctx);
  }
}
