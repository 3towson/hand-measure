# Hand Match: the hand measuring app (repo `3towson/hand-match`, called `hand-measure` until 2026-12-27)

> **Helping ไมร่า or บุ้งกี๋ (the 3D mouse models) rather than มอส?** Read `AGENTS.md`, `CONTRIBUTING-TH.md` and
> `models/README.md` instead. The rest of this file is about มอส's measuring app (iPhone, scans, Sideloadly), which
> you do not need; "the owner" below means มอส.

Measures a right hand (hand length/width, each finger's length, width, thickness, circumference) with an iPhone Pro's
camera + LiDAR. Part of a student project; the owner is a Thai university student. **Reply in Thai, in plain words.**
Setup and day-to-day steps for the owner: `docs/SETUP-notebook-TH.md`.
Goal: the user's 3D hand holding 3D models of 4 mice in palm, claw and fingertip grips, with a fit score.
**The two values that matter most and must be the most accurate (owner, 2026-12-17): hand length (middle fingertip to
the first, palm-side wrist crease) and hand width.** Judge every change to scanning or measuring by these two first.
Plan and task status: `docs/PLAN-TH.md` (Thai). Tick its boxes when a task is done.

## Layout (branch `main` is the working branch)

| Path | What |
|---|---|
| `web/measure.js` | **The measuring code, shared by every platform.** `measureFrame` measures one frame, `findCrease` finds the wrist crease (palm-up), `summarize` takes medians, `renderTable` fills the results, `CIRC_K` turns finger width into circumference, `FH` holds finger heights above the table, `manualHand` checks hand length and width typed in by the user (`MANUAL_LIMITS`, backlog E1-04) and returns a summary shaped like `summarize`'s (every other value null). `alongFinger` and `fingerShape` give the fingers' shape for the 3D hand (E4-05, `window.__result.shape`): per finger the three segments (adding up to the finger length), the width every 5 mm from the tip, and `from`: 'scan' or 'estimate' for the length and the segments; `renderShape` shows the segments (`~` = estimated). `fleshEnd` keeps long nails out of the finger and hand length. Without depth (`measureFrame(..., null, null, K, lm, up, {plane, exclude})`) it measures against a given plane (the back of the hand, from a card) with heights from `FH` and `CREASE_H_NO_DEPTH`; the LiDAR path is unchanged (same output with `test_engine.py --seed`). |
| `index.html` | The LiDAR web page (GitHub Pages): markup only. Loads `web/style.css`, MediaPipe from CDN, `web/measure.js`, `web/stray.js`, then `web/manual.js`. Its `<section id="out">` is also the app's results section. |
| `web/stray.js` | Web page only: reads Stray Scanner zips (own zip/PNG readers), tracks the hand with MediaPipe, runs the measurement. |
| `web/manual.js` | Web page only: the "กรอกค่ามือเอง" form (`#manual`, for anyone without an iPhone Pro). Good values go to `window.__result` with `source: 'manual'`; a scan's result has `source: 'scan'`. The 3D hand and fit score should read either. |
| `web/hand3d.js` | **The 3D hand from the measured values** (E4-01), no library and no ready-made hand: `Hand3D.build({summary, shape})` (`window.__result` or `manualHand`'s answer; null without hand length and width), `distance(pose, point)` (mm to the skin, negative inside: also meant for the contact with a mouse), `surface(hand, pose, step)` (triangles, recomputed for every pose, with `folds`: where on a joint every point lies), `measure` (sizes read back off the triangles), `change` (one value changed). Frame: mm, palm down, origin at the wrist crease, +Z to the fingers, +Y the back of the hand, +X the thumb side. Knuckles and joints from a photo of the back when there is one (`shape.back`: `knuckles` side/behind/high, `joints` end/middle/knuckle from the tip; any value may be null), and `hand.from[finger].knuckle` says 'scan' or 'estimate'. A finger has two ends at the hand: `pose.base`, where the palm side ends the finger length (the palm, the webs and the hand width go by it), and `pose.knuckle`, the joint, `beyond` mm deeper when the back shows it. **With `shape.palm`** (a scan) the outline, where the fingers start, their sideways curve (`driftOf`), the thumb's size, root and direction (`thumbLies`), the depth of the gaps and the palm's relief are that hand's own (`ownPalm`, `ownRelief`, and `settle`, which moves the parts nobody sees until the outline from above is the scan's; `hand.from.outline` and `.relief` say 'scan' or 'estimate'), and the flat hand's fingers and thumb point as in the scan (`fingersApart`; `close` 0-1 in a pose brings them side by side). `surface` also gives `open` (how open to the light, for the shade between the fingers). Usual proportions for what was not measured (`WIDTH`, `THICK`, `KNUCKLE`, `THUMB_*`) and the shape of the palm (`THUMB_SIDE`, `LITTLE_SIDE`: its sides; `RELIEF`: how thick it is where, from LiDAR) are at the top of their sections. |
| `web/handscan.js` | **What a scan shows of the hand as a whole, for the 3D hand only** (from 2026-12-27; no measured value depends on it). `HandScan.add(shape, sum, frames)` puts `shape.palm` into a scan's result (engine_main.js, stray.js, after the tables are drawn: `renderShape` takes every entry of `shape` for a finger): `sides` (outline of palm and wrist, [z, little finger's side, thumb's side] every 4 mm), `bases` (per finger and thumb: where its middle line starts, which way it points, `len` to its tip, and `edges`: [mm from the tip, how far the outline reaches to the thumb's side, to the other]), `gaps` and `web` (how deep the gaps between the fingers go), `heights` (LiDAR's height of the palm, 6 mm grid), `steady` (how far the frames' outlines differ; over 3 mm nothing is used). Frame: hand3d.js's, but found from the outline, because the tracked points lie about 5 mm to the little finger's side of the fingers' middles. |
| `hand3d.html`, `web/hand3d_page.js` | Web page and app: the 3D hand to turn around (three.js 0.170, `web/vendor/three/`), a finger-bending slider, and every size as a box to change next to the size on the finished hand (`~` = estimated), the knuckles' distances from the middle one too. The skin folds at the joints, the lines of the palm and the nails are finer than the triangles, so the page draws them per pixel (`FOLDS`, a few lines of shader on three.js's own material) from the surface's `folds`. One plain skin colour on purpose (owner, 2026-12-27: real means proportions and form, not skin); a lamp and a small made-up room that turn with the camera, shadows, the arm fading out. Values come from index.html through `sessionStorage` (`offer3d` in `web/stray.js`, button "ดูมือ 3D จากค่านี้"), from a `.json` file with `{summary, shape}`, or a typical hand. **In the app** (from version 13, button "ดูมือ 3D" under a scan's result): `make_engine.py` builds `ios/HandMeasure/Engine/hand3d.html` from this page (`<body data-app>`, parts of class `web` hidden), `HandView` in `ResultView.swift` shows it, and the values are the open scan's `hand.json`, which `engine_main.js` sends with the result (none without hand length and width: no button). |
| `web/vendor/three/` | three.js 0.170.0 from npm (MIT): `three.module.min.js`, `OrbitControls.js`, `LICENSE`, unchanged. `ios/project.yml` puts them into the app as they are, so it works offline. |
| `webcam.html`, `web/webcam.js` | EXPERIMENT, **paused 2026-12-21: not usable yet** (the page says so), web page: webcam + an ID-1 card (bank/student card, 85.60 × 53.98 mm) pressed upright on the palm gives the scale without LiDAR. Live MediaPipe tracking and card outline with guidance (right palm: MediaPipe's handedness, 'Left' on these unmirrored frames, plus the palm side, so the left hand pressing the card is not taken; whole hand, forearm below the wrist in view, fingers straight, card found and upright, clear of the crease, facing the camera, 33–75 cm, still), 12 frames, then `runFrames` in card mode; "บันทึกไฟล์สแกน" saves a zip in the app's scan format (no depth, `focal: 'guess'`) for `test_engine.py`. `?mind=` and `?shots=` are for tests. Its result section is copied from `index.html` by `make_engine.py`. |
| `web/card.js` | Finds the card on the palm (`findCard`: colour edges + Hough near the palm, outermost parallel edge so a magnetic stripe or the wrist crease is not taken for the card's edge, sub-pixel edge lines), its pose (`cardPose`, via `poseFromMat`), a webcam's focal length from tilted cards (`focalFromCards`). `CARD_PALM_T` (30 mm, palm thickness) puts the back-of-hand plane behind the card. `cardAxisDeg` over `CARD_UPRIGHT_DEG` (30°): the card lies across the palm and hides the hand's edges at the knuckles (refused by the page and the engine). Shared: in engine.html too, for an iPhone without LiDAR later. |
| `web/style.css` | Style for the web page and the app's results page. |
| `web/engine_main.js` | App only: reads a scan saved by the app (`manifest.json`, JPEG, Float32 depth in metres 256×192, UInt8 confidence) and posts the result to Swift (`webkit.messageHandlers.hm`). Frames with a `round` (placements): each round is summarized on its own and `combineRounds` (measure.js) averages them; a round with fewer than 6 measured frames is dropped; the round values go to the note and `window.__result.rounds`. `runFrames(man, file)` is the same flow for frames held in memory (the webcam page); frames without `depth` are measured against the card (`window.__result.source` 'card'; with `man.focal === 'guess'` the focal length comes from the cards when 3+ are tilted enough). |
| `web/mat.js` | Finds the printed mat in a frame (`matPose`): js-aruco2 with `maxHammingDistance: 5`, homography, then least squares on the pixel error → camera pose, table plane `{n, d}` as in `measureFrame`, camera position on the mat. Not used by the measurement yet: the engine runs it only with `?mat` (`test_engine.py --mat`). |
| `web/vendor/js-aruco2/` | js-aruco2 2.0.0 from npm (MIT): `cv.js` and `aruco.js`, unchanged. |
| `tools/make_engine.py` | Builds `ios/HandMeasure/Engine/engine.html` by copying in `web/style.css`, the result section of `index.html`, js-aruco2, `web/measure.js`, `mat/hm-mat-a4.json` (as `MAT`), `web/mat.js`, `web/card.js`, `web/side.js` and `web/engine_main.js` (one file, so Swift is unchanged), `ios/HandMeasure/Engine/hand3d.html` from `hand3d.html`, and the same result section into `webcam.html`. **Never edit the two pages in `Engine/` by hand; run this after every change in `web/`, `mat/` or to the result section.** |
| `tools/test_engine.py` | Runs engine.html headless on scans in `scans/` and prints the summary and per-frame crease lengths. `--mat`: first, per frame, the mat's camera height and table plane next to LiDAR's, and how far the mat centre moves in the app's world (camera `pose`). `--seed`: a fixed Math.random, so a change that should not move the numbers can be shown to give exactly the same output (the plane fit and colour model sample at random: thumb length moves up to ~3 mm between plain runs). |
| `tools/compare_versions.py`, `docs/VERSIONS-TH.md` | Which version is good or bad: runs the engine of every version in the table of `docs/VERSIONS-TH.md` on the scans listed in `scans/version-set.tsv` (git-ignored: scan folder, whose hand, real length, real width) and prints only the differences in mm. Results are kept in `scans/_versions/`, so a new version costs a minute or two. |
| `tools/compare_scans.py` | **Run this after a change to the measuring** (after `make_engine.py`): every real scan under `scans/` through the engine on `main` and the new one, side by side, with the error against `scans/tape.txt`. Two to three minutes for 41 scans. `--old <commit>` compares with another version. Its output holds real measurements: only differences may go into tracked files. |
| `tools/test_sim.py`, `tools/sim_hand.js` | The measuring code on simulated hands of known size (size, curl, spread, skin and table colours vary; coarse LiDAR), `main` against the working copy; exit code 1 when hand length or width got worse. Needs no scan, under half a minute. The simulated LiDAR is a guess: it checks the geometry, it does not show that a real scan gets better (see the finger-height trial below). |
| `tools/test_card.py`, `tools/card_test.html`, `tools/card_test.js` | Card path on real frames before there is a webcam scan: draws a card on the palm of LiDAR scan frames where LiDAR puts the palm's surface, finds it, measures without depth and compares with LiDAR (true palm thickness / 30 mm / guessed focal length). |
| `tools/test_webcam.py` | webcam.html end to end in headless Chrome with a fake camera playing such frames (`scans/_fake_webcam.y4m`); needs the internet (MediaPipe CDN). |
| `tools/test_manual.py` | Checks `manualHand` (good and bad values, same result twice) and the web page's form, headless, offline. |
| `tools/test_shape.py` | Checks `fingerShape` headless, offline: a drawn hand with known creases and widths (tracked joints put wrong on purpose), the same hand with long nails, and that whatever is not measured is marked as estimated. |
| `tools/test_hand3d.py` | Checks the 3D hand headless: every size within 2 mm on made-up and typed-in hands, one changed value moves only itself, no holes, bending keeps the sizes; the knuckles sit where `shape.back` puts them (all, half or none of it given, impossible values), every joint stands out and has its folds, straight and bent, the palm has no hollow; with a `.json` of a real hand the same (prints differences only); `--page` also hand3d.html and the app's copy of it (run `make_engine.py` first). About a minute; `--only made-up`, `typed`, `back` or `page` runs one part, so that the parts can run at once. |
| `tools/test_handscan.py` | Checks `web/handscan.js` and the 3D hand made from it on simulated hands of known shape (`sim_hand.js`): outline, finger bases, tips, palm heights, the finished hand from above on the true outline, a leaning fingertip, a wrong palm refused, no measured value changed. Under a minute; `--pictures <folder>` also draws them (nobody's hands, so they may be looked at). |
| `tools/make_sim_scan.py` | Simulated app scan of the mat (flat hand, 15 frames from the 5 guidance directions, true camera positions in `truth.json`) in `scans/sim-mat/`, to check the mat code. Needs numpy and pillow. |
| `tools/make_degraded.py` | Copies of real scans with another table (white, grey, wood, cloth, near skin colour, glare), shadows, side light or dim light, in `scans/_bad/<condition>/<scan>/`; the hand's pixels and the depth stay, so the untouched copy's value is the right answer. Make them once with the old engine on disk, then run both versions on the same copies. Needs numpy, pillow, playwright. |
| `tools/shift_wrist.py` | Copies a scan with the wrist landmark moved toward the knuckles (what dim light does) to check the crease search. |
| `tools/stray_to_app.py`, `tools/scan_diag.py` | Convert a Stray Scanner folder to the app format (needs mediapipe 0.10.21, Python ≤ 3.12, ffmpeg); per-frame plane/height diagnosis. |
| `mat/`, `tools/make_mat.py` | Printable A4 measuring mat for scans without LiDAR: 20 ArUco markers (ARUCO_MIP_36h12, 22 mm) around the border; a pale palm patch in the middle that the palm must hide (nothing printed may lie next to the fingers: their edges are measured) and wrist ticks at the sides; `mat/hm-mat-a4.json` holds each marker's corners and the guides in mm (x right, y down the page toward the wrist). Current layout: v2. Read with js-aruco2 using `maxHammingDistance` ≈ 5. Never change a printed layout without bumping its version. Plan: `docs/PLAN-TH.md`, task 1B. |
| `ios/` | SwiftUI + ARKit (sceneDepth) + Vision hand pose. `ScanView.swift`: camera, `HandGuide` (the user's own hand outline, taken with "ถ่ายกรอบมือ" with the phone straight above the hand: the real edge from Vision's subject cut-out, `ScanModel.handEdge`, kept to the area around the 21 points, or capsules along the points when that fails; it stays on screen through the scan so the phone keeps its distance), skeleton overlay, HUD. `ScanModel.swift`: outline capture and fit check (`fit`/`fitHint`: hand size on screen within ±15% of the outline, guidance only, frames are saved either way), live guidance (lifted-hand, wrist-in-view, brightness, right-side-up and finger-spread ≤ 60° checks; the zone the phone leans toward is still worked out but only "center", under 8°, is saved), 3 rounds of 12 frames (`rounds`, `round`, `betweenRounds`: after each round the owner lifts the hand, puts it down again in the outline and presses "สแกนรอบ n", which needs LiDAR to have seen the hand leave its place (`watchLift`, `lifted`; then the old outline goes, the hand may lie anywhere, and once it is still (`settled`) the app makes a new outline and starts the round by itself, from version 14; how each lift was seen goes to `manifest.json` as `lifts`: after which round, seconds since it ended, mm of change at the five places, `again` = when the next round began, `button` = started by hand); "จบที่ n รอบ" ends early; every frame records its `round`), frame capture (a light tap per saved frame; why the other frames were not saved goes to `manifest.json` as `skipped`, "zone: reason" → count, which `test_engine.py` prints). Buttons sit in one column at the bottom left: the owner holds the phone in the left hand. Hand points are mapped to the screen with the camera view's own size (`CameraSCNView`). `ScanStore.swift`: saving and zipping scans. `ResultView.swift`: WKWebView loading engine.html via `hm://local/`. `project.yml` is XcodeGen. |
| `ios/HandMeasure/People.swift`, `ErrorsView.swift` | Whose hand and how far off (2026-12-22, for the professor's error test): the name typed on the home screen goes to `person.txt` in the scan's folder; the real sizes typed into the results table ("วัดเอง") belong to the person (`Documents/people.json`) and count for all their scans; `Documents/hand-errors.csv` holds every value next to the real one, `ErrorsView` the summary per person. The page side is `loadReal` in `web/engine_main.js` (messages `real`, file `real.json`), checked by `tools/test_real.py`. |
| `ios/HandMeasure/SteadyLight.swift` | Against lamps that flicker in the picture: holds ARKit's camera at 1/100 s (one beat of 50 Hz mains) and only follows the light with the ISO; the camera decides again when that is too dark or far too bright. Switch on the home screen (ทดลอง). Frames carry `exposure` (ms), the manifest `steadyLight`. |
| `ios/HandMeasure/FrontDepthView.swift` | EXPERIMENT (home screen → ทดลอง): records the front TrueDepth camera (640×480 colour + Float32 depth, calibration with lens-distortion tables, Vision hand points, phone tilt) with the phone held screen down over the palm-up hand, guided by Thai speech and taps, to `Documents/FrontScans/<date>/`. Nothing is measured on the phone yet. |
| `web/side.js` | Finger thickness from a side view (app only, in engine.html). The hand stands on its little-finger edge, camera above: a finger's outline is its thickness. From version 18 the four fingers are taken in one and the same pose (`left_index` to `left_little`, `SIDE_LEFT`): that finger alone bent at its knuckle to the left of the screen, the others up (`sideTips` finds the fingertips in the skin, `sideLeftwards` the one pointing left, `sideAlong` follows it). Older recordings, still read as before: index and middle straight, ring and little bent together (`fan`). `SIDE_VIEWS` says which recorded pose shows width or thickness of which finger (the thumb is the other way round: the flat hand shows its side). `measureSideFrame` gives each finger's size at `SIDE_AT` (5, 7.5, ... mm from the fingertip) and stops where a neighbour begins; `judgeSidePose` refuses a pose that shows the wrong side of the finger (thickness over `SIDE_NAIL` of the width near the tip, or over `SIDE_MAYBE` with the fist lying; needs the flat hand, so without one nothing is accepted), a shaky one, a hand off the table, several fingers where one is asked for, or a finger hidden by others (in the fan each finger counts on its own); `summarizeSide` gives width and thickness profiles, plus the `base` and `mid` spots of `index_width` / `index_width2` (`est` = not seen there, worked out from this finger's own thickness/width). Of a pose taken again the newest whole take that was accepted counts, so a refused or broken-off retake does not cost the good one (`kept` in `poses`; `take`, `ok`, `why` are always about the newest). A flat-hand frame with an unsure knuckle or joint (`SIDE_SURE`) is not used: the hand's span comes from it. From version 14: a table that is dark in under a quarter of the picture, or dark only in places, is read by colour (`sideColours`: groups of skin and table colours as in `measureFrame`; a finger touching the table and a raised one end by different rules, see its comment), a dark one exactly as before; the flat hand can be a scan's frames (`lm`, no `lmc` or `box`); the flat hand's thumb may be unsteady or missing (`noThumb`) without costing the other fingers; the thumb's width comes from pose `print` (nail up, level with the table; its distance from LiDAR along it, `thumbLine`), in older recordings from `thumb`. A table of nearly the skin's colour (`colourGap` under `NEAR_SKIN`) is refused by name. Pose `back` (from version 15: `measureBackFrame`, `judgeBack`): the hand palm down gives no size but the joints for the 3D hand: `side.back`, and in `shape.back` `knuckles` {side, behind, high} from the middle knuckle and `joints` {end, middle, knuckle} from the fingertip (the middle joint from the skin folds, `folds` of `alongFinger`); they lie deeper in the hand than `seg` and `length` of the palm side say. `applySide` puts it into a normal scan's summary (`*_thickness`, `*_thickness2`, `*_circ`, `thumb_width`) in place of the estimate from the width. **For the 3D hand:** `addSideShape` adds `thickness` (`[[mm from the tip, mm], ...]`, only where seen) and `ratio` (thickness/width, for the rest) to each finger of `window.__result.shape`, next to the `widths` that E4-05 puts there in the same form. The distances here start at the end of the outline, a long nail included; E4-05's start at the flesh, so on hands with long nails the two differ by the nail (not handled yet). |
| `ios/HandMeasure/FingerSideView.swift` | The second step after a scan (button in `ResultView`, then the 3D hand opens; the recordings are on the home screen under the saved scans): records the side views. Poses index, middle, ring, little (the same pose, each pointing left), thumb, twice, and the back of the hand once; the flat hand comes from the scan's rounds (`ScanStore.flatHands`, copied into the recording by `ScanWriter.adopt`) and is asked for only when the engine refuses those, 6 rear-camera + LiDAR frames each, to `Documents/SideScans/<date>/` (scan format plus `pose`, `set`, `take`, `box`: the on-screen frame in image pixels, `lmc`: hand points with confidence; `person.txt`; `side.json`: the result). After every pose a hidden engine page (`EngineBridge.live`) measures the recording so far (`run`, message `side`), and a refused pose is taken again on the spot; a recording left before its last answer, or measured by another version of the app, is measured by `SideCatchUp` (ResultView.swift; `ScanStore.unmeasuredSides`) when the list of recordings opens, and before a scan of that person is shown, else the first scan opened after an update was saved with estimated thickness; one that fails is skipped until the app starts again. Results of other versions are not used. `ScanStore.side(of:)` finds the person's best recording, served to a scan's page as `thickness.json`. Pictures in `Poses/`: the owner's drawings; only the wrong pose, `pose-nail.png`, comes from `tools/make_pose_art.py`. |
| `tools/test_side.py` | `web/side.js` on a SideScans folder anywhere on disk (every pose with the reason when refused, profiles, `--picture`), or without arguments on simulated fingers of known size (about a minute; exit code 1 when a check fails). The simulated skin, light and LiDAR are a guess: they check the geometry, not a real hand. |
| `tools/paint_side.py` | Real side recordings from a dark mat with the table painted another colour, measured against the untouched ones. |
| `tools/front_depth.py` | Reads a FrontScans folder: lens distortion removed, table plane around the hand, cross-sections along each finger as the median over frames, each finger's top found in the depth profile (the depth map is offset from the colour image), only where the finger stands free of its neighbours. |
| `planning/` | Scrum planning (the professor asked for sprints and a Product Backlog): `BRIEF.md` (project, team, status, constraints; keep it current), `make_backlog_xlsx.py` (the bots' files in `planning/out/` → `Product Backlog.xlsx`, needs openpyxl). The planning bots themselves (roles, order, models, Hermes setup) are the owner's private setup, kept on his own PCs outside this public repo on purpose (2026-12-22): never add them to the repo or describe them here. |
| `models/` | 3D models. `models/README.md`: units (glTF metres), axes (+Y up, +Z to the mouse's front), origin (centre of the base, on the table), size check against `spec.json` within 1 mm, no brand logos, `.blend` files stay in the team's Drive (git-ignored). `models/mouse/<slug>/`: one folder per mouse with `model.glb`, `spec.json`, `README.md` (beast-x-v2 and beast-x-mini-v2: ไมร่า; g-pro-x-superlight and viper-v3-pro: บุ้งกี๋). |
| `AGENTS.md` | For every AI agent, on any teammate's machine: the project, whose part it is helping (and what to read and install for it), branch and PR rules, the hard rules. Hermes's reviewer job is in `docs/agents/hermes-review.md`. |
| `CONTRIBUTING-TH.md` | The team's guide in Thai: GitHub Desktop, branch names, PR steps, who owns which folder, what never to commit. |
| `.github/workflows/ios.yml` | Builds an unsigned `HandMeasure.ipa` on macos-15 when `ios/**` changes; artifact `HandMeasure-ipa`. |
| `scans/` | The owner's scans and tape values (`scans/tape.txt`: date, result key, mm). Git-ignored. |

Platforms are folders, not branches: one measuring code for all, one iOS app (LiDAR when the device has it, the mat
otherwise), Android later in `android/`.
**Branches (from 2026-12-19, three people):** `main` is protected: no direct pushes, every change comes through a Pull
Request. Claude (มอส's app work) uses a short branch per backlog item, `mos/<backlog id>-<slug>` (e.g.
`mos/E2-02-mat-photo-test`; a change outside the backlog gets a plain slug, e.g. `mos/fix-round-count`), reviewed by
Hermes or a teammate, squash-merged, then deleted (`gh pr merge --squash --delete-branch`: the repo does not delete
merged branches on its own, so the personal branches survive). ไมร่า and บุ้งกี๋ keep personal branches `myra` and
`bungkie` (owner's choice, 2026-12-19): they push there freely and open PRs from them, merged with a **merge commit**
(squash would make the next PR from the same branch conflict); never delete them.
`main` serves `index.html` on GitHub Pages, so a merge changes the live page. The team's guide: `CONTRIBUTING-TH.md`.
The repo owner may merge his own PR without an approval (admin bypass) when no teammate is around; ask him first.

## Working loop

0. `git switch main && git pull` first. The owner switches between a desktop PC and a notebook; GitHub is the only
   link between them. Not synced: `scans/` (with `tape.txt`), `ipa/`, Claude memory and chat history. Write what both
   machines need here. Then `git switch -c mos/<id>-<slug>` (or go back to the open branch of that task).
1. Change `web/measure.js` (measuring) and/or `ios/HandMeasure/*.swift` (app).
2. `python tools/make_engine.py`, then `python tools/compare_scans.py` (every scan in `scans/`, `main` against the
   change); `python tools/test_engine.py scans/<scan>` for the details of one scan.
3. Commit and push the branch (ask the owner before pushing). There is no Mac: Swift compiles only in GitHub Actions,
   which builds on a push to **any** branch that touches `ios/**` (`gh run list -b <branch> -L 3`,
   `gh run view <id> --log-failed`), so the owner tests the branch's IPA before anything is merged.
   **Every app file handed to the owner gets its own version number** (owner, 2026-12-23): `VERSION` in `web/measure.js` is
   the only place to set it (`make_engine.py` copies it into `ios/project.yml`; the app shows it on the home screen, next to
   every result and in the scan's `manifest.json` as `app`). First number up when measured values change, second when only
   the rest of the app does. Add its row to `docs/VERSIONS-TH.md` with the errors from `tools/compare_versions.py`. Before
   picking a number look at the other branches' tables too: several chats build app files.
4. Download the IPA: `gh run download <run-id> -n HandMeasure-ipa -D ipa/v<version>`. When the task works: `gh pr create`
   (title starts with the backlog id; body: what changed, how it was tested, the acceptance criteria met), have Hermes
   review it, and merge with squash only when the owner says so.
5. The owner installs it with Sideloadly and scans. You cannot do these two steps.

## Team (from 2026-12-19)

A group of three: มอส builds the measuring app (the work in this repo so far); ไมร่า makes the 3D models of the WLmouse Beast X V2 (medium)
and Beast X Mini V2; บุ้งกี๋ those of the Logitech G Pro X Superlight and Razer Viper V3 Pro (method not chosen yet).
Later work (3D hand from the measurements, the three grips, app + web taking a scan or a photo, tests) is not assigned.
The team works in sprints from a Product Backlog that the owner makes with his own planning bots (outputs in `planning/out/`).

## Other AI agents (from 2026-12-19)

Hermes Agent (Nous Research desktop app), running on a model API from the owner's professor, reviews Claude's work;
its instructions are `docs/agents/hermes-review.md` (tell it to read that file; `AGENTS.md` at the root holds the
rules for every AI agent). It works in its own git worktree next to the repo folder, named like it with `-hermes`
(`C:\Mouse-X-Fit-Project-hermes` on the desktop), on branch `hermes/review` (fix proposals on `hermes/<topic>`).
`hermes/review` is on GitHub (2026-12-19) so both machines share it: `git pull` in the worktree before a Hermes run,
push it afterwards when the owner agrees. Hermes itself (app, provider, key, sessions) is set up per machine:
`docs/SETUP-notebook-TH.md` section 11. Hermes writes findings to `reviews/YYYY-MM-DD-<topic>.md` there, and
never touches `main` or this checkout. That worktree has no `scans/` on purpose: hand photos must not reach its model.
Read its findings with `git -C C:/Mouse-X-Fit-Project-hermes log --oneline -5` and the newest file under `reviews/`
there. To review a PR, tell it the branch: it fetches and reviews `origin/main...origin/<branch>`. It cannot run `test_engine.py`, so check every finding against the code and the real scans before acting; fix
on `main` and name the finding in the commit message. Never merge or push a `hermes/*` branch without the owner.
The professor's key (OpenRouter, provider `Aj.Plenoi-group` in Hermes) has about US$10 for the whole group: reviews
on `openai/gpt-6-luna`, second opinions on `deepseek/deepseek-v4.1-flash-1017`, chores on `z-ai/glm-5.3-flash`
(prices and the token-saving rules in `docs/agents/hermes-review.md`). Keep review requests small: name the commit range and files.

## Rules

- **Never commit scans, photos or the owner's measurements**: the repo is public and scans show a real hand.
- Never ask for, type or store Apple ID / GitHub passwords or codes; the owner signs in himself.
- The app is signed with a free Apple ID: it stops opening 7 days after each install and must be reinstalled.
- Keep changes small and test each one on real scans; say plainly what got better or worse.

## State (2026-12-15)

- Version 20 (2026-12-26, branch `mos/v20-hand-pictures`): pictures only. The flat hand and its back are the owner's drawings too, and the scan screen shows the one for the
  chosen side until the outline is taken (`ScanView`). The measuring code is that of 19.
- Version 19 (2026-12-26, branch `mos/v19-pose-pictures`): the pictures of the five finger poses are the owner's own drawings (`Poses/pose-left-*.png`, `pose-print.png`;
  `make_pose_art.py` no longer makes them), and a finger counts as pointing left from 30 degrees on (was 40, `SIDE_LEFTWARDS`), one hanging 25 or more behind it does not.
  Sizes as in 18 on all 23 recordings.
- Version 18 (2026-12-26, branch `mos/v18-one-side-pose`; differences in mm): the same pose for the four fingers (the owner: three different poses confuse
  people). **One hand so far**: a trial round made with version 17's steps and renamed, and two rounds in the app itself; other people are not tried.
  - The two rounds in the app: thickness within 0.4-1.0 of each other at the worst spot of each finger; against the tape, middle segments 0.4 mean size (+1.1 to +0.1),
    bases 1.0 (index +1.6, ring -0.9). 5 takes of 15 refused: a ring finger bent only 33 degrees, and four times the thumb (twice hardly out of the fist, once
    another finger, once pointing left).
  - The trial round against the tape, new pose / old poses (7 recordings): middle segments 0.6 / 0.2 mean size (index +1.3, the largest), bases 1.3 / 1.6 (with the usual finger widths;
    that round's flat hand came out narrow at two bases). The neighbours hide the base of index (seen to 45 from the tip), middle (50) and ring (55): worked out there.
  - `SIDE_BASE`: the middle finger's thickness/width rises to 1.10 at its base only after the part seen. From the old pose of both hands, not from the tape; without it
    the base was 3 too thin. The index finger's differs between the two hands (1.13, 1.01), so it has none and may come out 1-2 too thin.
  - Refused: no finger or several pointing left, and in the thumb's pose a thumb pointing left (it showed half its nail and passed version 17). A thumb pointing up and
    half turned is still only asked for once more (`SIDE_ROUND`): the second hand's thumbs look the same by size.
  - Not noticed: another finger than the one asked for pointing left. The finger's height above the table is assumed, not measured (`SIDE_HEIGHT`, `SIDE_FAN`).
  - All 22 recordings, under their old pose names, give the sizes and verdicts of version 17, except that thumb.
- Version 17 (2026-12-26, branch `mos/v17-finger-spots`; differences in mm): only finger sizes. Against the tape, 8 recordings of one hand and
  one of a second (its first on the dark mat):
  - The middle segment was measured between the tracked joints, 2-4 (second hand 5-9) nearer the palm than half way between the creases, and circumference
    grows there by 5-6 per cm. Now half way (`shape[f].middle`, `middleSpots`, `applySide`): mean size 1.6 -> 0.6, second hand 4.1 -> 3.1. Nothing was
    fitted. It also settles the index finger's old +3 to +4 there; at the index finger's base +2 to +6 is still open.
  - Thumb 2.0 -> 0.8 (its thickness is believed only up to `SIDE_WEB` from the tip, the web follows). A round thumb looks like one seen from the side:
    17 right takes of the second hand were refused; up to `SIDE_ROUND` the second take is now believed.
  - Second hand still too large everywhere: middle segments +0.9 to +5.9, bases +4 to +8, thumb +5. Tape too tight or the app: not known.
  - Second hand, hand length: its tape size of 23 Dec was wrong (taken again on 26 Dec, 8 shorter). Against the new one the app is not short but long:
    +2.1 on average over 8 scans on four surfaces (+1.5 to +3.1), width +2.2 over 6 (+0.7 to +3.3). So every "second hand 5.9 / 6.3 / 12 short" further
    down is void. The first hand is at -0.4 and -0.3 (15 scans): `TAPE_EXTRA` (1.7, one hand's) is probably about 1 too much for the two together.
    Not changed: two hands are too few, wait for a third and fourth and keep one out of the fit.
  - 3D hand with these sizes: all test parts and two recordings of the first hand pass; the second hand's has one of 111 sizes over the limit of 2
    (the little finger's knuckle, 2.07 off).
  - Not handled: a long nail is part of a side outline in some takes and not in others (5 apart on one finger).
- Version 16 (2026-12-26, branch `mos/v16-wrist-line`; differences in mm): `CREASE_SHARE`, how dark a line across the wrist must be against the
  darkest one, 0.65 -> 0.8. A palm line 12 nearer the fingers, 0.55-0.69 as dark, had won two rounds of three (length 12.7 short, and `combineRounds`
  then left out the right round). In 150 rounds of 53 scans of two hands: 4 wrong rounds -> 0, the other 145 with a crease unmoved; six scans dimmed to
  25-45% as before. The first crease was the darkest line in all of them: a hand where a line up the arm is darker is not in the set.
  - Version 15 on the phone (2026-12-26, one hand, dark mat, 3 finger recordings): 27 of 28 takes passed at once; thumb circumference +0.3, +1.6, +2.1 off
    the tape, middle segments 1.4-2.0 (mean size), bases 2.1-2.7; knuckles and joints from the back agree within 1.5 between the three (one 2.5).
  - `SteadyLight` held 10 ms in every scan but only in some finger poses (else the camera's own 16.7), probably for want of light in the evening; frames
    carry the ISO from version 16 on. Still no recording with lamp bands.
  - Second hand: finger circumference from the width alone is 3-9 above its tape on every finger (`CIRC_K` is one hand's). It has no side
    recording yet.
- Version 15 (2026-12-26, branch `mos/v15-back-of-hand`; differences in mm).
  - Version 14 on the phone (2026-12-25, 6 scans, 5 finger recordings): the next round started by itself 12 of 12 times, a scan takes 16-20 s. All 12
    lifted scans of one hand: length 0.7 off on average, 1.6 at most; width 0.6 and 1.6. On the dark mat all 8 poses passed at the first try, twice.
  - A table of nearly the skin's own colour: 26 flat hands refused, nearly all as "moved", width 1-1.6 too large. The engine's distance between the two colours
    is 1-8 there and 15-60 on the ten other surfaces; under 11 it is now named, and the camera screen warns before the scan (its own rougher measure).
  - Thumb: version 14 took it as lying on the table, it was held 7-8 cm above. With its distance from LiDAR and the profile ended where the thumb
    joins the web, circumference is -0.1 and +1.7 off the tape (was +6.3, +6.6), one hand. The first thumb circumference the app gives.
  - Back of the hand, from the one palm-down scan there is (36 frames): the folds over the middle joint lie 5-9 nearer the hand than
    `JOINT_PAST_CREASE` puts that joint from the palm side, and within 4 of average bone lengths. `seg` was left alone: decide after more hands.
    A palm crease lies on top of the finger but is measured at its middle's height, which makes it 1-2 too near the tip; not corrected either.
  - Flicker: no recording shows it (the scans of 25 Dec have no bands, checked by comparing rows of neighbouring frames), so `SteadyLight` is
    built from Apple's documentation and unproven.
  - Second hand: 6.3 short of its tape again (5.9 on 23 Dec). Its tape size is to be taken again before anything is changed for it.
- Version 14 (2026-12-25, branch `mos/v14-one-flow`; differences in mm).
  - Seven scans of one hand with real lifts (E1-09): length 0.6 off on average, 1.3 at most, mean -0.2; width 0.4, 1.0, 0.0. The first round
    alone: length 0.9 and 2.0. So the lifts stay; what was hard was the way back into the old outline, and that is gone.
  - Of 27 flat hands of a thickness recording the phone had refused 25: 19 on a light desk (the table was looked for where the picture is
    dark), 6 for an unsteady thumb tip. All pass now. Finger widths there against the dark mat: first 1.2 too wide, because beside a finger
    that touches the table its shadow is skin-coloured; now 0.3 off on average, 0.8 in the worst scan. Raised fingers on a light table exist only as
    painted copies: 0.1-0.5 too thin.
  - The scan's own rounds as the flat hand: accepted in 21 of 21 rounds on five surfaces, the circumference of the middle segment within 0.3 (mean size)
    of what a flat hand of its own gives: 1.2-1.4 off the tape in four scans, 1.7 and 2.6 in two; the seventh has the wrong index finger below.
  - Open: the circumference at the middle finger's base jumps by up to 6 on the same pictures (the outline breaks off before the base or not, `SIDE_JUMP`; since
    version 11); one scan (2026-12-24 13-29-02, patterned table) has the index finger 6 too wide in `measureFrame` while `web/side.js` gets it
    right on the same frames, and nothing warns.
- 3D hand from the scan itself (2026-12-27, branch `mos/E4-01-scan-shape`; differences in mm; owner: rest on the scan, fill only what is missing; "real" is proportions and form, **not skin**: pictures of
  the scan's skin on the hand were built (087085a) and taken out again the same day, do not bring them back):
  - Repeated scans of one hand: outline of the palm within 0.2-0.5 (sd), of each finger mostly within 0.5; two people's palms 3-5 apart, up to 10. The fingertips curve: on one hand index, ring and little
    finger 1-1.5 towards the middle one, on the other hardly. Heights of the palm depend on how the hand lies (offset 2-5, tilt up to 8 over 60): that plane is taken off, then the same
    hand differs by 0.95 (sd), two people by 2.0. The palm's thickness keeps its own measured value.
  - The 3D hand's outline on the real one, six scans of two people, before (20.1) -> now: whole hand 1.5-3.1 -> 0.7-1.0 on average, palm and wrist 1.2-2.9 -> 0.5-0.7. Built from one scan and laid on
    three others of the same hand: 1.3-1.6 -> 0.9; the second person's two scans (days apart, long nails in one) 3.5 -> 1.7. Locally up to 4 at the thumb's first joint and in the thumb's gap.
    Palm heights against LiDAR without the tilt: sd 1.4-1.9 -> 1.1-1.7. Simulated hands: 1.1-1.3 from the true outline.
  - The wrist's thickness is its measured width times 0.694, the mean "wrist ratio" of healthy adults (SD 0.034, Palve & Palve 2019, PMC6472216, table 3; read from a search result, the paper itself was not opened): LiDAR counts in the gap under a wrist that does not touch the table.
  - The thumb of a flat hand lies on its side (`roll` 60, was 45): the outline shows its thickness, which sizes it when there is no side recording.
  - By eye, not measured: the tendons on the back (0.55 high), the bump of the ulna (2.2), how the thumb's muscle melts into the palm.
  - A long nail counted into a side recording made the fingertip pointed; a tip under four fifths of the usual size is now taken for nail (`flesh`).
  - All test parts and four real hands pass (the second hand's had one size over the limit before). No measured value changed (6 scans, a finger recording, exact). Building a hand takes about 0.3 s more on the
    notebook, a surface up to 20% more; not tried on the iPhone. A scan on a skin-coloured or patterned table gets the usual palm. Rings, a watch or a sleeve inside the outline would become part of the shape.
- 3D hand (2026-12-23, E4-01, `web/hand3d.js`; differences in mm):
  - Sizes read off the finished triangles against the values put in, five result files of three people's hands: hand length, width and palm thickness
    within 0.3, every width and thickness along the fingers within 1.1 (mean 0.1). A finger is compared only where it stands free of the palm
    (from the tip to at least two thirds of its length).
  - Its outline from above laid over the real outline of four of those scans (three people; whole fingers and the thumb turned to the
    scan's pose, nothing else fitted): 1.1-1.6 off on average, 90% within 2.3-4.0, the most at the bent thumb and in the gap beside it. The palm's outline and the depth of the gaps between
    the fingers were set by eye on one of the four; the other three were not used for that.
  - Palm (2026-12-26, owner: the flesh of the palm caves in, seen in version 16): it did, 5-6 between the finger roots and the heel, on every hand. The app reads
    the palm's thickness around a point close to the knuckles (the mean of the tracker's wrist and knuckles, `cen` in measure.js); the 3D hand
    took it for the middle of the palm. `RELIEF` is now the mean of what LiDAR saw on four hands (seven scans, palm up; between the hands 2-3 apart, near the
    thumb and the outer edge up to 6): the palm rises evenly from the finger roots to the heel, no hollow. The finished hand is within 0.8 of that
    mean, and read at the app's own spots it gives the app's thickness. Left on the same real hand: 2.8 instead of 6.5; 0-2 on the others.
    `RELIEF` is the same for everyone; a person's own comes with `shape.palm` (2026-12-27, above).
  - LiDAR smears the edge of the palm towards the table, so beside thick fingers the measured palm can come out too thin: then up to 3 of flesh goes under the
    knuckles and the palm gets up to 1.8 thicker than measured (one of four hands). The small pads between the finger roots, the lines of the palm and the nails
    are by eye, the same for everyone; the first wrist line is drawn where the hand length starts. Long nails are not shown.
  - Hand length is a tape's: the knuckles are placed by the straight length; with the real relief the tape fits within 1-2 on its own, the rest is taken up by
    the heel (up to 1.5) and the knuckles.
  - Not measured, so the same proportions for everyone: where the knuckles sit across the palm (up to about 3 mm between the hands scanned), the
    thumb's root and metacarpal, the relief of the palm. Without a side recording the finger thickness is the width times `THICK`, one hand's ratio.
  - Joints (2026-12-26, for version 15): the knuckles, middle and end joints stand out on the back (0.3-0.4 at a straight finger joint, 1-2 at a bent
    one, knuckles 1-3 over the valleys between them) by moving the cross-section, not by making it thicker, so the measured sizes hold. Heights,
    folds and the crease at a finger's base are by eye. Without a photo of the back the fingers bend where the palm-side creases put the joints.
  - With one (`shape.back`, one hand seen from both sides so far): the knuckle lies 3-10 deeper in the hand than the finger length ends, the same for
    the finger's other joints, so `behind` must not be used together with the finger length alone (the fingertips would be up to 7 off). Taken as two
    points the numbers agree: worked back to the palm side, the knuckles come out within 1.5 of `KNUCKLE`. The outline of that hand's palm-up
    scan, laid over the 3D hand again: 1.3 -> 1.1 off on average, gaps between the fingers in place; three hands without a back view: unchanged (within 0.02).
    Knuckles too far apart for the hand width give way to it (3% on that hand, under 1.5).
  - For `JOINT_PAST_CREASE` (measure.js): in four of five result files the fingers are widest at the middle joint about 3 nearer the palm than the crease
    (-1 to 6; widths are read every 5, so this is rough; the fifth shows no clear bulge), not 2.5 nearer the tip, and the folds on the back say the
    same. Not changed; only hands without a back view use it.
  - About 0.6 s for a surface at 2 mm on the notebook, not timed on the iPhone. No limits on the joint angles yet, and nobody outside the team
    has judged the look (E4-03). +X is the holder's left, as in `models/README.md` (corrected on `main` in #17).
- Hand length is now what a **tape laid on the skin** reads (owner, 2026-12-23; differences in mm, never the sizes here):
  - The owner's new tape sizes for two hands were 7-12 longer than the app, and the app's width 1-4 too large. The scale was
    not it: in the same scans a laptop lid of 253.5 (maker's figure) measured 254.0 (sd 0.4) and a 420 mouse pad 417.1.
    The app gave the distance **along the table** (what a ruler gives; the owner's older reference was that one), the tape
    goes down the skin from the wrist, 42 above the table, to the fingertip: about 5 more.
  - `alongSkin` follows LiDAR's heights over the palm and fixed ones over the finger; `summarize` compares the frames along
    the table as before and adds the frames' median difference at the end, plus `TAPE_EXTRA` 1.7, a calibration on one hand
    (49 scans). `summary._hl_flat` keeps the length along the table and the result page names it.
  - Hand width: the outline is taken at half the hand's height (was 8 mm, the fingers') and corrected for spread from 0° up
    (was from 15°). No constant was fitted to the tape for it.
  - Against the new tape, before -> now: owner's 39 older scans, length mean -6.9 -> +0.5 (largest 3.0), width (41) +2.2 ->
    +0.2 (largest 1.4); that day's 10 on firm ground, length -7.7 -> -1.3 (largest 3.0), width (9) +1.6 -> 0.0. Second hand,
    6 scans: length -12.1 -> -5.9, width (4) +4.4 -> +2.5. Simulated hands, whose true width is known: mean size of the width error 0.85 -> 0.40.
  - Why the second hand is still 5.9 short: not found, formula left alone. The nail is not in its tape size (owner). The
    fingertip, the scale and LiDAR's heights hold up, but its wrist has a second clear line 8 further up the arm than the
    one the app uses (7.8-8.2 in all 6 scans; the owner's wrist has one too). A tape started there would leave the app about
    2 from it, so ask which line the tape started from before changing anything.
  - `fleshEnd`: a long nail counted as finger on a black board and not on a silver laptop; now it never does (the code is that of
    `mos/E4-05-hand-shape`, taken over unchanged).
  - `fingertip`: with the fingers closed the index finger came out 15 too long (the ray ran on into the middle finger).
  - Soft ground (cloth on a bed) is refused with a message: the hand sinks in, the palm reads under 18 thick, and the
    length was 5.5 shorter than the same hand's on firm ground.
  - Open: more hands against a tape, held the same way; the owner started the app's rounds 2 and 3 within a second, so
    the hand was probably not lifted (version 12.1 waits for the lift, E1-09; not tried with a real hand when written); finger widths on cream marble (ring still about 2 too wide).
- Light, table colour and table texture (2026-12-22, `tools/make_degraded.py`; differences in mm, no reference value for width):
  - What went wrong before: `measureFrame` knew one skin and one table colour, so a shadow on a light table, wood, cloth
    or a table near skin colour was taken for hand (width 6 mm too large on a white table with a shadow), and the wrist
    crease was looked for one frame at a time, so dim light gave no hand length.
  - Now: up to 3 skin and 4 table colours (`colourGroups`), a table colour in shadow is still table and may turn yellower
    there (`colourFit`), small "skin" groups that are nearer to the table are thrown out (stray samples: in half of 1231
    real frames), LiDAR height over 12 mm counts more, edges weigh lightness, a and b by how steady they are, and when the
    frames' vote finds no crease it is looked for in their averaged profile (`averagedCrease`), which answers only when the
    line is clear.
  - Real scans on rough bright plaster (2, `pull-1222`): width was 5.6 and 12.7 mm over that of (probably) the same hand on
    wood, now -0.4 and +0.5, and the missing finger widths are back, but middle and ring still 2-5 mm too wide. The other
    7 scans there (dark pad, beige, wood) moved at most 0.2.
  - Painted copies, checked once on 8 scans never painted before, 15 conditions each, against the same scan untouched: mean
    size of the error 1.75 -> 0.19 on hand width (largest 10.6 -> 2.3) and 0.59 -> 0.19 on hand length (8.0 -> 1.6); no
    hand length in 16 -> 4 of 120. Older untouched scans: length against tape 0.85 -> 0.84 (35 scans), none moved over 0.3;
    width moved over 0.3 in 2 of 39, both on a white table with real shadows (1.4 and 0.7 narrower, the shadow left out).
    The calculation takes about 30% longer on the notebook; not timed on the iPhone.
  - Still weak: a table of nearly the hand's own colour (up to 1-2 mm). Not covered: how LiDAR reads glass and glossy
    tables, other skin colours. No warning yet when the finger widths look wrong. The app still saves no frame under palm
    brightness 150 (`ScanModel.minBrightness`), so the dim-light part only helps once that limit is lowered in the app.
  - Tried and dropped: filling holes in the mask, the median of 5 rays per edge, one table plane per round, letting the
    red (a) drift in shadows too (good numbers, but it cut the shaded side off the fingers: look at the outline as well).
- Findings 2026-12-17 from 13 scans pulled off the iPhone (no absolute values here: public repo):
  - Light decides the wrist crease: palm brightness (camera luminance, 0-255) 138 → crease in 4 of 23 frames and no
    hand length; 154 and up → most frames. The app now warns below 150, turns the torch on at start, skips dark frames.
  - Tilt biases the two key values: against the <10° frames of the same scan, crease length is about 2.6 mm shorter in
    frames tilted over 20°, and hand width about 1.2 mm wider in frames tilted 10° and more.
  - Little-finger zone: 0 frames in 5 of the 6 latest scans (zones recomputed from the poses), thumb zone always full.
    Cause not known. Owner's decision: take what measures best, so the app now saves straight-down frames only and
    `summarize` takes hand length and width from frames under 10° when there are 5 or more (on the 13 scans: other
    values unchanged, width about 0.5 mm lower on average, scan-to-scan spread about the same).
  - Hand length was about 1.3 mm short on average (up to 3 mm) against the owner's tape, from two causes, both fixed:
    the tracked middle tip often sits near one side of the finger, so the single ray from it met the rounded end early
    (`fingertip` now casts rays across the finger and keeps the farthest), and frames splitting between two wrist
    creases pulled one scan's median 5.8 mm long (`summarize` now lets the frames vote for the crease nearest the palm).
    On 15 owner scans: mean error +0.05 mm, mean |error| 0.6 mm, at most 1.2 mm (was 1.85 and 3.2). Finger lengths
    grew 1–2 mm with the same tip fix (no tape for them yet). Hand width is not checked against tape yet.
  - Placement, not the maths, now limits hand length: frames of one scan agree within about ±0.5 mm and scans without
    moving the hand within about 1 mm, but two sessions half an hour apart (hand placed lower on the pad, wrist over
    its edge, vs. in the middle) differ by about 2 mm. Not a LiDAR scale error: length +1.3%, width +0.5%, fingers
    mixed. Measuring to the crease line instead of the crease point (the standard definition) changes < 0.1 mm here.
    Next levers: a fixed posture (forearm flat in line, wrist straight, as anthropometric surveys do), averaging
    several placements, the printed mat (independent scale and a placement guide), a careful reference measurement.
- Findings 2026-12-19 from the first 3-round scans (pull with `MSYS_NO_PATHCONV=1 pymobiledevice3 apps pull --documents
  com.threetowson.handmeasure.H2U99YFYXU /Documents/Scans scans/<folder>` from Git Bash, else the path is mangled):
  - Rounds of one scan agree within 1.1 mm, but the five palm-up 3-round scans average 1.2 mm longer than tape: every
    round leans the same way, so averaging cannot remove it. Over 26 owner scans: mean +0.6, mean |error| 0.9, max 2.2 mm.
  - Hand width follows finger spread (`spreadDeg`, index vs little finger): +0.10 mm per degree on 29 palm-up scans;
    the owner spread 48–57° on these scans (the home screen said "spread the fingers"). `measureFrame` now brings hand
    width to 25° (`SPREAD_REF`, `SPREAD_K`, palm-up only, spread clamped to 15–60°; raw value in `m._hw_raw`), and the
    app waits while the spread is over 60° (`ScanModel.maxSpread`; 40° stopped the owner's relaxed hand, ~41°). Scan-to-scan sd of hand width 1.36 → 0.76 mm.
    25° is a posture of our choosing; the standard hand breadth has the fingers together. Still no width reference.
  - A palm line 10 mm into the heel of the palm won the crease vote in one scan (11.6 mm short): offers now need 0.65
    of the deepest valley (was 0.5); no other owner scan moved over 0.1 mm.
  - Back-of-hand scans: the tracker-wrist length was 4.4 mm long, so no scan without the crease shows hand length now
    (palm-down too). `measureFrame` rejects frames showing the wrong side of a right hand (sign of the wrist→index ×
    wrist→little knuckle cross product), and the app warns (`ScanModel.palmFacing`). A left hand palm-up reads as the
    back of a right hand.
- Five back-to-back 3-round scans with build ff6bc05 (2026-12-19, 08:31-08:34): hand length +0.5 mm on average against
  tape (each +0.1 to +0.9), sd 0.33 mm between scans; hand width sd 0.29 mm; the rounds of a scan within 0.3 mm.
  Measuring work paused there by the owner (mat test and front-camera thickness waiting).
- Finger heights from LiDAR, tried 2026-12-22 and **not taken**: instead of the fixed 8 mm (`FH`), the height of each
  finger was read from the volume under it, and hand length became that of the finger stretched. On simulated hands the
  length error fell from 1.8 to 0.6 mm, but on the owner's 26 scans of the current app it grew from 0.91 to 1.16 mm
  (mean size against tape; worse in 20 of 26). The fingertip height is noise on a real hand: below the table in 46% of
  the frames, scan medians from -9 to +12 mm for the same hand. Taking the hand's edge where the colour changes fastest
  (instead of half way) made the same scans 0.91 to 0.99 mm and every finger 0.2-0.4 mm wider (`CIRC_K` would need a new
  fit); its effect on a light table is not known, there are hardly any scans on one.
- Webcam + card, first try with the owner's real webcam (2026-12-21): **not usable yet; paused by the owner.** The
  camera opens, but no frame ever passed the checks, so there is no measurement. Fixed on the way: the page tracked
  the left hand pressing the card (#7, MediaPipe handedness) and kept frames with the card lying across or the wrist
  out of view (#6). Still failing: a card with a busy back (stickers) is not found, or an inner print edge is taken
  for the card's edge so it reads as lying across; the owner naturally holds the card across; the hand too close
  (fingertips or wrist off the picture); the webcam tilted up at the ceiling; the palm dark with the light behind.
  To resume: branch `mos/webcam-debug-frames` (not merged) adds "บันทึกภาพไว้ให้ตรวจ", which saves the last 24
  refused frames with the reason; tune `findCard` on such real frames; add a picture of the pose. The test images and
  the fake-camera video were deleted (Recycle Bin) at the owner's request.
- Webcam + card (2026-12-20, `tools/test_card.py`, drawn card on 48 frames of the owner's 14 latest LiDAR scans, hand
  on the table): card found in 48/48, corners within 0.4 px, card plane within 0.3 mm and 0.2° of LiDAR's palm surface.
  Against LiDAR on the same frames: with the true palm thickness, length +0.04 ± 0.23 mm, width −0.01 ± 0.01; with
  `CARD_PALM_T` 30 mm, length +0.38 ± 0.52, width +0.15 ± 0.27; with a focal length 5% off (70° guessed for 67°),
  length +0.65 ± 0.53, width +0.54 ± 0.28. `CREASE_H_NO_DEPTH` (42) and `CARD_PALM_T` (30) come from these same
  scans (one hand), so this is a best case: a real card (bent, half covered), a raised hand, a webcam's image and
  light, and an unknown focal length will add error. A card lying across the palm hardly fits between the crease and
  the knuckles (and cut the wrist off the hand mask), so the page asks for it upright. No real webcam scan yet.
- Mat (2026-12-17, simulated scan only): read in 15/15 frames, camera position within 0.06–0.94 mm of the truth,
  table plane within 0.13° and 0.2 mm of LiDAR. Not yet tried on a photo of the printed mat.
- Finger segments (2026-12-23, E4-05; 48 real scans, seeded: every earlier value exactly as before, about 1% slower):
  - Vision's finger joints are no joints to bend a 3D hand at: they lie 4-5 mm nearer the palm than the finger creases
    (1 to 11) and up to 6 mm to one side. The creases on the palm side are clear, found in every palm-up scan, the same
    within 0.1-0.6 mm between frames; the segments use them (blue lines in the result picture). Between the owner's scans
    the middle segment has sd 0.4-0.8 mm, the end segment 0.9-1.6, the first (it holds the tracked knuckle) 0.9-1.6;
    the widths along the finger 0.2-0.6 for the most part.
  - From crease to joint: published averages, `JOINT_PAST_CREASE`; the end joint may be off by about 3 mm. Not checked
    on a real bent finger yet. The thumb has no segments yet (it lies on its side).
- Long fingernails (2026-12-23) were measured as finger: hand length came out 3-4 mm too long, the index finger 5-6. With
  the palm up `fleshEnd` now ends the finger where the skin's redness ends, when the outline goes 1 mm or more past it
  (`NAIL_MIN`); the note on the result page then says so. On the 44 scans without long nails hand length and width are
  exactly as before (one little finger -0.3 mm, one thumb +0.1). The two 3-round scans with long nails (2026-12-22
  10-30-28, 11-04-38) differed by 1.2 mm in hand length and now by 0.2. No tape value for that hand yet. Nails painted
  red or pink still count as finger; on a pale table the outline often leaves the nail out by itself.
- Works: Vision tracking + live guidance; crease detection on palm-up scans; width-based circumference
  (`CIRC_K = 0.99`, fitted on the owner's tape values; within ~1.5 mm on 3 of 4 fingers, middle finger 4–5 mm low on every scan).
- Wrist crease: search runs 40 mm back from the tracker's wrist point (it drifts 2–3 cm into the palm in dim light).
  Palm-up scans without enough crease frames show no hand length instead of a too-short one.
- Open issues:
  1. Hand length vs tape: checked on 26 scans (see findings above), about +1 mm on the latest; how the tape value was
     taken is not known yet. Hand width has no reference value yet (ask for one with the fingers as when scanning).
     Tape values are in `scans/tape.txt`; never copy them into tracked files (public repo).
  2. Wrist creases ~1 cm apart: handled by the crease vote in `summarize` (2026-12-17); watch new scans for frames that
     find only the second crease.
  3. Finger lengths vary 3–6 mm between scans (index/middle/ring), more for little finger and thumb.
  4. No thumb circumference yet (thumb cross-section is flatter; factor ≈ 0.91 from one hand).
     Finger thickness must come from the camera alone (owner, 2026-12-19: no tape, no paper strip). LiDAR cannot
     (see the comment in `measureFrame`). The front TrueDepth camera was tried 2026-12-19 (3 palm-up scans, 1 palm-down):
     its depth separates the fingers and orders them right, but the same spot differs by up to ~2.5 mm between scans
     and reads 1-4 mm thicker than the thickness implied by the owner's tape circumferences; palm up and palm down read
     alike. Its depth map sits 4-7 mm off the colour image (`tools/front_depth.py` finds each finger's top in the depth
     itself), and the top-surface curvature cannot give thickness (blurred edges, flat tops). On hold: no better than
     the width-based estimate yet.
     Still wanted by the owner (fat fingers make a mouse feel smaller). Next to try: hand on white paper (the dark pad's
     depth has sd ~2 mm, a likely source of the extra thickness), depth filtering on, phone closer (~20-22 cm), one fixed
     spot per finger; check against reference circumferences from 2-3 more people (development only).
     Side view (2026-12-22/23): the way that works so far. First recording: the outline repeats within 0.5 mm between sets
     and frames, but index to little were taken with the back of the hand up, so only the thumb's thickness came out of
     it. The engine now refuses all 8 of those poses (thickness/width 0.98-1.09 near the tip) and keeps the thumb's (0.91-0.93).
     Simulated fingers: every spot within 0.5 mm, also with the hand turned 15°. They also showed two faults of
     the first script, fixed in `web/side.js`: fingers away from the middle of the picture 3-4% too thick, finger bases
     up to 1.5 mm narrow beside a narrow gap. Second recording (2026-12-23, version 9, the owner's right poses, 37 takes): 20 of the 28 right finger poses were refused, by two
     faults of ours, both fixed in `web/side.js` after version 9: a striped desk edge taken for the fingertip (now found by skin
     colour), and LiDAR letting a finger fade into the table (sizes up to 13% too large, so "shows the nail"). The distance now comes
     from the table and a height per finger (`SIDE_HEIGHT`, a share of the knuckle distance on the flat hand); on the 12 takes of the
     index finger the thickness 15 mm from the tip varies by 0.2 mm (sd) instead of 0.6. All right poses pass now except four where other
     fingers hide the little finger; all 12 wrong ones are refused. The bars (`SIDE_NAIL`, `SIDE_MAYBE`, the fist's height) and the heights
     come from this one hand. Few people can hold the ring finger straight with the others
     curled (owner), and the hand hides ring and little finger from about 25 mm on. Version 10 has one pose for both, the **fan**: index and
     middle straight, ring half and little almost a right angle bent at the knuckles. Tried by the owner in version 9 (10 shots): 8
     usable, in the other two the thumb or the middle finger hides one. Ring seen to 40-57 mm, little to 47 mm (before: 28 and 25-37),
     both middle joints measured; over the 8 shots sd 0.1-0.4 mm, and the ring finger's first 25 mm within 0.2 mm of the straight pose.
     First recording with version 10 (2026-12-23, two sets): index, middle and fan taken at the first try both times; the flat hand was
     refused 4 times because of a smudged lens (the glow filled the gaps between the fingers; fixed in version 11), the thumb twice for a
     bar too high (also 11). Over three recordings of one day the middle joints agree within 1.0 mm (index) and 0.2-0.5 (others).
     **Against the owner's tape (2026-12-23, base and middle segment of four fingers, to 1 mm; `scans/tape.txt`)** three faults came out,
     fixed in version 11 for reasons of their own, not by fitting: the edge was taken half way in the stored numbers instead of
     half way in light (each edge 0.2 mm too far out); index and middle stand 4-6 mm higher than assumed (the takes where LiDAR sees
     them); a hidden base was guessed with the ratio near the tip, though the ratio grows towards the base (now its trend: 1.2 mm
     off instead of 1.6 when the last 10 mm of fingers seen that far are hidden). Circumference, app minus tape, last recording:
     middle segment +2.7 index, 0.0 middle, +1.0 ring, +1.1 little (mean size 1.2; from the width alone about 2.3); base +3.8, +1.2, -0.4,
     +1.7 (1.8; from the width alone 0, -2.4, -3.8, +1.5: 1.9). So the side view helps at the middle segment and **not on average at the
     base**. The tape itself moved up to about 3 mm at the base since 2026-12-10, so it cannot settle less than that.
     **Open:** the index finger reads 3-4 mm too much at both spots, cause not known (its thickness changes 2 mm over 5 mm of length there; it may
     be turned a little); no thumb circumference (the thumb's width is seen for 20-25 mm only); heights and bars come from one hand.
     The app with the side view is version 9 and later (branch `mos/test-tape-thickness` = 8.1 + `mos/finger-thickness`, a test build: do
     not merge it); version 8.1 lacks the screen.
  5. `CIRC_K` comes from one hand: more people (tape + scan) are needed.
