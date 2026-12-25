# Turn20 V2 — Camera Rubik's Cube Scanner: UX Design & Mockup Specification (v2)

> [!NOTE]
> **`VERDICT: APPROVED (0 GAPS)`** — Certified after 3 independent cross-line review rounds.
> **Deliverable:** Stream A (V2 Camera UX & Mocks Designer) — 100% client-side, built-from-scratch Camera Rubik's Cube Scanner for **Turn20 V2**.
> **Continuity & Contract Alignment:** Strictly inherits Turn20's Material 3 Expressive design system (`docs/UI_SPEC.md`, `src/index.css`), WCA right-handed coordinate & `0..53` facelet contract (`src/core/constants.ts`, `src/core/validator.ts`), 4-layer unidirectional DAG (`AGENTS.md`, `docs/HLD.md`), and shares the **Canonical Shared TypeScript Contract & Thresholds** verbatim with Stream B ([V2_SCANNER_CV_SPEC.md](V2_SCANNER_CV_SPEC.md)).

---

## 1. Visual Mockup Gallery & Design Rationale

All three high-resolution mockups were generated, converted to lossless PNG, verified via `file`, and visually audited at `MediaResolution: "high"` for exact 3×3 Rubik's Cube geometry, mathematical 3D↔2D synchronization, mirror-consistent orientation coaching, WCAG 2.1 AA / 1.4.11 contrast, and Material 3 Expressive continuity with `docs/assets/turn20_mock_{dark,light}.png`.

| Viewpoint & Theme | Format & Resolution | Exact File Path |
| :--- | :--- | :--- |
| **Desktop Dark — Guided 6-Face Live Scan (Mirrored Webcam)** (16:9) | PNG (`1344 × 756`) | `assets/v2_scanner_desktop_dark.png` |
| **Desktop Light — Verify, Master-Detail Tap-to-Fix & Japanese Scheme** (16:9) | PNG (`1344 × 756`) | `assets/v2_scanner_desktop_light.png` |
| **Mobile Portrait Dark — Rear-Camera Full-Bleed Scan (Unmirrored)** (9:16) | PNG (`756 × 1344`) | `assets/v2_scanner_mobile_portrait.png` |

### 1.1 Mockup 1: Desktop Dark Mode — Step 1 Guided Live Scan (`mirrorPreview = true`)

![Turn20 V2 Camera Scanner — Desktop Dark Mode Mirrored Webcam Viewfinder](assets/v2_scanner_desktop_dark.png)

**Design Rationale & `docs/UI_SPEC.md` Alignment:**
- **Seamless Studio Integration:** The scanner opens as a centered Material 3 Expressive modal sheet (`--radius-dock: 28px`, `--color-surface-container: #1C2029`) floating cleanly above the dimmed `#111318` Turn20 studio workspace while preserving Turn20's top studio bar.
- **Subordinate HUD Restraint:** Every modal surface and nested card (`#252A36`, `--radius-card: 20px`) stays cool-mineral neutral slate so live video plus six vibrant cube sticker colors remain unmistakable; calm periwinkle (`--color-primary: #B4C5FF`) highlights the stability ring, active stepper pill, `Mirror ON` indicator, and primary `Manual Snap` capsule CTA.
- **Mirror-Aware Desktop Webcam Coaching:** Because laptop/front webcams default to `mirrorPreview = true` (explicitly toggleable via the `>= 48px` **`Mirror ON`** pill beside `Webcam HD ▾`), holding `F` toward the camera with White (`U`) on top places physical **Right (`R`, Red)** in the user's **left hand** (left edge of the mirrored preview). Accordingly, the **Orientation Coach** mirrors its mini 3D cube diagram (showing Red on the left vertical face, White on top) with a clear **`→` rightward arrow** (`"Rotate left-hand side to camera · Keep White on top"`).
- **Dual-Stroke Reticle + Edge-Neighbor Hint Bars:** The 3×3 reticle combines a WCAG 1.4.11 dual-stroke grid (outer `#0C0E13` + inner `#FFFFFF`), uniform ringed sampled color preview dots across all 9 cells, a perimeter **Stability Auto-Capture Ring** (~350 ms fill), and **4 slim Reticle Edge-Neighbor Color Hint Bars** framing the reticle edges (`Top = White`, `Bottom = Yellow`, `Mirrored Left = Blue (B)`, `Mirrored Right = Green (F)` for face `R`).

### 1.2 Mockup 2: Desktop Light Mode — Step 2 Verify, Master-Detail 2D Net & Japanese Scheme

![Turn20 V2 Camera Scanner — Desktop Light Mode Verify & Master-Detail Tap-to-Fix](assets/v2_scanner_desktop_light.png)

**Design Rationale & `docs/UI_SPEC.md` Alignment:**
- **Cool-Mineral Light Parity:** Uses Turn20's exact light cyclorama (`--color-surface: #EEF1F7`), elevated `#FFFFFF` modal (`28px` radius), and `#E6EBF4` nested cards (`20px` radius).
- **Mathematically Valid & Synchronized Japanese Scheme State (`R U'`):** Both the isolated `ScannerCubePreview` 3D cube and the Master-Detail 2D Net depict the exact valid 2-move scramble `R U'` on a genuine **Japanese Color Scheme** (`U = White`, `R = Red`, `F = Green`, `D = Blue`, `L = Orange`, `B = Yellow` — where `D` and `B` are swapped vs. standard WCA), authentically driving the tertiary **`Japanese Scheme`** badge (`#F4D9FA` / `#290F34`) and auto-selected **`Scanned`** palette toggle.
- **Master-Detail 2D Net (`>= 48px` Touch Targets):** Replaces tiny 12-column sticker grids with a two-part **Master-Detail** editor:
  1. **Master Overview (`All 6 Faces`):** 6 face-level `<button>`s (`U / L F R B / D`, each `>= 64px × 64px` physical box) showing all 54 stickers and warning badges at a glance.
  2. **Detail Editor (`Edit Front Face · F`):** A large `3×3` grid where every sticker `<button>` is **`52px × 52px` (`>= 48px` physical target, zero `.hit-target-48` overlap)** framed inside `#181A1F` cubie plastic with 4 neighbor-face edge hint bars, **dark translucent micro-pill colorblind badges** (`rgb(12 14 19 / 0.90)` + `#F6F7F9` text, `14.11:1` even over pure `#FFFFFF`, `>= 14.0:1` contrast over every color), and a non-overlapping dashed `"Check"` callout on a low-confidence non-center sticker (`F(1,2)`).
- **WCAG 1.4.11 White Swatch Separation:** All 6 swatches in the `Tap-to-Fix Color Picker` and `Cube Color Scheme` panel use `1.5px solid --color-outline` (`#5D667A` in Light Mode → `3.82:1` against `#FFFFFF`) so White swatches never blend into light cards.

### 1.3 Mockup 3: Mobile Portrait Dark Mode — Full-Bleed Rear-Camera Scanner (`mirrorPreview = false`)

