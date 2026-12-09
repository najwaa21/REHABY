# Rehaby (ريهابي) — hand & face rehab games after stroke

Browser game for stroke patients, for practising at home and following their own progress. There are two tracks:
- **Hand rehab:** MediaPipe Hands + Pose.
- **Face rehab:** MediaPipe Face Landmarker, 478 points + blendshapes.

Everything runs on the device (WASM/WebGL), and no video leaves the browser. The app is patient-only: there is no doctor dashboard.

## Run
```
python serve.py        # no-cache dev server on http://localhost:8820
```
Open http://localhost:8820. The camera needs localhost or https. With no camera, pick **Try with the mouse** to play with the mouse instead:
- click = fist / pinch (hand track)
- hold the button = tense the face muscle (face track)
- wheel or arrow keys = wrist roll
- keys 1–5 = bend a finger

## Performance
- MediaPipe runs in a **Web Worker** (`js/cv/vision.worker.js`), so the render loop never blocks. On an Intel UHD GPU, inference takes about 50 ms, which would cap the main thread at about 15–20 fps. The worker falls back to the main thread if it can't start.
- Camera capture is 640×480, frames are downscaled before inference, and only one frame is in flight at a time.
- Models load on demand:
  - the hand track loads hands and pose
  - the face track loads only the face model
  - switching tracks adds the missing model to the running worker
- Pose runs every 3rd frame, and only during calibration and games.
- `tracker.view()` eases landmarks at display rate, so the hand moves smoothly at 60 fps between detections.
- Emoji are drawn from a bitmap cache, and the HUD writes to the DOM only when a value changes.

## Languages
English and Egyptian Arabic, switched live from the language button in the top bar (`js/i18n.js`). The choice is saved in localStorage, and the layout flips LTR/RTL.

## 3D (`js/three/`)
Three.js r170, loaded through an importmap.
- `hand3d.js`: the tracked hand drawn as instanced 3D joints and bones. It looks holographic for the real hand and has skin tone for the mirror-therapy virtual hand. Also contains `synthHand()`, a parametric hand.
- `props.js`: procedural 3D fruit, bread, basket, bag, bowl, tea glass, key and banknote. No model downloads.
- `overlay.js`: an orthographic layer in screen pixels between the video and the 2D HUD.
- `hero.js`: the home-page scene, with daily-life objects orbiting the Rehaby logo mark.

If WebGL is unavailable, everything falls back to 2D.

## Computer vision (`js/cv/`)
| File | What it does |
|---|---|
| `vision.js` | MediaPipe HandLandmarker (2 hands) + PoseLandmarker lite, GPU with CPU fallback. Pose runs every 2nd frame. The hand is picked by **screen side**, because handedness labels are unreliable. |
| `features.js` | From the 3-D world landmarks: per-finger flexion (sum of joint angles), grasp aperture, pinch gap ÷ hand size, palm normal, and forearm rotation (palm normal projected onto the plane ⟂ hand axis vs. a neutral captured at calibration). |
| `filters.js` | One-Euro filter (low jitter, low lag; good for tremor) + hysteresis latch so a grip doesn't flicker. |
| `tracker.js` | Maps raw features into the patient's own calibrated range (0 = their fist, 1 = their open hand). Also handles mirror-therapy coordinate flipping and session range-of-motion records. |
| `calibration.js` | Open/close ×2 + pinch. Uses robust percentiles and takes the pose baseline. Gives a rough ROM % compared to a healthy hand. |
| `face.js` | Face track. It measures each muscle per anatomical side (**right / left**), divided by the distance between the eyes and compared with the patient's own resting face. See the face rehab section below. |
| `compensation.js` | Pose: shoulder hike (ear–shoulder distance), trunk lean (shoulder tilt), sideways shift, and leaning in (shoulder width). Each is compared to the baseline with a 350 ms debounce. |

## AI: adaptive difficulty (`js/ai/adaptive.js`)
Two knobs, adapted from **why** the patient failed:
- **level**: speed, target size, time limits.
- **demand**: the share of the patient's range of motion a grip has to cover. It goes up +5% on every success.

