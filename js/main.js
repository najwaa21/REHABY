// Rehaby — app controller: camera, vision pipeline, 3D layer, screens, games.
// Two tracks: HAND rehab (hands + pose) and FACE rehab (face mesh + blendshapes).
// Video never leaves the device; only the patient's progress summary is saved
// locally (progress.js) so they can follow their own recovery.
//
// Frame pipeline (each animation frame, ~60 Hz):
//   vision.pump()  → newest video frame to the worker (if idle, non-blocking)
//   onResult()     → landmarks → tracker (calibrated, filtered) at ~15–30 Hz
//   tracker.view() → eased positions at display rate (fluid motion)
//   game.update()  → logic;  overlay.render() → 3D;  canvas → 2D HUD

import { Vision, pickHand } from './cv/vision.js';
import { HandTracker } from './cv/tracker.js';
import { Calibrator, CALIB_STEPS } from './cv/calibration.js';
import { CompensationMonitor, poseFeatures, compMessage, COMP_TYPES } from './cv/compensation.js';
import { AdaptiveCoach } from './ai/adaptive.js';
import { drawSkeleton, drawVirtualHand, text } from './ui/draw.js';
import { sound, say, clipFor } from './ui/sound.js';
import { renderResults } from './ui/results.js';
import { CatchGame } from './games/catch.js';
import { TeaGame } from './games/tea.js';
import { KeyGame } from './games/key.js';
import { MoneyGame } from './games/money.js';
import { FaceGame } from './games/face.js';
import { FaceTracker, FaceCalibrator, FACE_CALIB_STEPS } from './cv/face.js';
import { addEntry, clearAll, loadSample, stats as progressStats, DAILY_GOAL } from './progress.js';
import { renderProgress } from './ui/progress.js';
import { spriteURL } from './ui/sprites.js';
import { hydrateIcons } from './ui/icons.js';
import { t, fmt, applyDom, setLang, getLang, onLangChange } from './i18n.js';

const $ = (id) => document.getElementById(id);
const GAME_SECONDS = 60;

export const HAND_EXERCISES = [
  { id: 'fruit', icon: 'apple', tag: '3D', make: (a, c) => new CatchGame(a, c, { theme: 'fruit', mode: 'grip' }) },
  { id: 'bread', icon: 'flatbread', tag: '3D', make: (a, c) => new CatchGame(a, c, { theme: 'bread', mode: 'grip' }) },
  { id: 'grape', icon: 'grapes', tag: '3D', make: (a, c) => new CatchGame(a, c, { theme: 'grape', mode: 'pinch' }) },
  { id: 'tea', icon: 'teaGlass', make: (a, c) => new TeaGame(a, c) },
  { id: 'key', icon: 'key', make: (a, c) => new KeyGame(a, c) },
  { id: 'money', icon: 'banknote', make: (a, c) => new MoneyGame(a, c) },
];
const face = (id, icon) => ({ id, icon, track: 'face', make: (a, c) => new FaceGame(a, c, { id }) });
export const FACE_EXERCISES = [face('smile', 'faceSmile'), face('brow', 'faceBrow'), face('eye', 'faceEyes'), face('pucker', 'faceKiss'), face('jaw', 'faceOpen'), face('puff', 'facePuff')];
HAND_EXERCISES.forEach((e) => (e.track = 'hand'));
const exercises = () => (settings.track === 'face' ? FACE_EXERCISES : HAND_EXERCISES);

// ---------------------------------------------------------------- state
const settings = { track: 'hand', side: 'right', mirror: false, comp: false, voice: true }; // comp: body-posture warnings (shoulder/lean) — removed
const video = $('video');
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const vision = new Vision();
const tracker = new HandTracker();
const comp = new CompensationMonitor();
const coaches = {};
const faceTracker = new FaceTracker();
const session = { runs: [], calibration: null, faceCal: null }; // this sitting; long-term log in progress.js

let mode = 'idle'; // idle | calib | menu | game | results
let source = null; // 'camera' | 'mouse'
let calibrator = null; // Calibrator (hand) or FaceCalibrator (face)
let game = null;
let gameMeta = null;
let lastRun = null;
let gameLeft = 0;
let lastT = performance.now() / 1000;
let lastPoseF = null;
let pendingRaw = null; // newest raw features for calibration
let overlay = null; // Overlay3D or null (2D fallback)
const sim = { x: 0.5, y: 0.6, down: false, inside: false, roll: 0, bent: [false, false, false, false, false], affected: 'right' };
let progressBack = 'scr-home';

