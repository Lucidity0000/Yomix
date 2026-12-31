import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { modelBundle, workerLifetime } from './scripts/worker-lifecycle.ts'

export default defineConfig({
  base: './',
  optimizeDeps: { exclude: ['@wllama/wllama'] },
  plugins: [
    react(),
    {
      name: 'release-model-worker-url',
      enforce: 'pre',
      transform(code, id) {
        if (modelBundle.test(id)) return workerLifetime(code)
      },
    },
  ],
  // Both the portable packager and the offline installer use one reader
  // script. Keep optional dependency imports inside that entry point.
  build: { assetsInlineLimit: 0, rolldownOptions: { output: { codeSplitting: false } } },
})
