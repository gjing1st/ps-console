const GiB = 1024 ** 3

export function attachCapacity(nodes, report) {
  const rows = new Map(
    (report?.items || []).map(r => [`${r.node}/${r.resource}`, r])
  )
  return nodes.map(n => {
    const resources = n.resources.map(r => {
      const row = rows.get(`${n.name}/${r.resource}`)
      if (
        !row ||
        (row.pool !== n.pool && (row.pool || n.pool)) ||
        row.total !== r.allocatable ||
        r.partitioned
      )
        return r
      return { ...r, allocated: row.allocated, capacityInfo: row }
    })
    const title = resources.find(r => r.capacityInfo?.poolTitle)?.capacityInfo
      .poolTitle
    return {
      ...n,
      resources,
      poolLabel: title ? `${title}（${n.pool}）` : n.pool || '未加入资源池',
    }
  })
}

export function capacityBreakdown(resources) {
  const rows = resources.filter(r => !r.partitioned).map(r => r.capacityInfo)
  if (
    !rows.length ||
    rows.some(
      r => !r || !Number.isFinite(r.remaining) || !Number.isFinite(r.eligible)
    )
  )
    return null
  let unpooled = 0
  let restricted = 0
  let eligible = 0
  let single = 0
  for (const row of rows) {
    if (!row.pool) {
      unpooled += row.remaining
    } else {
      restricted += row.remaining - row.eligible
      eligible += row.eligible
      if (row.eligible > 0)
        single =
          single == null || !Number.isFinite(row.singlePodMax)
            ? null
            : Math.max(single, row.singlePodMax)
    }
  }
  return { unpooled, restricted, eligible, single }
}

export function estimate(n) {
  const rs = n.resources.filter(r => !r.partitioned)
  if (!rs.length || rs.some(r => !r.capacityInfo))
    return { value: null, reason: '未获取整卡调度信息' }
  const free = rs.reduce((sum, r) => sum + r.capacityInfo.eligible, 0)
  const reasons = [...new Set(rs.flatMap(r => r.capacityInfo.reasons))]
  if (!free) return { value: 0, reason: reasons.join('、') || '整卡已分配完毕' }
  if (!n.pool) return { value: 0, reason: '未加入资源池' }
  return { value: free, reason: reasons.join('、') }
}

export function classify(card, history, end) {
  const missing = { label: '样本不足', avg: null }
  if (
    !history ||
    card.partition ||
    ((card.uuid || history.uuid) && card.uuid !== history.uuid)
  )
    return missing
  const bins = new Map()
  for (const [t, v] of history.utilization || []) {
    if (
      t <= end &&
      t > end - 1800 &&
      v != null &&
      v !== '' &&
      Number(v) >= 0 &&
      Number(v) <= 100
    )
      bins.set(Math.floor((end - t) / 60), Number(v))
  }
  if (bins.size < 27 || !bins.has(0)) return missing
  const values = [...bins.values()]
  const avg = values.reduce((s, v) => s + v, 0) / values.length
  const zero = values.every(v => v === 0)
  let label = '正常使用'
  if (zero)
    label =
      card.memory_used_bytes == null
        ? '无计算采样活动'
        : card.memory_used_bytes >= GiB
        ? '无计算，有显存占用'
        : '疑似空闲'
  else if (avg < 10) label = '低利用率'
  return { label, avg, attention: zero || avg < 10 }
}

export const status = {
  Pending: '等待调度',
  Running: '运行中',
  Terminating: '释放中',
  PodInitializing: '初始化中',
  ContainerCreating: '创建容器中',
  ImagePullBackOff: '镜像拉取退避',
  ErrImagePull: '镜像拉取失败',
  CrashLoopBackOff: '反复重启',
  CreateContainerConfigError: '容器配置错误',
  CreateContainerError: '容器创建失败',
  OOMKilled: '内存超限',
  Unknown: '状态未知',
  Error: '运行异常',
  Completed: '已完成',
}
export function duration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  return seconds < 60
    ? `${seconds} 秒`
    : seconds < 3600
    ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
    : `${Math.floor(seconds / 3600)} 小时 ${Math.floor(
        (seconds % 3600) / 60
      )} 分`
}