export const app = {
  W: 0,
  H: 0,
  time: 0,
  hand: { present: false },
  view: { present: false },
  tracker,
  sound,
  face: { get state() { return faceTracker.state; }, get affected() { return settings.side; } },
  get voice() { return settings.voice; },
  say: (m) => say(m),
  gl: null,
  vw: 16,
  vh: 9,
  get playfield() {
    if (!settings.mirror) return { x0: 0.06, x1: 0.94 };
    return settings.side === 'right' ? { x0: 0.5, x1: 0.97 } : { x0: 0.03, x1: 0.5 };
  },
  toScreen(u, v) {
    if (source !== 'camera') return { x: u * this.W, y: v * this.H };
    const s = Math.max(this.W / this.vw, this.H / this.vh);
    const dw = this.vw * s;
    const dh = this.vh * s;
    return { x: (this.W - dw) / 2 + u * dw, y: (this.H - dh) / 2 + v * dh };
  },
  get displayWidth() {
    return source === 'camera' ? this.vw * Math.max(this.W / this.vw, this.H / this.vh) : this.W;
  },
};

function coachFor(id) {
  if (!coaches[id]) {
    const isFace = FACE_EXERCISES.some((e) => e.id === id);
    coaches[id] = new AdaptiveCoach(id, isFace ? { track: 'face', demand: 0.6, level: 0.2 } : {});
    coaches[id].onMessage = (m) => toast(m);
  }
  return coaches[id];
}

// ---------------------------------------------------------------- 3D (lazy, optional)
async function init3D() {
  try {
    const { Overlay3D } = await import('./three/overlay.js');
    overlay = new Overlay3D($('gl'));
    overlay.resize(app.W, app.H);
    app.gl = overlay;
  } catch (e) {
    console.warn('[3d] WebGL/three unavailable — using 2D rendering', e);
  }
}

// ---------------------------------------------------------------- screens
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  document.body.classList.remove('in-stage');
  if (id === 'scr-home') renderHome();
}

/** Home: today's goal + streak at a glance (patients see their progress first). */
function renderHome() {
  const s = progressStats();
  $('homeRing').style.setProperty('--p', String(Math.min(1, s.today / DAILY_GOAL)));
  $('homeToday').textContent = t('home.today', { n: fmt(Math.min(s.today, DAILY_GOAL)), g: fmt(DAILY_GOAL) });
  $('homeStreak').textContent = s.today >= DAILY_GOAL ? t('home.goalDone') : s.streak > 0 ? t('home.streak', { n: fmt(s.streak) }) : t('home.first');
}

/** Back to the home screen from anywhere outside a game; the camera stays on in the background. */
function goHome() {
  if (mode === 'game' || mode === 'calib') return;
  disposeGame();
  mode = 'idle';
  $('stage').hidden = true;
  show('scr-home');
}
function hideScreens() {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  document.body.classList.add('in-stage'); // camera view: dark top bar
}

