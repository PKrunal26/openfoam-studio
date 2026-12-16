// Vite build for the Classroom web app (classroom/web). Separate from the
// desktop renderer build, but shares its viewer engine through the "@" alias.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import fs from 'node:fs'

/**
 * Serve a pre-gzipped asset under its plain name, the way the classroom server
 * does. The VTK.wasm runtime is stored only as .wasm.gz — 85 MB uncompressed is
 * not something to keep two copies of.
 */
function gzippedAssets() {
  return {
    name: 'ofs-gzipped-assets',
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      const publicDir = path.resolve(__dirname, 'classroom/web/public')
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0] ?? ''
        if (!url.endsWith('.wasm')) return next()
        const file = path.join(publicDir, url.replace(/^\/+/, ''))
        if (!fs.existsSync(`${file}.gz`)) return next()
        res.setHeader('Content-Type', 'application/wasm')
        res.setHeader('Content-Encoding', 'gzip')
        fs.createReadStream(`${file}.gz`).pipe(res)
      })
    },
  }
}

export default defineConfig({
  root: path.resolve(__dirname, 'classroom/web'),
  base: '/',
  plugins: [react(), tailwindcss(), gzippedAssets()],
  resolve: {
    alias: {
      '@c': path.resolve(__dirname, 'classroom/web/src'),
      '@': path.resolve(__dirname, 'renderer'),
    },
  },
  server: {
    port: 5174,
    strictPort: true,
    proxy: { '/api': `http://localhost:${process.env.OFS_CLASSROOM_PORT ?? 8080}` },
  },
  build: {
    outDir: path.resolve(__dirname, 'classroom/web/dist'),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
})