![Turn20 V2 Camera Scanner — Mobile Portrait 9:16 Dark Mode Rear Camera](assets/v2_scanner_mobile_portrait.png)

**Design Rationale & `docs/UI_SPEC.md` Alignment:**
- **Full-Bleed Rear-Camera Unmirrored Layout:** Maximizes `facingMode: { ideal: 'environment' }` viewfinder area (`mirrorPreview = false`) with generous `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` padding and `>= 48px` frosted scrim touch targets (`×`, compact `F ✓ R B L U D` stepper, Torch, Camera Flip).
- **Unmirrored Neighbor Hint Bars & 3D Coach:** Because rear cameras are unmirrored, physical `R` sits on the right side of the preview, so the 4 Reticle Edge-Neighbor Hint Bars show `Top = White (U)`, `Bottom = Yellow (D)`, `Left = Green (F)`, `Right = Blue (B)`, and the floating bottom 3D Turn-Coach card displays White clearly on top, Red on the right face, and a crisp **`←` leftward curved arrow** (`"Step 2 of 6 · Right Face — Turn cube left · Keep White on top"`), above side-by-side `48px` `Snap` and `Paint Manually` capsules.
- **Uniform Ringed Preview Dots:** All 9 cells—including the top-left White sticker—render uniform dual-ringed sampled color preview dots so high-luminance White stickers look visually identical in precision to chromatic stickers.

### 1.4 Entry Points into Turn20 Studio

- **Promoted Stage Action Bar (`StageActionBar.tsx`):** Tonal secondary **`Scan Cube`** capsule button (camera icon, `>= 48px`) next to `Scramble ▾` when Solved or Scrambled (and inside the `Scramble ▾` split menu as **"Scan Physical Cube…"** on compact viewports).
- **Control Studio (`ControlDock.tsx`):** **"Scan Cube"** button alongside `Reset to Solved`.
- **Follow-Along Entry:** Once a scanned cube has a solution loaded in `PlaybackController`, expose **`Follow Along`** in `SimulationToolbar` and the `"Solution Ready"` status banner.

---

## 2. Complete 5-State Scanner UX State Machine

```mermaid
stateDiagram-v2
  [*] --> PermissionsAndDevice: "Open Scanner"

  PermissionsAndDevice --> GuidedScan: "Camera stream active"
  PermissionsAndDevice --> ManualPainter: "Permission denied / No camera / Paint Manually"
  PermissionsAndDevice --> [*]: "Close / Escape"

  GuidedScan --> GuidedScan: "Capture face (350ms stable or manual snap), advance F->R->B->L->U->D, rescan"
  GuidedScan --> ManualPainter: "Switch to Paint Manually"
  GuidedScan --> VerifyAndFix: "All 6 faces captured (stops camera tracks)"
  GuidedScan --> [*]: "Close / Escape (stops camera tracks)"

  ManualPainter --> VerifyAndFix: "All 54 stickers filled"
  ManualPainter --> GuidedScan: "Switch to Camera (if available)"
  ManualPainter --> [*]: "Close / Escape"

  VerifyAndFix --> GuidedScan: "Rescan Face (jumps to selected face)"
  VerifyAndFix --> CoreValidation: "User taps Apply & Solve"
  VerifyAndFix --> VerifyAndFix: "Master-Detail Tap-to-Fix / Toggle Scanned vs WCA / Colorblind Labels"
  VerifyAndFix --> [*]: "Close / Escape"

  CoreValidation --> VerifyAndFix: "validateFacelets() invalid -> highlight face & offending stickers"
  CoreValidation --> StudioHandoff: "validateFacelets().valid === true -> buildScannerStudioHandoff()"

  StudioHandoff --> FollowAlongSolve: "Optional: User clicks Follow Along after Solve"
  StudioHandoff --> [*]: "Return to Turn20 3D Studio with scanned facelets & palette"

  FollowAlongSolve --> [*]: "Cube solved / Exit Follow-Along to Studio"
```

### 2.1 State-by-State Transitions, Shortcuts & Plain-English vs. Dev Mode Copy

| State | Entry / Exit Criteria | Keyboard Shortcuts (Modal Focus-Trapped; Global Cube Keys Paused) | Plain-English Copy (`devMode: false`) | Dev Mode Copy (`devMode: true`) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Permissions & Camera Device Select** | **Entry:** User opens Scanner; checks `window.isSecureContext` & `navigator.mediaDevices?.getUserMedia`.<br>**Exit:** Stream active → State 2; denied/unavailable/manual click → Manual Painter. | `Escape` close · `Tab` cycle · `M` Manual Painter | `"Allow camera access to scan your cube — all processing stays on your device."`<br>`"Switch Camera"` / `"Mirror ON/OFF"` / `"Paint Manually"` | Adds device label, active resolution/FPS, `facingMode`, `mirrorPreview` boolean, and raw `DOMException.name` on errors. |
| **2. Guided 6-Face Scan + Auto-Capture** | **Entry:** Live `<video>` ready (`readyState >= 2`).<br>**Exit:** 6/6 faces captured → stop tracks & go to State 3; `Paint Manually` → Manual Painter; `Close` → stop tracks & exit. | `Space` / `Enter` Manual Snap · `Backspace` Rescan previous face · `C` Colorblind Labels · `M` Toggle Mirror (desktop/front) · `F` Toggle Torch (if supported) · `Escape` Close | **Unmirrored (`mirrorPreview: false`):** `"Rotate cube left · Keep White on top"` (`←`)<br>**Mirrored (`mirrorPreview: true`):** `"Rotate left-hand side to camera · Keep White on top"` (`→`)<br>`"Good lighting · Hold steady"` / `"Tilt slightly to reduce glare"` | Adds live `stabilityProgress` (`0–100%`), `maxCellGlareRatio` (`0.04`), `meanLStar` (`58.2`), facelet range (`R: 9..17`), and duplicate-center `deltaE` telemetry. |
| **3. Verify, Master-Detail Tap-to-Fix & Custom Palette** | **Entry:** 6 faces captured (camera hardware released immediately) or entered via Manual Painter.<br>**Exit:** `Apply & Solve` → State 4; `Rescan Face` → State 2 at chosen face. | `U/R/F/D/L/B` select face in Master Overview · Arrow keys navigate 9 cells in Active Face Editor · `1–6` assign swatch color · `C` Colorblind Labels · `P` toggle Scanned/WCA · `Enter` Apply & Solve · `Escape` Close | `"Verify Scanned Cube"`<br>`"Check highlighted sticker"`<br>`"Cube Color Scheme: Scanned \| Standard WCA"`<br>Scheme chip: `"Standard WCA"` / `"Japanese Scheme"` / `"Custom Palette"` | Adds 54-char `URFDLB` live string (`translate="no"`), `perStickerConfidence` & `perStickerMargin` (`ΔE`), `parityAdjustedIndices` (`"Auto-checked"`), `orientationAdjusted` (`{ U, D }` quarter-turns or `null`), `mirroredStreamSuspected` flag, and `ScannerWarning[]` codes. |
| **4. Core Validation & Studio Handoff** | **Entry:** `Apply & Solve` clicked (live validation runs on every edit in State 3).<br>**Exit:** Calls `buildScannerStudioHandoff(result, editedFacelets, userPaletteMode, autoSolve)` and commits `ScannerStudioHandoff` to Turn20 Studio. | `Escape` returns focus to first invalid sticker | `"Valid Cube State · Ready to Solve"`<br>On error: plain-English fix guidance (§2.4) | Shows exact `ValidationResult.code` + `ValidationResult.error` + `wcaOrientationRotation` $g \in SO(3)$ applied on handoff if `isStandardWca`. |
| **5. Optional Follow-Along Physical Solve** | **Entry:** User clicks **`Follow Along`** after solving.<br>**Exit:** Final move confirmed (`N / N`) or `Exit Follow-Along` returns to Studio. | `Space` / `ArrowRight` Next move · `ArrowLeft` Previous move · `R` Replay current move · `A` Auto-Pace · `V` Voice Cues · `Escape` Exit | `"Step 4 of 17 · Turn Right side clockwise"`<br>`"Hold cube: [Front] facing you · [Top] on top"`<br>`"Next: Top 180°"` | Displays Singmaster move (`R`, `U2`, `F'`), remaining HTM count, and `PlaybackController` cursor index. |

