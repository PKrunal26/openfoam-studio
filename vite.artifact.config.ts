// Builds the read-only results artifact (renderer/artifact/) to artifact-dist/results/.
// Not part of the Electron app; see scripts/export-results-artifact.ts.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  root: path.resolve(__dirname, 'renderer/artifact'),
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(__dirname, 'renderer') } },
  build: {
    outDir: path.resolve(__dirname, 'artifact-dist/results'),
    emptyOutDir: true,
    sourcemap: false,
    // claude.ai artifacts allow scripts from the artifact's own files only.
    modulePreload: { polyfill: false },
  },
})
