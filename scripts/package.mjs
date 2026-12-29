import { cp, rm, readFile, writeFile } from 'node:fs/promises'
const libraries = [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource-variable/dm-sans',
  '@fontsource/lora',
]
const notices = []
for (const lib of libraries) {
  const root = 'node_modules/' + lib + '/'
  const version = JSON.parse(await readFile(root + 'package.json', 'utf8')).version
  notices.push(lib + ' ' + version + '\n' + (await readFile(root + 'LICENSE', 'utf8')))
}
await writeFile('dist/NOTICES.txt', notices.join('\n\n'))
await rm('dist-extension', { recursive: true, force: true })
await cp('dist', 'dist-extension', { recursive: true })
await cp('extension/README.md', 'dist-extension/README.md')
