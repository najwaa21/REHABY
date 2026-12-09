// Count money: bend ONE finger at a time while the others stay straight.
// Trains finger individuation (fractionated movement), usually the last
// ability to return after a stroke.

import { BaseGame } from './base.js';
import { text } from '../ui/draw.js';
import { sprite } from '../ui/sprites.js';
import { t, fmt } from '../i18n.js';

const ORDER = [1, 2, 3, 4, 0, 1, 2, 4, 3, 0];
const NOTES = [5, 10, 20, 50];

export class MoneyGame extends BaseGame {
  constructor(app, coach) {
    super(app, coach);
    this.i = 0;
    this.target = ORDER[0];
    this.phase = 'bend'; // bend → relax
    this.t = 0;
    this.holdT = 0;
    this.total = 0;
    this.bestTarget = 1;
    this.fly = [];
  }

  update(dt) {
    this.elapsed += dt;
    this.fx.update(dt);
    const P = this.coach.params;
    const h = this.app.hand;
    const { W, H } = this.app;
    this.fly.forEach((f) => (f.k = Math.min(1, f.k + dt * 2)));
    this.fly = this.fly.filter((f) => f.k < 1);
    if (!h.present) return;
    const f = h.fingers;
    const others = f.filter((_, i) => i !== this.target);
    const othersMean = others.reduce((a, b) => a + b, 0) / others.length;
    const bendThr = 1 - Math.min(1, this.coach.demand);
    this.bestTarget = Math.min(this.bestTarget, f[this.target]);
    this.state = { bent: f[this.target] < bendThr, othersOk: othersMean > P.othersMin, othersMean, bendThr };

    if (this.phase === 'relax') {
      if (Math.min(...f) > 0.55) {
        this.phase = 'bend';
        this.i++;
        this.target = ORDER[this.i % ORDER.length];
        this.t = 0;
        this.bestTarget = 1;
      }
      return;
    }
    this.t += dt;
    if (this.state.bent && this.state.othersOk) {
      this.holdT += dt;
      if (this.holdT > 0.3) {
        const note = NOTES[this.i % NOTES.length];
        this.total += note;
        // individuation index: how much more the target bent than the others
        const quality = Math.max(0, Math.min(1, othersMean - f[this.target]));
        this.succeed(W * 0.5, H * 0.35, { rtMs: this.t * 1000, quality, label: t('money.plus', { n: fmt(note) }) });
        this.fly.push({ k: 0 });
        this.phase = 'relax';
        this.holdT = 0;
      }
    } else {
      this.holdT = 0;
    }
    if (this.t > P.timeLimit) {
      // couldn't bend it enough → ROM issue; bent but others followed → independence issue
      this.failed(W * 0.5, H * 0.35, this.bestTarget > bendThr ? 'grip' : 'reach');
      this.phase = 'relax';
    }
  }

  draw(ctx) {
    const { W, H } = this.app;
    const h = this.app.hand;
    const pf = this.app.playfield;
    const cx = ((pf.x0 + pf.x1) / 2) * W;

    // finger chips
    const chipW = Math.min(150, (pf.x1 - pf.x0) * W / 5.4);
    for (let i = 0; i < 5; i++) {
      const x = cx + (document.dir === 'rtl' ? 2 - i : i - 2) * (chipW + 8);
      const y = Math.max(H * 0.22, 230);
      const on = i === this.target && this.phase === 'bend';
      ctx.fillStyle = on ? '#fbbf24' : 'rgba(15,23,42,.6)';
      ctx.strokeStyle = on ? '#fff' : 'rgba(255,255,255,.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x - chipW / 2, y - 24, chipW, 48, 14);
      ctx.fill();
      ctx.stroke();
      text(ctx, t('finger.' + i), x, y, { size: 20, color: on ? '#1f2937' : '#fff', stroke: null });
      // live per-finger bar
      if (h.present) {
        const v = Math.max(0, Math.min(1, h.fingers[i]));
        const bh = H * 0.12;
        ctx.fillStyle = 'rgba(255,255,255,.15)';
        ctx.fillRect(x - 10, y + 36, 20, bh);
        ctx.fillStyle = i === this.target ? '#fbbf24' : v > this.coach.params.othersMin ? '#e7b6d3' : '#f87171';
        ctx.fillRect(x - 10, y + 36 + bh * (1 - v), 20, bh * v);
        if (i === this.target && this.state) {
          ctx.fillStyle = '#fff';
          ctx.fillRect(x - 16, y + 36 + bh * (1 - this.state.bendThr), 32, 3);
        }
      }
    }

    // money piles
    const pileL = { x: cx - H * 0.3, y: H * 0.8 };
    const pileR = { x: cx + H * 0.3, y: H * 0.8 };
    for (let k = 0; k < 4; k++) sprite(ctx, 'banknote', pileL.x, pileL.y - k * 6, H * 0.13);
    const counted = Math.min(8, this.successes);
    for (let k = 0; k < counted; k++) sprite(ctx, 'banknote', pileR.x, pileR.y - k * 6, H * 0.13);
    for (const f of this.fly) {
      const x = pileL.x + (pileR.x - pileL.x) * f.k;
      const y = pileL.y - Math.sin(f.k * Math.PI) * H * 0.2;
      sprite(ctx, 'banknote', x, y, H * 0.13, Math.sin(f.k * 6) * 0.4);
    }
    text(ctx, t('money.total', { n: fmt(this.total) }), pileR.x, pileR.y + H * 0.1, { size: 30, color: '#bbf7d0' });

    let hint;
    if (!h.present) hint = t('g.showHand');
    else if (this.phase === 'relax') hint = t('money.relax');
    else if (this.state && this.state.bent && !this.state.othersOk) hint = t('money.others');
    else hint = t('money.bend', { f: t('finger.' + this.target) });
    text(ctx, hint, W / 2, Math.max(H * 0.1, 172), { size: 32 }); // below the HUD
    this.fx.draw(ctx);
  }
}