let toastTimer = 0;
function toast(msg, ms = 3200, voiceKey = null) {
  const el = $('coachToast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  if (settings.voice) say(msg, { key: voiceKey });
}

// ---------------------------------------------------------------- language
$('btnLang').onclick = () => setLang(getLang() === 'ar' ? 'en' : 'ar');
onLangChange(() => {
  renderHome();
  if (mode === 'menu' || $('scr-menu').classList.contains('active')) renderMenu();
  if ($('scr-results').classList.contains('active') && lastRun) renderResults(lastRun, session, lastRun.track === 'face' ? null : tracker.cal);
  if (mode === 'calib') lastCalibStep = -1;
  if ($('scr-progress').classList.contains('active')) renderProgress();
  applyTrackUI();
  if (game) $('hudTitle').textContent = t(`ex.${gameMeta.id}.t`);
  $('mirrorState').textContent = t(settings.mirror ? 'on' : 'off');
});

// ---------------------------------------------------------------- setup UI
function setTrack(track) {
  settings.track = track;
  applyTrackUI();
}
function applyTrackUI() {
  const face = settings.track === 'face';
  document.body.classList.toggle('track-face', face);
  $('setupKicker').textContent = t(face ? 'setup.kicker.face' : 'setup.kicker.hand');
  $('setupSideLabel').textContent = t(face ? 'setup.faceSide' : 'setup.side');
  $('menuTitle').textContent = t(face ? 'menu.title.face' : 'menu.title.hand');
  $('btnSwitchTrack').textContent = t(face ? 'menu.toHand' : 'menu.toFace');
  $('btnSwitchTrack').dataset.icon = face ? 'hand' : 'smile';
  hydrateIcons($('btnSwitchTrack').parentElement);
}
$('btnHand').onclick = () => (setTrack('hand'), show('scr-setup'));
$('btnFace').onclick = () => (setTrack('face'), show('scr-setup'));
$('btnBack1').onclick = () => show('scr-home');
$('btnBrand').onclick = goHome;
$('btnMenuHome').onclick = goHome;
function openProgress(from) {
  progressBack = from;
  $('coachToast').classList.remove('show');
  show('scr-progress');
  $('scr-progress').scrollTop = 0;
  renderProgress(); // after show(): the charts size themselves to the visible canvas
}
$('btnProgress').onclick = () => openProgress('scr-home');
$('btnMenuProgress').onclick = () => openProgress('scr-menu');
$('btnResProgress').onclick = () => openProgress('scr-results');
$('btnProgBack').onclick = () => (progressBack === 'scr-menu' ? openMenu() : progressBack === 'scr-home' ? goHome() : show(progressBack));
$('btnProgSample').onclick = () => (loadSample(), renderProgress());
$('btnProgClear').onclick = () => {
  if (confirm(t('prog.clearConfirm'))) {
    clearAll();
    renderProgress();
  }
};
$('btnSwitchTrack').onclick = switchTrack;
$('segSide').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  settings.side = b.dataset.v;
  [...$('segSide').children].forEach((x) => x.classList.toggle('on', x === b));
});
$('btnStartCam').onclick = startCamera;
$('btnRetryCam').onclick = startCamera;
$('btnMouse').onclick = startMouse;
$('btnSensors').onclick = () => $('sensors').classList.toggle('collapsed');
$('btnRecalib').onclick = () => (source === 'camera' ? beginCalibration() : toast(t('calib.needCam')));
$('btnMirrorToggle').onclick = () => {
  settings.mirror = !settings.mirror;
  applySettings();
  renderMenu();
};
$('btnQuit').onclick = () => endGame(true);
$('btnAgain').onclick = () => startGame(gameMeta);
$('btnToMenu').onclick = openMenu;

function readSettings() {
  settings.mirror = settings.track !== 'face' && $('optMirror').checked;
  settings.comp = false; // posture / shoulder warnings are turned off
  settings.voice = $('optVoice').checked;
  sound.muted = !settings.voice;
}
function applySettings() {
  tracker.mirror = settings.mirror;
  $('mirrorState').textContent = t(settings.mirror ? 'on' : 'off');
}

// ---------------------------------------------------------------- camera
async function startCamera() {
  readSettings();
  applySettings();
  show('scr-loading');
  $('loadingText').textContent = t('loading.camera');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return noCamera('nocam.unsupported');
  if (source === 'camera' && video.srcObject) return ensureTrackModels(); // camera already on: just switch track
  // Start model loading in parallel with the permission prompt.
  const visionReady = vision.load((key) => ($('loadingText').textContent = t(key)), wantModels()).then(
    () => true,
    (e) => (console.error(e), false)
  );
  let stream;
  try {
    // 640×480 is plenty for hand tracking and halves decode/copy cost vs 720p.
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user' }, audio: false });
  } catch (e) {
    const key =
      e.name === 'NotAllowedError' ? 'nocam.denied' : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'nocam.notfound' : e.name === 'NotReadableError' ? 'nocam.busy' : 'nocam.generic';
    return noCamera(key);
  }
  video.srcObject = stream;
  await video.play().catch(() => {});
  await new Promise((r) => (video.readyState >= 2 ? r() : (video.onloadeddata = r)));
  app.vw = video.videoWidth || 640;
  app.vh = video.videoHeight || 480;
  if (!vision.ready) $('loadingText').textContent = t('load.engine');
  if (!(await visionReady)) {
    stream.getTracks().forEach((tr) => tr.stop());
    return noCamera('nocam.model');
  }
  source = 'camera';
  $('stage').hidden = false;
  $('stage').classList.remove('sim');
  updateSrcLabel();
  beginCalibration();
}

const wantModels = () => (settings.track === 'face' ? { face: true } : { hand: true });
function updateSrcLabel() {
  const h = vision.has;
  $('gSrc').textContent = `${vision.mode === 'worker' ? 'Worker' : 'Main'} · ${[h.hand && 'Hands', h.pose && 'Pose', h.face && 'Face'].filter(Boolean).join('+')}`;
}

/** Camera is already running — load the other track's models if needed, then calibrate or go to the menu. */
async function ensureTrackModels() {
  show('scr-loading');
  $('stage').hidden = false;
  try {
    await vision.load((key) => ($('loadingText').textContent = t(key)), wantModels());
  } catch (e) {
    console.error(e);
    return noCamera('nocam.model');
  }
  updateSrcLabel();
  const hasCal = settings.track === 'face' ? session.faceCal : session.calibration;
  hasCal ? openMenu() : beginCalibration();
}

