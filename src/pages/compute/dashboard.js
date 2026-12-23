import { totals, assignmentID, processCount } from './data'

const fields = [
  'utilization',
  'temperature',
  'power_watts',
  'memory_used_bytes',
  'memory_total_bytes',
]
const sum = (cards, key) => cards.reduce((v, c) => v + c[key], 0)

export function liveActivity(cards) {
  const measured = cards.filter(c => Number.isFinite(c.utilization))
  const running = measured.filter(c => c.utilization > 0).length
  const counts = cards.map(processCount).filter(Number.isFinite)
  return {
    running,
    measured: measured.length,
    rate: measured.length ? (100 * running) / measured.length : null,
    processes: counts.filter(count => count > 0).length,
    without: counts.filter(count => count === 0).length,
    reported: counts.length,
  }
}

export function metrics(cards, expected = cards.length) {
  const valid = key => cards.filter(c => Number.isFinite(c[key]))
  const busy = valid('utilization')
  const temperatures = valid('temperature')
  const power = valid('power_watts')
  const memory = cards.filter(
    c =>
      c.memory_total_bytes > 0 &&
      c.memory_used_bytes >= 0 &&
      c.memory_used_bytes <= c.memory_total_bytes
  )
  const used = sum(memory, 'memory_used_bytes')
  const total = sum(memory, 'memory_total_bytes')
  return {
    utilization: busy.length ? sum(busy, 'utilization') / busy.length : null,
    samples: busy.length,
    temperature: temperatures.length
      ? Math.max(...temperatures.map(c => c.temperature))
      : null,
    power:
      power.length && power.length === expected
        ? sum(power, 'power_watts')
        : null,
    used,
    total,
    measured: memory.length,
    memory: total ? (100 * used) / total : null,
  }
}

export function byKind(nodes, kind) {
  return nodes
    .map(n => {
      const resources = n.resources.filter(r => r.kind === kind)
      const devices = n.cards.filter(c => c.kind === kind)
      const cards = devices.filter(c => !c.partition)
      const detected = cards.map(c => c.model).filter(Boolean)
      const labels = (n.deviceLabels || [])
        .filter(([type]) => type === kind)
        .map(([, model]) => model)
      const models = [...new Set(detected.length ? detected : labels)].sort()
      const whole = resources.filter(r => !r.partitioned)
      const counts = totals(whole)
      const expected = Math.max(counts.capacity, cards.length)
      const usage = metrics(cards, expected)
      return {
        ...n,
        resources,
        cards,
        models: models.join(' / '),
        expected,
        usage,
        present: !!(resources.length || devices.length || labels.length),
        check:
          whole.length > 0 &&
          !resources.some(r => r.allocated) &&
          usage.used >= 1073741824,
      }
    })
    .filter(n => n.present)
}

export function distribution(nodes) {
  const groups = new Map()
  nodes.forEach(n =>
    n.resources.forEach(r => {
      const model = n.models || '型号未知'
      const key = JSON.stringify([r.resource, model, !!r.partitioned])
      if (!groups.has(key))
        groups.set(key, {
          key,
          model,
          resource: r.resource,
          partitioned: r.partitioned,
          names: new Set(),
          items: [],
          memory: 0,
          complete: true,
        })
      const g = groups.get(key)
      g.names.add(n.name)
      g.items.push(r)
      // Device metrics have no resource key. Do not attribute the same memory to several resources.
      if (
        r.partitioned ||
        n.resources.filter(x => !x.partitioned).length !== 1 ||
        n.usage.measured !== n.expected ||
        !n.usage.total
      )
        g.complete = false
      else g.memory += n.usage.total
    })
  )
  return [...groups.values()].map(g => ({ ...g, ...totals(g.items) }))
}

export function historyPoints(cards, start, end, step) {
  const points = new Map()
  for (let t = start; t <= end; t += step) points.set(t, [])
  cards
    .filter(c => !c.partition)
    .forEach(card => {
      const samples = new Map()
      fields.forEach(key =>
        (card[key] || []).forEach(([time, value]) => {
          if (value == null || value === '' || !Number.isFinite(Number(value)))
            return
          if (!samples.has(time)) samples.set(time, {})
          samples.get(time)[key] = Number(value)
        })
      )
      samples.forEach((sample, t) => {
        if (!points.has(t)) points.set(t, [])
        points.get(t).push(sample)
      })
    })
  return [...points]
    .sort(([a], [b]) => a - b)
    .map(([time, samples]) => ({ time, ...metrics(samples) }))
}

// Window values use the same cluster averages as the trend line.
export function activity(nodes, history, points, start, end, step) {
  const values = points.map(p => p.utilization).filter(Number.isFinite)
  const mean = values.length
    ? values.reduce((a, b) => a + b, 0) / values.length
    : null
  const peak = values.length ? Math.max(...values) : null
  const series = new Map(history.map(c => [c.id, c]))
  let active = 0
  let low = 0
  let covered = 0
  let idle = 0
  let complete = 0
  const idleCards = []
  const pending = []
  const expected = (end - start) / step + 1
  nodes.forEach(node => {
    const zero = []
    node.cards.forEach(card => {
      const row = series.get(card.id)
      if (!row || row.uuid !== card.uuid || card.partition) return
      const samples = new Map()
      for (const [t, v] of row.utilization || []) {
        if (
          t >= start &&
          t <= end &&
          v != null &&
          v !== '' &&
          +v >= 0 &&
          +v <= 100
        )
          samples.set(t, +v)
      }
      // Older API servers return the full series. New ones send window totals.
      const count = row.count ?? samples.size
      if (count < expected * 0.9 || !(row.last ?? samples.has(end))) return
      const total =
        row.total ?? [...samples.values()].reduce((a, b) => a + b, 0)
      covered++
      if (count === expected && Number.isFinite(card.utilization)) complete++
      if (total > 0) {
        active++
        if (total / count < 10) low++
      } else if (count === expected && card.utilization === 0) {
        zero.push(card)
      }
    })
    if (!zero.length) return
    const [r] = node.resources
    if (node.resources.length === 1 && !r.partitioned && r.allocated === 0)
      return
    // Only a complete, exclusive, fully allocated node determines the
    // intersection without an individual Kubelet mapping.
    if (
      node.resources.length === 1 &&
      r.capacityInfo &&
      !r.partitioned &&
      r.allocatable === node.cards.length &&
      r.allocated === r.allocatable &&
      r.resource === 'huawei.com/npu'
    ) {
      idle += zero.length
      idleCards.push(...zero)
    } else {
      pending.push({ node: node.name, ids: zero.map(assignmentID) })
    }
  })
  return {
    mean,
    peak,
    active,
    low,
    covered,
    complete,
    idle,
    idleCards,
    pending,
  }
}

export function allocatedZeros(ids, report) {
  if (
    !report ||
    report.ascendConflict ||
    ids.some(
      id =>
        !id ||
        report.npu?.[id]?.conflict ||
        (!report.kubelet && !report.npu?.[id]?.verified)
    )
  )
    return null
  const assigned = new Set(
    (report.allocations || [])
      .filter(a => !a.waiting)
      .map(a => a.deviceID || a.uuid)
  )
  return ids.filter(id => assigned.has(id)).length
}
