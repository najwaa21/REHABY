// Vector sprites drawn with the Canvas API — the game art (no emoji, no
// image downloads). Each sprite is drawn once per size bucket into an
// offscreen bitmap and then blitted, so drawing is as cheap as an image.
//
//   sprite(ctx, 'apple', x, y, size, rot?, alpha?)   size = box width in px
//   spriteURL('apple', 96)                             → data URL for <img>

const RES = 2; // supersampling for crisp edges
const cache = new Map();

// ------------------------------------------------------------------ helpers
const TAU = Math.PI * 2;
function circle(g, x, y, r, fill, stroke, lw = 0.04) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  if (stroke) {
    g.lineWidth = lw;
    g.strokeStyle = stroke;
    g.stroke();
  }
}
function ellipse(g, x, y, rx, ry, rot, fill) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot || 0, 0, TAU);
  g.fillStyle = fill;
  g.fill();
}
function shine(g, x, y, r) {
  ellipse(g, x, y, r, r * 0.6, -0.6, 'rgba(255,255,255,.45)');
}
function radial(g, x, y, r, c0, c1) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  gr.addColorStop(0, c0);
  gr.addColorStop(1, c1);
  return gr;
}
function leaf(g, x, y, len, rot, color = '#5aa469') {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.5, -len * 0.45, len, 0);
  g.quadraticCurveTo(len * 0.5, len * 0.45, 0, 0);
  g.fillStyle = color;
  g.fill();
  g.restore();
}
function stem(g, x0, y0, x1, y1, w = 0.06, color = '#6b4423') {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.lineWidth = w;
  g.lineCap = 'round';
  g.strokeStyle = color;
  g.stroke();
}
function rrect(g, x, y, w, h, r, fill, stroke, lw = 0.04) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  if (stroke) {
    g.lineWidth = lw;
    g.strokeStyle = stroke;
    g.stroke();
  }
}

// Face icon base (used by the face-exercise icons): brand-pink circle face.
function face(g, draw) {
  circle(g, 0, 0, 0.9, radial(g, 0, 0, 0.9, '#fbe3ee', '#e7b0c9'));
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#6b3457';
  g.fillStyle = '#6b3457';
  g.lineWidth = 0.09;
  draw();
}
const eyes = (g, closed = false, lift = 0) => {
  for (const sx of [-1, 1]) {
    if (closed) {
      g.beginPath();
      g.moveTo(sx * 0.42, -0.18);
      g.quadraticCurveTo(sx * 0.3, -0.06, sx * 0.18, -0.18);
      g.stroke();
    } else circle(g, sx * 0.3, -0.2, 0.09, '#6b3457');
    g.beginPath();
    g.moveTo(sx * 0.45, -0.42 - lift);
    g.quadraticCurveTo(sx * 0.3, -0.52 - lift * 1.3, sx * 0.15, -0.44 - lift);
    g.stroke();
  }
};

