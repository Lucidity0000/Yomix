// MV3 permits packaged workers only. Wllama normally assembles its main worker
// as a Blob at runtime. Assemble the same single-threaded CPU worker at build
// time using the bundled, version-matched Wasm glue and package constants.
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

export async function packageWorker(outdir) {
  const source = 'node_modules/@wllama/wllama/src/'
  const generated = await readFile(source + 'workers-code/generated.ts', 'utf8')
  const code = Object.fromEntries(
    [...generated.matchAll(/^export const (\w+) = ("[^\n]+");$/gm)].map(([, name, value]) => [
      name,
      JSON.parse(value),
    ]),
  )
  const worker = await readFile(source + 'worker.ts', 'utf8')
  const jspi = worker.match(/const JSPI_STUB = `([\s\S]*?)`;/)?.[1]
  const module = await WebAssembly.compile(await readFile(join(outdir, 'wasm/wllama.wasm')))
  const glue = new TextDecoder().decode(WebAssembly.Module.customSections(module, 'wllama_js')[0])
  if (
    !jspi ||
    !glue.includes('var Module') ||
    !code.WEBGPU_POLL_PATCH_CODE ||
    !code.LLAMA_CPP_WORKER_CODE ||
    !code.RPC_TRANSPORT_WORKER_CODE
  )
    throw new Error('Unrecognized Wllama release. Review the packaged extension worker.')
  const filename = 'wllama-worker.js'
  await writeFile(
    join(outdir, filename),
    [
      'const RUN_OPTIONS={pathConfig:{"wllama.wasm":new URL("wasm/wllama.wasm",self.location.href).href},nbThread:1,compat:false}',
      code.WEBGPU_POLL_PATCH_CODE,
      'function wModuleInit(){try{Object.defineProperty(WorkerNavigator.prototype,"gpu",{get:()=>({requestAdapter:async()=>null})})}catch{}' +
        jspi +
        glue.replace('var Module', 'var ___Module') +
        ';return Module}',
      code.RPC_TRANSPORT_WORKER_CODE,
      code.LLAMA_CPP_WORKER_CODE,
    ].join(';\n\n'),
  )
  // The extension reader is built by Vite and the offscreen page by esbuild.
  // Fail packaging rather than silently ship an incompatible runtime update.
  const assets = (await readdir(join(outdir, 'assets')))
    .filter((name) => name.endsWith('.js'))
    .map((name) => join('assets', name))
  const factory = 'new Worker("./' + filename + '",{type:"module"})'
  for (const group of [['offscreen.js'], assets]) {
    let found = false
    for (const file of group) {
      const path = join(outdir, file)
      const bundle = await readFile(path, 'utf8')
      if (bundle.includes(factory)) {
        found = true
        continue
      }
      const patched = bundle.replace(
        /this\.worker=[\w$]+\([\w$]+\)(?=[,;]this\.worker\.onmessage=this\.onRecvMsg\.bind\(this\))/,
        'this.worker=' + factory,
      )
      if (patched === bundle) continue
      await writeFile(path, patched)
      found = true
    }
    if (!found) throw new Error('Unable to locate the Wllama worker factory. Rebuild the extension reader.')
  }
}