function switchTrack() {
  setTrack(settings.track === 'face' ? 'hand' : 'face');
  if (source === 'camera') ensureTrackModels();
  else openMenu();
}

let nocamKey = null;
function noCamera(key) {
  nocamKey = key;
  $('nocamReason').textContent = t(key);
  show('scr-nocam');
}
onLangChange(() => nocamKey && ($('nocamReason').textContent = t(nocamKey)));

function startMouse() {
  readSettings();
  settings.mirror = false;
  settings.comp = false;
  applySettings();
  source = 'mouse';
  sim.affected = settings.side;
  faceTracker.setCalibration(null);
  $('stage').hidden = false;
  $('stage').classList.add('sim');
  $('gSrc').textContent = t('sensors.sim');
  tracker.setCalibration({});
  session.calibration = null;
  openMenu();
  toast(t('mouse.toast'), 4500);
}

// vision results arrive asynchronously from the worker
vision.onResult = (res) => {
  const now = performance.now() / 1000;
  if (res.face) {
    const f = res.face;
    if (f.landmarks) faceTracker.fromLandmarks(f.landmarks, f.shapes, app.vw / app.vh, now, mode === 'calib' && calibrator instanceof FaceCalibrator ? calibrator.neutral : null);
    else faceTracker.lost(now);
  }
  if (!res.hands) return;
  const side = settings.mirror ? (settings.side === 'right' ? 'left' : 'right') : settings.side;
  const h = pickHand(res.hands, side);
  if (h) {
    app.hand = tracker.fromLandmarks(h.lm, h.wl, now);
    pendingRaw = app.hand.raw;
  } else {
    app.hand = tracker.lost(now);
    pendingRaw = null;
  }
  if (res.pose) lastPoseF = poseFeatures(res.pose, app.vw / app.vh);
};

// mouse simulation input
const stageEl = $('stage');
stageEl.addEventListener('pointermove', (e) => {
  sim.x = e.clientX / innerWidth;
  sim.y = e.clientY / innerHeight;
  sim.inside = true;
});
stageEl.addEventListener('pointerleave', () => (sim.inside = false));
stageEl.addEventListener('pointerdown', (e) => {
  if (e.target === canvas) sim.down = true;
});
addEventListener('pointerup', () => (sim.down = false));
stageEl.addEventListener('wheel', (e) => (sim.roll = Math.max(0, Math.min(120, sim.roll + (e.deltaY > 0 ? 6 : -6)))), { passive: true });
addEventListener('keydown', (e) => {
  if (e.key >= '1' && e.key <= '5') sim.bent[+e.key - 1] = true;
  if (e.key === 'ArrowUp' || e.key === 'ArrowRight') sim.roll = Math.min(120, sim.roll + 6);
  if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') sim.roll = Math.max(0, sim.roll - 6);
  if (e.key === 'Escape' && mode === 'game') endGame(true);
});
addEventListener('keyup', (e) => {
  if (e.key >= '1' && e.key <= '5') sim.bent[+e.key - 1] = false;
});

// ---------------------------------------------------------------- calibration
let lastCalibStep = -1;
function beginCalibration() {
  hideScreens();
  disposeGame();
  mode = 'calib';
  const face = settings.track === 'face';
  calibrator = face ? new FaceCalibrator() : new Calibrator();
  if (face) faceTracker.setCalibration(null);
  else tracker.setCalibration({});
  $('calib').hidden = false;
  $('hud').hidden = true;
  $('calibNote').textContent = t(face ? 'fcalib.note' : 'calib.note');
  $('calibDots').innerHTML = (face ? FACE_CALIB_STEPS : CALIB_STEPS).map(() => '<i></i>').join('');
  lastCalibStep = -1;
}

