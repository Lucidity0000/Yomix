// Reuse the exact production code for a reader that opens from a file URL.
// Embed the JS, fonts, style and illustrations so it works from first launch.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { gzipSync } from 'node:zlib'
import { optionalFiles } from './reader-assets.mjs'

const packed = optionalFiles
  .map((path) => {
    const file = readFileSync('dist/' + path)
    // Tesseract consumes the original gzipped language packs directly.
    const data = path.endsWith('.bin') ? file : gzipSync(file)
    return `<script type="application/octet-stream" id="pack-${path}">${data.toString('base64')}</script>`
  })
  .join('')

const asset = (name, type) => 'data:' + type + ';base64,' + readFileSync('dist/' + name).toString('base64')
const icon = asset('icon.svg', 'image/svg+xml')
const cover = asset('kamakura.webp', 'image/webp')
const index = readFileSync('dist/index.html', 'utf8')
const shell = index
  .replace(/<link rel="manifest"[^>]*>/, '')
  .replace(/<link rel="stylesheet"[^>]+href="([^"]+)">/, (_, file) => {
    const css = readFileSync('dist/' + file, 'utf8').replace(
      /url\(\.\/([^)]+.woff2)\)/g,
      (_, font) => 'url(' + asset('assets/' + font, 'font/woff2') + ')',
    )
    return '<style>' + css + '</style>'
  })
  .replace(/<script type="module"[^>]+src="([^"]+)"><\/script>/, (_, file) => {
    const code = readFileSync('dist/' + file, 'utf8')
      .replace(/["'`]\.\/kamakura\.webp["'`]/g, 'yomuCover')
      .replaceAll('</script', '<\\/script')
    return '<script type="module">const yomuCover="' + cover + '";\n' + code + '</script>'
  })
  .replaceAll('./icon.svg', icon)
const standalone = shell.replace('</head>', () => packed + '</head>')
if (standalone.includes('./assets/') || standalone.includes('./kamakura.webp'))
  throw new Error('External assets remain')
mkdirSync('artifacts', { recursive: true })
writeFileSync('artifacts/reader-shell.html', shell)
writeFileSync('artifacts/Yomu.html', standalone)
const guide = `Yomu for Windows

1. Extract the ZIP to a folder you plan to keep.
2. Open Yomu.html in a current version of Chrome or Edge.
3. Choose New text to paste a passage. Auto-detect recognizes English and Traditional Chinese. A Japanese dictionary, fonts and sample stories are included.
4. Use Listen above the title for all replacements, or click a highlight and choose Pronounce for just that word. Install a local Japanese voice if prompted.
5. Open Settings → Learning → Too easy to restore items.
6. Use New text → Scan image for offline recognition. Review the result before inserting it.
7. In Vocabulary, try the searchable dictionary and import UTF-8 lesson lists under Wishlist.
8. Use Open file for books, manga and subtitles. See MEDIA.md for file support.
9. Use Collections in an explanation to organize your phrasebook. Select any expression for Translate.
10. Under Overlay settings, choose Occasional sentences to try full Japanese for this passage.
11. See Translation guide.md for optional on-device models and opt-in tutoring.

Optional browser extension

Extract yomu-extension.zip to its own folder, then follow the steps in Extension guide.md.
Use Open reader in the extension popup to share your learning history with enabled sites.

History and preferences are saved locally. File storage depends on browser settings and the file location.
Use Settings → Data & privacy → Back up to save vocabulary before moving the file.
Moving the HTML file may start a new history. The portable file and extension each have separate storage.
`
writeFileSync(
  'artifacts/Yomu-Windows.zip',
  zipSync({
    'Yomu.html': strToU8(standalone),
    'tools/voxnexus.py': readFileSync('tools/voxnexus.py'),
    'tools/VoxNexus.md': readFileSync('tools/VoxNexus.md'),
    'Read me.txt': strToU8(guide),
    'MEDIA.md': readFileSync('MEDIA.md'),
    'SYNC.md': readFileSync('SYNC.md'),
    'scripts/sync-relay.mjs': readFileSync('scripts/sync-relay.mjs'),
    'Translation guide.md': readFileSync('MODELS.md'),
    'Extension guide.md': readFileSync('extension/README.md'),
    'NOTICES.txt': readFileSync('dist/NOTICES.txt'),
    'yomu-extension.zip': readFileSync('dist/yomu-extension.zip'),
  }),
)
