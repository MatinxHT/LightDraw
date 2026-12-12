# LightDraw regression checks

Run these commands from the repository root with Node 24, npm and a stable Rust toolchain (1.90 or later).

```bash
rustup target add wasm32-unknown-unknown
rustup component add rustfmt clippy
npm ci
npm run check
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

To exercise an existing installation of Google Chrome, use `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`. Playwright previews the production build at `http://127.0.0.1:4173`. Stop any unrelated server on that port before testing. Rebuild after code changes. Browser tests use temporary profiles and local test files.

- `npm run check` checks Prettier formatting, TypeScript, rustfmt and Clippy. Use `npm run format` to apply the web formatting rules.
- The Rust unit tests cover ray intersections, optical precedence, diffraction and dispersion, electric boundary conditions, conductors and loop fields. They compare the spatial index to direct intersection search, the loop table to direct quadrature and batched integration to fixed steps.
- Vitest checks JSON migration, validation, size limits, saved state, branching history, group operations, hit testing and projection. The kernel tests call the compiled WebAssembly module, including incremental updates with retained memory.
- Playwright checks pointer placement, dragging, rotating, grouping, undo, focused-field shortcuts, unsaved guards, document type rejection, download and reopen, PNG dimensions, offline edits and narrow layouts across the three workspaces.
- `bash scripts/build-cloudflare-pages.sh` performs the locked Pages build and checks for HTML and Wasm under `artifacts/cloudflare-pages/wwwroot`. It replaces the local dependency installation with `npm ci`.

## Performance

```bash
npm run bench
npm run bench:browser
```

The first command builds the release Wasm and times only `simulate()` in Node. Each case uses five warm-up calls and 25 measured calls. The script checks that every output is nonempty, finite and byte-identical across repetitions. It prints median, p95 and output bytes for each case. To select a subset, run `node scripts/bench-engine.mjs --filter optics --runs 50`. To compare with a previous build of the same numeric ABI, pass `--wasm /path/to/lightdraw.wasm`. A separate opt-in native benchmark runs with `cargo test --release --manifest-path engine/Cargo.toml trace_benchmark -- --ignored --nocapture`.

The browser benchmark builds and serves the production app on port 4188 and drives Chromium at 1440 × 900. It dispatches 100 pointer moves, one per animation frame, and discards the first 10 frame intervals. It reports median and p95 frame intervals, synchronous event dispatch time, intervals above 50 ms, time from pointer release to the first ready frame and the number of simulation layer repaints. This includes real worker computation and rendering. Synthetic input does not measure physical mouse latency. A smooth frame cadence can still mask delayed solver updates, so check redraw count and final settling time as well. Use `PLAYWRIGHT_CHANNEL=chrome npm run bench:browser` for an installed Chrome.

Run comparisons on the same hardware, browser, viewport and power settings. Production and development builds have different overhead.

## README screenshots

Run `npm run screenshots` with Playwright Chromium installed, or `PLAYWRIGHT_CHANNEL=chrome npm run screenshots` to use local Chrome. The script builds the production app, opens a temporary preview on port 4188 and captures all three default scenes in both languages. Review the six PNG files in [assets/web](../assets/web/) before committing. The browser benchmark uses the same port, so run these commands separately.

## Manual release checks

Open a scene from the archived edition in each corresponding workspace. Open newly downloaded scenes again and compare settings. Cancel a native file picker and confirm the active document is retained. Try the browser's native page-leave warning with an unsaved edit on an inactive canvas. Verify actual file downloads, keyboard modifiers, high-DPI rendering and the deployed Wasm response type in the target browsers.
