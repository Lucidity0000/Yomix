import { cp, rm, readFile, writeFile } from 'node:fs/promises'
const libraries = [
  'pdfjs-dist',
  'fflate',
  'unzipit',
  'hash-wasm',
  '@noble/hashes',
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource-variable/dm-sans',
  '@fontsource/lora',
]
const notices = [
  await readFile('lexicon/NOTICE.txt', 'utf8'),
  `Tesseract.js + tesseract.js-core and Tesseract eng/chi_tra OCR traineddata (tessdata_best_int), Apache 2.0. https://github.com/tesseract-ocr/tessdata_fast
` + (await readFile('node_modules/tesseract.js/LICENSE.md', 'utf8')),
  `wllama / llama.cpp (MIT) https://github.com/ngxson/wllama · https://github.com/ggml-org/llama.cpp
Copyright (c) 2023-2026 The llama.cpp Authors
` + (await readFile('node_modules/@wllama/wllama/LICENCE', 'utf8')),
]
for (const lib of libraries) {
  const root = 'node_modules/' + lib + '/'
  const version = JSON.parse(await readFile(root + 'package.json', 'utf8')).version
  notices.push(
    lib +
      ' ' +
      version +
      '\n' +
      (await readFile(root + (lib === 'unzipit' ? 'LICENSE.md' : 'LICENSE'), 'utf8')),
  )
}
await writeFile('dist/NOTICES.txt', notices.join('\n\n'))
await rm('dist-extension', { recursive: true, force: true })
await cp('dist', 'dist-extension', { recursive: true })
await cp('extension/README.md', 'dist-extension/README.md')
