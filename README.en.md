<p align="center">
  <img src="public/lightdraw.svg" alt="LightDraw icon" width="84" height="84" />
</p>

<h1 align="center">LightDraw · 光绘课堂</h1>

<p align="center">Trace light rays and explore electric and magnetic fields in your browser.</p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/React-TypeScript-2563eb" alt="React and TypeScript" /></a>
  <a href="engine/Cargo.toml"><img src="https://img.shields.io/badge/Rust-WebAssembly-6750a4" alt="Rust and WebAssembly" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0--only-176b45" alt="License GPL-3.0-only" /></a>
</p>

<p align="center">
  <a href="https://lightdraw.martinphysics.club/"><strong>Open LightDraw</strong></a>
  · <a href="docs/guide.en.md">User guide</a>
  · <a href="docs/technical.en.md">Technical reference</a>
  · <a href="docs/performance.en.md">Performance</a>
  · <a href="README.md">简体中文</a>
</p>

LightDraw is a 2D physics simulator for classroom demonstrations and hands-on experiments. Drag a lens, change a charge or reverse a current and watch the rays and field lines respond. There is nothing to install. Simulations and file handling run in your browser, and your scenes stay on your device.

## Quick start

- **Curious about the simulator?** [Open LightDraw](https://lightdraw.martinphysics.club/) and try the lens experiment below.
- **Preparing a lesson?** The [user guide](docs/guide.en.md) walks you through three experiments and shows how to build your own scenes.
- **Working on the code?** [Run the app locally](#local-development-and-deployment), then read the [contributing guide](CONTRIBUTING.en.md) and [test notes](tests/README.md).

Use a modern browser with JavaScript enabled and support for WebAssembly, module workers and Canvas 2D. LightDraw has been [tested in Chrome 158](docs/performance.en.md). Click the globe at the top to switch from Simplified Chinese to English. The moon or sun toggles the theme.

## Which colour focuses first, red or blue?

In **Optics**, select the lens in the **Lens dispersion** example. With normal dispersion, blue light focuses closer to the lens. Switch **Dispersion** to **Anomalous** and watch the red and blue focal points swap places. Choose **None** to see where the yellow beam converges.

[![A parallel beam splits into blue, green and red rays as it passes through a convex lens](assets/web/optics.en.png)](assets/web/optics.en.png)

Click the scene name in the toolbar to see more examples for the current canvas. There are twelve examples across three canvases. You can also start with a blank scene and add sources, prisms, glass slabs, mirrors, apertures, gratings, charges, wires and loops.

| Electrostatics | Magnetostatics |
| --- | --- |
| [![Electric field lines on the electrostatics canvas](assets/web/electric.en.png)](assets/web/electric.en.png) | [![Magnetic field on the magnetostatics canvas](assets/web/magnetic.en.png)](assets/web/magnetic.en.png) |
| In **Electric dipole**, change the charge on the right from −1 nC to 1 nC. How do the lines between the two positive charges bend? | In **Opposing currents**, change the current on the right from −1 A to 1 A. How does the field between the wires change when the currents flow in the same direction? |

## Save a scene or prepare a slide

- **To keep editing later**, choose **Save scene** to download a `.lightdraw.json` file. On the matching canvas, use **Open scene** to load it or a [supported older file](docs/technical.en.md#scene-files).
- **For slides**, adjust the view, grid and labels. Wait for the simulation to finish, then choose **Export PNG** to download an image without selection handles.
- **Before leaving**, save each scene you want to keep. Each canvas has its own edits and undo history. Reloading or closing the page discards unsaved changes.

The simulations are designed for teaching and conceptual demonstrations. Precision engineering and professional decisions require independent verification.

## Local development and deployment

Install Git, Node.js 24 (recommended), npm and rustup. If you already have the source, start with `npm ci` in the repository root.

```bash
git clone https://github.com/MatinxHT/LightDraw.git
cd LightDraw
npm ci
npm run dev
```

On the first build, rustup uses [`rust-toolchain.toml`](rust-toolchain.toml) to set up stable Rust (1.90 or later) and the WebAssembly target. Open the local URL printed by Vite. See [local development](docs/technical.en.md#local-development) for other supported Node.js versions and build troubleshooting.

This branch builds the web app only. [React and TypeScript](src/App.tsx) manage editor state and [Canvas 2D](src/canvas/) draws the scene. A [Web Worker](src/simulation/) calls the [Rust engine](engine/src/), compiled to WebAssembly, to trace rays and compute fields. See [architecture and data flow](docs/technical.en.md#architecture-and-data-flow).

Run `npm run build` to generate the static site and `npm run preview` to serve it locally. In a production build, click the LightDraw logo to open the About dialog and download the matching source archive, `source.zip`.

Cloudflare Pages deploys from `master` through its Git integration. It runs [`bash scripts/build-cloudflare-pages.sh`](scripts/build-cloudflare-pages.sh) and publishes `artifacts/cloudflare-pages/wwwroot`.

## Help and community

[@MatinxHT](https://github.com/MatinxHT) maintains LightDraw. Click the question mark in the app for controls and shortcuts. Use [GitHub Issues](https://github.com/MatinxHT/LightDraw/issues) to ask questions, report problems or share a classroom example. Follow the [security policy](SECURITY.md) to report vulnerabilities privately.

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.en.md) · [Code of conduct](CODE_OF_CONDUCT.md)

<details>
<summary>Project history</summary>

The previous implementation is preserved on [archive-dotnet](https://github.com/MatinxHT/LightDraw/tree/archive-dotnet). Historical listings are available on [GitHub Releases](https://github.com/MatinxHT/LightDraw/releases) and the [Microsoft Store](https://apps.microsoft.com/detail/9P9JGS0LB77D?hl=en-us&ocid=pdpshare).

</details>

## License and acknowledgements

The rewritten web app on `master` is licensed under the [GNU General Public License, version 3 only](LICENSE) (SPDX identifier `GPL-3.0-only`). This [OSI-approved open source license](https://opensource.org/license/gpl-3.0) permits commercial use, modification and redistribution. Earlier releases and archived code retain the licenses that accompanied them.

When redistributing LightDraw, include the license and preserve the copyright, license and warranty notices. If you distribute a modified version, prominently mark it as modified, give the date and license the entire modified work under GPLv3. When distributing compiled files, including WebAssembly, make the complete corresponding source available to recipients as described in section 6.

LightDraw was inspired by [Ray Optics Simulation](https://github.com/ricktu288/ray-optics). Thanks to its author and contributors. LightDraw is an independent project with no official affiliation or endorsement.
