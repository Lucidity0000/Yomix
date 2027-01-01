// Publish the .NET shell first per README, then stamp in the current reader.
import { zipSync } from 'fflate'
import { build } from 'esbuild'
import { cp, readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { optionalFiles } from '../scripts/reader-assets.mjs'

const root = 'artifacts/windows'
const version = '4.0.2'
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const dependencies = JSON.parse(await readFile(join(root, 'Yomu.deps.json'), 'utf8'))
const targets = dependencies.targets[dependencies.runtimeTarget.name]
assert(targets['Yomu/' + version], 'Publish the current Windows desktop shell first')
assert(dependencies.runtimeTarget.name.endsWith('/win-x64'))
const nuget =
  process.env.NUGET_PACKAGES ||
  (existsSync('artifacts/dotnet-packages')
    ? 'artifacts/dotnet-packages'
    : join(homedir(), '.nuget', 'packages'))
const runtime = JSON.parse(await readFile(join(root, 'Yomu.runtimeconfig.json'), 'utf8')).runtimeOptions
  .includedFrameworks
const sdk = JSON.parse(await readFile('windows/packages.lock.json', 'utf8')).dependencies[
  'net10.0-windows7.0'
]['Microsoft.Web.WebView2'].resolved
const licenses = [
  ['microsoft.web.webview2', sdk, 'LICENSE.txt', 'NOTICE.txt'],
  ...runtime.map(({ name, version }) => [
    name.toLowerCase() + '.runtime.win-x64',
    version,
    ...(name === 'Microsoft.NETCore.App' ? ['LICENSE.TXT', 'THIRD-PARTY-NOTICES.TXT'] : ['LICENSE']),
  ]),
]
await mkdir(join(root, 'licenses'), { recursive: true })
for (const [name, version, ...files] of licenses) {
  for (const file of files)
    await cp(join(nuget, name, version, file), join(root, 'licenses', name + '-' + file))
}
await cp('dist/NOTICES.txt', join(root, 'licenses', 'reader.txt'))
await cp('windows/README.md', join(root, 'Read me.txt'))
await cp('MODELS.md', join(root, 'Translation guide.md'))
await cp('SYNC.md', join(root, 'SYNC.md'))
await cp('MEDIA.md', join(root, 'MEDIA.md'))
await cp('scripts/sync-relay.mjs', join(root, 'scripts/sync-relay.mjs'))
await mkdir(join(root, 'tools'), { recursive: true })
for (const file of ['voxnexus.py', 'VoxNexus.md']) await cp(join('tools', file), join(root, 'tools', file))
const reader = join(root, 'reader')
await mkdir(reader, { recursive: true })
await cp('dist/yomu-extension.zip', join(reader, 'yomu-extension.zip'))
// Keep optional workers and model assets out of the startup document. All
// requests stay on the same yomu.local WebView2 virtual host.
for (const file of optionalFiles) await cp(join('dist', file), join(reader, file))
const index = await readFile('artifacts/reader-shell.html', 'utf8')
assert(
  !index.includes('id="pack-') &&
    index.includes('yomu-selection') &&
    index.includes('yomu.local') &&
    index.includes('yomuLocalCheck') &&
    index.includes('yomuDesktopTools'),
  'Run npm run build to refresh the desktop reader integration',
)
await writeFile(
  join(reader, 'index.html'),
  index.replace('</body>', '<script defer src="./bridge.js"></script></body>'),
)
const bridge = await build({
  entryPoints: ['windows/bridge.ts'],
  outfile: join(reader, 'bridge.js'),
  target: 'chrome111',
  bundle: true,
  format: 'iife',
  minify: true,
  legalComments: 'eof',
  metafile: true,
})
// The bridge must reuse the reader's dictionary, indexes and local runtime.
assert(
  !Object.keys(bridge.metafile.inputs).some((path) =>
    /src\/(dictionary|engine|lexicon|ai\/(models|local|service))\.ts$|lexicon\/data|@wllama/.test(path),
  ),
)
const files = ['index.html', 'bridge.js', 'yomu-extension.zip', ...optionalFiles]
const manifest = { version, files: {} }
for (const file of files) manifest.files[file] = hash(await readFile(join(reader, file)))
await writeFile(join(root, 'reader.sha256.json'), JSON.stringify(manifest, null, 2) + '\n')
if (process.argv.includes('--reader-only')) process.exit(0)
// Only package the published runtime and the explicit assets above. Never
// scoop up model weights, WebView profiles or stray files from an older run.
const expected = new Set([
  'Yomu.exe',
  'Yomu.deps.json',
  'Yomu.runtimeconfig.json',
  'reader.sha256.json',
  'Read me.txt',
  'Translation guide.md',
  'SYNC.md',
  'MEDIA.md',
  'scripts/sync-relay.mjs',
  'tools/voxnexus.py',
  'tools/VoxNexus.md',
  'licenses/reader.txt',
  ...files.map((file) => 'reader/' + file),
  ...licenses.flatMap(([name, , ...names]) => names.map((file) => 'licenses/' + name + '-' + file)),
])
for (const target of Object.values(targets)) {
  for (const file of [...Object.keys(target.runtime || {}), ...Object.keys(target.native || {})]) {
    expected.add(file)
    expected.add(file.split('/').at(-1))
  }
}
const contents = {}
for (const f of await readdir(root, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue
  const path = join(f.parentPath, f.name)
  const name = relative(root, path).replaceAll('\\', '/')
  if (name.endsWith('.xml')) continue
  assert(
    expected.has(name) || /^[a-z]{2}(?:-[A-Za-z]+)?\/[\w.]+\.resources\.dll$/.test(name),
    'Unexpected file in publish directory: ' + name,
  )
  contents[name] = await readFile(path)
}
for (const file of [
  'Yomu.exe',
  'Yomu.dll',
  'coreclr.dll',
  'Microsoft.Web.WebView2.Core.dll',
  'WebView2Loader.dll',
  'UIAutomationClient.dll',
  'reader/index.html',
  'reader/bridge.js',
  'reader.sha256.json',
])
  assert(file in contents, file)
assert.equal(contents['Yomu.exe'].subarray(0, 2).toString(), 'MZ')
if (process.argv.includes('--verify')) {
  console.log('Verified desktop package', version, Object.keys(contents).length, 'files')
  process.exit(0)
}
const archive = zipSync(contents, { level: 5 })
const output = 'artifacts/Yomu-Desktop-x64.zip'
await writeFile(output, archive)
await writeFile(output + '.sha256', hash(archive) + '  Yomu-Desktop-x64.zip\n')
console.log(output, (archive.length / 1048576).toFixed(1), 'MiB', Object.keys(contents).length, 'files')
