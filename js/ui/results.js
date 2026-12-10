// Results screen: stats, the adaptive-difficulty curve, and a short
// auto-generated summary (rule-based, so every sentence is traceable
// to a measurement the patient can see).

import { t, fmt } from '../i18n.js';
import { icon as ic } from './icons.js';

const $ = (id) => document.getElementById(id);

function stat(label, value, icon = '') {
  return `<div class="stat"><span class="stat-ico">${icon ? ic(icon) : ''}</span><b>${value}</b><span>${label}</span></div>`;
}

export function renderResults(run, session, cal) {
  const acc = run.attempts ? run.successes / run.attempts : 0;
  const rts = run.events.filter((e) => e.success && e.rtMs).map((e) => e.rtMs);
  const avgRt = rts.length ? rts.reduce((a, b) => a + b, 0) / rts.length / 1000 : null;
  const quals = run.events.filter((e) => e.success && e.quality != null).map((e) => e.quality);
  const avgQ = quals.length ? quals.reduce((a, b) => a + b, 0) / quals.length : null;

  // ROM today vs. calibration (raw units → % of calibrated range)
  let romGain = null;
  if (cal && !cal.synthetic && Number.isFinite(run.records.openMax)) {
    const calRange = cal.openMax - cal.openMin;
    const todayRange = run.records.openMax - run.records.openMin;
    romGain = (todayRange / calRange - 1) * 100;
  }

  $('resTitle').textContent = `${t(`ex.${run.id}.t`)} — ${t(acc >= 0.75 ? 'res.great' : acc >= 0.5 ? 'res.good' : 'res.start')}`;
  $('resStats').innerHTML = [
    stat(t('stat.ok'), fmt(run.successes), 'check'),
    stat(t('stat.rate'), `${fmt(acc * 100)}%`, 'target'),
    stat(t('stat.time'), avgRt != null ? `${avgRt.toFixed(1)} ${t('stat.sec')}` : '—', 'clock'),
    stat(t('stat.demand'), `${fmt(run.finalDemand * 100)}%`, 'gauge'),
    run.records.rollMax > 1 ? stat(t('stat.roll'), `${fmt(run.records.rollMax)}°`, 'refresh') : '',
    run.compActive ? stat(t('stat.warns'), fmt(run.compEvents), 'body') : '',
    run.extra?.total != null ? stat(t('stat.money'), t('money.total', { n: fmt(run.extra.total) }), 'coins') : '',
    run.symmetry != null ? stat(t('stat.sym'), `${fmt(run.symmetry)}%`, 'scale') : '',
  ].join('');

  drawChart($('resChart'), run.timeline);

  const lines = [];
  lines.push(t('sum.done', { ok: fmt(run.successes), att: fmt(run.attempts), sec: fmt(run.duration), mirror: run.mirror ? t('sum.mirror') : '' }));
  const first = run.timeline[0];
  const last = run.timeline[run.timeline.length - 1];
  if (first && last) {
    const dDem = (last.demand - first.demand) * 100;
    if (dDem > 3) lines.push(t('sum.up', { n: fmt(dDem) }));
    else if (dDem < -3) lines.push(t('sum.down', { n: fmt(-dDem) }));
    else lines.push(t('sum.flat'));
  }
  const gripFails = run.events.filter((e) => !e.success && e.reason === 'grip').length;
  const reachFails = run.events.filter((e) => !e.success && e.reason === 'reach').length;
  if (gripFails > reachFails && gripFails >= 2) lines.push(t(run.track === 'face' ? 'sum.grip.face' : 'sum.grip'));
  if (reachFails > gripFails && reachFails >= 2) lines.push(t(run.track === 'face' ? 'sum.reach.face' : 'sum.reach'));
  if (romGain != null && romGain > 5) lines.push(t('sum.rom', { n: fmt(romGain) }));
  if (run.symmetry != null) lines.push(t('sum.sym', { n: fmt(run.symmetry) }));
  else if (avgQ != null) lines.push(t('sum.quality', { n: fmt(avgQ * 100) }));
  if (run.compEvents > 0) {
    const top = Object.entries(run.compTypes).filter((e) => e[1] > 0).sort((a, b) => b[1] - a[1])[0] || ['head'];
    lines.push(t('sum.comp', { n: fmt(run.compEvents), name: t('compName.' + top[0]) }));
  } else if (run.compActive && run.timeline.length) {
    lines.push(t(run.track === 'face' ? 'sum.noHead' : 'sum.noComp'));
  }
  $('resSummary').innerHTML = lines.map((l) => `<li>${l}</li>`).join('');
}

function drawChart(cv, tl) {
  const c = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  c.clearRect(0, 0, W, H);
  const pad = 28;
  c.strokeStyle = 'rgba(113,65,93,.12)';
  c.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad + ((H - 2 * pad) * i) / 4;
    c.beginPath();
    c.moveTo(pad, y);
    c.lineTo(W - pad, y);
    c.stroke();
  }
  if (!tl.length) {
    c.fillStyle = '#7f6879';
    c.font = '16px Cairo, sans-serif';
    c.textAlign = 'center';
    c.fillText(t('chart.empty'), W / 2, H / 2);
    return;
  }
  // smooth area fill under the demand curve for a softer, more readable chart
  const pts = [{ level: tl[0].level, demand: tl[0].demand, success: null }, ...tl];
  const n = pts.length;
  const X = (i) => pad + ((W - 2 * pad) * i) / Math.max(1, n - 1);
  const Y = (v) => H - pad - (H - 2 * pad) * Math.max(0, Math.min(1, v));
  const line = (key, color, scale = 1) => {
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(X(i), Y(p[key] / scale)) : c.moveTo(X(i), Y(p[key] / scale))));
    c.stroke();
  };
  line('level', '#c56a98');
  line('demand', '#71415d', 1.15);
  pts.forEach((p, i) => {
    if (p.success == null) return;
    c.fillStyle = p.success ? '#2f9e6e' : '#d14b62';
    c.beginPath();
    c.arc(X(i), H - 12, 5, 0, Math.PI * 2);
    c.fill();
  });
}
