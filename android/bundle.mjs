import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { modelBundle, workerLifetime } from '../scripts/worker-lifecycle.ts'
const output = process.argv[2]
if (!output) throw new Error('Provide an output path')
await build({
  entryPoints: ['android/overlay.ts'],
  bundle: true,
  platform: 'browser',
  target: 'chrome111',
  format: 'iife',
  outfile: output,
  plugins: [
    {
      name: 'release-model-worker-url',
      setup(build) {
        build.onLoad({ filter: modelBundle }, async ({ path }) => ({
          contents: workerLifetime(await readFile(path, 'utf8')),
        }))
      },
    },
  ],
  minify: true,
  legalComments: 'none',
})