function updateFaceCalibration(dt) {
  const f = faceTracker.state;
  calibrator.update(f.present ? f.raw : null, dt);
  if (!calibrator.done) {
    const s = calibrator.current;
    if (calibrator.step !== lastCalibStep) {
      lastCalibStep = calibrator.step;
      $('calibText').textContent = t(`fcalib.${s.msg}.t`);
      $('calibNote').textContent = t('fcalib.note');
      $('calibStep').textContent = t('fcalib.step', { i: fmt(calibrator.step + 1), n: fmt(FACE_CALIB_STEPS.length) });
      [...$('calibDots').children].forEach((d, i) => (d.className = i < calibrator.step ? 'done' : i === calibrator.step ? 'now' : ''));
      // the voice matters here: for "close your eyes" the patient can't read the screen
      if (settings.voice) say(t(`fcalib.${s.msg}.t`), { force: true });
      sound.tick();
    }
    const sub = f.present ? t(`fcalib.${s.msg}.s`) : t('fcalib.showFace');
    if ($('calibSub').textContent !== sub) $('calibSub').textContent = sub;
    $('calibBar').style.width = `${calibrator.progress * 100}%`;
    return;
  }
  const cal = calibrator.result(settings.side);
  faceTracker.setCalibration(cal);
  session.faceCal = cal;
  addEntry({ kind: 'calib', track: 'face', smileSym: cal.smileSym });
  $('calib').hidden = true;
  sound.good();
  toast(t('fcalib.done', { sym: fmt(cal.smileSym) }), 4500, 'fcalib.done');
  cal.warnings.forEach((w, i) => setTimeout(() => toast(t(w), 4000), 4600 * (i + 1)));
  openMenu();
}

function updateCalibration(dt) {
  if (calibrator instanceof FaceCalibrator) return updateFaceCalibration(dt);
  calibrator.update(app.hand.present ? pendingRaw : null, lastPoseF, dt);
  if (!calibrator.done) {
    const s = calibrator.current;
    if (calibrator.step !== lastCalibStep) {
      lastCalibStep = calibrator.step;
      $('calibText').textContent = t(`calib.${s.msg}.t`);
      $('calibStep').textContent = t('calib.step', { i: fmt(calibrator.step + 1), n: fmt(CALIB_STEPS.length) });
      [...$('calibDots').children].forEach((d, i) => (d.className = i < calibrator.step ? 'done' : i === calibrator.step ? 'now' : ''));
      if (settings.voice) say(t(`calib.${s.msg}.t`), { force: true });
      sound.tick();
    }
    const sub = app.hand.present ? t(`calib.${s.msg}.s`) : t('calib.showHand');
    if ($('calibSub').textContent !== sub) $('calibSub').textContent = sub;
    $('calibBar').style.width = `${calibrator.progress * 100}%`;
    return;
  }
  const cal = calibrator.result();
  tracker.setCalibration(cal);
  comp.setBaseline(settings.comp ? cal.poseBaseline : null);
  session.calibration = cal;
  addEntry({ kind: 'calib', track: 'hand', rom: cal.romPercent });
  $('calib').hidden = true;
  sound.good();
  toast(t('calib.done', { rom: fmt(cal.romPercent) }), 4500, 'calib.done');
  cal.warnings.forEach((w, i) => setTimeout(() => toast(t(w), 4000), 4600 * (i + 1)));
  openMenu();
}

// ---------------------------------------------------------------- menu & games
function openMenu() {
  mode = 'menu';
  disposeGame();
  $('hud').hidden = true;
  $('compWarn').hidden = true;
  renderMenu();
  show('scr-menu');
}

function renderMenu() {
  applyTrackUI();
  const cal = session.calibration;
  const fcal = session.faceCal;
  if (settings.track === 'face') {
    $('calibSummary').textContent = fcal ? t('menu.fcalib', { sym: fmt(fcal.smileSym), side: t('side.' + settings.side) }) : source === 'mouse' ? t('menu.mouseFace') : '';
  } else $('calibSummary').textContent = cal
    ? t('menu.calib', { rom: fmt(cal.romPercent), mode: settings.mirror ? t('menu.mirrorOn') : t('menu.affected', { side: t('side.' + settings.side) }) })
    : source === 'mouse'
      ? t('menu.mouseMode')
      : '';
  const grid = $('exGrid');
  grid.innerHTML = '';
  for (const ex of exercises()) {
    const runs = session.runs.filter((r) => r.id === ex.id);
    const b = document.createElement('button');
    b.className = 'ex tilt';
    b.innerHTML = `${ex.tag ? `<span class="tag">${ex.tag}</span>` : ''}${ex.track === 'face' ? `<span class="tag face">${t('track.face')}</span>` : ''}<img class="ico" src="${spriteURL(ex.icon, 112)}" alt="" /><h4>${t(`ex.${ex.id}.t`)}</h4><p>${t(`ex.${ex.id}.s`)}</p><div class="ex-meta">${t('ex.min')}</div>${
      runs.length ? `<div class="done">${t('menu.played', { n: fmt(runs.length), best: fmt(Math.max(...runs.map((r) => r.successes))) })}</div>` : ''
    }`;
    b.onclick = () => startGame(ex);
    grid.appendChild(b);
  }
  const total = session.runs.reduce((a, r) => a + r.successes, 0);
  $('sessionStrip').textContent = session.runs.length ? t('menu.session', { runs: fmt(session.runs.length), ok: fmt(total), warn: fmt(comp.events + faceTracker.headEvents) }) : '';
}

