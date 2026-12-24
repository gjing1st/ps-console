export const scopes = {
  unready: '当前未就绪',
  active: '活跃 Pod',
  terminating: '正在终止',
  restarts: '累计重启 ≥ 5 次',
  attention: '异常与近期重启',
  all: '全部留存（不含已成功）',
}

export function podMatches(p, scope) {
  if (p.phase === 'Succeeded') return false
  const terminating = p.state === 'Terminating'
  const active = !terminating && p.phase !== 'Failed'
  switch (scope) {
    case 'active':
      return active
    case 'unready':
      return active && p.state !== 'Ready'
    case 'failed':
      return !terminating && p.phase === 'Failed'
    case 'terminating':
      return terminating
    case 'restarts':
      return p.restarts >= 5
    case 'attention':
      return p.state !== 'Ready' || p.recent >= 5 || p.oom
    default:
      return true
  }
}

export function podCounts({ pods, health, total }) {
  const count = key => pods.filter(p => podMatches(p, key)).length
  const failed = health?.failed ?? count('failed')
  const terminating = health?.terminating ?? count('terminating')
  const active =
    health?.pods?.total ??
    (total == null ? count('active') : total - failed - terminating)
  const ready = health?.pods?.ready ?? active - count('unready')
  return { active, ready, unready: active - ready, terminating, failed }
}

export function nodeMatches(n, scope) {
  if (scope === 'cordoned') return !!n.cordoned
  if (scope === 'unready') return !n.ready
  return true
}

export function readinessAge(objects, time) {
  const times = objects
    .filter(p => p.sinceSource === 'readyTransition' && p.since > 0)
    .map(p => p.since)
  const end = Date.parse(time) / 1000
  if (!times.length || !Number.isFinite(end) || Math.min(...times) > end) {
    const p = objects.length === 1 && objects[0]
    return `${
      p?.sinceSource === 'created' && p.since > 0
        ? `创建于 ${new Date(p.since * 1000).toLocaleString()}，`
        : ''
    }未就绪起点未知`
  }
  const m = Math.floor((end - Math.min(...times)) / 60)
  const age =
    m >= 1440
      ? `${Math.floor(m / 1440)} 天 ${Math.floor((m % 1440) / 60)} 小时`
      : m >= 60
      ? `${Math.floor(m / 60)} 小时 ${m % 60} 分钟`
      : `${m} 分钟`
  return (objects.length > 1 ? '已知最早未就绪约 ' : '未就绪约 ') + age
}
