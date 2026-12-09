// Classic Web Worker running MediaPipe off the main thread, so rendering
// stays at 60 fps while inference (~20–60 ms on integrated GPUs) runs here.
// (MediaPipe's WASM loader uses importScripts, so this must be a classic
// worker; the CJS bundle is evaluated with a tiny module shim.)
//
// Models are loaded on demand: hand + pose for the hand track, face (478
// points + 52 blendshapes) for the face track.

const BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODELS = {
  hand: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
};

let mp = null;
let fileset = null;
const tasks = { hand: null, pose: null, face: null };
let delegate = 'GPU';

async function create(Cls, options) {
  try {
    const task = await Cls.createFromOptions(fileset, { ...options, baseOptions: { ...options.baseOptions, delegate: 'GPU' } });
    return task;
  } catch {
    delegate = 'CPU';
    return Cls.createFromOptions(fileset, { ...options, baseOptions: { ...options.baseOptions, delegate: 'CPU' } });
  }
}

async function ensure(want) {
  if (!mp) {
    postMessage({ type: 'status', key: 'load.engine' });
    const code = await (await fetch(`${BASE}/vision_bundle.cjs`)).text();
    const module = { exports: {} };
    new Function('module', 'exports', code)(module, module.exports);
    mp = module.exports;
    fileset = await mp.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
  }
  if (want.hand && !tasks.hand) {
    postMessage({ type: 'status', key: 'load.hand' });
    tasks.hand = await create(mp.HandLandmarker, {
      baseOptions: { modelAssetPath: MODELS.hand },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }
  if (want.pose && !tasks.pose) {
    postMessage({ type: 'status', key: 'load.pose' });
    try {
      tasks.pose = await create(mp.PoseLandmarker, { baseOptions: { modelAssetPath: MODELS.pose }, runningMode: 'VIDEO', numPoses: 1 });
    } catch {
      tasks.pose = null;
    }
  }
  if (want.face && !tasks.face) {
    postMessage({ type: 'status', key: 'load.face' });
    tasks.face = await create(mp.FaceLandmarker, {
      baseOptions: { modelAssetPath: MODELS.face },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      minFaceDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }
  postMessage({ type: 'ready', delegate, has: { hand: !!tasks.hand, pose: !!tasks.pose, face: !!tasks.face } });
}

const plain = (lists) => (lists || []).map((l) => l.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility })));
const shapes = (bs) => {
  if (!bs || !bs[0]) return null;
  const o = {};
  for (const c of bs[0].categories) o[c.categoryName] = c.score;
  return o;
};

onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'init' || msg.type === 'ensure') {
      await ensure(msg.want || { hand: true, pose: true });
    } else if (msg.type === 'frame') {
      const t0 = performance.now();
      const out = { type: 'result', id: msg.id, ts: msg.ts, hands: null, pose: null, face: null };
      if (msg.hand && tasks.hand) {
        const hr = tasks.hand.detectForVideo(msg.bitmap, msg.ts);
        out.hands = { landmarks: plain(hr.landmarks), worldLandmarks: plain(hr.worldLandmarks) };
      }
      if (msg.pose && tasks.pose) {
        const pr = tasks.pose.detectForVideo(msg.bitmap, msg.ts);
        out.pose = { landmarks: plain(pr.landmarks) };
      }
      if (msg.face && tasks.face) {
        const fr = tasks.face.detectForVideo(msg.bitmap, msg.ts);
        out.face = fr.faceLandmarks && fr.faceLandmarks.length ? { landmarks: plain(fr.faceLandmarks)[0], shapes: shapes(fr.faceBlendshapes) } : { landmarks: null, shapes: null };
      }
      msg.bitmap.close();
      out.ms = performance.now() - t0;
      postMessage(out);
    }
  } catch (err) {
    if (msg.bitmap) try { msg.bitmap.close(); } catch {}
    postMessage({ type: 'error', error: String(err && err.message ? err.message : err), phase: msg.type });
  }
};
