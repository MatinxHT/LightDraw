// SPDX-License-Identifier: GPL-3.0-only

import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'lightdraw-license',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: readFileSync('LICENSE') })
      },
      configureServer(server) {
        server.middlewares.use('/LICENSE.txt', (_req, res) => {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(readFileSync('LICENSE'))
        })
      },
    },
  ],
  build: {
    outDir: 'artifacts/cloudflare-pages/wwwroot',
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    license: { fileName: 'THIRD_PARTY.txt' },
  },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] },
})
