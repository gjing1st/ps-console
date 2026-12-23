import {
  getAccelerators,
  getAcceleratorLabels,
  gpuModelMetric,
} from '../clusters/containers/Nodes/accelerators'

export function readDevices(response, history = false) {
  const devices = new Map()
  const results = response.results || []
  results.forEach(series => {
    const match = /^device_(gpu|npu)_(.+)$/.exec(series.metric_name)
    if (!match) return
    const kind = match[1].toUpperCase()
    const samples = series.data?.result || []
    samples.forEach(sample => {
      const labels = sample.metric
      const index = kind === 'GPU' ? labels.gpu : labels.id
      if (!labels.node || index == null || index === '') return
      const id = [labels.node, kind, index, labels.GPU_I_ID || ''].join('/')
      if (!devices.has(id)) {
        devices.set(id, {
          id,
          node: labels.node,
          kind,
          name: `${kind}-${index}${
            labels.GPU_I_ID ? ` · MIG ${labels.GPU_I_ID}` : ''
          }`,
          uuid: labels.UUID,
          deviceID:
            kind === 'NPU' && /^(0|[1-9]\d*)$/.test(index)
              ? `npu-${index}`
              : undefined,
          partition: Boolean(labels.GPU_I_ID),
        })
      }
      const device = devices.get(id)
      if (device.uuid && labels.UUID && device.uuid !== labels.UUID) {
        device.conflict = true
        return
      }
      device.uuid = device.uuid || labels.UUID
      device.model = labels.modelName || labels.model_name || device.model
      if (history) {
        device[match[2]] = sample.values || []
      } else {
        const raw = sample.value?.[1]
        if (raw == null || raw === '') return
        const value = Number(raw)
        if (Number.isFinite(value)) device[match[2]] = value
      }
    })
  })
  return [...devices.values()]
    .filter(d => !d.conflict)
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
}

// IDs are local to the node whose assignments were requested.
export function assignmentID(card) {
  if (card.partition) return undefined
  return card.kind === 'NPU' ? card.deviceID : card.uuid
}

// An exporter count provides no PID or process owner.
export function processCount(card) {
  return Number.isSafeInteger(card.process_count) && card.process_count >= 0
    ? card.process_count
    : null
}

export function processLabel(card) {
  const count = processCount(card)
  return count == null
    ? '进程数未采集'
    : count
    ? `${count} 个进程`
    : '未检测到进程'
}

export function processAvailable(report, card) {
  return card.kind === 'NPU' ? report?.ascend?.[card.deviceID] : report?.nvidia
}

export function computeNodes(items, devices) {
  const byNode = new Map()
  devices.forEach(device => {
    if (!byNode.has(device.node)) byNode.set(device.node, [])
    byNode.get(device.node).push(device)
  })
  return items
    .map(({ metadata, status, spec }) => {
      const name = metadata.name
      const chip = metadata.labels?.['node.kubernetes.io/npu.chip.name']
      const cards = (byNode.get(name) || []).map(card =>
        chip &&
        card.kind === 'NPU' &&
        (!card.model || card.model.startsWith(`${chip}-`))
          ? { ...card, model: chip }
          : card
      )
      const resources = getAccelerators(metadata)
      const gpuModels = cards
        .filter(card => card.kind === 'GPU' && card.model)
        .map(card => ({ metric: { node: name, modelName: card.model } }))
      const labels = getAcceleratorLabels(metadata, {
        [gpuModelMetric]: { data: { result: gpuModels } },
      }).map(item => item.label.split('='))
      const models = labels.map(([, model]) => model)
      const driver = ['major', 'minor', 'rev'].map(
        part => metadata.labels?.[`nvidia.com/cuda.driver.${part}`]
      )
      const ready = status.conditions?.some(
        c => c.type === 'Ready' && c.status === 'True'
      )
      return {
        name,
        isolated: metadata.labels?.['compute.panshu.io/isolated'] === 'true',
        uid: metadata.uid,
        version: metadata.resourceVersion,
        capacity: status.capacity || {},
        deviceLabels: labels,
        system: status.nodeInfo || {},
        taints: spec?.taints || [],
        cuda: ['major', 'minor']
          .map(k => metadata.labels?.[`nvidia.com/cuda.runtime.${k}`])
          .filter(Boolean)
          .join('.'),
        driver: driver[0] ? driver.filter(Boolean).join('.') : null,
        npuDriver: metadata.labels?.['huawei.com/driver.version'],
        arch: metadata.labels?.['kubernetes.io/arch'],
        hostname: metadata.labels?.['kubernetes.io/hostname'],
        pool: metadata.labels?.['compute.panshu.io/pool'],
        model: metadata.labels?.['compute.panshu.io/model'],
        cards,
        resources,
        ready,
        state: ready ? (spec?.unschedulable ? '已暂停调度' : '就绪') : '未就绪',
        ip: status.addresses?.find(a => a.type === 'InternalIP')?.address,
        models: [
          ...new Set([...models, ...cards.map(c => c.model).filter(Boolean)]),
        ].join(' / '),
      }
    })
    .filter(
      node =>
        node.isolated ||
        node.pool ||
        node.resources.length ||
        node.cards.length ||
        node.models
    )
}

export function totals(resources) {
  return resources.reduce(
    (sum, r) => ({
      allocated: sum.allocated + r.allocated,
      capacity: sum.capacity + r.allocatable,
      remaining: sum.remaining + Math.max(0, r.allocatable - r.allocated),
    }),
    { allocated: 0, capacity: 0, remaining: 0 }
  )
}

export function trend(device) {
  const points = new Map()
  for (const metric of [
    'utilization',
    'memory_used_bytes',
    'memory_total_bytes',
  ]) {
    for (const [time, value] of device[metric] || []) {
      if (!points.has(time)) points.set(time, { time })
      if (Number.isFinite(Number(value)))
        points.get(time)[metric] = Number(value)
    }
  }
  return [...points.values()]
    .sort((a, b) => a.time - b.time)
    .map(point => ({
      time: point.time,
      utilization: point.utilization,
      memory:
        point.memory_total_bytes && point.memory_used_bytes != null
          ? Math.round(
              (100 * point.memory_used_bytes) / point.memory_total_bytes
            )
          : null,
    }))
}