---

### 2.2 Exact `F → R → B → L → U → D` Guided Scanning Sequence & Mirror-Aware Edge Hints

Verified 1:1 against `FACE_OFFSET`, `CENTER_FACELET_INDICES`, `CORNER_FACELETS`, and `EDGE_FACELETS` in `src/core/constants.ts` so raw unmirrored sensor cells `(row 0..2, col 0..2)` map directly in row-major order to indices `0..53`.

| Step | Face | Indices (`0..53`, Center) | Unmirrored Coach (`mirrorPreview: false` — Mobile Rear / External Cam) | Mirrored Coach (`mirrorPreview: true` — Desktop / Front Webcam) | Reticle Edge-Neighbor Hint Bars `(Top / Bottom / Left / Right)` | Corner Verification (Raw Sensor TL / TR / BL / BR) |
| :---: | :---: | :---: | :--- | :--- | :--- | :--- |
| **1** | **F** | `18..26` (`22`) | *"Show Front face (Green) · Keep Top (White) on top."* | *"Show Front face (Green) to camera · Keep Top (White) on top."* | **Unmirrored:** `U / D / L / R`<br>**Mirrored:** `U / D / R / L` | `18 (UFL)` / `20 (URF)` / `24 (DLF)` / `26 (DFR)` |
| **2** | **R** | `9..17` (`13`) | **Arrow `←`:** *"Rotate cube 90° left (bring Right side to camera) · Keep White on top."* | **Arrow `→`:** *"Rotate your left-hand side (Red) toward the camera · Keep White on top."* | **Unmirrored:** `U / D / F / B`<br>**Mirrored:** `U / D / B / F` | `9 (URF)` / `11 (UBR)` / `15 (DFR)` / `17 (DRB)` |
| **3** | **B** | `45..53` (`49`) | **Arrow `←`:** *"Rotate cube 90° left again · Keep White on top."* | **Arrow `→`:** *"Rotate your left-hand side (Blue) toward the camera · Keep White on top."* | **Unmirrored:** `U / D / R / L`<br>**Mirrored:** `U / D / L / R` | `45 (UBR)` / `47 (ULB)` / `51 (DRB)` / `53 (DBL)` |
| **4** | **L** | `36..44` (`40`) | **Arrow `←`:** *"Rotate cube 90° left again · Keep White on top."* | **Arrow `→`:** *"Rotate your left-hand side (Orange) toward the camera · Keep White on top."* | **Unmirrored:** `U / D / B / F`<br>**Mirrored:** `U / D / F / B` | `36 (ULB)` / `38 (UFL)` / `42 (DBL)` / `44 (DLF)` |
| **5** | **U** | `0..8` (`4`) | **Arrow `←` then `↓`:** *"Return to Front (Green), then tilt Top (White) down toward the camera (Back/Blue on top)."* | **Arrow `→` then `↓`:** *"Return to Front (Green), then tilt Top (White) down toward the camera (Back/Blue on top)."* | **Unmirrored:** `B / F / L / R`<br>**Mirrored:** `B / F / R / L` | `0 (ULB)` / `2 (UBR)` / `6 (UFL)` / `8 (URF)` |
| **6** | **D** | `27..35` (`31`) | **Arrow `↑↑`:** *"Tilt Bottom (Yellow) up 180° toward the camera (Front/Green on top)."* | **Arrow `↑↑`:** *"Tilt Bottom (Yellow) up 180° toward the camera (Front/Green on top)."* | **Unmirrored:** `F / B / L / R`<br>**Mirrored:** `F / B / R / L` | `27 (DLF)` / `29 (DFR)` / `33 (DBL)` / `35 (DRB)` |

> [!TIP]
> **Reticle Edge-Neighbor Hint Bars & Non-WCA Schemes:**
> On all 6 steps, 4 slim rounded color bars sit just outside the perimeter of the Stability Auto-Capture Ring (`Top`, `Bottom`, `Left`, `Right`), dynamically filled with the **actual sampled center colors** of already-captured neighboring faces (falling back to subtle muted outlines before a neighbor is captured). On Steps 5 (`U`) and 6 (`D`), the Top and Bottom bars make it impossible to hold `U` or `D` rotated by 90° or 180°—even on Japanese or pastel custom cubes!

#### Stability Auto-Capture Mechanics (Synced to `SCANNER_THRESHOLDS`)
- **Trigger Window (`STABILITY_WINDOW_MS = 350`, `>= 4` frames):** When `alignmentOk === true`, `maxCellGlareRatio <= 0.20`, and frame-to-frame Lab delta stays stable for 350 ms (`stabilityProgress: 0 → 1`, `readyToCapture === true`), the perimeter Stability Ring completes, locks the face via `LOCK_FACE`, fires a subtle opacity pulse (disabled under `prefers-reduced-motion`) and optional `navigator.vibrate?.(25)`, and advances to the next face.
- **Anti-Double-Capture Cooldown (`CAPTURE_COOLDOWN_MS = 900`):** Auto-capture pauses for 900 ms after locking a face so the user can rotate cleanly without accidentally scanning the same face twice.
- **Duplicate Center Guard (`DUPLICATE_CENTER_DELTA_E = 10.0`):** If `duplicateFaceWarning !== null`, pauses auto-capture and shows a safe-zone warning pill: *"Looks like [matchingFace] that you already scanned — rotate to the next side or tap Manual Snap."*
- **Manual Fallback:** `Manual Snap` (`Space` / `Enter`) is always enabled while the stream is live.

---

### 2.3 Verify, Master-Detail Tap-to-Fix, Isolated 3D Preview & Custom Palette UX (State 3)

