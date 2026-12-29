// Publish the .NET shell first per README, then stamp in the current reader.
import { zipSync } from 'fflate'
import { build } from 'esbuild'
import { cp, readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const root = 'artifacts/windows'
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
await mkdir(join(root, 'tools'), { recursive: true })
for (const file of ['voxnexus.py', 'VoxNexus.md']) await cp(join('tools', file), join(root, 'tools', file))
const reader = join(root, 'reader')
await mkdir(reader, { recursive: true })
await cp('dist/yomu-extension.zip', join(reader, 'yomu-extension.zip'))
const index = await readFile('artifacts/Yomu.html', 'utf8')
assert(
  index.includes('yomu-selection') && index.includes('yomu.local'),
  'Run npm run build to refresh the desktop reader integration',
)
await writeFile(
  join(reader, 'index.html'),
  index.replace('</body>', '<script defer src="./bridge.js"></script></body>'),
)
await build({
  entryPoints: ['windows/bridge.ts'],
  outfile: join(reader, 'bridge.js'),
  target: 'chrome111',
  bundle: true,
  format: 'iife',
  minify: true,
  legalComments: 'eof',
})
if (process.argv.includes('--reader-only')) process.exit(0)
const contents = {}
for (const f of await readdir(root, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue
  const path = join(f.parentPath, f.name)
  const name = relative(root, path).replaceAll('\\', '/')
  assert(!/\.(p12|pem|key|pfx|log|db|pdb|env)$/i.test(name))
  if (name.endsWith('.xml')) continue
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
])
  assert(file in contents, file)
assert.equal(contents['Yomu.exe'].subarray(0, 2).toString(), 'MZ')
const archive = zipSync(contents, { level: 5 })
const output = 'artifacts/Yomu-Desktop-x64.zip'
await writeFile(output, archive)
console.log(output, (archive.length / 1048576).toFixed(1), 'MiB', Object.keys(contents).length, 'files')