function disposeGame() {
  game?.dispose?.();
  game = null;
  overlay?.clearProps();
}

function startGame(meta) {
  disposeGame();
  gameMeta = meta;
  hideScreens();
  const coach = coachFor(meta.id);
  coach.timeline = [];
  tracker.grip.reset();
  tracker.pinchLatch.reset();
  tracker.records = { openMax: -Infinity, openMin: Infinity, pinchMin: Infinity, rollMax: 0 };
  game = meta.make(app, coach);
  game.compAtStart = meta.track === 'face' ? faceTracker.headEvents : comp.events;
  gameLeft = GAME_SECONDS;
  mode = 'game';
  $('hud').hidden = false;
  $('hudTitle').textContent = t(`ex.${meta.id}.t`);
  toast(`${t(`ex.${meta.id}.t`)}: ${t(`ex.${meta.id}.s`)}`, 3200, `start.${meta.id}`);
}

function endGame(early = false) {
  if (!game) return;
  const s = game.summary();
  const coach = game.coach;
  const isFace = gameMeta.track === 'face';
  const run = {
    track: gameMeta.track,
    id: gameMeta.id,
    icon: gameMeta.icon,
    ...s,
    duration: GAME_SECONDS - gameLeft,
    early,
    timeline: [...coach.timeline],
    finalLevel: coach.level,
    finalDemand: coach.demand,
    records: isFace ? {} : { ...tracker.records },
    compEvents: (isFace ? faceTracker.headEvents : comp.events) - game.compAtStart,
    compTypes: isFace ? { head: faceTracker.headEvents - game.compAtStart } : { ...comp.byType },
    mirror: !isFace && settings.mirror,
    compActive: isFace ? source === 'camera' : settings.comp && source === 'camera' && !!comp.baseline,
    symmetry: s.symmetry ?? null,
    extra: game.total != null ? { total: game.total } : null,
  };
  session.runs.push(run);
  lastRun = run;
  if (run.attempts > 0 || run.duration > 10) {
    addEntry({ kind: 'run', track: run.track, id: run.id, successes: run.successes, attempts: run.attempts, duration: Math.round(run.duration), demand: run.finalDemand, symmetry: run.symmetry, sim: source !== 'camera' });
  }
  disposeGame();
  mode = 'results';
  $('hud').hidden = true;
  $('compWarn').hidden = true;
  renderResults(run, session, isFace ? null : tracker.cal);
  show('scr-results');
  sound.good();
}

faceTracker.onHeadEvent = () => {
  if (mode !== 'game') return;
  sound.warn();
  if (settings.voice) say(t('comp.head'));
};

comp.onEvent = (type) => {
  if (mode !== 'game') return;
  sound.warn();
  if (settings.voice) say(compMessage(type));
};

// ---------------------------------------------------------------- render loop
function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  app.W = innerWidth;
  app.H = innerHeight;
  canvas.width = Math.round(app.W * dpr);
  canvas.height = Math.round(app.H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  overlay?.resize(app.W, app.H);
}
let resizeRaf = 0;
addEventListener('resize', () => {
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(resize);
});
resize();

function frame() {
  requestAnimationFrame(frame);
  tick(performance.now() / 1000);
}

function tick(now) {
  const dt = Math.max(0, Math.min(0.1, now - lastT));
  lastT = now;
  app.time = now;
  if (!source || $('stage').hidden) return;

  const faceTrack = settings.track === 'face';

  // 1) perception
  if (source === 'camera') {
    const needPose = !faceTrack && settings.comp && (mode === 'calib' || mode === 'game');
    vision.pump(video, { hand: !faceTrack, pose: needPose, face: faceTrack });
    if (faceTrack) faceTracker.lost(now);
    else if (now - tracker.lastSeen > 0.25) app.hand = tracker.lost(now);
  } else if (faceTrack) {
    faceTracker.fromSim(sim, dt, now);
  } else {
    app.hand = tracker.fromMouse(sim, now);
  }
  if (!faceTrack) app.view = source === 'camera' ? tracker.view(dt) : app.hand;
  else app.view = { present: false };

  // 2) posture / compensation (body for the hand track, head for the face track)
  const compStatus = faceTrack
    ? source === 'camera' ? faceTracker.headStatus(now, mode === 'game') : 'off'
    : settings.comp && source === 'camera' ? comp.update(lastPoseF, now) : 'off';

  // 3) logic
  if (mode === 'calib') updateCalibration(dt);
  if (mode === 'game' && game) {
    tracker.updateLatches(game.coach.thresholds, now);
    game.update(dt);
    gameLeft -= dt;
    if (gameLeft <= 0) endGame(false);
  } else if (!faceTrack) {
    tracker.updateLatches(coachFor('fruit').thresholds, now);
  }

  // 4) draw: 2D background layer, 3D layer, 2D HUD
  ctx.clearRect(0, 0, app.W, app.H);
  drawMirrorBackdrop();
  if (game && mode === 'game') game.draw(ctx);
  drawHands();
  if (mode === 'calib' && calibrator && !calibrator.done) drawCalibOverlay();
  overlay?.render();
  updateHud(compStatus);
}

