# LightDraw performance measurements

[Back to README](../README.en.md) · [Simulation algorithms](technical.en.md) · [Benchmark commands](../tests/README.md#performance) · [简体中文](performance.md)

## Test conditions

These measurements were taken locally on 12 December 2026 using macOS ARM64, Rust 1.100.1, Node.js 24.24.0 and headless Chrome 158.0.8127.109. All tests used release builds. Performance varies with the device, browser, temperature, display resolution and scene.

The “Before” column reports local measurements of the first Rust/Wasm engine built during the rewrite. That version was never committed, so the repository alone cannot reproduce the baseline. The tests did not compare performance with the archived .NET application.

## Simulation engine

The [benchmark script](../scripts/bench-engine.mjs) makes 5 warm-up calls and 25 timed calls per scene. Times are in milliseconds and include input decoding, index construction, physics calculations and writes to the Wasm output buffer. They exclude module downloads, Worker transfers and canvas rendering. The script checks that the first output is nonempty and contains only finite values. It compares each subsequent output byte for byte with the first for the same scene and engine version.

| Scene | Density | Median before | Median after | P95 after |
| --- | ---: | ---: | ---: | ---: |
| Convex lens dispersion | 17 | 0.004 | 0.004 | 0.006 |
| 1,000 lenses | 1,000 | 21.877 | 2.209 | 2.702 |
| Electric dipole | 24 | 0.915 | 0.473 | 0.545 |
| Parallel-plate capacitor | 24 | 4.672 | 1.889 | 2.089 |
| Parallel-plate capacitor | 96 | 23.148 | 8.522 | 8.755 |
| 8 plates with 256 panels in total | 96 | 7.301 | 4.384 | 4.564 |
| Two parallel wires with opposing currents | 16 | 3.843 | 1.680 | 1.803 |
| One planar loop | 16 | 0.517 | 0.506 | 0.568 |
| One vertical loop | 16 | 1.273 | 0.560 | 0.609 |
| 8 vertical loops | 48 | 98.654 | 14.012 | 14.202 |

Output lengths stayed the same after optimisation for all these scenes. The optics tests compare each spatial index query with a direct intersection search, including equal-distance hits, endpoints and arcs. The electric field solver combines integration steps in smooth regions far from sources. The magnetic field solver exploits circular loop symmetry, uses a coefficient lookup table and filters regions before tracing contours.

Compared with the corresponding field lines from the initial engine, the maximum coordinate difference was below 0.008 mm for the electric field examples and below 10⁻⁹ mm for the magnetic field examples. These differences describe only the tested scenes and provide no error bound for the physical model.

## Browser interaction

The [browser benchmark](../scripts/bench-browser.mjs) serves the production build over local HTTP and opens it in a 1440 × 900 viewport. It sends 100 pointer moves to the canvas, one per animation frame, and discards the first 10 frame intervals. Counting simulation layer repaints separately shows how often the physics results refresh while the interface redraws. The last column measures the time from pointer release to the first animation frame that reports the latest calculation as complete. The display refresh cycle affects this measurement.

| Scene | Median frame interval | P95 frame interval | Frames over 50 ms | Simulation layer repaints | Time after release |
| --- | ---: | ---: | ---: | ---: | ---: |
| 17 incident rays | 16.7 ms | 16.8 ms | 0 | 100 | 17 ms |
| 1,000 incident rays | 16.7 ms | 16.7 ms | 0 | 100 | 17 ms |
| 1,000 incident rays and 1,000 lenses | 16.7 ms | 16.8 ms | 0 | 100 | 17 ms |
| Electric dipole | 16.7 ms | 16.8 ms | 0 | 100 | 17 ms |
| Two parallel wires with opposing currents | 16.7 ms | 16.7 ms | 0 | 100 | 17 ms |
| 8 vertical loops | 16.7 ms | 16.7 ms | 0 | 100 | 32 ms |

Synthetic pointer events do not measure the delay between a physical mouse movement and visible output on the display. These results apply only to this local test. Performance may differ on low-end phones, high-resolution displays, very large scenes or gratings that split rays into many branches. When calculations take longer than the interval between inputs, the main thread keeps only the latest pending edit. The Worker still computes the final position after release.

## Run the benchmarks

Follow the [local development instructions](technical.en.md#local-development) to set up Node.js, npm and rustup. In a fresh clone, run `npm ci` from the repository root to install dependencies. The engine benchmark runs without a browser.

```bash
npm run bench
```

Install Chromium for Playwright before running the browser benchmark for the first time.

```bash
npx playwright install chromium
npm run bench:browser
```

If you already have Google Chrome, you can skip the Chromium installation and run `PLAYWRIGHT_CHANNEL=chrome npm run bench:browser`.

To compare future changes, copy the current release build of `engine/target/wasm32-unknown-unknown/release/lightdraw.wasm` outside the build directory before rebuilding. Run `node scripts/bench-engine.mjs --wasm <path>` to measure the older engine if both versions use the same interface. The repository excludes compiled binaries.
