// Portable HTML embeds these files. The trusted WebView2 host can serve
// them from disk on demand, after checking each against its manifest.
export const optionalFiles = [
  'ocr/pdf.js',
  'ocr/pdf.worker.js',
  'ocr/read.js',
  'ocr/eng.bin',
  'ocr/chi_tra.bin',
  'wasm/wllama.wasm',
]
