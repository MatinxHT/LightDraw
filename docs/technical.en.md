# LightDraw technical reference

[Back to README](../README.en.md) · [User guide](guide.en.md) · [简体中文](technical.md)

## Build and deploy

LightDraw is a static web application. React and TypeScript handle editing and rendering. The Rust simulation engine runs as WebAssembly in a Web Worker. Files and simulation data stay in the browser.

### Local development

Install npm, rustup and Node.js. We recommend Node.js 24 as specified in [`.node-version`](../.node-version). The development and test dependencies support `^22.12.0 || ^24.0.0 || >=26.0.0`. Run these commands from the repository root.

```bash
npm ci
npm run dev
```

`npm run dev` compiles the Rust crate before starting Vite. Open the local URL printed in the terminal. After editing Rust, run `npm run wasm` in a second terminal and reload the page. Vite updates React components automatically.

[`rust-toolchain.toml`](../rust-toolchain.toml) selects stable Rust (1.90 or later), the `wasm32-unknown-unknown` target, rustfmt and Clippy for this repository. The first build may download the toolchain or components. If the compiler is too old, run `rustup show active-toolchain` to check for an environment or directory override. If stable itself is outdated, run `rustup update stable`. For a missing Wasm target, run `rustup target add wasm32-unknown-unknown --toolchain stable`.

Before running browser tests, generating screenshots or benchmarking the browser for the first time, run `npx playwright install chromium`. You can also set `PLAYWRIGHT_CHANNEL=chrome` to use an existing Chrome installation.

| Command | Purpose |
| --- | --- |
| `npm test` | Run Rust unit tests, compile Wasm and use Vitest to exercise scene files and the real Wasm interface |
| `npm run check` | Run `npm run format:check`, TypeScript type checking, Rust formatting checks and Clippy |
| `npm run format` | Apply Prettier to TypeScript, TSX, CSS, scripts and project configuration |
| `npm run build` | Compile release Wasm, check types and bundle the static site |
| `npm run preview` | Serve the most recent build over HTTP |
| `npm run test:e2e` | Test the production build in Playwright. Run `npm run build` first. See [test setup](../tests/README.md) |
| `npm run screenshots` | Generate the Chinese and English README screenshots |
| `npm run bench`, `npm run bench:browser` | Measure Wasm computation and browser interaction respectively. See [performance results](performance.en.md) |

### Browser requirements

Serve the app over HTTP or HTTPS. Opening `index.html` directly from the filesystem can block module or worker loading. Use a browser with JavaScript enabled and support for WebAssembly, module workers and Canvas 2D. The editor also uses `ResizeObserver`, `Array.prototype.findLast` and native `<dialog>` elements. The [browser benchmarks](performance.en.md) ran in Chrome 158. Local end-to-end tests use Chromium or Chrome.

### Cloudflare Pages

| Setting | Value |
| --- | --- |
| Production branch | `master` |
| Root directory | Repository root |
| Build command | `bash scripts/build-cloudflare-pages.sh` |
| Build output directory | `artifacts/cloudflare-pages/wwwroot` |

Run [the same script](../scripts/build-cloudflare-pages.sh) locally to reproduce the Pages build. It checks Node.js and npm, installs rustup, stable Rust and the Wasm target as needed, then installs locked dependencies and builds the site. It checks the HTML, Wasm, license notices and source archive. Cloudflare Pages builds and deploys directly from `master` through its Git integration. Tests and benchmarks run separately on the developer’s machine.

The [packaging script](../scripts/package-source.mjs) creates `source.zip` from the sources used for this build. Extract it, enter the `LightDraw` directory and run the same Pages command to rebuild the site. The About dialog links to the source archive, [GPL version 3](../LICENSE) and third-party licenses. The archive is downloaded only on request.

Deploy the entire output directory, preserving paths from `index.html` to the hashed JavaScript, CSS, Worker and Wasm files. If the page opens without simulation results, check the Worker and `.wasm` requests in the browser network panel. The Wasm response should have the `application/wasm` media type. If it contains HTML, check the output directory and rewrite rules.

## Architecture and data flow

