import { readdir, writeFile, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile())
  .map((f) => '.' + f.parentPath.slice(4) + '/' + f.name)
  // The extension has its own installer. Fetch it only on explicit download.
  .filter((name) => name !== './yomu-extension.zip' && name !== './sw.js')
// The installer checks that every shell URL belongs to this exact index.
// Catch unreferenced dependency chunks during packaging instead of silently
// breaking first-run offline support.
const page = await readFile('dist/index.html', 'utf8')
for (const path of files)
  if (/^\.\/assets\/.*\.(js|css)$/.test(path) && !page.includes(path))
    throw new Error('Unreferenced offline shell asset: ' + path)
const template = await readFile('scripts/sw.template.js', 'utf8')
const version = createHash('sha256').update(template)
for (const path of files) version.update(await readFile('dist' + path.slice(1)))
await writeFile(
  'dist/sw.js',
  template
    .replace('__VERSION__', version.digest('hex').slice(0, 15))
    .replace('__FILES__', JSON.stringify(files)),
)
