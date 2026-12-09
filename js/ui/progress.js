// "My progress" screen — for the patient to follow their own recovery.

import { t, fmt, getLang } from '../i18n.js';
import { stats, isSample, DAILY_GOAL } from '../progress.js';
import { icon } from './icons.js';
import { spriteURL } from './sprites.js';

const $ = (id) => document.getElementById(id);
const ICONS = { fruit: 'apple', bread: 'flatbread', grape: 'grapes', tea: 'teaGlass', key: 'key', money: 'banknote', smile: 'faceSmile', brow: 'faceBrow', eye: 'faceEyes', pucker: 'faceKiss', jaw: 'faceOpen', puff: 'facePuff' };

const card = (ic, value, label) => `<div class="stat"><span class="stat-ico">${icon(ic)}</span><b>${value}</b><span>${label}</span></div>`;

export function renderProgress() {
  const s = stats();
  const empty = s.totalRuns === 0;
  $('progSample').hidden = !isSample();
  $('progEmpty').hidden = !empty;
  $('progBody').hidden = empty;
  $('btnProgSample').hidden = !empty;
  $('btnProgClear').hidden = empty;
  if (empty) return;

  const goalFrac = Math.min(1, s.today / DAILY_GOAL);
  $('progGoal').style.setProperty('--p', String(goalFrac));
  $('progGoalText').textContent = t('prog.goal', { n: fmt(Math.min(s.today, DAILY_GOAL)), g: fmt(DAILY_GOAL) });
  $('progGoalSub').textContent = goalFrac >= 1 ? t('prog.goalDone') : t('prog.goalLeft', { n: fmt(DAILY_GOAL - s.today) });

  $('progStats').innerHTML = [
    card('flame', fmt(s.streak), t('prog.streak')),
    card('activity', fmt(s.totalRuns), t('prog.sessions')),
    card('check', fmt(s.totalMoves), t('prog.moves')),
    card('clock', fmt(s.minutes), t('prog.minutes')),
  ].join('');

  drawDays($('progDays'), s.last14);
  drawTrend($('progTrend'), s.handRom, s.faceSym);
  $('progTrendNote').textContent = trendNote(s);

  const rows = Object.values(s.per).sort((a, b) => (a.track === b.track ? b.count - a.count : a.track === 'hand' ? -1 : 1));
  $('progList').innerHTML = rows
    .map((p) => {
      const up = Math.round((p.lastDemand - p.firstDemand) * 100);
      return `<li><span class="pi"><img src="${spriteURL(ICONS[p.id] || 'star', 64)}" alt="" /></span><span class="pn"><b>${t(`ex.${p.id}.t`)}</b><em>${t(p.track === 'face' ? 'track.face' : 'track.hand')}</em></span>
        <span class="pv">${t('prog.played', { n: fmt(p.count) })}</span><span class="pv">${t('prog.best', { n: fmt(p.best) })}</span>
        <span class="pv ${up > 0 ? 'up' : ''}">${up > 0 ? '▲ ' + t('prog.harder', { n: fmt(up) }) : '—'}</span></li>`;
    })
    .join('');
}

function trendNote(s) {
  const lines = [];
  const d = (arr) => (arr.length >= 2 ? arr[arr.length - 1].v - arr[0].v : null);
  const h = d(s.handRom);
  const f = d(s.faceSym);
  if (h != null) lines.push(t(h > 2 ? 'prog.handUp' : 'prog.handFlat', { n: fmt(Math.abs(h)) }));
  if (f != null) lines.push(t(f > 2 ? 'prog.faceUp' : 'prog.faceFlat', { n: fmt(Math.abs(f)) }));
  if (!lines.length) lines.push(t('prog.needMore'));
  return lines.join(' · ');
}

function setup(cv) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = cv.clientWidth || 560;
  const h = cv.clientHeight || 220;
  if (cv.width !== Math.round(w * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  c.font = `12px ${getLang() === 'ar' ? 'Cairo' : 'Outfit'}, sans-serif`;
  return { c, w, h };
}

function drawDays(cv, days) {
  const { c, w, h } = setup(cv);
  const pad = { l: 28, r: 10, t: 12, b: 26 };
  const max = Math.max(5, ...days.map((d) => d.hand + d.face));
  const bw = (w - pad.l - pad.r) / days.length;
  const Y = (v) => h - pad.b - ((h - pad.t - pad.b) * v) / max;
  c.strokeStyle = 'rgba(113,65,93,.12)';
  c.fillStyle = '#7f6879';
  c.textAlign = 'right';
  for (let i = 0; i <= 2; i++) {
    const v = (max * i) / 2;
    c.beginPath();
    c.moveTo(pad.l, Y(v));
    c.lineTo(w - pad.r, Y(v));
    c.stroke();
    c.fillText(fmt(v), pad.l - 6, Y(v) + 4);
  }
  const locale = getLang() === 'ar' ? 'ar-EG' : 'en-US';
  c.textAlign = 'center';
  days.forEach((d, i) => {
    const x = pad.l + i * bw + bw * 0.18;
    const bwi = bw * 0.64;
    const yh = Y(d.hand);
    c.fillStyle = '#71415d';
    roundTop(c, x, yh, bwi, h - pad.b - yh);
    c.fillStyle = '#d58cb0';
    const yf = Y(d.hand + d.face);
    roundTop(c, x, yf, bwi, yh - yf);
    if (i % 2 === 1 || days.length < 8) {
      c.fillStyle = '#7f6879';
      c.fillText(new Date(d.ts).toLocaleDateString(locale, { day: 'numeric', month: 'numeric' }), x + bwi / 2, h - 8);
    }
  });
}

function roundTop(c, x, y, w, h) {
  if (h <= 0.5) return;
  c.beginPath();
  if (c.roundRect) c.roundRect(x, y, w, h, [4, 4, 0, 0]);
  else c.rect(x, y, w, h);
  c.fill();
}

function drawTrend(cv, hand, face) {
  const { c, w, h } = setup(cv);
  const pad = { l: 34, r: 12, t: 12, b: 18 };
  const all = [...hand, ...face];
  c.strokeStyle = 'rgba(113,65,93,.12)';
  c.fillStyle = '#7f6879';
  c.textAlign = 'right';
  const Y = (v) => h - pad.b - ((h - pad.t - pad.b) * v) / 100;
  for (const v of [0, 50, 100]) {
    c.beginPath();
    c.moveTo(pad.l, Y(v));
    c.lineTo(w - pad.r, Y(v));
    c.stroke();
    c.fillText(fmt(v), pad.l - 4, Y(v) + 4);
  }
  if (!all.length) return;
  const t0 = Math.min(...all.map((p) => p.ts));
  const t1 = Math.max(...all.map((p) => p.ts), t0 + 1);
  const X = (ts) => pad.l + ((w - pad.l - pad.r) * (ts - t0)) / (t1 - t0);
  const line = (pts, color) => {
    if (!pts.length) return;
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(X(p.ts), Y(Math.min(100, p.v))) : c.moveTo(X(p.ts), Y(Math.min(100, p.v)))));
    c.stroke();
    c.fillStyle = color;
    pts.forEach((p) => {
      c.beginPath();
      c.arc(X(p.ts), Y(Math.min(100, p.v)), 3.5, 0, Math.PI * 2);
      c.fill();
    });
  };
  line(hand, '#71415d');
  line(face, '#d58cb0');
}
