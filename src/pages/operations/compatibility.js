export function capabilityError(err) {
  const code = Number(err?.status || err?.code || err?.response?.status)
  if (code === 404) return '当前集群版本未提供此接口'
  if (code === 403) return '无权查看，请联系管理员确认访问权限'
  if (
    [408, 504].includes(code) ||
    err?.name === 'AbortError' ||
    /timeout|超时/i.test(err?.message || '')
  )
    return '请求超时，请检查集群连接后重试'
  return ''
}

export function fromSnapshot(data) {
  const { nodes, pods, components, total } = data
  if (
    !Array.isArray(nodes) ||
    !Array.isArray(pods) ||
    !components ||
    (!data.health?.pods &&
      (total == null ? !pods.length : total !== pods.length))
  )
    throw new Error('旧版快照缺少完整明细，无法核对就绪统计，请刷新重试')
  const pair = (list, ready) => ({
    ready: list.filter(ready).length,
    total: list.length,
  })
  const retained = pods.filter(p => p.phase !== 'Succeeded')
  const live = retained.filter(p => p.state !== 'Terminating')
  const active = live.filter(p => p.phase !== 'Failed')
  return {
    ...data,
    derived: true,
    health: {
      nodes: pair(nodes, n => n.ready === true),
      pods: pair(active, p => p.state === 'Ready'),
      components: pair(Object.values(components), p => p[0] === p[1]),
      terminating: retained.length - live.length,
      failed: live.length - active.length,
      ...data.health,
    },
  }
}

export async function readOverview(fetchData) {
  const summary = await fetchData(true)
  if (
    summary.health?.nodes &&
    summary.health?.pods &&
    summary.health?.components
  )
    return summary
  return fromSnapshot(summary.health?.pods ? summary : await fetchData(false))
}

export function syncText(sync, data) {
  if (!sync) return '无法读取'
  if (sync.generation !== sync.observedGeneration) return '等待同步'
  const record = sync.clusters?.find(c => c.name === data.name)
  if (!record) return '未上报'
  if (record.status === 'ManagedLabelFalse' && data.isHost) return '本地保留'
  return record.status || '未报错'
}
