import { metricNumber } from 'utils/metricStatus'
import { call, endpoint } from '../compute/schedule'

export const path = (cluster, section = 'overview') =>
  `/operations/${cluster}/${section}`
export const diagnosticPath = (cluster, ns, name) =>
  `${path(cluster, 'pods')}?pod=${encodeURIComponent(`${ns}/${name}`)}`
export function errorText(e) {
  if (+e?.code === 403 || +e?.status === 403)
    return '当前账号没有操作权限，请检查集群授权'
  if (+e?.code === 429 || +e?.status === 429)
    return '驱逐受限，请检查 Pod 中断预算和可用副本'
  return e?.message || '请求失败，请检查集群连接与访问权限'
}
export const percent = (n, total) =>
  total > 0 && Number.isFinite(n) ? Math.round((n / total) * 100) : null
export const display = n => (n == null ? '—' : `${n}%`)
export const cpu = n => `${Number((n / 1000).toFixed(3))} 核`
export const memory = n =>
  n < 1073741824
    ? `${Math.round(n / 1048576)} MiB`
    : `${Number((n / 1073741824).toFixed(2))} GiB`
export function series(data) {
  const points = {}
  ;(data?.results || []).forEach(s => {
    if (s.error || s.status === 'error' || !s.metric_name) return
    ;(s.data?.result || []).forEach(r => {
      const key = r.metric?.node || 'cluster'
      if (!points[key]) points[key] = {}
      points[key][s.metric_name.replace(/^(cluster|node)_/, '')] = (
        r.values || [r.value]
      )
        .filter(
          v => v && metricNumber(v[1]) !== null && metricNumber(v[0]) !== null
        )
        .map(([t, v]) => [
          t,
          Number(v) * (s.metric_name.endsWith('_utilisation') ? 100 : 1),
        ])
    })
  })
  return points
}
export function suggestions(n, metrics) {
  const out = []
  for (const [key, label] of [
    ['cpu', 'CPU'],
    ['memory', '内存'],
  ]) {
    const requested = percent(n.requested[key], n.capacity[key])
    const used = metrics?.[`${key}_utilisation`]?.[0]?.[1]
    if (requested >= 90)
      out.push(`${label} 申请已达 ${requested}%，建议评估迁移或扩容`)
    if (used >= 85) out.push(`${label} 使用率高，请核对峰值`)
    if (requested >= 60 && used != null && used < requested / 3)
      out.push(`${label} 申请明显高于当前用量，先复核历史峰值再调整`)
    if (n.limits[key] > n.capacity[key])
      out.push(`${label} 限制总和超过可分配量，关注并发峰值`)
  }
  if (metrics?.disk_size_utilisation?.[0]?.[1] >= 85)
    out.push('磁盘使用率较高，请检查日志和镜像')
  return out
}
export const preview = (cluster, node) =>
  call('get', `${endpoint(cluster)}/maintenance/${node}`)
export function submitMaintenance(cluster, plan, action) {
  if (
    !plan?.uid ||
    !['cordon', 'resume', 'drain'].includes(action) ||
    (plan.protected && action !== 'resume') ||
    (action === 'drain' && plan.pods.some(p => !p.skip && p.block.length))
  )
    throw new Error('请重新预检节点与阻塞项')
  return call('post', `${endpoint(cluster)}/maintenance/${plan.node}`, {
    action,
    plan,
  })
}
