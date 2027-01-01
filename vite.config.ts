import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { modelBundle, workerLifetime } from './scripts/worker-lifecycle.ts'

export default defineConfig({
  base: './',
  optimizeDeps: { exclude: ['@wllama/wllama', 'unzipit'] },
  plugins: [
    react(),
    {
      name: 'release-model-worker-url',
      enforce: 'pre',
      transform(code, id) {
        if (modelBundle.test(id)) return workerLifetime(code)
      },
    },
    {
      // Scope raw deflate compatibility to the ZIP reader. PDF.js and the
      // portable assets should still see the browser's own compression APIs.
      name: 'epub-streams',
      enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/unzipit/dist/unzipit.module.js'))
          return `import { ZipInflater as DecompressionStream } from '/src/media/ZipInflater.ts'\n${code}`
      },
    },
  ],
  // Both the portable packager and the offline installer use one reader
  // script. Keep optional dependency imports inside that entry point.
  build: { assetsInlineLimit: 0, rolldownOptions: { output: { codeSplitting: false } } },
})