A grip failure (the hand reached the item but didn't close enough) lowers demand. A reach failure lowers level. Three fails in a row ease both. Reaction-time drift is used to detect fatigue. Every change shows the patient an explanation, and the results chart shows the curve.

## Face rehab (`js/cv/face.js`, `js/games/face.js`)
After a stroke, facial weakness is usually one-sided and mostly in the lower face (central facial palsy). So the one-sided measures are taken separately for the weak side and the strong side:
- smile: mouth corner → outer eye corner
- eyebrow lift
- eye closure

These are measured for both sides together:
- pucker (mouth width + `mouthPucker` blendshape)
- mouth opening
- cheek puff (`cheekPuff` blendshape)

**Calibration:** rest face, then the patient's maximum for each movement. Values are normalised so that 1 = the patient's own maximum. Calibration also gives the **smile symmetry**: weak side ÷ strong side.

**Exercises:** each repetition is relax → contract to the target → hold → relax.

| Exercise | Movement |
|---|---|
| Make the flowers bloom | smile |
| Lift the balloon | eyebrows |
| The moon goes to sleep | close the eyes tight; voice and beeps guide it, since the eyes are closed |
| Blow out the candles | kiss / pucker |
| Eat the falafel | open the mouth, "Aaah" |
| Blow up the balloon | puff the cheeks |

The target is `coach.demand × calibrated max`, so the same adaptive coach runs here. It uses face wording, and misses are classified as "moved but not enough" or "barely moved".

**Live feedback:** a weak-side vs strong-side bar shows symmetry while the patient plays.

**Compensation:** turning or tilting the head triggers a warning.

## Exercises (`js/games/`)
- fruit (fist)
- bread into the bag (fist)
- grapes (pinch)
- pour tea (wrist roll, smoothness scored)
- key in the door (pinch + roll)
- count money (finger individuation)

Mirror-therapy mode plays on the affected side using a mirrored virtual hand. The real affected hand is covered.

## My progress (`js/progress.js`, `js/ui/progress.js`)
A short summary of each exercise and calibration is saved **only on this device**, in localStorage (`rehaby.progress.v1`). It is never uploaded, and the patient can erase it.

The **My progress** screen shows:
- the daily goal (3 exercises) and the day streak
- totals
- the last 14 days of successful moves, split into hand and face
- recovery trends: hand range from calibrations, and smile symmetry
- per-exercise stats

**Show sample progress** fills the page with three weeks of sample data, clearly labelled. The first real exercise replaces it.

## Brand
The logo and its colors come from the Rehaby identity:
- plum `#71415d`
- mauve `#8e5a80`
- rose `#bb7b9a`
- lavender `#b2a6c6`

Assets are in `assets/`. They were cut from the logo artwork with a transparent background:
- `logo-full.png` (full lockup)
- `logo-mark.png` (the mark)
- `favicon.png`
- `wordmark.png`

App screens use a light theme. The camera view stays dark plum so the video and game graphics keep their contrast.

Fonts:
- Nunito for Latin text
- Baloo Bhaijaan 2 for Arabic headings
- Cairo for Arabic body text

## Egyptian Arabic voice (`assets/voice/ar/`)
All 52 sentences the voice coach can say in Arabic are pre-recorded with **ElevenLabs** (`eleven_v4`), using the Egyptian voice Ghozlan. These cover calibration steps, exercise starts, face cues, AI-coach messages and posture warnings. The text sent to ElevenLabs has Egyptian diacritics (tashkeel) for correct pronunciation; it is kept in `tools/voice_ar_tts.json` and in each clip's `tts` field in `manifest.json`.

The texts are read straight from `js/i18n.js`, so the audio always matches the screen. `js/ui/sound.js` plays the matching clip. English, or anything without a clip, falls back to the browser's built-in voice.

The older free Edge neural TTS pipeline (`ar-EG-SalmaNeural`) is still available. Note it rewrites `manifest.json` without the `tts` field. To regenerate with it after changing a sentence:
```
pip install edge-tts
python tools/gen_voice_ar.py            # only missing clips
python tools/gen_voice_ar.py --force    # everything (e.g. after editing texts)
python tools/gen_voice_ar.py --voice ar-EG-ShakirNeural --force   # male voice
```
