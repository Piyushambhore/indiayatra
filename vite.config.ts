import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

function rootDataPlugin(): Plugin {
  const rootFiles = ['delhi.js', 'materials.js']
  return {
    name: 'delhi-ride-root-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0].replace(/^\//, '')
        if (rootFiles.includes(cleanUrl)) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
          fs.createReadStream(path.resolve(import.meta.dirname, cleanUrl)).pipe(res)
          return
        }
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0].replace(/^\//, '')
        if (rootFiles.includes(cleanUrl)) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
          fs.createReadStream(path.resolve(import.meta.dirname, cleanUrl)).pipe(res)
          return
        }
        next()
      })
    },
    generateBundle() {
      for (const file of rootFiles) {
        this.emitFile({
          type: 'asset',
          fileName: file,
          source: fs.readFileSync(path.resolve(import.meta.dirname, file)),
        })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), rootDataPlugin()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'vendor-three'
          if (id.includes('@dimforge/rapier3d-compat')) return 'vendor-rapier'
          if (id.includes('@recast-navigation')) return 'vendor-recast'
          if (id.includes('node_modules/react') || id.includes('zustand')) return 'vendor-ui'
        },
      },
    },
  },
})
