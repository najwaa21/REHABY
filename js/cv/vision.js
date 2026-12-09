// MediaPipe Hands + Pose + Face, fully on-device. Inference runs in a Web
// Worker (vision.worker.js) so the render loop never blocks; if workers/GPU
// are not available it falls back to running on the main thread.
//
// Efficiency:
//  • models load on demand (hand track: hands + pose · face track: face);
//  • frames are downscaled to 640 px wide before inference (the models work
//    at ≤256 px internally, so nothing is lost) → cheap transfer;
//  • only ONE frame is in flight — no queue, always the freshest frame;
//  • pose (for compensation) runs only every 3rd frame and only when needed.

const VERSION = '0.10.14';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODELS = {
  hand: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
};
const INFER_WIDTH = 640;
const POSE_EVERY = 3;

export class Vision {
  constructor() {
    this.mode = null; // 'worker' | 'main'
    this.ready = false;
    this.has = { hand: false, pose: false, face: false };
    this.busy = false;
    this.frame = 0;
    this.lastVideoTime = -1;
    this.onResult = () => {};
    this.fps = 0;
    this.inferMs = 0;
    this._fpsT = performance.now();
    this._fpsN = 0;
  }

  get hasPose() {
    return this.has.pose;
  }

  /** Loads (or adds) the requested models. want = {hand, pose, face} */
  async load(onStatus = () => {}, want = { hand: true, pose: true }) {
    if (this.ready && Object.keys(want).every((k) => !want[k] || this.has[k])) return;
    if (this.mode === 'worker') return this._ensureWorker(onStatus, want);
    if (this.mode === 'main') return this._loadMain(onStatus, want);
    try {
      await this._ensureWorker(onStatus, want);
      this.mode = 'worker';
    } catch (e) {
      console.warn('[vision] worker unavailable, using main thread:', e);
      this.worker?.terminate();
      this.worker = null;
      await this._loadMain(onStatus, want);
      this.mode = 'main';
    }
    this.ready = true;
  }

