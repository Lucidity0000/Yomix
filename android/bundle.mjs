import { build } from 'esbuild'
const output = process.argv[2]
if (!output) throw new Error('Provide an output path')
await build({
  entryPoints: ['android/overlay.ts'],
  bundle: true,
  platform: 'browser',
  target: 'chrome111',
  format: 'iife',
  outfile: output,
  minify: true,
  legalComments: 'none',
})
