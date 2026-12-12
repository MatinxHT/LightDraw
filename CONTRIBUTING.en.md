# Contributing to LightDraw

[Back to README](README.en.md) · [简体中文](CONTRIBUTING.md)

We welcome classroom examples, bug reports, documentation, translations, interface designs, tests and code. LightDraw helps students build 2D experiments in a browser, vary one condition at a time and explain what they observe.

## Propose an idea or report a problem

Search [existing issues](https://github.com/MatinxHT/LightDraw/issues) first. Small fixes and documentation improvements can go straight to a pull request. Please open an issue to discuss new elements, scene format changes or substantial refactoring before starting work. For vulnerabilities, follow the [security policy](SECURITY.md) to report privately.

- **Classroom examples** should describe the learning goal, starting scene, parameter the student will vary and expected observations. An original `.lightdraw.json` file helps others try the experiment.
- **Interaction problems** are easier to reproduce with your browser and version, operating system, app version or commit, minimal steps and expected and actual results. For layout issues, include the viewport size, zoom level, input device and a screenshot if available.
- **Calculation problems** benefit from a minimal scene, dimensions and units, ray or field line density, a checkable theoretical result and a reasonable tolerance. Include a textbook or paper reference where relevant.

Keep secrets, account details, student information, unauthorized teaching materials and assets of unclear origin out of public reports. Check element names, filenames and browser screenshots for private information before sharing.

The project covers geometric optics, electrostatics and magnetostatics. We leave charged-particle force analysis and trajectories for students to derive. Research-grade modelling of mirror coatings is outside the project's teaching scope.

## Run locally

Create a focused branch from `master`. Install npm, rustup and Node.js. We recommend [Node.js 24](.node-version). The supported range is `^22.12.0 || ^24.0.0 || >=26.0.0`. Run the following from the repository root.

```bash
npm ci
npm run dev
```

[`rust-toolchain.toml`](rust-toolchain.toml) tells rustup to use stable Rust (1.90 or later) in this repository and set up `wasm32-unknown-unknown`, rustfmt and Clippy. The first build may download these components. For troubleshooting, see [local development](docs/technical.en.md#local-development).

The development script compiles Rust before starting Vite. Open the local URL printed in the terminal. After editing Rust, run `npm run wasm` in a second terminal and reload the page. Vite updates React components automatically.

## Code organisation and conventions

| Location | Responsibility |
| --- | --- |
| [`engine/src/`](engine/src/) | Rust vector operations, ray tracing and field simulations. Keep the calculations testable outside a browser |
| [`src/simulation/`](src/simulation/) | `useSimulation.ts` schedules work, `engine.ts` exchanges numeric data and `simulation.worker.ts` loads and calls Wasm |
| [`src/scene/`](src/scene/) | `model.ts` defines elements, `scene.ts` reads and writes files and `history.ts` manages undo history |
| [`src/canvas/`](src/canvas/) | `geometry.ts` handles coordinate transforms and hit testing, `render.ts` draws the scene and `Canvas.tsx` handles pointer interaction |
| [`src/main.tsx`](src/main.tsx), [`src/App.tsx`](src/App.tsx) | Application startup, canvas switching, document actions and shortcuts |
| [`src/browser.ts`](src/browser.ts) | Downloads, preference storage and shortcut hints |
| [`src/components/`](src/components/), [`src/styles/`](src/styles/) | Toolbar, element palette, property editor, shared controls and interface styles |
| [`src/i18n/catalog.ts`](src/i18n/catalog.ts), [`src/scene/examples.ts`](src/scene/examples.ts) | Interface text and built-in examples in Chinese and English |

- Follow the existing Rust and TypeScript styles. Resolve type errors and compiler warnings and limit formatting to files involved in the change.
- Document units and assumptions alongside formulas. Use tolerances for floating-point comparisons and test degenerate segments, parallel or collinear lines, extreme zoom and points near field sources.
- When adding an element or changing the Wasm input layout, check type numbers, field order, record length and benchmark inputs on both sides of the interface. Exercise the compiled module in [`tests/kernel.test.ts`](tests/kernel.test.ts).
- For scene file changes, test both older files and a save-and-reopen cycle. Breaking changes need an increase in the affected scene's `dataVersion` and a migration path. See the [technical reference](docs/technical.en.md).
- Provide interface text and user instructions in Simplified Chinese and English. Check keyboard interaction, light and dark themes and narrow layouts after interface changes.

## Verify a change

Run the following checks from the repository root. Install Chromium before using Playwright for the first time. On Linux, if system dependencies are missing, use `npx playwright install --with-deps chromium`.

```bash
npx playwright install chromium
npm run check
npm test
npm run build
npm run test:e2e
```

`npm run check` includes `npm run format:check`, TypeScript type checking, Rust formatting checks and Clippy. Use `npm run format` to apply Prettier to TypeScript, TSX, CSS, scripts and project configuration. Review the diff to keep unrelated formatting changes out of the pull request.

`npm test` runs Rust tests and Vitest. Playwright previews the production build on port 4173, so rebuild after code changes. Updating the Chinese and English README images with `npm run screenshots` also requires Chromium.

Cloudflare Pages deploys from `master` through its Git integration. To reproduce that build locally, run [`bash scripts/build-cloudflare-pages.sh`](scripts/build-cloudflare-pages.sh). In a production build, click the LightDraw logo to open the About dialog and download the corresponding source archive, `source.zip`.

For performance work, compare the same scenes on the same machine before and after your change. `npm run bench` measures Wasm computation in Node.js. `npm run bench:browser` measures frame intervals during a drag and the time for the simulation to settle in Chromium. To use an existing Chrome installation, set `PLAYWRIGHT_CHANNEL=chrome` for the browser test or benchmark command. See the [test notes](tests/README.md) and [performance results](docs/performance.en.md).

## Open a pull request

Explain the problem, its classroom impact, your solution and important trade-offs. List the checks you ran, browsers and steps used for manual testing and any impact on performance, compatibility and existing files. Include regression tests for changed behaviour. Before-and-after screenshots help reviewers assess interface changes. Leave out unrelated refactoring, build output and local configuration.

## License and originality

The rewritten web app on `master` uses the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`). This [OSI-approved open source license](https://opensource.org/license/gpl-3.0) permits commercial use. Earlier releases and archived code retain the licenses that accompanied them.

- Before submitting a contribution, check that you have the right to offer it under `GPL-3.0-only`.
- Identify the sources and licenses of third-party code, data, images, fonts and text, and preserve required notices.
- If you distribute a modified version, license the entire modified work under GPLv3, prominently mark it as modified and give the date. Include the license and preserve copyright, license and warranty notices. If you distribute compiled files, make the complete corresponding source available to recipients as described in section 6.

Avoid copying code from projects with incompatible licenses. Attribution alone cannot resolve a license conflict. If you are unsure, open an issue for discussion first.

## Code of conduct

Follow the [code of conduct](CODE_OF_CONDUCT.md) when discussing or submitting changes.

Respect different backgrounds and viewpoints and keep discussion focused on the issue. Personal attacks, harassment, discrimination, disclosure of others' private information and behaviour that undermines community safety are prohibited. Maintainers may edit, hide or reject content that violates these principles and restrict repeat offenders from participating.