1. React manages interaction, document history and the canvas on the main thread. [`src/scene/scene.ts`](../src/scene/scene.ts) converts between the separate arrays in scene files and the editor's single list of elements.
2. [`src/simulation/simulation.worker.ts`](../src/simulation/simulation.worker.ts) imports the URL of `engine/target/wasm32-unknown-unknown/release/lightdraw.wasm` through Vite, then loads the module with the browser WebAssembly API. [`src/simulation/engine.ts`](../src/simulation/engine.ts) calls the exported functions.
3. `engine/src/lib.rs` decodes each input record into an `Element`. `optics.rs` traces rays and `fields/` computes electric and magnetic fields. Run `cargo test --manifest-path engine/Cargo.toml --locked` to test the engine in isolation.
4. The Worker transfers the numerical result to the main thread for drawing. Panning and zooming change only the mapping from world coordinates to the screen. Separate canvas layers let the editor redraw selections and placement previews independently.

[`useSimulation.ts`](../src/simulation/useSimulation.ts) keeps one request in flight and only the latest pending edit. When the element count stays the same, the editor compares object references. It sends only the changed rows and their indices if fewer than half the elements changed. For example, dragging one of three elements sends one row. Dragging one charge in a dipole sends both rows. A density change alone reuses the existing rows. The first request, a different element count or a previous failure requires the full input. The Worker applies updates in order.

