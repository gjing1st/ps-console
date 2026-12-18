import { totals } from './data'

const fields = [
  'utilization',
  'temperature',
  'power_watts',
  'memory_used_bytes',
  'memory_total_bytes',
]
const sum = (cards, key) => cards.reduce((v, c) => v + c[key], 0)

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
