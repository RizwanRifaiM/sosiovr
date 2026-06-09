# Maintenance & Optimization Guide

This is a WebVR "socioverse" built on **A-Frame + networked-aframe** (multiuser via
EasyRTC/Socket.IO), served by a small **Express** server (`server.js`). The UI overlay
(`src/`) is a **Solid.js + TypeScript** bundle compiled by **webpack** into
`public/dist/`. Everything the browser loads lives under `public/`.

This guide explains the current state, what was changed for performance, and a
prioritized list of what to clean up next so the project stays maintainable.

---

## 1. How it runs

| Command | What it does |
| --- | --- |
| `npm run dev` | Express + webpack-dev-middleware (rebuilds `src/` in memory). Port **4332**. |
| `npm start` | Production: serves the committed `public/dist/` build. Port **4332**. |
| `npm run build` | Webpack build of `src/` → `public/dist/{components,ui}.js`. |
| `npm run optimize:models` | Re-compress every `public/models/*.glb` (see §3). |
| `npm run lint` / `npm run prettier` | Lint/format — **only covers `src/`, not `public/`**. |

`public/` is the web root (`express.static("public")`), so paths like `/dist/...`,
`/models/...`, `/audio/...` resolve from there.

---

## 2. What changed in the optimization pass (and how to redo it)

The `public/` folder was a flat pile of ~30 loose files. It is now organized:

- `public/audio/` — all music/SFX (`.mp3`)
- `public/models/` — all 3D assets (`.glb`, `.fbx`)
- `public/locations/` — the unreferenced `factory.js` / `farm.js` / `library.js` /
  `common.js` / `forum.js` (their own header comments said they belong in `locations/`)
- HTML pages stay at the root (they are routable URLs)

Performance work applied (all reproducible, all committed):

| Asset | Before | After | How |
| --- | --- | --- | --- |
| `public/models/*.glb` (on disk) | ~225 MB | ~22 MB | `npm run optimize:models` (texture ≤2048 + WebP + geometry quantization, animations preserved) |
| Geometry VRAM (village scene) | ~60 MB | ~22 MB | KHR_mesh_quantization |
| The four 4000×2828 textures | 58 MB VRAM each | 15 MB each | 2048 cap |
| Audio | stereo | mono ~96 kbps | `ffmpeg -ac 1 -b:a 96k` (halves decoded PCM in memory) |
| Renderer | full devicePixelRatio | capped at 1.5 | `perf-renderer` system in `src/components.js` (skips VR, which manages its own resolution) |

Net result, measured live on the heaviest scene (`desa.html`): total browser memory
dropped from **~800 MB to ~450–500 MB**, with **no visual regression and no console
errors**.

### The remaining wall (to actually hit <300 MB)

Measured texture VRAM on `desa.html` is **273 MB** — and **47 of those textures are
legitimate 1024×1024** maps that the 2048 cap does not touch. Geometry (22 MB) and audio
(~40 MB) are already small. **Textures are now ~90% of the budget**, so the only way under
300 MB is to compress the textures themselves:

**KTX2 / Basis (recommended, ~273 MB → ~40 MB):**
1. Install the Khronos `ktx` CLI (KTX-Software 4.3+). In this environment the GitHub
   release download was blocked (504); install it on a machine with normal network
   access, or via a package manager.
2. Encode: restore the original GLBs from git, then run gltf-transform
   `etc1s` (color maps) / `uastc` (normal/data maps) instead of `webp` in
   `scripts/optimize-models.mjs`.
3. Wire the runtime decoder. A-Frame's `gltf-model` system supports it natively — set
   `basisTranscoderPath` on each `<a-scene>` (or once, programmatically, in the
   `perf-renderer` system) pointing at a three.js basis transcoder dir.

Fallback with zero new tooling: drop textures to 512px (`--texture-size 512`) → ~70 MB
VRAM, total ~250 MB, but surfaces look visibly softer.

---

## 3. Top maintainability problems (prioritized)

