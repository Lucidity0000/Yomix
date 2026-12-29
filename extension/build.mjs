import { copyFile, access } from 'node:fs/promises'
import { build } from 'esbuild'

const outdir = process.argv[2] || 'dist-extension'
await Promise.all(['index.html', 'icon-192.png'].map((name) => access(outdir + '/' + name)))
for (const file of ['manifest.json', 'popup.html', 'popup.css']) {
  await copyFile('extension/' + file, outdir + '/' + file)
}
await build({
  entryPoints: ['extension/worker.ts', 'extension/popup.ts', 'extension/content.ts'],
  outdir,
  target: 'chrome111',
  platform: 'browser',
  bundle: true,
  format: 'iife',
  minify: true,
  legalComments: 'eof',
  loader: { '.css': 'text' },
})
console.log('Yomu extension built in ' + outdir)
