// CPU time is cumulative per process. Compare only stable identities present
// at adjacent samples, so a worker exit cannot subtract another worker's CPU.
const round = (value) => Math.round(value * 100) / 100
function nearest(values, p) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.ceil(p * sorted.length) - 1]
}
export function summarize(frames, seconds) {
  if (frames.length < 2 || frames[0].ms !== 0 || frames.at(-1).ms < seconds * 1000)
    throw new Error('Incomplete run')
  const root = frames[0].rows[0]?.id
  let previous,
    last,
    cpu = 0,
    churn = 0
  const samples = []
  for (const frame of frames) {
    if (!Number.isFinite(frame.ms) || frame.ms <= last || root === undefined || frame.rows[0]?.id !== root)
      throw new Error('Invalid clock or restarted reader')
    const current = new Map()
    let bytes = 0,
      delta = 0
    for (const { id, working, cpuMs } of frame.rows) {
      if (
        current.has(id) ||
        !Number.isSafeInteger(id) ||
        !Number.isSafeInteger(working) ||
        working < 0 ||
        !Number.isFinite(cpuMs) ||
        cpuMs < 0
      )
        throw new Error('Invalid process sample')
      current.set(id, cpuMs)
      bytes += working
      if (previous?.has(id)) {
        const change = cpuMs - previous.get(id)
        if (change < 0) throw new Error('CPU counter reset')
        delta += change
      }
    }
    if (previous && (previous.size !== current.size || [...current.keys()].some((id) => !previous.has(id))))
      churn++
    samples.push({
      elapsed_ms: frame.ms,
      process_count: current.size,
      working_set_mib: round(bytes / 1048576),
      cpu_pct_one_core: previous ? round((100 * delta) / (frame.ms - last)) : null,
    })
    cpu += delta
    last = frame.ms
    previous = current
  }
  const ram = samples.map((s) => s.working_set_mib)
  return {
    instrument: 'Yomu Windows process tree v1',
    requested_seconds: seconds,
    elapsed_ms: last,
    target_interval_ms: 1000,
    intervals_with_process_changes: churn,
    peak_ram_mib: Math.max(...ram),
    median_working_set_mib: nearest(ram, 0.5),
    p95_working_set_mib: nearest(ram, 0.95),
    observed_cpu_ms: round(cpu),
    mean_cpu_pct_one_core: round((100 * cpu) / last),
    samples,
  }
}