### P1 — 12 HTML pages duplicate the same ~15 `<script>` tags and `<a-assets>`
Every scene (`desa`, `pabrik`, `perpus`, `misiAngket`, `opt`, `index1`, `loby`…) repeats
the same CDN script block and asset setup by copy-paste. A version bump or a new
component means editing 12 files, and they have already drifted (A-Frame 1.7.0 vs 1.7.1;
nipplejs 0.9.0 vs 0.10.1; `meshoptDecoderPath` left on pages that don't even load the
component that reads it).
**Fix:** introduce a tiny HTML build step (e.g. `html-webpack-plugin`, `eleventy`, or
even server-side includes via EJS in Express) and extract one shared `<head>`/scripts
partial + one `<a-assets>` partial. This is the single highest-leverage change.

### P2 — Third-party deps are pinned to many different CDNs/versions
~15 libraries load from `aframe.io`, `cdn.jsdelivr.net`, `cdnjs`, `unpkg`,
`threejs.org`. That's fragile (any CDN outage breaks the app), unpinned in a couple of
spots, and uncacheable across origins.
**Fix:** self-host the locked versions under `public/libs/` (some already are), or use an
[import map] to pin every version in one place. Already have `package.json` — pull the
A-Frame ecosystem deps through it and bundle/copy them in the build.

### P3 — Dead code & duplicate entry points
- Unreferenced models that never load but were shipped: `air.glb`, `dalamPerpus.glb`,
  `pengamat1.glb`, `sewing_factory.glb`, `wawan.glb` (now compressed, still unused).
- `public/locations/forum.js` is **empty (0 bytes)**; `factory.js`/`farm.js`/`library.js`/
  `common.js` are referenced by **nothing**.
- `loby-sound.mp3` is referenced by nothing.
- Three "index" pages: `public/index.html` (landing), `public/index1.html` (a scene),
  `public/landing page/index.html`. Pick one landing source of truth.
**Fix:** delete or archive what's unused. Less to read = easier to maintain. (Left in
place this pass because deleting is destructive — confirm before removing.)

### P4 — Inconsistent asset paths
Mix of absolute (`/dist/components.js`, `/models/...`) and relative (`dist/ui.js`,
`models/...`, `audio/...`) references, sometimes in the same file. Works today because
pages sit at the web root, but it breaks the moment a page moves into a subfolder.
**Fix:** pick one convention (absolute-from-root is safest here) and apply everywhere.

### P5 — Large inline `<script>` blocks in HTML
`MiniGame.html` (~47 KB), `angketThree.html`, `misiAngket.html` (~38 KB) embed whole
Three.js mini-apps inline. They're unlinted, unminified, untestable, and not reused.
**Fix:** move them to `public/js/<page>.js` modules and `<script src>` them; bring
`public/**` under the linter (P7).

### P6 — Config hygiene
- `package.json` `name` is still `naf-valid-avatars` and `description` is "What am I
  about?" — leftover from the template repo it was forked from.
- Port mismatch: `server.js` defaults to **4332**, `webpack.config.js` devServer to
  **8080**. Pick one and document it.
- HTTPS is fully commented out in `server.js`; WebRTC/mic features need HTTPS off
  localhost — document the real deployment story.
**Fix:** correct the metadata, unify the port, write a one-paragraph "how we deploy".

### P7 — Lint/format only covers `src/`
`npm run lint` runs `eslint src`; all of `public/` (the bulk of the gameplay code) is
unchecked, which is why style and dead code accumulate there.
**Fix:** extend eslint/prettier globs to `public/**/*.js` (excluding `public/dist` and
`public/libs`).

---

## 4. Suggested next-person roadmap

1. **Confirm & delete dead code** (P3) — quick, shrinks the surface immediately.
2. **De-duplicate HTML** (P1) — the big maintainability win; everything else gets easier.
3. **Pin/self-host deps** (P2) and **unify paths** (P4).
4. **Finish the memory target with KTX2** (§2) if <300 MB is still required.
5. **Extract inline scripts + extend linting** (P5, P7).
6. **Fix config metadata & port** (P6).

Tooling already added for asset work: `@gltf-transform/cli` (dev dep) +
`scripts/optimize-models.mjs` + `npm run optimize:models`. Audio re-encoding needs
`ffmpeg` on PATH.