function drawMirrorBackdrop() {
  if (!settings.mirror || source !== 'camera' || settings.track === 'face') return;
  const { W, H } = app;
  const pf = app.playfield;
  // Cover the real affected hand so only the virtual one is seen — like the box in clinical mirror therapy.
  ctx.save();
  ctx.fillStyle = 'rgba(8,16,30,.88)';
  ctx.fillRect(pf.x0 * W, 0, (pf.x1 - pf.x0) * W, H);
  ctx.strokeStyle = 'rgba(203,213,225,.7)';
  ctx.lineWidth = 4;
  ctx.setLineDash([2, 10]);
  ctx.beginPath();
  ctx.moveTo(W / 2, 0);
  ctx.lineTo(W / 2, H);
  ctx.stroke();
  ctx.restore();
  text(ctx, t('mirror.label'), ((pf.x0 + pf.x1) / 2) * W, H - 30, { size: 18, color: '#cbd5e1' });
}

function drawHands() {
  const v = app.view;
  if (settings.track === 'face') {
    overlay?.hideHands();
    return;
  }
  const closed = tracker.grip.active || tracker.pinchLatch.active;
  const highlight = game && game.target != null ? game.target : -1;
  if (!v.present) {
    overlay?.hideHands();
    return;
  }
  // Mouse simulation: a parametric 3D hand follows the cursor.
  if (source === 'mouse') {
    if (overlay) {
      const s = app.hand;
      const curls = [0, 1, 2, 3, 4].map((i) => Math.max(0, Math.min(1, 1 - Math.min(s.fingers[i], i === 0 ? s.pinch : s.open))));
      overlay.showSynthHand(v.x * app.W, v.y * app.H, app.H * 0.2, curls, { closed, highlight });
      overlay.holo.hide();
    }
    return;
  }
  if (!v.points) return;
  const pts = v.points.map((p) => ({ ...app.toScreen(p.x, p.y), z: p.z }));
  const alpha = mode === 'game' ? 0.85 : 1;
  if (overlay) {
    const depth = app.displayWidth;
    if (app.hand.virtual) {
      const real = v.realPoints.map((p) => ({ ...app.toScreen(p.x, p.y), z: p.z }));
      overlay.showTrackedHand(real, depth, 'holo', { opacity: 0.35 });
      overlay.showTrackedHand(pts, depth, 'skin', { closed, highlight });
    } else {
      overlay.skin.hide();
      overlay.showTrackedHand(pts, depth, 'holo', { closed, highlight, opacity: alpha * 0.85 });
    }
    return;
  }
  // 2D fallback
  if (app.hand.virtual) {
    drawSkeleton(ctx, v.realPoints.map((p) => app.toScreen(p.x, p.y)), { alpha: 0.45 });
    drawVirtualHand(ctx, pts, { closed, highlight });
  } else drawSkeleton(ctx, pts, { joint: closed ? '#4ade80' : '#e7b6d3', highlight, alpha });
}

function drawCalibOverlay() {
  if (calibrator instanceof FaceCalibrator) return drawFaceCalibOverlay();
  const v = app.view;
  if (!v.present) return;
  const p = app.toScreen(v.x, v.y);
  const frac = calibrator.stepProgress;
  ctx.save();
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,.2)';
  ctx.beginPath();
  ctx.arc(p.x, p.y, 80, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#4ade80';
  ctx.beginPath();
  ctx.arc(p.x, p.y, 80, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
  ctx.stroke();
  ctx.restore();
}

function drawFaceCalibOverlay() {
  const f = faceTracker.state;
  if (!f.present || !f.lm) return;
  const xs = f.lm.map((p) => 1 - p.x);
  const ys = f.lm.map((p) => p.y);
  const a = app.toScreen(Math.min(...xs), Math.min(...ys));
  const b = app.toScreen(Math.max(...xs), Math.max(...ys));
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const r = Math.max(b.x - a.x, b.y - a.y) * 0.62;
  ctx.save();
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,.2)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#e7b6d3';
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * calibrator.stepProgress);
  ctx.stroke();
  ctx.restore();
}