1. **Immediate Hardware Release:** Entering State 3 stops all `MediaStreamTrack`s immediately (`track.stop()`), turning off the camera indicator LED and reducing heat/battery usage.
2. **Layer-Safe Isolated 3D Preview (`src/scene/ScannerCubePreview.tsx`):**
   - Renders the scanned cube using a dedicated Layer-4a component **`ScannerCubePreview`** (not the main Studio `<CubeViewport>`), accepting `facelets: readonly (Face | null)[]` directly by facelet index (`0..53`, where `null` renders a neutral recessed tile in Manual Painter mode) without ever calling `fromFacelets()`.
   - Owns its own isolated, unmount-disposed Three.js material bundle (never mutates `defaultCubieResourcePool`), guaranteeing that editing stickers, previewing a custom palette, or canceling the modal has **zero side effects** on the background Studio cube—and `src/ui/scanner/` remains 100% free of `three` / `@react-three/*` imports.
   - Clicking any face on `ScannerCubePreview` calls `onSelectFace(face)`, immediately switching the Master-Detail Active Face Editor to that side.
3. **Master-Detail 2D Net (`>= 48px` Physical Touch Targets):**
   - **Master Overview (`All 6 Faces`):** Renders the `U / L F R B / D` cross as **6 whole-face `<button>`s** (each `>= 64px × 64px` physical box, even on `360px` mobile!) showing a crisp `#181A1F`-framed 3×3 mini-grid + a count badge if that face has any `lowConfidenceIndices` or `parityAdjustedIndices`.
   - **Active Face 3×3 Editor (`Detail`):** Automatically focuses the first face containing `lowConfidenceIndices` or `parityAdjustedIndices` (defaulting to `F` if all 54 stickers have high confidence). Renders **9 large `52px × 52px` sticker `<button>`s** (`>= 48px` physical size with zero `.hit-target-48` sibling overlap!), framed inside `#181A1F` cubie plastic with 4 neighbor-face color hint strips (`Top`, `Bottom`, `Left`, `Right`).
   - **Low-Confidence & Parity-Adjusted Callouts (WCAG 1.4.1):**
     - `lowConfidenceIndices` (`perStickerMargin < 4.0` ΔE): `2px dashed var(--color-warning)` ring + non-overlapping corner `"Check"` micro-badge.
     - `parityAdjustedIndices`: double-ring outline + `"Auto-checked"` badge so users can confirm CV's minimum-cost parity adjustment in one glance.
     - **Center Anchors (`4, 13, 22, 31, 40, 49`):** Locked with a subtle center dot indicator; tapping shows a polite hint: *"Center stickers define each face's color. Use Rescan Face to recapture a side."*
