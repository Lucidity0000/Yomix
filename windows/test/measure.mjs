// Read-only Windows collector. No files, process names, paths, absolute times,
// PIDs or command lines are written to the report. See ../README.md.
import { spawnSync } from 'node:child_process'
import { summarize } from './metrics.mjs'

const args = process.argv.slice(2)
if (!args.length) {
  console.log('SKIP — start Yomu on Windows and pass --seconds 60 to sample it.')
  process.exit(0)
}
if (
  args.length !== 2 ||
  args[0] !== '--seconds' ||
  !/^\d{1,4}$/.test(args[1]) ||
  +args[1] < 1 ||
  +args[1] > 3600
) {
  console.error('Expected --seconds followed by a whole number from 1 to 3600.')
  process.exit(2)
}
if (process.platform !== 'win32') {
  console.error('This collector requires Windows. No samples taken.')
  process.exit(2)
}
const seconds = Number(args[1])
// Use one Windows PowerShell process and a monotonic clock. Query only the
// reader and its current descendants, one tree level at a time. A detached
// WebView belonging to another app is never selected by its executable name.
const script = String.raw`
$ErrorActionPreference = 'Stop'
$session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
$fields = 'ProcessId','ParentProcessId','CreationDate','KernelModeTime','UserModeTime','WorkingSetSize'
$identities = @{}
$timer = New-Object System.Diagnostics.Stopwatch
$end = ${seconds * 1000}
do {
  $level = @(Get-CimInstance -ClassName Win32_Process -Property $fields -Filter "SessionId=$session AND Name='Yomu.exe'")
  if ($level.Count -ne 1) { throw 'Expected one reader' }
  $seen = @{}
  $rows = @()
  while ($level.Count -gt 0) {
    $parents = @()
    foreach ($proc in $level) {
      $number = [int]$proc.ProcessId
      $parent = [int]$proc.ParentProcessId
      if ($seen.ContainsKey($number)) { continue }
      $birth = $proc.CreationDate.ToUniversalTime().Ticks
      if ($seen.ContainsKey($parent) -and $birth -lt $seen[$parent]) { continue }
      $seen[$number] = $birth
      $token = "$number/$birth"
      if (!$identities.ContainsKey($token)) { $identities[$token] = $identities.Count }
      if ($rows.Count -eq 0 -and $identities[$token] -ne 0) { throw 'Reader restarted' }
      if (($null -eq $proc.KernelModeTime) -or ($null -eq $proc.UserModeTime) -or ($null -eq $proc.WorkingSetSize)) {
        throw 'Unavailable counters'
      }
      $rows += [pscustomobject]@{
        id = $identities[$token]
        working = [long]$proc.WorkingSetSize
        cpuMs = ([double]$proc.KernelModeTime + [double]$proc.UserModeTime) / 10000
      }
      $parents += "ParentProcessId=$number"
    }
    if (!$parents.Count) { break }
    $filter = "SessionId=$session AND (" + ($parents -join ' OR ') + ")"
    $level = @(Get-CimInstance -ClassName Win32_Process -Property $fields -Filter $filter)
  }
  $elapsed = $timer.ElapsedMilliseconds
  if (!$timer.IsRunning) { $timer.Start() }
  [pscustomobject]@{ ms=$elapsed; rows=$rows } | ConvertTo-Json -Depth 4 -Compress
  if ($elapsed -ge $end) { break }
  $next = 1000 * (1 + [math]::Floor($elapsed / 1000))
  $remaining = $next - $timer.ElapsedMilliseconds
  if ($remaining -gt 0) { Start-Sleep -Milliseconds $remaining }
} while ($true)
`
try {
  const child = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: (seconds + 60) * 1000,
    maxBuffer: 32 * 1024 * 1024,
  })
  if (child.status !== 0) throw new Error('Sampling failed')
  const frames = child.stdout
    .trim()
    .split(/\r?\n/)
    .map((row) => JSON.parse(row))
  console.log(JSON.stringify(summarize(frames, seconds), null, 2))
} catch {
  console.error(
    'No report. Keep one Yomu.exe running in this session throughout the run and check Windows PowerShell and local CIM access.',
  )
  process.exitCode = 1
}
