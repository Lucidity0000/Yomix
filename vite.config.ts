import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { modelBundle, workerLifetime } from './scripts/worker-lifecycle'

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
  build: { assetsInlineLimit: 0 },
})
