// SPDX-License-Identifier: GPL-3.0-only

import { zipSync } from 'fflate'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'

// Use the files that built the site, including when building from a source
// archive without Git. Do not publish a recursive copy of the working tree.
function sources(root, pattern) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).split(sep).join('/'))
    .sort()
}

const files = [
  'LICENSE',
  'VERSION',
  'README.md',
  'README.en.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'CONTRIBUTING.en.md',
  'CODE_OF_CONDUCT.md',
  'SECURITY.md',
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
  '.node-version',
  '.prettierignore',
  '.prettierrc',
  'index.html',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'playwright.config.ts',
  'rust-toolchain.toml',
  'engine/Cargo.toml',
  'engine/Cargo.lock',
  'public/_headers',
  'public/lightdraw.svg',
  ...sources('src', /\.(tsx?|css)$/),
  ...sources('engine/src', /\.rs$/),
  ...sources('scripts', /\.(mjs|sh)$/),
  ...sources('tests', /\.(ts|md)$/),
  ...sources('docs', /\.md$/),
  ...sources('assets/web', /^(optics|electric|magnetic)(\.en)?\.png$/),
]

const entries = {}
for (const file of files) {
  const mode = file.endsWith('.sh') ? 0o100755 : 0o100644
  entries['LightDraw/' + file] = [readFileSync(file), { os: 3, attrs: mode << 16 }]
}
// A fixed ZIP epoch makes source downloads reproducible across builds.
const archive = zipSync(entries, { mtime: new Date(1980, 0, 1) })
writeFileSync('artifacts/cloudflare-pages/wwwroot/source.zip', archive)