  _ensureWorker(onStatus, want) {
    return new Promise((resolve, reject) => {
      const w = this.worker || new Worker(new URL('./vision.worker.js', import.meta.url));
      const timer = setTimeout(() => reject(new Error('worker init timeout')), 90000);
      this.busy = true; // no frames while models load
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'status') onStatus(m.key);
        else if (m.type === 'ready') {
          clearTimeout(timer);
          this.worker = w;
          this.has = m.has;
          this.delegate = m.delegate;
          this.busy = false;
          w.onmessage = (ev) => this._onWorker(ev.data);
          resolve();
        } else if (m.type === 'error') {
          clearTimeout(timer);
          this.busy = false;
          if (!this.worker) w.terminate();
          reject(new Error(m.error));
        }
      };
      w.onerror = (e) => {
        clearTimeout(timer);
        this.busy = false;
        w.terminate();
        this.worker = null;
        reject(e);
      };
      w.postMessage({ type: this.worker ? 'ensure' : 'init', want });
    });
  }

  async _loadMain(onStatus, want) {
    if (!this.mp) {
      onStatus('load.engine');
      this.mp = await import(`${BASE}/vision_bundle.mjs`);
      this.fileset = await this.mp.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
      this.canvas = document.createElement('canvas');
    }
    const mp = this.mp;
    const create = async (Cls, opts) => {
      try {
        return await Cls.createFromOptions(this.fileset, { ...opts, baseOptions: { ...opts.baseOptions, delegate: 'GPU' } });
      } catch {
        return await Cls.createFromOptions(this.fileset, { ...opts, baseOptions: { ...opts.baseOptions, delegate: 'CPU' } });
      }
    };
    if (want.hand && !this.hands) {
      onStatus('load.hand');
      this.hands = await create(mp.HandLandmarker, { baseOptions: { modelAssetPath: MODELS.hand }, runningMode: 'VIDEO', numHands: 2 });
      this.has.hand = true;
    }
    if (want.pose && !this.pose) {
      onStatus('load.pose');
      try {
        this.pose = await create(mp.PoseLandmarker, { baseOptions: { modelAssetPath: MODELS.pose }, runningMode: 'VIDEO', numPoses: 1 });
        this.has.pose = true;
      } catch {
        this.pose = null;
      }
    }
    if (want.face && !this.face) {
      onStatus('load.face');
      this.face = await create(mp.FaceLandmarker, { baseOptions: { modelAssetPath: MODELS.face }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true });
      this.has.face = true;
    }
  }

  _onWorker(m) {
    if (m.type === 'result') {
      this.busy = false;
      this._deliver(m);
    } else if (m.type === 'error') {
      this.busy = false;
      console.warn('[vision] worker frame error', m.error);
    }
  }

  _deliver(res) {
    this.inferMs = this.inferMs ? this.inferMs * 0.8 + res.ms * 0.2 : res.ms;
    this._fpsN++;
    const now = performance.now();
    if (now - this._fpsT > 1000) {
      this.fps = (this._fpsN * 1000) / (now - this._fpsT);
      this._fpsT = now;
      this._fpsN = 0;
    }
    this.onResult(res);
  }

  /**
   * Call every animation frame; sends the newest video frame if the detector is idle.
   * @param use {hand, pose, face} which models to run on this frame
   */
  pump(video, use) {
    if (!this.ready || this.busy || video.readyState < 2) return;
    if (video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = video.currentTime;
    this.busy = true;
    this.frame++;
    const job = {
      hand: !!use.hand && this.has.hand,
      pose: !!use.pose && this.has.pose && this.frame % POSE_EVERY === 0,
      face: !!use.face && this.has.face,
    };
    const ts = performance.now();
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const w = Math.min(INFER_WIDTH, vw);
    const h = Math.round((w * vh) / vw);

    if (this.mode === 'worker') {
      createImageBitmap(video, { resizeWidth: w, resizeHeight: h, resizeQuality: 'low' })
        .then((bitmap) => this.worker.postMessage({ type: 'frame', bitmap, ts, id: this.frame, ...job }, [bitmap]))
        .catch(() => (this.busy = false));
      return;
    }
    // main-thread fallback
    const c = this.canvas;
    if (c.width !== w) {
      c.width = w;
      c.height = h;
    }
    c.getContext('2d').drawImage(video, 0, 0, w, h);
    const t0 = performance.now();
    const hands = job.hand ? this.hands.detectForVideo(c, ts) : null;
    const pose = job.pose ? this.pose.detectForVideo(c, ts) : null;
    let face = null;
    if (job.face) {
      const fr = this.face.detectForVideo(c, ts);
      const shapes = {};
      fr.faceBlendshapes?.[0]?.categories.forEach((k) => (shapes[k.categoryName] = k.score));
      face = fr.faceLandmarks?.length ? { landmarks: fr.faceLandmarks[0], shapes } : { landmarks: null, shapes: null };
    }
    this.busy = false;
    this._deliver({ ts, ms: performance.now() - t0, hands, pose, face });
  }
}

/**
 * Picks which detected hand to use. Handedness labels are unreliable on
 * un-mirrored webcams, so we choose by screen side instead: the hand that
 * appears on the requested side of the (selfie-mirrored) display.
 */
export function pickHand(handsResult, side) {
  if (!handsResult || !handsResult.landmarks || !handsResult.landmarks.length) return null;
  const n = handsResult.landmarks.length;
  let best = 0;
  if (n > 1) {
    let bestScore = -Infinity;
    for (let i = 0; i < n; i++) {
      const dispX = 1 - handsResult.landmarks[i][0].x;
      const score = side === 'right' ? dispX : 1 - dispX;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
  }
  return { lm: handsResult.landmarks[best], wl: handsResult.worldLandmarks[best], count: n };
}