See the [performance checks](../tests/README.md#performance) for the two benchmark scripts and the [performance report](performance.en.md) for results.

### Wasm interface

Rust owns both buffers. `prepare(count)` reserves space for up to 100,000 elements and returns the starting byte offset of the input. The caller writes 20 values per element through a `Float64Array`, covering type, geometry, state and physical parameters. Optics reuses zero-based slots 16–18 for refractive index, slab thickness and splitter transmission respectively. Names, IDs and groups stay in the editor. When adding an element type, update `kinds` in `src/scene/model.ts`, the encoder in `src/simulation/engine.ts` and the decoder in `engine/src/lib.rs` together. Extend the [Wasm interface tests](../tests/kernel.test.ts) to cover the new type.

`simulate(mode, density)` takes mode `0` for optics, `1` for electrostatics or `2` for magnetostatics. It returns the number of `f64` values in the output. `output()` returns the starting byte offset. Since Wasm memory can grow during the calculation, read the memory buffer again and copy the results before starting another simulation.

| Record | Layout |
| --- | --- |
| Ray segment | `[x₁, y₁, x₂, y₂, display wavelength, relative intensity]` |
| Field line | `[point count n, x₁, y₁, …, xₙ, yₙ]` in the direction of the field |
| Normal magnetic field | `[0, x, y, Bz]` with `Bz` in teslas |

An empty result means there is nothing to draw. Invalid input or a field scene exceeding the solver limits yields `[NaN]`, which the Worker translates to an error state.

## Scene files

A `.lightdraw.json` file contains UTF-8 JSON. `scene.name` holds the scene name. A point is an object with `x` and `y` coordinates. Distances use millimetres and angles use degrees. Include each required array even when empty (`[]`). Optional arrays default to empty.

| Scene | `sceneType` | Accepted `dataVersion` | Saved version | Required arrays in `scene` |
| --- | --- | --- | --- | --- |
| Geometric optics | Omitted or `"optical"` on input, omitted on save | 1–15 | 14 or 15 | `lightSources`, `mirrors` |
| Electrostatics | `"electrostatic"` | 1 | 1 | `charges` |
| Magnetostatics | `"magnetostatic"` | 1 | 1 | `conductors` |

Files are limited to 16 MiB and each element array to 10,000 entries. Numeric values must be finite and at most 10⁹ in absolute value. Segments must be longer than 10⁻⁶ mm. The reader checks scene type, version, geometry and optical IDs. **Simulation limits are separate from file limits** and are listed below. When changing the meaning of a field, increase the version for that scene type and provide a migration path and regression tests for older files.

### Geometric optics

A parallel beam of composite light passes through a converging lens in this example. Use it to check the direction of dispersion and the three focal lengths.

```json
{
  "dataVersion": 14,
  "scene": {
    "name": "Dispersion",
    "lightSources": [{
      "kind": "parallelLine",
      "position": { "x": -250, "y": 60 },
      "end": { "x": -250, "y": -60 },
      "directionDegrees": 0,
      "spectrum": "composite"
    }],
    "mirrors": [],
    "lenses": [{
      "start": { "x": 0, "y": -100 },
      "end": { "x": 0, "y": 100 },
      "kind": "convex",
      "focalLength": 300,
      "dispersionMode": "normal",
      "dispersionLevel": 5
    }]
  }
}
```

| Array | Geometry and parameters |
| --- | --- |
| `lightSources` | `position` locates a point source or the start of a line source. `kind` defaults to `point`. A `parallelLine` also needs `end`. `directionDegrees` sets the emission direction. `spreadDegrees` sets the fan angle of a point source and defaults to 360° |
| `mirrors`, `beamSplitters`, `screens` | `start` and `end` define the finite segment of a plane mirror, beam splitter or screen |
| `circleGlasses`, `circleBlockers` | A disk defined by `center` and `radius` |
| `prisms` | An equilateral triangle with centre `center`, circumradius `radius` and a vertex at `angleDegrees` from the positive x-axis |
| `glassSlabs` | `start` and `end` define the centreline. Measure `thickness` perpendicular to it |
| `transmissionGratings` | Same segment geometry and groove density as a reflection grating |
| `apertures` | `start` and `end` define the outer segment. `openingSize` sets the central opening width |
| `concaveSphericalMirrors`, `convexSphericalMirrors` | `vertex` and `centerOfCurvature` determine the radius `R` by their separation. `arcAngleDegrees` defaults to 180°. The magnitude of the paraxial focal length is `R/2` |
| `reflectionGratings`, `concaveGratings` | Use segment geometry for a plane grating and concave mirror geometry for a curved grating. `grooveDensityLinesPerMillimeter` defaults to 600 |
| `lenses` | `start` and `end` define a thin lens. `kind` is `convex` or `concave`. `focalLength` is the magnitude of the reference focal length, initially 300 mm for new lenses. `dispersionMode` defaults to `none`. `dispersionLevel` ranges from 0 to 10 and defaults to 5 |

Glass disks, disk stops, prisms, slabs, transmission gratings and splitter transmission other than 0.5 trigger version 15 on save. Other optical scenes use version 14. Splitter `transmission` ranges from 0 to 1 and defaults to 0.5. Glass accepts `refractiveIndex` from 1 to 4, defaults to 1.5 and shares the lens dispersion fields. Slab thickness, prism circumradius and disk radius must be at least 0.001 mm.

Optical elements can include `id`, `name` and `isTemporarilyHidden`. Hidden elements stay visible on the canvas and are skipped during tracing. The reader fills in missing IDs and names and rejects duplicate non-empty IDs. Each entry in `groups` records `id`, `name`, `memberIds` and `primaryMemberId`. A group must retain at least two valid members after removing dangling references. Each element belongs to at most one group.

#### Ray paths

Each ray interacts with the nearest active surface. Concave mirrors reflect only on the side facing the centre of curvature. Convex mirrors reflect on the opposite side. Screens and opaque portions of apertures stop rays. Disk stops intercept rays at their circumference. Splitters assign fractions T and 1 − T of the intensity to transmitted and reflected rays and skip zero-power branches. Each path allows 12 interactions. A ray with no hit extends 2,400 mm. A simulation can output up to 100,000 segments, with a budget of 16 million bounding box and surface tests combined. The UI warns when the simulation reaches either limit via the `capped()` export.

Small scenes use a direct search. With at least 64 active surfaces, the tracer builds a bounding volume hierarchy (BVH) when density reaches 96 or it has traced 96 segments. Traversal prioritizes the closer subtree and skips regions that cannot improve the current hit. Arc bounds include endpoints and interior coordinate extrema. Ties preserve the same surface priorities and document order as direct search.

#### Glass refraction and total internal reflection

Slabs, equilateral prisms and glass disks use independent air–glass interfaces. Angles are measured from the normal. Snell’s law gives `n₁ sin θ₁ = n₂ sin θ₂`. At a glass-to-air interface, `n sin θ₁ > 1` triggers total internal reflection. Otherwise the tracer follows only the refracted ray and ignores partial Fresnel reflections and absorption. Sources can lie inside glass. Avoid overlapping solids, shared boundaries and rays aimed exactly at vertices.

The teaching model uses `n(λ) = max(1, n₅₅₀ + B(1/λ² − 1/0.55²))`. Wavelength is in micrometres and clamped to 0.38–0.78 μm for this calculation. Normal dispersion uses `B = 0.002 × dispersionLevel` μm². Anomalous dispersion reverses its sign and no dispersion sets it to zero. The inspector shows the critical angle `arcsin(1/n₅₅₀)` for indices greater than 1.

#### Spectrum and dispersion

`spectrum` defaults to `monochromatic` and `wavelengthNanometers` to 580. A `composite` source stores a 550 nm reference and represents equal-strength components at 450, 550 and 650 nm. Mixed light appears yellow. A dispersive lens or glass element splits a composite beam once. Each component keeps its wavelength at subsequent surfaces.

Let `t = clamp((λ − 550) / 100, −1, 1)` and `s = 0.05 × dispersionLevel`. Normal dispersion (`normal`) uses `f(λ) = f₀(1 + st)`. Anomalous dispersion (`anomalous`) uses `f(λ) = f₀(1 − st)`. The reference `f₀` corresponds to 550 nm and the minimum calculated focal length is 1 mm. In the example, blue, green and red light focus at `x = 225, 300, 375 mm` respectively. Mode `none` or level 0 disables dispersion.

#### Diffraction

Reflection and transmission gratings solve `sin βₘ = sin α + mλ/d` along the tangent at the hit point. Convert the actual wavelength `λ` from nanometres to millimetres and take `d` as the reciprocal of the groove density. Curved gratings use the local spherical normal. Only propagating orders among 0, ±1, ±2 and ±3 are traced. Order 0 preserves the mixed spectrum. It reflects specularly at reflection gratings and continues straight through transmission gratings. Higher orders use each component's wavelength individually. The relative intensity factors for absolute orders 0 through 3 are 0.9, 0.5, 0.25 and 0.1. They control visual contrast and cannot predict total energy efficiency.

### Electrostatics

```json
{
  "dataVersion": 1,
  "sceneType": "electrostatic",
  "scene": {
    "charges": [{ "position": { "x": -100, "y": 0 }, "chargeNanocoulombs": 1 }],
    "plates": [{
      "start": { "x": 100, "y": -150 },
      "end": { "x": 100, "y": 150 },
      "potentialVolts": 0
    }]
  }
}
```

`charges` records `position` and `chargeNanocoulombs`. `plates` records `start`, `end` and `potentialVolts`. The potential reference is zero at infinity. In the example a grounded plate sits to the right of a positive point charge.

The solver divides the plates into at most 256 panels in total. It enforces the specified potentials at panel midpoints and uses Gaussian elimination with partial pivoting to calculate induced charges. It superposes the Coulomb fields of point and induced charges, then integrates the normalized field with fourth-order Runge–Kutta steps. Each line has up to 700 steps with samples 7 mm apart. In smooth regions far from the sources the solver combines steps and uses cubic Hermite interpolation between samples. Sharp turns reduce the step size. The engine accepts up to 512 active point charges and 256 plates.

### Magnetostatics

```json
{
  "dataVersion": 1,
  "sceneType": "magnetostatic",
  "scene": {
    "conductors": [],
    "verticalConductors": [{ "position": { "x": 0, "y": 0 }, "currentAmperes": 1 }]
  }
}
```

`conductors` uses `start` and `end` for finite straight wires in the plane. `verticalConductors` uses `position` for infinite wires perpendicular to the canvas. `planarLoops` and `verticalLoops` use `center` and `radius`. For a vertical loop, `angleDegrees` specifies the direction of the intersection between the loop plane and the canvas. All four types store signed `currentAmperes`. Changing the sign reverses the field direction.

In-plane currents produce signed samples of the normal component `Bz`. The solver uses the analytic Biot–Savart integral for a straight segment and 96 midpoint samples for each circular loop. A 5 mm core radius limits singularities near conductors. The single perpendicular wire above produces concentric circles. For multiple perpendicular wires, marching squares extracts contours of the vector potential `Az`. With vertical loops present, fourth-order Runge–Kutta integration traces the combined in-plane field. Symmetric pairs of points share the same contribution. A table with cubic Hermite interpolation accelerates that quadrature outside the wire core. Near the core, the solver uses direct integration. Across both orientations, the engine accepts up to 256 active wires and 32 active loops.

All three models are intended for classroom demonstrations. Sampling density, near-source approximations and computation limits affect the results in complex scenes.
