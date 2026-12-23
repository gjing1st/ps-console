export const resources = [
  ['cpu', 'CPU', 'cpu_usage', 'cpu_total'],
  ['memory', '内存', 'memory_usage_wo_cache', 'memory_total'],
  ['disk_size', '磁盘', 'disk_size_usage', 'disk_size_capacity'],
]

export function formatAmount(key, value, reference = value) {
  if (!Number.isFinite(value)) return '—'
  if (key === 'pod') return String(value)
  if (key === 'cpu') return `${Number(value.toFixed(3))} 核`
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  let i = 0
  while (reference >= 1024 ** (i + 1) && i < units.length - 1) i++
  const n = value / 1024 ** i
  return `${n > 0 && n < 0.01 ? '<0.01' : Number(n.toFixed(2))} ${units[i]}`
}

export function rateLabel(n) {
  if (!Number.isFinite(n)) return '—'
  if (n > 0 && n < 0.01) return '<0.01%'
  return n > 0 && n < 10 ? `${n.toFixed(2)}%` : `${Math.round(n)}%`
}

// Pair only samples collected at the same time. A capacity change must
// not be applied retroactively to earlier points in the chart.
export function historyPoints(data, used, total) {
  const capacity = new Map(data?.[total] || [])
  return (data?.[used] || []).reduce((list, [time, value]) => {
    const size = capacity.get(time)
    if (size > 0 && value >= 0)
      list.push({ time, value, size, rate: (value * 100) / size })
    return list
  }, [])
}
