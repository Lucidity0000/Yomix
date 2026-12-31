// Keep the application free of CDN dependencies, including the OCR worker.
// Loading the core first makes it available without importScripts or remote code.
import { mkdir, readFile, copyFile, writeFile } from 'node:fs/promises'
const root = 'node_modules/'
await mkdir('public/ocr', { recursive: true })
await mkdir('public/wasm', { recursive: true })
for (const language of ['eng', 'chi_tra']) {
  await copyFile(
    root + '@tesseract.js-data/' + language + '/4.0.0_best_int/' + language + '.traineddata.gz',
    'public/ocr/' + language + '.bin',
  )
}
const core = await readFile(root + 'tesseract.js-core/tesseract-core-lstm.wasm.js', 'utf8')
const worker = await readFile(root + 'tesseract.js/dist/worker.min.js', 'utf8')
// Tesseract.js 7 echoes the entire language payload on success. Caching
// is disabled and each scan uses a fresh worker. Drop the already-loaded
// packs here, before postMessage would copy them back to the reader.
const acknowledgePacks = `
const reply = self.postMessage.bind(self)
self.postMessage = (message, ...args) => {
  if (message.action === 'loadLanguage' && message.status === 'resolve' && Array.isArray(message.data))
    message.data.length = 0
  reply(message, ...args)
}
`
// The legacy Chinese trained data emits explicit warnings about parameters
// unused by the LSTM engine. Preserve the messages at their actual severity.
const workerCore = `
const loadCore = TesseractCore
self.TesseractCore = options => loadCore({
  printErr: message => message.startsWith('Warning:') ? console.warn(message) : console.error(message),
  ...options
});
`
await writeFile('public/ocr/read.js', core + '\n;' + workerCore + acknowledgePacks + worker)
await copyFile(root + '@wllama/wllama/esm/wasm/wllama.wasm', 'public/wasm/wllama.wasm')
// Keep PDF parsing out of the main bundle and use a local, version-matched worker.
for (const name of ['pdf', 'pdf.worker'])
  await copyFile(root + 'pdfjs-dist/legacy/build/' + name + '.min.mjs', 'public/ocr/' + name + '.js')
