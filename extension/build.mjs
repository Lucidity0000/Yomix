import { copyFile, access } from 'node:fs/promises'
import { packageWorker } from './worker-assets.mjs'
import { build } from 'esbuild'

const outdir = process.argv[2] || 'dist-extension'
await Promise.all(['index.html', 'icon-192.png'].map((name) => access(outdir + '/' + name)))
for (const file of ['manifest.json', 'popup.html', 'popup.css', 'offscreen.html']) {
  await copyFile('extension/' + file, outdir + '/' + file)
}
await build({
  entryPoints: [
    'extension/worker.ts',
    'extension/popup.ts',
    'extension/content.ts',
    'extension/offscreen.ts',
  ],
  outdir,
  target: 'chrome111',
  platform: 'browser',
  bundle: true,
  format: 'iife',
  minify: true,
  legalComments: 'eof',
  loader: { '.css': 'text' },
})
await packageWorker(outdir)
console.log('Yomu extension built in ' + outdir)
