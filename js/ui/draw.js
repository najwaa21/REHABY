import { HAND_CONNECTIONS } from '../cv/features.js';
import { isRTL } from '../i18n.js';

export function text(ctx, str, x, y, { size = 24, color = '#fff', weight = 700, align = 'center', stroke = 'rgba(0,0,0,.55)' } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px Cairo, Tahoma, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.direction = isRTL() ? 'rtl' : 'ltr';
  if (stroke) {
    ctx.lineWidth = Math.max(3, size / 7);
    ctx.strokeStyle = stroke;
    ctx.lineJoin = 'round';
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

export function ring(ctx, x, y, r, frac, color = '#4ade80', width = 6) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = 'rgba(255,255,255,.18)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, frac)));
  ctx.stroke();
  ctx.restore();
}

/** Thin tracking skeleton (the real, detected hand). */
export function drawSkeleton(ctx, pts, { color = 'rgba(255,255,255,.75)', joint = '#e7b6d3', highlight = -1, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.beginPath();
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
    ctx.stroke();
  }
  for (let i = 0; i < pts.length; i++) {
    const inHighlight = highlight >= 0 && i >= highlight * 4 + 1 && i <= highlight * 4 + 4;
    ctx.fillStyle = inHighlight ? '#fbbf24' : joint;
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, inHighlight ? 7 : 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Solid "flesh" hand — used for the virtual mirrored hand in mirror therapy. */
export function drawVirtualHand(ctx, pts, { closed = false, highlight = -1 } = {}) {
  const scale = Math.hypot(pts[0].x - pts[9].x, pts[0].y - pts[9].y);
  ctx.save();
  ctx.shadowColor = closed ? 'rgba(74,222,128,.9)' : 'rgba(251,191,36,.8)';
  ctx.shadowBlur = 28;
  ctx.fillStyle = '#e8b48f';
  ctx.strokeStyle = '#e8b48f';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // palm
  ctx.beginPath();
  [0, 1, 5, 9, 13, 17].forEach((i, k) => (k ? ctx.lineTo(pts[i].x, pts[i].y) : ctx.moveTo(pts[i].x, pts[i].y)));
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = scale * 0.3;
  ctx.stroke();
  // fingers
  const chains = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
  chains.forEach((c, f) => {
    ctx.strokeStyle = f === highlight ? '#fbbf24' : '#e8b48f';
    ctx.lineWidth = scale * (f === 0 ? 0.26 : f === 4 ? 0.19 : 0.23);
    ctx.beginPath();
    c.forEach((i, k) => (k ? ctx.lineTo(pts[i].x, pts[i].y) : ctx.moveTo(pts[i].x, pts[i].y)));
    ctx.stroke();
  });
  ctx.shadowBlur = 0;
  // nails
  ctx.fillStyle = '#f6d7c3';
  for (const i of [4, 8, 12, 16, 20]) {
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, scale * 0.07, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Simple particle + floating-text effects. */
export class FX {
  constructor() {
    this.items = [];
  }
  burst(x, y, color = '#fbbf24', n = 18) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 120 + Math.random() * 260;
      this.items.push({ kind: 'p', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 120, life: 0.9, max: 0.9, color, r: 3 + Math.random() * 4 });
    }
  }
  float(x, y, str, color = '#fff') {
    this.items.push({ kind: 't', x, y, vy: -60, life: 1.3, max: 1.3, str, color });
  }
  update(dt) {
    for (const p of this.items) {
      p.life -= dt;
      if (p.kind === 'p') {
        p.vy += 500 * dt;
        p.x += p.vx * dt;
      }
      p.y += p.vy * dt;
    }
    this.items = this.items.filter((p) => p.life > 0);
  }
  draw(ctx) {
    for (const p of this.items) {
      const a = Math.max(0, p.life / p.max);
      if (p.kind === 'p') {
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        ctx.save();
        ctx.globalAlpha = a;
        text(ctx, p.str, p.x, p.y, { size: 34, color: p.color });
        ctx.restore();
      }
    }
  }
}