// ------------------------------------------------------------------ sprites
// Each draws inside the unit box [-1,1]² (y down).
const DRAW = {
  apple(g) {
    g.beginPath();
    g.moveTo(0, -0.55);
    g.bezierCurveTo(0.55, -0.95, 1.05, -0.35, 0.8, 0.3);
    g.bezierCurveTo(0.62, 0.85, 0.22, 0.95, 0, 0.78);
    g.bezierCurveTo(-0.22, 0.95, -0.62, 0.85, -0.8, 0.3);
    g.bezierCurveTo(-1.05, -0.35, -0.55, -0.95, 0, -0.55);
    g.fillStyle = radial(g, 0, 0.1, 0.95, '#ff7a85', '#c81e3a');
    g.fill();
    stem(g, 0, -0.5, 0.08, -0.85);
    leaf(g, 0.08, -0.72, 0.42, -0.5);
    shine(g, -0.42, -0.2, 0.16);
  },
  orange(g) {
    circle(g, 0, 0.05, 0.82, radial(g, 0, 0.05, 0.82, '#ffc06b', '#ea7a12'));
    for (let i = 0; i < 14; i++) circle(g, Math.cos(i * 2.3) * 0.5, 0.05 + Math.sin(i * 1.7) * 0.5, 0.025, 'rgba(180,80,0,.25)');
    leaf(g, 0.02, -0.74, 0.36, -0.4);
    shine(g, -0.35, -0.25, 0.15);
  },
  pear(g) {
    g.beginPath();
    g.moveTo(0, -0.75);
    g.bezierCurveTo(0.3, -0.75, 0.3, -0.25, 0.55, 0.05);
    g.bezierCurveTo(0.95, 0.5, 0.6, 0.95, 0, 0.92);
    g.bezierCurveTo(-0.6, 0.95, -0.95, 0.5, -0.55, 0.05);
    g.bezierCurveTo(-0.3, -0.25, -0.3, -0.75, 0, -0.75);
    g.fillStyle = radial(g, 0, 0.3, 0.9, '#dfe86a', '#93a62a');
    g.fill();
    stem(g, 0, -0.72, 0.06, -0.95);
    leaf(g, 0.06, -0.85, 0.32, -0.3);
    shine(g, -0.3, 0.15, 0.14);
  },
  lemon(g) {
    g.beginPath();
    g.ellipse(0, 0, 0.85, 0.6, -0.2, 0, TAU);
    g.fillStyle = radial(g, 0, 0, 0.85, '#fff59a', '#e9c31a');
    g.fill();
    ellipse(g, 0.86, -0.18, 0.12, 0.09, -0.2, '#e9c31a');
    ellipse(g, -0.86, 0.18, 0.1, 0.08, -0.2, '#e9c31a');
    shine(g, -0.3, -0.25, 0.14);
  },
  cherry(g) {
    g.beginPath();
    g.moveTo(-0.38, 0.2);
    g.quadraticCurveTo(-0.2, -0.5, 0.1, -0.85);
    g.moveTo(0.4, 0.3);
    g.quadraticCurveTo(0.3, -0.4, 0.1, -0.85);
    g.lineWidth = 0.06;
    g.strokeStyle = '#6b4423';
    g.stroke();
    leaf(g, 0.1, -0.85, 0.38, -0.2);
    circle(g, -0.38, 0.42, 0.4, radial(g, -0.38, 0.42, 0.4, '#ff5a6e', '#9b0f2a'));
    circle(g, 0.42, 0.5, 0.4, radial(g, 0.42, 0.5, 0.4, '#ff5a6e', '#9b0f2a'));
    shine(g, -0.5, 0.3, 0.09);
    shine(g, 0.3, 0.38, 0.09);
  },
  olive(g) {
    g.beginPath();
    g.ellipse(0, 0.05, 0.55, 0.8, 0.5, 0, TAU);
    g.fillStyle = radial(g, 0, 0, 0.8, '#8aa04a', '#4c5c1d');
    g.fill();
    leaf(g, 0.25, -0.65, 0.45, -0.8, '#7c9a5a');
    shine(g, -0.18, -0.2, 0.12);
  },
  grapes(g) {
    stem(g, 0, -0.62, 0.05, -0.95);
    leaf(g, 0.05, -0.8, 0.4, -0.25);
    const rows = [[4, -0.45], [4, -0.12], [3, 0.2], [2, 0.5], [1, 0.78]];
    for (const [n, y] of rows)
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.32;
        circle(g, x, y, 0.19, radial(g, x, y, 0.19, '#b67ad8', '#5d2a86'));
        shine(g, x - 0.06, y - 0.06, 0.05);
      }
  },
  flatbread(g) {
    ellipse(g, 0, 0, 0.92, 0.88, 0, '#c98a43');
    ellipse(g, 0, -0.03, 0.86, 0.82, 0, radial(g, 0, 0, 0.86, '#f3cc8a', '#d79c52'));
    const spots = [[0.35, 0.3], [-0.38, 0.42], [-0.2, -0.38], [0.42, -0.3], [0, 0.02], [-0.5, -0.05]];
    for (const [x, y] of spots) ellipse(g, x, y, 0.1, 0.07, x, '#a8662b');
  },
  baguette(g) {
    g.save();
    g.rotate(-0.7);
    rrect(g, -0.95, -0.3, 1.9, 0.6, 0.3, radial(g, 0, 0, 1, '#f0bd72', '#bf7b2f'));
    for (let i = -1; i <= 1; i++) ellipse(g, i * 0.5, 0, 0.22, 0.06, 0.5, '#f8dfb0');
    g.restore();
  },
  basket(g) {
    g.beginPath();
    g.moveTo(-0.95, -0.15);
    g.lineTo(0.95, -0.15);
    g.lineTo(0.7, 0.85);
    g.lineTo(-0.7, 0.85);
    g.closePath();
    g.fillStyle = '#b97a3b';
    g.fill();
    g.strokeStyle = '#8a5525';
    g.lineWidth = 0.05;
    for (let i = 0; i < 4; i++) {
      const y = 0.05 + i * 0.22;
      g.beginPath();
      g.moveTo(-0.92 + i * 0.06, y);
      g.lineTo(0.92 - i * 0.06, y);
      g.stroke();
    }
    rrect(g, -1, -0.25, 2, 0.16, 0.08, '#8a5525');
    g.beginPath();
    g.arc(0, -0.2, 0.7, Math.PI, 0);
    g.lineWidth = 0.1;
    g.stroke();
  },
  bag(g) {
    rrect(g, -0.75, -0.45, 1.5, 1.35, 0.08, '#d4ab7c');
    rrect(g, -0.75, -0.45, 1.5, 0.22, 0.06, '#b98b5b');
    g.beginPath();
    g.arc(0, -0.45, 0.35, Math.PI, 0);
    g.lineWidth = 0.1;
    g.strokeStyle = '#8b6440';
    g.stroke();
  },
  bowl(g) {
    g.beginPath();
    g.moveTo(-0.95, -0.1);
    g.quadraticCurveTo(-0.9, 0.85, 0, 0.85);
    g.quadraticCurveTo(0.9, 0.85, 0.95, -0.1);
    g.closePath();
    g.fillStyle = radial(g, 0, 0.3, 1, '#c79ad0', '#7e4a8f');
    g.fill();
    ellipse(g, 0, -0.1, 0.95, 0.2, 0, '#5f3270');
    rrect(g, -0.3, 0.82, 0.6, 0.12, 0.05, '#7e4a8f');
  },
  teaGlass(g) {
    g.beginPath();
    g.moveTo(-0.55, -0.85);
    g.lineTo(0.55, -0.85);
    g.lineTo(0.42, 0.85);
    g.lineTo(-0.42, 0.85);
    g.closePath();
    g.fillStyle = 'rgba(255,255,255,.35)';
    g.fill();
    g.beginPath();
    g.moveTo(-0.5, -0.35);
    g.lineTo(0.5, -0.35);
    g.lineTo(0.42, 0.85);
    g.lineTo(-0.42, 0.85);
    g.closePath();
    g.fillStyle = '#b4451f';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,.8)';
    g.lineWidth = 0.05;
    g.beginPath();
    g.moveTo(-0.55, -0.85);
    g.lineTo(-0.42, 0.85);
    g.lineTo(0.42, 0.85);
    g.lineTo(0.55, -0.85);
    g.stroke();
    leaf(g, 0.05, -0.55, 0.5, -0.6);
  },
  mint(g) {
    leaf(g, -0.1, 0.5, 1.1, -1.2, '#4f9d5d');
    leaf(g, -0.1, 0.5, 0.9, -0.3, '#66b072');
    leaf(g, -0.1, 0.5, 0.8, -2.1, '#5aa469');
  },
  key(g) {
    g.strokeStyle = '#a77d14';
    g.lineWidth = 0.05;
    circle(g, -0.55, 0, 0.38, radial(g, -0.55, 0, 0.38, '#ffe28a', '#d4a017'), '#a77d14');
    circle(g, -0.55, 0, 0.14, '#fff0');
    g.globalCompositeOperation = 'destination-out';
    circle(g, -0.55, 0, 0.14, '#000');
    g.globalCompositeOperation = 'source-over';
    rrect(g, -0.2, -0.09, 1.15, 0.18, 0.05, '#e0b22a', '#a77d14');
    rrect(g, 0.62, 0.05, 0.12, 0.28, 0.03, '#e0b22a', '#a77d14');
    rrect(g, 0.38, 0.05, 0.1, 0.2, 0.03, '#e0b22a', '#a77d14');
  },
  banknote(g) {
    rrect(g, -0.95, -0.5, 1.9, 1, 0.08, '#5fae7a', '#2f7a4c');
    rrect(g, -0.82, -0.38, 1.64, 0.76, 0.05, null, 'rgba(255,255,255,.5)', 0.03);
    circle(g, 0, 0, 0.26, '#3e8f5c');
    circle(g, -0.6, 0, 0.08, '#3e8f5c');
    circle(g, 0.6, 0, 0.08, '#3e8f5c');
  },
  pot(g) {
    g.beginPath();
    g.moveTo(-0.6, -0.2);
    g.lineTo(0.6, -0.2);
    g.lineTo(0.45, 0.85);
    g.lineTo(-0.45, 0.85);
    g.closePath();
    g.fillStyle = '#c8714f';
    g.fill();
    rrect(g, -0.7, -0.35, 1.4, 0.25, 0.06, '#d9865f');
    ellipse(g, 0, -0.3, 0.55, 0.08, 0, '#6b4423');
  },
  sprout(g) {
    stem(g, 0, 0.9, 0, -0.1, 0.1, '#4f9d5d');
    leaf(g, 0, -0.05, 0.7, -0.5, '#66b072');
    leaf(g, 0, 0.05, 0.6, -2.6, '#5aa469');
  },
  tulip(g) {
    stem(g, 0, 0.95, 0, -0.1, 0.1, '#4f9d5d');
    leaf(g, 0, 0.6, 0.6, -0.9, '#5aa469');
    g.beginPath();
    g.moveTo(-0.45, -0.75);
    g.lineTo(-0.22, -0.45);
    g.lineTo(0, -0.8);
    g.lineTo(0.22, -0.45);
    g.lineTo(0.45, -0.75);
    g.quadraticCurveTo(0.5, 0, 0, 0.02);
    g.quadraticCurveTo(-0.5, 0, -0.45, -0.75);
    g.fillStyle = radial(g, 0, -0.4, 0.6, '#f7a6c6', '#c2457e');
    g.fill();
  },
  sunflower(g) {
    stem(g, 0, 0.95, 0, 0.2, 0.1, '#4f9d5d');
    leaf(g, 0, 0.6, 0.55, -0.7, '#5aa469');
    leaf(g, 0, 0.7, 0.5, -2.5, '#5aa469');
    for (let i = 0; i < 14; i++) {
      g.save();
      g.translate(0, -0.25);
      g.rotate((i / 14) * TAU);
      ellipse(g, 0.48, 0, 0.26, 0.11, 0, i % 2 ? '#f6c12d' : '#fbd34d');
      g.restore();
    }
    circle(g, 0, -0.25, 0.3, '#7a4a1c');
    for (let i = 0; i < 8; i++) circle(g, Math.cos(i) * 0.15, -0.25 + Math.sin(i * 1.3) * 0.15, 0.03, '#5a3410');
  },
  balloon(g) {
    g.beginPath();
    g.moveTo(0, 0.62);
    g.bezierCurveTo(-0.15, 0.75, 0.15, 0.85, 0, 1);
    g.lineWidth = 0.03;
    g.strokeStyle = '#7f6879';
    g.stroke();
    g.beginPath();
    g.ellipse(0, -0.15, 0.62, 0.75, 0, 0, TAU);
    g.fillStyle = radial(g, 0, -0.15, 0.75, '#f3a3c7', '#b04d82');
    g.fill();
    g.beginPath();
    g.moveTo(-0.1, 0.62);
    g.lineTo(0.1, 0.62);
    g.lineTo(0, 0.52);
    g.fillStyle = '#b04d82';
    g.fill();
    shine(g, -0.25, -0.45, 0.14);
  },
  moon(g) {
    circle(g, 0, 0, 0.8, '#f8e7a8');
    g.globalCompositeOperation = 'destination-out';
    circle(g, 0.38, -0.25, 0.68, '#000');
    g.globalCompositeOperation = 'source-over';
  },
  sun(g) {
    g.strokeStyle = '#f6b32d';
    g.lineWidth = 0.1;
    g.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * 0.62, Math.sin(a) * 0.62);
      g.lineTo(Math.cos(a) * 0.9, Math.sin(a) * 0.9);
      g.stroke();
    }
    circle(g, 0, 0, 0.48, radial(g, 0, 0, 0.48, '#ffe58a', '#f6a91d'));
  },
  star(g) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 0.38 : 0.9;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = '#fde68a';
    g.fill();
  },
  cake(g) {
    rrect(g, -0.85, -0.05, 1.7, 0.8, 0.1, '#f6d6e4');
    rrect(g, -0.85, -0.05, 1.7, 0.22, 0.1, '#e7a3c3');
    for (let i = -3; i <= 3; i++) circle(g, i * 0.24, 0.17, 0.07, '#e7a3c3');
    rrect(g, -0.85, 0.42, 1.7, 0.1, 0.03, '#d886ad');
    ellipse(g, 0, 0.8, 1, 0.14, 0, '#d9d2dc');
  },
  flame(g) {
    g.beginPath();
    g.moveTo(0, -0.95);
    g.bezierCurveTo(0.55, -0.35, 0.6, 0.35, 0, 0.9);
    g.bezierCurveTo(-0.6, 0.35, -0.55, -0.35, 0, -0.95);
    g.fillStyle = radial(g, 0, 0.3, 0.9, '#fff3b0', '#f97316');
    g.fill();
    ellipse(g, 0, 0.4, 0.18, 0.3, 0, 'rgba(255,255,255,.7)');
  },
  falafel(g) {
    circle(g, 0, 0, 0.82, radial(g, 0, 0, 0.82, '#b9783a', '#6e3f17'));
    for (let i = 0; i < 18; i++) circle(g, Math.cos(i * 2.1) * 0.55, Math.sin(i * 1.3) * 0.55, 0.05, i % 3 ? '#8f5a28' : '#7fa24a');
    shine(g, -0.32, -0.32, 0.14);
  },
  burst(g) {
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const r = i % 2 ? 0.45 : 0.95;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = '#f7b2d0';
    g.fill();
    circle(g, 0, 0, 0.35, '#fde68a');
  },
  // ---- exercise icons (face track) ----
  faceSmile(g) {
    face(g, () => {
      eyes(g);
      g.beginPath();
      g.arc(0, 0.12, 0.42, 0.15 * Math.PI, 0.85 * Math.PI);
      g.stroke();
    });
  },
  faceBrow(g) {
    face(g, () => {
      eyes(g, false, 0.14);
      g.beginPath();
      g.moveTo(-0.22, 0.38);
      g.lineTo(0.22, 0.38);
      g.stroke();
    });
  },
  faceEyes(g) {
    face(g, () => {
      eyes(g, true);
      g.beginPath();
      g.arc(0, 0.28, 0.18, 0.2 * Math.PI, 0.8 * Math.PI);
      g.stroke();
    });
  },
  faceKiss(g) {
    face(g, () => {
      eyes(g);
      ellipse(g, 0, 0.38, 0.13, 0.15, 0, '#c2457e');
    });
  },
  faceOpen(g) {
    face(g, () => {
      eyes(g, false, 0.06);
      ellipse(g, 0, 0.36, 0.22, 0.3, 0, '#6b3457');
    });
  },
  facePuff(g) {
    face(g, () => {
      eyes(g);
      circle(g, -0.55, 0.22, 0.24, 'rgba(194,69,126,.35)');
      circle(g, 0.55, 0.22, 0.24, 'rgba(194,69,126,.35)');
      g.beginPath();
      g.moveTo(-0.12, 0.4);
      g.lineTo(0.12, 0.4);
      g.stroke();
    });
  },
};

export const SPRITES = Object.keys(DRAW);

function bitmap(name, size) {
  const bucket = Math.max(8, Math.round(size / 8) * 8);
  const key = name + '|' + bucket;
  let c = cache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    const px = Math.ceil(bucket * RES);
    c.width = c.height = px;
    const g = c.getContext('2d');
    g.translate(px / 2, px / 2);
    g.scale(px / 2.1, px / 2.1);
    (DRAW[name] || DRAW.star)(g);
    cache.set(key, c);
  }
  return c;
}

export function sprite(ctx, name, x, y, size, rot = 0, alpha = 1) {
  if (size < 1) return;
  const b = bitmap(name, size);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.drawImage(b, -size / 2, -size / 2, size, size);
  ctx.restore();
}

export function spriteURL(name, px = 96) {
  return bitmap(name, px).toDataURL();
}