4. **WCAG AAA High-Contrast Colorblind Micro-Pill Badges (`turn20_colorblind_labels`):**
   - Instead of bare white or black text directly over variable sticker hues (which fails WCAG AA `4.5:1` on bright Green `#009E60`, Orange `#FF5800`, or arbitrary mid-luminance custom cube colors), every Colorblind Label renders inside a crisp **dark micro-pill badge** (`background: rgb(12 14 19 / 0.90)`, `color: #F6F7F9`, `1px solid rgb(255 255 255 / 0.25)`), guaranteeing **`>= 14.0:1` WCAG AAA contrast** (`14.11:1` even over pure `#FFFFFF`) on **every** WCA and arbitrary custom sticker color!
   - Uses `U/R/F/D/L/B` face codes in Dev Mode and readable color/face codes (`W/R/G/B/O/Y` or `U/R/F/D/L/B` when custom hues don't map cleanly to English initials) paired with subtle distinct micro-shapes.
5. **Custom Color Scheme Control & Orientation Handoff:**
   - Consumes `paletteAnalysis: PaletteAnalysis` from `ClassificationResult`:
     - Displays `detectedSchemeLabel` (`"Standard WCA"`, `"Japanese Scheme"`, or `"Custom Palette"`) in a tertiary badge (`--color-tertiary-container` / `--color-on-tertiary-container`).
     - Initializes the segmented toggle (`Scanned` | `Standard WCA`) directly from `paletteAnalysis.defaultPaletteMode` (`'scanned'` when `isStandardWca === false`; `'wca'` when `isStandardWca === true`).
     - Displays all 6 swatches framed with `1.5px solid --color-outline` (`>= 3.82:1` on `#FFFFFF` in Light Mode and `>= 4.50:1` in Dark Mode, passing WCAG 1.4.11 even for pure White swatches).
   - **Orientation Preservation in State 3:** State 3 keeps the cube in the user's **exact held scan frame** (`F` = first face scanned, `U` = held Top face) so tapping fixes matches what is physically in the user's hands. On **`Apply & Solve`**, `buildScannerStudioHandoff(result, editedFacelets, userPaletteMode, autoSolve)` applies `wcaOrientationRotation` $g \in SO(3)$ to **both** `facelets` **and** `scannedPalette` when `isStandardWca === true` (so standard WCA cubes land White-on-top / Green-in-front in Studio while custom/Japanese cubes keep their scanned orientation and palette).

---

### 2.4 Core Validation (`validateFacelets()`) 8-Code Recovery Guide (State 4)

| `ValidationResult.code` | Plain-English Error Banner (`devMode: false`) | Actionable UI Highlight & Fix CTA | Dev Mode Suffix (`devMode: true`) |
| :--- | :--- | :--- | :--- |
| `INVALID_LENGTH` | *"Some stickers are missing. Finish scanning or painting all 6 sides."* | Highlights incomplete faces in Master Overview + `Scan Missing Face` CTA | `[INVALID_LENGTH] Expected 54 facelets` |
| `INVALID_CHAR` | *"One or more stickers couldn't be matched to a color. Tap highlighted squares to fix."* | Auto-opens affected face in Detail Editor + focuses Tap-to-Fix picker | `[INVALID_CHAR]` |
| `INVALID_CENTERS` | *"Two sides look like the same center color. Rescan the highlighted side under even light."* | Pulses colliding faces in Master Overview + `Rescan Face` CTA | `[INVALID_CENTERS]` |
| `INVALID_COLOR_COUNTS` | *"Color count mismatch: too many [Red (10)] and too few [Orange (8)]. Tap a highlighted square to fix it."* | Per-color count pills (`9/9 ✓`, `10/9 !`, `8/9 !`) + focuses lowest-margin cell of over-counted color | `[INVALID_COLOR_COUNTS]` |
| `INVALID_CUBIE` | *"An impossible corner or edge combination was read. Check the highlighted piece."* | Highlights the exact 2 or 3 facelets of the impossible/duplicate piece on `ScannerCubePreview` & Detail Editor | `[INVALID_CUBIE] Duplicate/impossible piece` |
| `CORNER_TWIST_PARITY` | *"A corner looks twisted — either one corner sticker was misread, or a physical corner on your cube was twisted."* | Highlights lowest-margin corner stickers across Master/Detail + `Check Highlighted Corners` | `[CORNER_TWIST_PARITY] Σco ≢ 0 (mod 3)` |
| `EDGE_FLIP_PARITY` | *"An edge looks flipped — check the highlighted edge stickers (often Red/Orange or White/Yellow under glare)."* | Highlights lowest-margin edge pairs | `[EDGE_FLIP_PARITY] Σeo ≢ 0 (mod 2)` |
| `PERMUTATION_PARITY` | *"Two pieces appear swapped — check the highlighted stickers, or verify your cube wasn't reassembled with two swapped pieces."* | Highlights lowest-margin interchangeable sticker pair | `[PERMUTATION_PARITY] Corner/edge parity mismatch` |

---

### 2.5 Optional Follow-Along Physical Solve Mode (State 5)

Once a scanned cube is handed off to Turn20 Studio and solved (`Fast` or `Optimal`), clicking **`Follow Along`** synchronizes a physical solving coach to `PlaybackController`:
- **Holding-Orientation Lock Banner (below `--header-safe-top`):** Permanently displays live swatches for **`Keep [Front Color] facing you · [Top Color] on top`** (matching the active `paletteMode` and `wcaOrientationRotation` handoff!).
- **Synced 3D Viewport:** Front-isometric lock (`[3.4, 2.8, 5.4]`) with active-slice highlight; stepping forward plays the move once cleanly (`Replay` repeats it).
- **Bottom Step Coach Card (`>= 52px` controls):** Large plain-English move headline (`"Step 4 of 17 · Turn Right side clockwise (90°)"`), Singmaster token badge (`R`), compact `"Up next: Top 180° (U2)"` preview, `← Back`, `Replay`, primary `Next Move →` (`Space` / `ArrowRight`), optional `Auto-Pace` (`2.5 s / 4 s / 6 s`), and opt-in `Voice` (`window.speechSynthesis`, hidden when unsupported). Fully respects `prefers-reduced-motion`.

---

## 3. Complete Edge-Case & Fallback Flows

### 3.1 Camera Permission, Hardware & Context Error Matrix

| Failure Condition / `DOMException` | User-Facing Plain-English Guidance | Recovery Actions (`>= 48px`) |
| :--- | :--- | :--- |
| **`NotAllowedError` / `PermissionDeniedError`** | *"Camera access is blocked for Turn20. Enable camera permission in your browser's address bar and retry, or paint your cube's colors manually."* | Primary: **`Paint Manually`** · Secondary: **`Try Camera Again`** |
| **`NotFoundError` / `DevicesNotFoundError`** | *"No camera was found on this device. You can still enter your cube's colors manually in under a minute."* | Primary: **`Paint Manually`** |
| **`NotReadableError` / `TrackStartError`** | *"Your camera is being used by another app (like a video call). Close the other app and retry, or switch to manual entry."* | Primary: **`Try Camera Again`** · Secondary: **`Paint Manually`** |
| **`OverconstrainedError`** | Silently retries `getUserMedia({ video: true, audio: false })` once; if still failing, transitions cleanly to fallback card. | Auto-fallback → **`Paint Manually`** |
| **`!window.isSecureContext` (Non-HTTPS)** | *"Camera scanning requires HTTPS (or localhost). Open Turn20 over HTTPS to scan, or paint your cube's colors manually."* | Primary: **`Paint Manually`** |
| **Mid-Scan Track Ended (`track.onended`)** | Preserves all already-captured faces; shows safe-zone banner: *"Camera disconnected. Your [3/6] scanned faces are saved."* | **`Reconnect Camera`** · **`Finish Manually`** |

### 3.2 Manual 6-Face Color Painter (Zero-Camera Complete Fallback)

- Shares the exact **Master-Detail 2D Net** (`6` face buttons `>= 64px` + `9` sticker buttons `52px × 52px`) and isolated **`ScannerCubePreview`** (`null` cells render neutral `--color-track-well` recessed stickers!).
- Starts with 6 locked center anchors (default WCA, with a 1-tap `"Japanese Scheme"` / `"Custom Centers"` selector for non-WCA physical cubes) and 48 unpainted slots.
- Brush mode (`1–6` keys or tap swatch) + live remaining-count chips (`White: 6 left`, turning emerald `✓` at `0 left`, error-red if `> 9`), plus `Clear Unpainted`, `Fill Solved`, and `Switch to Camera` (when camera hardware exists).

### 3.3 Safari / iOS WebKit & Cross-Browser Hardware Specifics

1. **Inline Video Attributes:** `<video ref={videoRef} autoPlay playsInline muted disablePictureInPicture />` — `playsInline` + `muted` + `autoPlay` prevent iOS Safari from hijacking the viewfinder into native fullscreen.
2. **Non-Fragile Constraints:** Request `video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }` (never `exact: 'environment'`). Enumerate devices via `navigator.mediaDevices.enumerateDevices()` strictly **after** `getUserMedia()` resolves so device labels are populated on Safari/Firefox.
3. **Defensive Torch Probing:** Render the **Torch** button only when `typeof track.getCapabilities === 'function' && Boolean(track.getCapabilities().torch)`. Wrap `track.applyConstraints({ advanced: [{ torch }] })` in `try/catch` and toggle `aria-pressed` only on success.
4. **Track Lifecycle Teardown:** Call `track.stop()` on all tracks when advancing to State 3, switching to Manual Painter, closing modal / `Escape`, unmounting, or `document.visibilityState === 'hidden'` (showing `"Resume Camera"` on return to avoid iOS Safari black-frame hangs).

### 3.4 Front-Camera Mirroring Contract (Zero Horizontal Flip Bugs & Coach Alignment)

> [!IMPORTANT]
> **Right-Handed Sensor Invariant:**
> Whether using a rear phone camera or a front laptop webcam, the camera sensor physically views each cube face from outside along its outward surface normal (`+Z` for `F`, `+X` for `R`, etc.). Therefore, **the raw unmirrored video sensor frame is ALWAYS right-handed and unflipped** (`sensorCol 0..2` → facelet column `0..2`).

1. **CV Sampling (`src/scanner/`):** Always reads **raw, unmirrored** `<video>` frames (`sensorCol 0..2` → facelet column `0..2`). Never horizontally flip the logical sticker matrix for standard webcams. *(If an exotic virtual camera driver pre-mirrors raw sensor pixels, Stream B's `mirroredStreamSuspected` warning surfaces a 1-tap `"Unflip Virtual Camera Feed"` retry option in State 3.)*
2. **Rear Camera (`facingMode === 'environment'`):** `mirrorPreview = false`. `<video>` renders unmirrored (`scaleX(1)`), sampled dots map `displayCol = sensorCol`, reticle neighbor bars render unmirrored (`Left/Right`), and the 3D Orientation Coach shows `R` on the right with **`←`**.
3. **Front / Desktop Webcam (`facingMode === 'user'` or desktop):** Defaults to `mirrorPreview = true` with a visible `>= 48px` **`Mirror ON / OFF`** toggle pill right beside the camera selector (`Webcam HD ▾`).
   - When `mirrorPreview === true`: `<video>` applies CSS `transform: scaleX(-1)`, reticle preview dots mirror visually (`displayCol = 2 - sensorCol`) while all text/icons stay unmirrored, reticle Left/Right edge-neighbor hint bars swap (`displayLeft = rawRight`, `displayRight = rawLeft`), **and the 3D Orientation Coach mirrors horizontally** (showing physical `R` on the left side—in the user's left hand—with **`→`**, instructing *"Rotate your left-hand side toward the camera · Keep White on top"*).
   - When the user toggles **`Mirror OFF`** (e.g., for an external rear-facing USB camera), preview, reticle dots, neighbor bars, and 3D Coach all switch atomically to `mirrorPreview === false` (`←`).

### 3.5 Glare, Specular Highlights & Low-Light Thresholds (Synced to `SCANNER_THRESHOLDS`)

- **Glare Warning (`maxCellGlareRatio > 0.20`):** Pauses auto-capture (`readyToCapture = false`) and displays a non-overlapping `--color-warning-container` pill below the top bar: *"Glare detected — tilt cube slightly away from light."* `Manual Snap` remains available.
- **Severe Glare Block (`maxCellGlareRatio > 0.45`):** Sets `alignmentOk = false` and prompts *"Strong reflection blocking stickers — adjust angle."*
- **Low-Light Guidance (`meanLStar < 22` in CIELAB `L*` `0..100`):** Using perceptual `L* < 22` avoids false dark warnings on properly lit dark-Blue faces (`L* ≈ 37`). Displays *"Low light — move near a lamp"* (plus *"or turn on Flashlight"* if torch is supported).
- **Ready State (`maxCellGlareRatio <= 0.20` and `meanLStar >= 22`):** Calm emerald-dotted frosted pill: *"Good lighting · Hold steady"*.

---

## 4. M3 Expressive Token Mapping, Accessibility & Responsive Spec

### 4.1 Exact Reuse of Turn20's `@theme` Tokens (`src/index.css`)

Reuses Turn20's exact 35 `@theme` tokens from `src/index.css`, adding only **5 justified video/colorblind overlay tokens** verified for WCAG AA/AAA & 1.4.11 contrast:

| Scanner UI Element | Token(s) from `src/index.css` (Light / Dark) | Verified Contrast & Notes |
| :--- | :--- | :--- |
| **Scanner Modal Backdrop** | `--color-surface` (`#EEF1F7` / `#111318`) at 82% + backdrop blur | Preserves calm Turn20 studio backdrop |
| **Scanner Modal Sheet** | `--color-surface-container-lowest` (`#FFFFFF` L) / `--color-surface-container` (`#1C2029` D), `--radius-dock` (`28px`), border `--color-outline-variant` | Matches `ControlDock` & `SimulationToolbar` (`on-surface`: 17.41:1 L / 13.08:1 D) |
| **Nested Cards (Coach, Controls, 3D Preview, Palette)** | `--color-surface-container-low` (`#E6EBF4` L) / `--color-surface-container-high` (`#252A36` D), `--radius-card` (`20px`) | Concentric geometry (`28px - 8px = 20px`) |
| **Primary CTAs (`Manual Snap`, `Snap`, `Apply & Solve`, `Next Move`)** | `--color-primary` / `--color-on-primary` (`#38509C`/`#FFFFFF` L; `#B4C5FF`/`#13265A` D), `--radius-full` | 7.51:1 L / 8.52:1 D (`>= 48px` height) |
| **Secondary Tonal CTAs (`Paint Manually`, `Rescan Face`)** | `--color-secondary-container` / `--color-on-secondary-container` (`#D7DFEF`/`#141C31` L; `#3B4256`/`#DFE3F8` D), `--radius-full` | 12.65:1 L / 7.85:1 D (`>= 48px` height) |
| **6-Face Stepper (Done / Active / Upcoming)** | Done: `--color-success-container`/`--color-on-success-container`; Active: `--color-primary-container`/`--color-on-primary-container` + `2px --color-primary`; Upcoming: `--color-surface-container-highest`/`--color-on-surface-variant` + `1px --color-outline` | All `>= 6.47:1` text, `>= 3.78:1` border |
| **Scheme Badge (`Japanese Scheme` / `Custom Palette`)** | `--color-tertiary-container` / `--color-on-tertiary-container` (`#F4D9FA`/`#290F34` L; `#573C63`/`#FAD9FF` D) | 13.32:1 L / 7.36:1 D |
| **Validation Status (Valid / Warning / Error)** | `--color-success-container`, `--color-warning-container`, `--color-error-container` + paired `--color-on-*-container` | Matches `StatusBanner.tsx` (`>= 7.05:1`) |
| **2D Net Frame & Swatch Outlines** | Net frame: `--color-cubie-body` (`#181A1F`); Standalone swatches (Picker & Palette): `1.5px solid --color-outline` (`#5D667A` L / `#8A90A0` D) | `#5D667A` on `#FFFFFF` = **5.80:1** (`>= 3.0:1` WCAG 1.4.11 even for White swatches!) |
| **Low-Confidence / Parity Callout** | `2px dashed var(--color-warning)` + `--color-warning-container` `"Check"` badge (or `--color-primary` when selected) | Combined shape + dashed stroke + badge (WCAG 1.4.1) |
| ***(Minimal Addition 1)* Video Overlay Frosted Scrim** | `--color-video-scrim: rgb(12 14 19 / 0.80)` + `--color-video-on-scrim: #F6F7F9` (`backdrop-filter: blur(12px)`) | Guarantees `>= 11.4:1` text over pure white video |
| ***(Minimal Addition 2)* Dual-Stroke Reticle** | `--color-reticle-outer: #0C0E13` (`4px` stroke) + `--color-reticle-inner: #FFFFFF` (`1.5px` stroke) | Guarantees `>= 18.9:1` internal & `>= 3.0:1` WCAG 1.4.11 contrast over *any* video RGB pixel |
| ***(Minimal Addition 3)* Colorblind Micro-Pill Badge** | `--color-label-pill-bg: rgb(12 14 19 / 0.90)` + `--color-label-pill-fg: #F6F7F9` | Guarantees `>= 14.0:1` WCAG AAA contrast (`14.11:1` even over pure `#FFFFFF`) over every WCA and arbitrary custom sticker color |

### 4.2 Accessibility & Web Design Guidelines Compliance

- **WCAG 2.1 AA/AAA & 1.4.11:** Text `>= 4.5:1`, Colorblind Micro-Pill badges `>= 14.0:1`, swatch borders & reticle strokes `>= 3.0:1` (dual-stroke SVG reticle + `#181A1F` net frame + `1.5px --color-outline` swatch border).
- **WCAG 1.4.1 Non-Color Redundancy:** Stability lock changes stroke state + checkmark; uncertain stickers use dashed stroke + `"Check"` badge; parity adjustments use double-ring + `"Auto-checked"`; Colorblind mode adds micro-pill letters + micro-shapes.
- **Physical `>= 48px` Touch Targets (Zero Sibling Overlap):** Every interactive button—including all 6 Master Overview face buttons (`>= 64px × 64px`), all 9 Detail Editor sticker buttons (`52px × 52px`), all 6 Tap-to-Fix swatch buttons (`>= 48px × 48px`), `Mirror ON/OFF`, Torch, Flip, Close `×`, and Follow-Along transport buttons—has physical dimensions `>= 48px` with zero overlapping `::after` hit boxes.
- **Focus Trap, Keyboard Guard & Screen Readers:** `role="dialog"`, `aria-modal="true"`, `overscroll-behavior: contain`, keyboard focus trap, trigger focus restoration on close, pauses Turn20 global cube shortcuts (`keyboard.ts`) while open, announces face locks/glare/validation via `aria-live="polite"` (errors via `role="alert"`).
- **`prefers-reduced-motion`:** Disables springs, capture flash, and coach arrow loops; renders static stepped progress fill on the Stability Ring.

### 4.3 Responsive Layout Specification

| Breakpoint | Guided Scan (State 2) | Verify & Master-Detail Tap-to-Fix (State 3) | Safe Areas & Chrome |
| :--- | :--- | :--- | :--- |
| **Desktop (`>= 1024px`)** | Centered modal (`max-w-[1120px]`, `28px` radius): `4:3` viewfinder left (~66%) with `Webcam HD ▾` + `Mirror ON/OFF`, `300px` Orientation Coach + Controls right (~34%). | Centered modal (`max-w-[1160px]`): 3-column grid — `ScannerCubePreview` (28%) \| `Master-Detail 2D Net + Tap-to-Fix` (42%) \| `Cube Color Scheme, Validation & CTAs` (30%). | Respects `--header-safe-top` (`84px`); zero outer scrollbars. |
| **Tablet (`768px–1023px`)** | Centered modal (`92vw`): viewfinder top (~58% height), horizontal Orientation Coach + Controls below. | Top row: `ScannerCubePreview` (45%) + `Palette & Actions` (55%); bottom row: full-width `Master Overview` + `Active Face 52px×52px Editor` + `Tap-to-Fix` bar. | `overscroll-behavior: contain`; all targets `>= 48px`. |
| **Mobile Portrait (`< 768px`, 9:16)** | Full-bleed `100dvh` rear-camera viewfinder, top frosted bar (`×`, `F R B L U D`, Torch, Flip), lighting pill, centered square 3×3 reticle (`min(72vw, 310px)`) + 4 neighbor edge bars, floating bottom 3D Turn-Coach card (`Snap` + `Paint Manually`). | Full-height M3 sheet (`100dvh`, `overscroll-behavior: contain`): compact `2D Editor \| 3D Preview` segmented switch; `2D Editor` shows 6-face Master Overview (`>= 64px` face buttons) stacked above Active Face `52px × 52px` 3×3 Editor + pinned `Tap-to-Fix` bar + sticky `Apply & Solve` CTA. | Strict `env(safe-area-inset-top)` & `env(safe-area-inset-bottom)`; zero horizontal overflow even at `360px` width. |
| **Mobile Landscape (`max-height: 500px`)** | Full-bleed landscape viewfinder left (~60%), compact frosted Turn-Coach + `Snap` / `Paint` rail right (~40%), top-left compact `×` + stepper (`--header-safe-top: 64px`). | 2-column layout: scrollable `Master-Detail Editor + Swatch Picker` left (56%), compact `Palette + Validation + Apply & Solve` right (44%). | Reticle `min(62dvh, 260px)`; zero vertical clipping. |

---

## 5. Canonical Shared TypeScript Contract & Layer Boundaries

To preserve Turn20's strict 4-layer DAG (`pnpm run check:layers`):
- **`src/core/types.ts` (Layer 1):** Owns `FaceColorPalette` and `PaletteMode` (pure types, zero DOM/Three/React).
- **`src/scanner/**` (Layer 2b):** Allowed to import `src/core/**` and `src/scanner/**` only (zero React, Three, playback, scene, ui; pure CV math files also forbid DOM/Worker APIs).
- **`src/scene/ScannerCubePreview.tsx` (Layer 4a):** Isolated 3D scanner preview accepting `Face | null` facelets and isolated disposable materials (zero `src/solvers/**` or `src/ui/**` imports).
- **`src/ui/scanner/**` (Layer 4b):** Imports **only** from `src/scanner` (barrel) or `src/scanner/types.ts`, `src/core/**`, `src/playback/**`, and `src/scene/ScannerCubePreview` (never deep `src/scanner/*/*` internals and never `three` or `@react-three/*`).

### 5.1 Additions to `src/core/types.ts`

```ts
export type FaceColorPalette = Readonly<Record<Face, string>>;
export type PaletteMode = 'wca' | 'scanned';
```

### 5.2 Isolated 3D Preview Contract (`src/scene/ScannerCubePreview.tsx`)

```ts
import type { Face, FaceColorPalette } from '../core/types';
import type { StudioTheme } from './materials';

export interface ScannerCubePreviewProps {
  /** Length 54 in URFDLB order; null renders a neutral unpainted slot (Manual Painter / mid-edit safe) */
  readonly facelets: readonly (Face | null)[];
  readonly palette: FaceColorPalette;
  readonly theme: StudioTheme;
  readonly activeFace?: Face | null;
  readonly highlightedIndices?: readonly number[];
  readonly onSelectFace?: (face: Face) => void;
}
```

### 5.3 Canonical Shared Scanner Contract & Thresholds (`src/scanner/types.ts` — Shared Verbatim with Stream B)

```ts
import type {
  Face,
  FaceColorPalette,
  FaceletString,
  PaletteMode,
  ValidationResult,
} from '../core/types';

export type NineTuple<T> = readonly [T, T, T, T, T, T, T, T, T];
export type QuarterTurnRotation = 0 | 1 | 2 | 3;
export type ScannerEngineKind = 'pure-ts-reticle' | 'wasm-freehand-homography';

export const SCAN_ORDER = ['F', 'R', 'B', 'L', 'U', 'D'] as const;
export type ScanFace = (typeof SCAN_ORDER)[number];

export const SCANNER_THRESHOLDS = {
  STABILITY_WINDOW_MS: 350,
  MIN_STABLE_FRAMES: 4,
  STABILITY_MAX_DELTA_E: 4.5,
  STABILITY_MEAN_DELTA_E: 2.5,
  CAPTURE_COOLDOWN_MS: 900,
  GLARE_WARNING_RATIO: 0.2,
  GLARE_BLOCK_RATIO: 0.45,
  LOW_LIGHT_MEAN_L_STAR: 22,
  DUPLICATE_CENTER_DELTA_E: 10.0,
  LOW_CONFIDENCE_MARGIN_DELTA_E: 4.0,
} as const;

export interface NormalizedPoint {
  readonly x: number; // [0, 1] in unmirrored raw frame coordinates
  readonly y: number; // [0, 1] in unmirrored raw frame coordinates
}

export interface DetectedQuad {
  /** Clockwise corners [topLeft, topRight, bottomRight, bottomLeft] in [0, 1]^2 */
  readonly corners: readonly [
    NormalizedPoint,
    NormalizedPoint,
    NormalizedPoint,
    NormalizedPoint,
  ];
  readonly confidence: number; // [0, 1]
}

export interface LabColor {
  readonly L: number; // [0, 100]
  readonly a: number; // roughly [-128, 127]
  readonly b: number; // roughly [-128, 127]
}

export interface XyzColor {
  readonly X: number; // D65-scaled [0, ~0.95047]
  readonly Y: number; // [0, 1]
  readonly Z: number; // [0, ~1.08883]
}

export interface CellSample {
  readonly row: 0 | 1 | 2;
  readonly col: 0 | 1 | 2;
  readonly xyz: XyzColor;
  readonly lab: LabColor;
  /** Preview sRGB hex for live reticle feedback (not used for classification) */
  readonly previewHex: string;
  readonly glareRatio: number; // [0, 1]
  readonly dispersion: number; // median ΔE76 within inner ROI
  readonly hasGlare: boolean;
}

export interface DuplicateFaceWarning {
  readonly matchingFace: Face;
  readonly deltaE: number;
}

export interface LiveScanFrameFeedback {
  readonly timestampMs: number;
  readonly targetFace: Face;
  readonly cellPreviewHex: NineTuple<string>; // row-major unmirrored
  readonly cellGlareRatios: NineTuple<number>; // [0, 1] per cell
  readonly maxCellGlareRatio: number;
  readonly meanLStar: number; // [0, 100] mean CIELAB L* across 9 cells
  readonly alignmentOk: boolean;
  readonly stabilityProgress: number; // [0, 1]
  readonly readyToCapture: boolean;
  readonly duplicateFaceWarning: DuplicateFaceWarning | null;
}

export interface LockedFaceSample {
  readonly face: Face;
  readonly cells: NineTuple<CellSample>; // temporally averaged
  readonly capturedAtMs: number;
}

export type ScannerWarningCode =
  | 'LOW_CONFIDENCE_STICKERS'
  | 'PARITY_AUTO_ADJUSTED'
  | 'ORIENTATION_AUTO_ROTATED'
  | 'MIRRORED_STREAM_SUSPECTED'
  | 'LOW_CENTER_SEPARATION'
  | 'PALETTE_GAMUT_CLAMPED';

export interface ScannerWarning {
  readonly code: ScannerWarningCode;
  readonly message: string;
  readonly indices?: readonly number[];
}

export interface WcaOrientationRotation {
  /** Maps each held scan face f to its canonical WCA face g(f) in SO(3) */
  readonly faceMap: Readonly<Record<Face, Face>>;
  /** Exact 54-entry facelet index permutation canonicalIdx -> heldIdx */
  readonly indexMap: readonly number[];
}

export interface PaletteAnalysis {
  readonly isStandardWca: boolean;
  readonly defaultPaletteMode: PaletteMode;
  readonly scannedPalette: FaceColorPalette;
  /** Crisp studio WCA hexes mapped to the held scan frame (equals WCA_STICKER_COLORS when held canonically) */
  readonly wcaPalette: FaceColorPalette;
  /** Bijection mapping each held scan face to its nearest WCA face identity (present when Gate 1 passes) */
  readonly wcaCenterMapping: Readonly<Record<Face, Face>> | null;
  /** Non-null when isStandardWca === true and cube was held in a non-identity SO(3) orientation */
  readonly wcaOrientationRotation: WcaOrientationRotation | null;
  readonly detectedSchemeLabel: 'Standard WCA' | 'Japanese Scheme' | 'Custom Palette';
}

export interface ClassificationResult {
  readonly status: 'valid' | 'parity-corrected' | 'needs-review';
  readonly facelets: FaceletString;
  readonly rawFacelets: FaceletString;
  readonly validation: ValidationResult;
  readonly perStickerConfidence: readonly number[]; // length 54 (centers = 1.0)
  readonly perStickerMargin: readonly number[]; // length 54 (centers = Infinity)
  readonly lowConfidenceIndices: readonly number[]; // sorted ascending margin
  readonly parityAdjustedIndices: readonly number[]; // stickers modified by parityFixer
  readonly orientationAdjusted: {
    readonly U: QuarterTurnRotation;
    readonly D: QuarterTurnRotation;
  } | null;
  readonly mirroredStreamSuspected: boolean;
  readonly paletteAnalysis: PaletteAnalysis;
  readonly warnings: readonly ScannerWarning[];
}

export interface ScannerStudioHandoff {
  readonly facelets: FaceletString;
  readonly scannedPalette: FaceColorPalette;
  readonly paletteMode: PaletteMode;
  readonly isStandardWca: boolean;
  readonly autoSolve: boolean;
}

export type ScannerWorkerRequest =
  | { readonly type: 'INIT'; readonly engineKind?: ScannerEngineKind }
  | {
      readonly type: 'ANALYZE_FRAME';
      readonly requestId: number;
      readonly targetFace: Face;
      readonly width: number;
      readonly height: number;
      readonly roi: DetectedQuad;
      readonly timestampMs: number;
      /** Transferred ArrayBuffer backing RGBA pixel bytes (zero-copy) */
      readonly rgbaBuffer: ArrayBuffer;
      readonly capturedCenters: Readonly<Partial<Record<Face, LabColor>>>;
      /** Set true only if the user explicitly overrides a pre-mirrored virtual webcam driver */
      readonly rawStreamMirrored?: boolean;
    }
  | { readonly type: 'LOCK_FACE'; readonly targetFace: Face; readonly allowDuplicate?: boolean }
  | { readonly type: 'RESET_STABILITY' }
  | {
      readonly type: 'CLASSIFY_CUBE';
      readonly requestId: number;
      readonly faces: Readonly<Record<Face, LockedFaceSample>>;
    }
  | { readonly type: 'DISPOSE' };

export type ScannerWorkerResponse =
  | { readonly type: 'READY'; readonly engineKind: ScannerEngineKind }
  | { readonly type: 'FRAME_FEEDBACK'; readonly requestId: number; readonly feedback: LiveScanFrameFeedback }
  | { readonly type: 'FACE_LOCKED'; readonly sample: LockedFaceSample }
  | { readonly type: 'CLASSIFICATION_RESULT'; readonly requestId: number; readonly result: ClassificationResult }
  | { readonly type: 'ERROR'; readonly message: string; readonly requestId?: number };
```

### 5.4 Scanner UI State Types (`src/ui/scanner/types.ts`)

```ts
export type ScannerStage =
  | 'permissions'
  | 'scanning'
  | 'manual-paint'
  | 'verify'
  | 'handoff'
  | 'follow-along';

export type CameraErrorCode =
  | 'PERMISSION_DENIED'
  | 'NO_CAMERA'
  | 'CAMERA_IN_USE'
  | 'OVERCONSTRAINED'
  | 'INSECURE_CONTEXT'
  | 'TRACK_ENDED';
```
