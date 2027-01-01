import { readdir, writeFile, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile())
  .map((f) => '.' + f.parentPath.slice(4) + '/' + f.name)
  // The extension has its own installer. Fetch it only on explicit download.
  .filter((name) => name !== './yomu-extension.zip' && name !== './sw.js')
  .sort()
// The installer checks that every shell URL belongs to this exact index.
// Catch unreferenced dependency chunks during packaging instead of silently
// breaking first-run offline support.
const page = await readFile('dist/index.html', 'utf8')
const revisions = {}
for (const path of files) {
  if (/^\.\/assets\/.*\.(js|css)$/.test(path)) {
    if (!page.includes(path)) throw new Error('Unreferenced offline shell asset: ' + path)
  } else if (path !== './index.html') {
    const data = await readFile('dist' + path.slice(1))
    revisions[path] = createHash('sha256').update(data).digest('base64')
  }
}
// Keep the manifest readable and bundle the incremental verifier locally.
const result = await build({
  entryPoints: ['scripts/sw.template.js'],
  target: 'es2020',
  bundle: true,
  minify: true,
  write: false,
})
const body =
  'const assets = ' +
  JSON.stringify(files) +
  '\n' +
  'const revisions = ' +
  JSON.stringify(revisions) +
  '\n;' +
  result.outputFiles[0].text
const version = createHash('sha256').update(body)
for (const path of files) if (!(path in revisions)) version.update(await readFile('dist' + path.slice(1)))
const output = "const version = 'yomu-" + version.digest('hex').slice(0, 15) + "'\n" + body
if (process.argv.includes('--verify')) {
  if (output !== (await readFile('dist/sw.js', 'utf8'))) throw new Error('Outdated offline worker')
} else await writeFile('dist/sw.js', output)