// HUD: DOM writes only when a value actually changes (avoids layout thrash)
const hudCache = new Map();
function setText(id, v) {
  if (hudCache.get(id) === v) return;
  hudCache.set(id, v);
  $(id).textContent = v;
}
function setStyle(id, prop, v) {
  const k = id + prop;
  if (hudCache.get(k) === v) return;
  hudCache.set(k, v);
  $(id).style[prop] = v;
}
let hudTick = 0;
function updateHud(compStatus) {
  if (++hudTick % 3) return; // ~20 Hz is plenty for text
  const h = app.hand;
  const thr = (game ? game.coach : coachFor('fruit')).thresholds;
  const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
  const sensorsOpen = !$('sensors').classList.contains('collapsed');
  if (sensorsOpen) {
    if (h.present) {
      setStyle('gOpen', 'width', pct(h.open));
      setStyle('gPinch', 'width', pct(h.pinch));
      setText('gRoll', `${Math.round(h.roll)}°`);
      [...$('gFingers').children].forEach((el, i) => el.style.setProperty('--v', pct(h.fingers[i])));
    }
    setStyle('gOpenOn', 'left', pct(thr.gripOn));
    setStyle('gOpenOff', 'left', pct(thr.gripOff));
    setStyle('gPinchOn', 'left', pct(thr.pinchOn));
    setText('gFps', source === 'camera' ? `${Math.round(vision.fps)} fps · ${Math.round(vision.inferMs)} ms · ${t(h.present ? 'sensors.hand' : 'sensors.nohand')}` : t('sensors.sim'));
    setText('gPose', t('pose.' + compStatus));
  }
  const bad = COMP_TYPES.includes(compStatus) || compStatus === 'head';
  const showWarn = bad && mode === 'game';
  if ($('compWarn').hidden === showWarn) $('compWarn').hidden = !showWarn;
  if (bad) setText('compWarn', (compStatus === 'head' ? t('comp.head') : compMessage(compStatus)));

  if (mode === 'game' && game) {
    setText('hudScore', fmt(game.successes));
    setText('hudTime', fmt(Math.max(0, gameLeft)));
    setStyle('timerArc', 'strokeDashoffset', String((94.25 * (1 - Math.max(0, gameLeft) / GAME_SECONDS)).toFixed(1)));
    setStyle('mLevel', 'width', pct(game.coach.level));
    setStyle('mDemand', 'width', pct(game.coach.demand / 1.15));
    setText('tDemand', `${fmt(game.coach.demand * 100)}%`);
  }
}

// ---------------------------------------------------------------- 3D tilt for cards
let tiltRaf = 0;
document.addEventListener('pointermove', (e) => {
  const el = e.target.closest?.('.tilt');
  if (!el) return;
  cancelAnimationFrame(tiltRaf);
  tiltRaf = requestAnimationFrame(() => {
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ry', `${px * 14}deg`);
    el.style.setProperty('--rx', `${-py * 12}deg`);
    el.style.setProperty('--mx', `${(px + 0.5) * 100}%`);
    el.style.setProperty('--my', `${(py + 0.5) * 100}%`);
  });
});
document.addEventListener(
  'pointerout',
  (e) => {
    const el = e.target.closest?.('.tilt');
    if (el && !el.contains(e.relatedTarget)) {
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
    }
  },
  true
);

// ---------------------------------------------------------------- boot
applyDom();
applySettings();
applyTrackUI();
renderHome();
// exercise previews on the home track cards
document.querySelectorAll('[data-sprites]').forEach((el) => {
  el.innerHTML = el.dataset.sprites.split(',').map((n) => `<img src="${spriteURL(n, 64)}" alt="" />`).join('');
});
init3D();
requestAnimationFrame(frame);

// `rehaby.step(n)` advances the loop manually (automated testing when rAF is throttled).
let fakeNow = 0;
window.rehaby = {
  clipFor,
  app, settings, session, tracker, faceTracker, comp, coaches, vision, sim,
  get game() { return game; },
  get mode() { return mode; },
  get overlay() { return overlay; },
  step(n = 1, dt = 1 / 30) {
    fakeNow = Math.max(fakeNow, performance.now() / 1000);
    for (let i = 0; i < n; i++) tick((fakeNow += dt));
  },
};
