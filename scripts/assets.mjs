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
// Tesseract.js 7.0 loads Lang.data correctly but initialize() passes those
// bytes as filenames. Pass just the already loaded language codes to Init.
const languageCodes = `
self.addEventListener('message', ({data})=>{
  if (data.action==='initialize' && Array.isArray(data.payload.langs))
    data.payload.langs=data.payload.langs.map(l=>typeof l==='string'? l : l.code)
})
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
await writeFile('public/ocr/read.js', languageCodes + core + '\n;' + workerCore + worker)
await copyFile(root + '@wllama/wllama/esm/wasm/wllama.wasm', 'public/wasm/wllama.wasm')
// Keep PDF parsing out of the main bundle and use a local, version-matched worker.
for (const name of ['pdf', 'pdf.worker'])
  await copyFile(root + 'pdfjs-dist/legacy/build/' + name + '.min.mjs', 'public/ocr/' + name + '.js')
