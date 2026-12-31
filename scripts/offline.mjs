import { readdir, writeFile, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile())
  .map((f) => '.' + f.parentPath.slice(4) + '/' + f.name)
  // The extension has its own installer. Fetch it only on explicit download.
  .filter((name) => name !== './yomu-extension.zip' && name !== './sw.js')
const template = await readFile('scripts/sw.template.js', 'utf8')
const version = createHash('sha256').update(template)
for (const path of files) version.update(await readFile('dist' + path.slice(1)))
await writeFile(
  'dist/sw.js',
  template
    .replace('__VERSION__', version.digest('hex').slice(0, 15))
    .replace('__FILES__', JSON.stringify(files)),
)
