export function incidents(data) {
  const map = new Map()
  const pods = new Map(data.pods.map(p => [`${p.namespace}/${p.name}`, p]))
  const nodes = new Set(data.nodes.map(n => n.name))
  data.items.forEach(i => {
    const p = pods.get(i.target)
    if (p?.phase === 'Failed' || i.check === '已暂停调度') return
    const target = p?.owner ? `${p.namespace}/${p.owner}` : i.target
    const key = p ? `${target}|${p.state}` : `${target}|${i.check}|${i.detail}`
    if (!map.has(key))
      map.set(key, {
        ...i,
        key,
        target,
        objects: [],
        node: nodes.has(target),
        since: p?.since,
      })
    const entry = map.get(key)
    if (i.level === 'error') entry.level = 'error'
    if (!entry.check.split('、').includes(i.check)) {
      entry.check += `、${i.check}`
      entry.detail += ` · ${i.detail}`
      entry.advice = [entry.advice, i.advice].filter(Boolean).join('；')
    }
    if (p && !entry.objects.includes(p)) entry.objects.push(p)
    if (p?.since && p.since < entry.since) entry.since = p.since
  })
  return [...map.values()].sort(
    (a, b) =>
      Number(b.level === 'error') - Number(a.level === 'error') ||
      b.objects.length - a.objects.length ||
      a.key.localeCompare(b.key)
  )
}
export function forecast(values, now) {
  const valid = (values || []).filter(
    ([t, v]) => t >= now - 7 * 86400 && t <= now && v >= 0 && v <= 100
  )
  if (valid.length < 24 || now - valid[valid.length - 1][0] > 14400) return null
  const origin = valid[0][0]
  if (valid[valid.length - 1][0] - origin < 5 * 86400) return null
  let x = 0
  let y = 0
  let xx = 0
  let xy = 0
  valid.forEach(([t, v]) => {
    const d = (t - origin) / 86400
    x += d
    y += v
    xx += d * d
    xy += d * v
  })
  const slope = (xy - (x * y) / valid.length) / (xx - (x * x) / valid.length)
  return slope > 0.05
    ? Math.ceil((100 - valid[valid.length - 1][1]) / slope)
    : Infinity
}
export function timeline(data) {
  const now = Date.parse(data.time) / 1000
  const bins = Array.from({ length: 12 }, (_, i) => ({
    at: now - (12 - i) * 7200,
    added: 0,
    recovered: 0,
  }))
  function count(t, k) {
    const i = Math.floor((t - now) / 7200) + 12
    if (t && t <= now && i >= 0) bins[Math.min(i, 11)][k]++
  }
  data.pods
    .filter(
      p =>
        p.phase !== 'Failed' && p.state !== 'Ready' && p.state !== 'Terminating'
    )
    .forEach(p => count(p.since, 'added'))
  ;(data.resolved || []).forEach(r => {
    count(r.since, 'added')
    count(r.at, 'recovered')
  })
  return bins
}
