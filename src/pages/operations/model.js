import { call, core, endpoint } from '../compute/schedule'

export const marker = 'compute.panshu.io/maintenance'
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
    if (s.error) return
    ;(s.data?.result || []).forEach(r => {
      const key = r.metric?.node || 'cluster'
      if (!points[key]) points[key] = {}
      points[key][s.metric_name.replace(/^(cluster|node)_/, '')] = (
        r.values || [r.value]
      )
        .filter(
          v => v && v[1] != null && v[1] !== '' && Number.isFinite(Number(v[1]))
        )
        .map(([t, v]) => [t, Number(v) * 100])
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
const nodeUrl = (cluster, node) =>
  `api${
    globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
  }/v1/nodes/${node}`
function patch(cluster, plan, cordon, token) {
  return call('patch', nodeUrl(cluster, plan.node), {
    metadata: {
      resourceVersion: plan.version,
      uid: plan.uid,
      annotations: { [marker]: token },
    },
    spec: { unschedulable: cordon },
  })
}
export function fingerprint(p) {
  return JSON.stringify([
    p.uid,
    p.cordoned,
    p.marker,
    p.protected,
    p.pods.map(v => [v.uid, v.skip, v.block, v.notes, v.candidate]),
  ])
}
export async function maintain(
  cluster,
  plan,
  action,
  progress,
  active = () => true
) {
  function ensureActive() {
    if (!active()) throw new Error('维护页面已关闭')
  }
  if (!['drain', 'cordon', 'resume'].includes(action))
    throw new Error('未知操作')
  const now = await preview(cluster, plan.node)
  ensureActive()
  if (fingerprint(plan) !== fingerprint(now))
    throw new Error('节点或迁移条件已变化，请刷新并重新确认')
  if (action === 'resume') {
    if (!now.cordoned) throw new Error('节点已恢复调度')
    await patch(cluster, now, false, null)
    return '已恢复调度'
  }
  if (now.protected) throw new Error('不支持在此维护控制平面或 etcd 节点')
  const token = now.marker || `ops-${Date.now()}`
  const rows = now.pods.filter(p => !p.skip)
  if (action === 'drain' && rows.some(r => r.block.length))
    throw new Error('存在排空阻塞项')
  if (!now.cordoned) await patch(cluster, now, true, token)
  if (action === 'cordon') return '已进入维护模式，原有 Pod 保持运行'
  let count = 0
  try {
    const check = await preview(cluster, plan.node)
    if (
      check.uid !== now.uid ||
      check.protected ||
      !check.cordoned ||
      check.marker !== (now.cordoned ? now.marker : token) ||
      fingerprint({ ...check, cordoned: now.cordoned, marker: now.marker }) !==
        fingerprint(now)
    )
      throw new Error('维护条件已变化')
    for (const r of rows) {
      ensureActive()
      progress(
        `正在申请驱逐 ${r.namespace}/${r.name} · ${count}/${rows.length}`
      )
      const current = await call('get', nodeUrl(cluster, plan.node))
      if (
        current.metadata.uid !== now.uid ||
        !current.spec.unschedulable ||
        (current.metadata.annotations?.[marker] || '') !== check.marker
      )
        throw new Error('节点已退出维护或被替换')
      const podUrl = `${core(cluster, r.namespace)}/pods/${r.name}`
      const pod = await call('get', podUrl)
      if (pod.metadata.uid !== r.uid || pod.spec.nodeName !== plan.node)
        throw new Error('Pod 已变更，请重新预览')
      ensureActive()
      await call('post', `${podUrl}/eviction`, {
        apiVersion: 'policy/v1',
        kind: 'Eviction',
        metadata: { name: r.name, namespace: r.namespace },
        deleteOptions: { preconditions: { uid: r.uid } },
      })
      count++
    }
    return `已受理 ${count} 个驱逐请求。节点保持暂停调度，请刷新确认 Pod 终止和新副本就绪。`
  } catch (e) {
    throw new Error(
      `排空中止，已受理 ${count} 个驱逐请求。请检查节点状态，可重试或恢复调度。${errorText(
        e
      )}`
    )
  }
}
