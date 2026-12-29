import { zipSync } from 'fflate'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { relative, join } from 'node:path'

const bundle = {}
const root = 'dist-extension'
for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue
  const path = join(file.parentPath, file.name)
  bundle[relative(root, path).replaceAll('\\', '/')] = await readFile(path)
}
await writeFile('dist/yomu-extension.zip', zipSync(bundle))
