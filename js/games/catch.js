// Catch & place: items fall; close the hand (fist) or pinch over an item to
// grab it, carry it to the basket and open the hand to drop it in.
// Trains grasp + release, the core of most daily-life tasks.

import { BaseGame } from './base.js';
import { text } from '../ui/draw.js';
import { sprite } from '../ui/sprites.js';
import { t } from '../i18n.js';

const THEMES = {
  fruit: { items: ['apple', 'orange', 'pear', 'lemon'], kinds: ['apple', 'orange', 'pear', 'lemon'], basket: 'basket', basket3d: 'basket', size: 0.085 },
  bread: { items: ['flatbread', 'baguette', 'flatbread'], kinds: ['flatbread', 'baguette', 'flatbread'], basket: 'bag', basket3d: 'bag', size: 0.09 },
  grape: { items: ['grapes', 'cherry', 'olive', 'grapes'], kinds: ['grapes', 'cherry', 'olive', 'grapes'], basket: 'bowl', basket3d: 'bowl', size: 0.06 },
};

export class CatchGame extends BaseGame {
  constructor(app, coach, { theme = 'fruit', mode = 'grip' } = {}) {
    super(app, coach);
    this.theme = THEMES[theme];
    this.themeId = theme;
    this.mode = mode;
    this.items = [];
    this.held = null;
    this.spawnT = 0.8;
  }

  get latch() {
    return this.mode === 'pinch' ? this.app.tracker.pinchLatch : this.app.tracker.grip;
  }

  basket() {
    const { W, H } = this.app;
    const pf = this.app.playfield;
    return { x: ((pf.x0 + pf.x1) / 2) * W, y: H * 0.84, r: H * 0.11 };
  }

  spawn() {
    const { W, H } = this.app;
    const pf = this.app.playfield;
    const mid = (pf.x0 + pf.x1) / 2;
    const gap = 0.11;
    // spawn on either side of the basket so items never fall into it by themselves
    const left = Math.random() < 0.5;
    const lo = left ? pf.x0 + 0.03 : mid + gap;
    const hi = left ? mid - gap : pf.x1 - 0.03;
    const u = lo + Math.random() * Math.max(0.01, hi - lo);
    const k = Math.floor(Math.random() * this.theme.items.length);
    const e = this.theme.items[k];
    const obj = this.app.gl ? this.app.gl.spawn(this.theme.kinds[k % this.theme.kinds.length]) : null;
    this.items.push({ x: u * W, y: -H * 0.05, e, obj, spinY: Math.random() * 6, state: 'fall', born: this.app.time, hover: 0, rot: (Math.random() - 0.5) * 0.6, spin: (Math.random() - 0.5) * 1.2 });
  }

  update(dt) {
    this.elapsed += dt;
    this.fx.update(dt);
    const P = this.coach.params;
    const { H } = this.app;
    const R = this.theme.size * H * P.targetScale;
    const cur = this.cursor(this.mode === 'pinch' ? 'pinch' : 'palm');
    const latch = this.latch;
    const b = this.basket();

    this.spawnT -= dt;
    const active = this.items.filter((i) => i.state !== 'gone').length;
    if (this.spawnT <= 0 && active < P.maxItems) {
      this.spawn();
      this.spawnT = P.spawnEvery;
    }

    for (const it of this.items) {
      if (it.state === 'fall') {
        it.y += P.speed * H * dt;
        it.rot += it.spin * dt;
        const near = cur && Math.hypot(cur.x - it.x, cur.y - it.y) < R * 1.25;
        it.near = near;
        if (near) it.hover += dt;
        if (near && latch.justOn && !this.held) {
          it.state = 'held';
          this.held = it;
          this.app.sound.tick();
        } else if (it.y > H * 0.97) {
          it.state = 'gone';
          this.failed(it.x, H * 0.9, it.hover > 0.35 ? 'grip' : 'reach');
          this.app.gl?.remove(it.obj);
        }
      } else if (it.state === 'held') {
        if (!cur) {
          it.state = 'fall';
          this.held = null;
          continue;
        }
        it.x += (cur.x - it.x) * Math.min(1, dt * 18);
        it.y += (cur.y - it.y) * Math.min(1, dt * 18);
        if (latch.justOff || !latch.active) {
          this.held = null;
          if (Math.hypot(it.x - b.x, it.y - b.y) < b.r * 1.3) {
            it.state = 'gone';
            this.app.gl?.remove(it.obj);
            this.succeed(b.x, b.y - b.r, { rtMs: (this.app.time - it.born) * 1000 });
          } else {
            it.state = 'fall'; // dropped outside: not a failure, just falls again
          }
        }
      }
    }
    this.items = this.items.filter((i) => i.state !== 'gone');
  }

  dispose() {
    for (const it of this.items) this.app.gl?.remove(it.obj);
    this.app.gl?.remove(this.basketObj);
  }

  draw(ctx) {
    const { W, H } = this.app;
    const P = this.coach.params;
    const R = this.theme.size * H * P.targetScale;
    const b = this.basket();
    const cur = this.cursor(this.mode === 'pinch' ? 'pinch' : 'palm');
    const latch = this.latch;

    // ground
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.fillRect(this.app.playfield.x0 * W, H * 0.97, (this.app.playfield.x1 - this.app.playfield.x0) * W, H * 0.03);
    // basket target glow when carrying
    if (this.held) {
      ctx.save();
      ctx.fillStyle = 'rgba(74,222,128,.18)';
      ctx.strokeStyle = 'rgba(74,222,128,.8)';
      ctx.setLineDash([10, 8]);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    const gl = this.app.gl;
    if (gl) {
      if (!this.basketObj) this.basketObj = gl.spawn(this.theme.basket3d);
      gl.place(this.basketObj, b.x, b.y + b.r * 0.15, b.r, { rx: 0.35 });
    } else sprite(ctx, this.theme.basket, b.x, b.y, b.r * 1.9);

    for (const it of this.items) {
      if (it.near && it.state === 'fall') {
        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(it.x, it.y, R * 1.15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (it.obj) {
        it.spinY += 0.02;
        gl.place(it.obj, it.x, it.y, R * (it.state === 'held' ? 0.9 : 1), { ry: it.spinY, rz: it.state === 'held' ? 0 : it.rot, glow: it.near || it.state === 'held' });
      } else sprite(ctx, it.e, it.x, it.y, R * 1.6, it.state === 'held' ? 0 : it.rot);
    }

    const value = this.mode === 'pinch' ? this.app.hand.pinch : this.app.hand.open;
    if (cur && !this.held) this.drawEffortRing(ctx, cur, value, this.coach.thresholds.gripOn);
    const hint = this.held ? t(`catch.${this.themeId}.drop`) : this.items.some((i) => i.near) ? t(`catch.${this.themeId}.grab`) : '';
    this.drawCursor(ctx, cur, latch.active, hint);
    this.fx.draw(ctx);
    if (!this.app.hand.present) text(ctx, t('g.showHand'), W / 2, H * 0.5, { size: 34 });
  }
}
