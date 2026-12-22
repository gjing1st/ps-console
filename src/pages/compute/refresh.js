import { useEffect, useState } from 'react'

export const periods = [0, 15, 30, 60, 300, 600]
export const periodText = n =>
  n === 0 ? '关闭自动刷新' : n < 60 ? `${n} 秒` : `${n / 60} 分钟`
export function defaultPeriod(page) {
  if (['queue', 'devices', 'alerts'].includes(page)) return 30
  if (['overview', 'nodes', 'inventory', 'health', 'inference'].includes(page))
    return 60
  return 0
}
export function paused() {
  return (
    document.hidden ||
    !!document.querySelector(
      'main[aria-busy="true"], [role="dialog"], [aria-modal="true"], [data-compute-content] form:not([data-editing="false"]), [data-compute-content] [data-editing="true"], [data-compute-content] input:focus, [data-compute-content] textarea:focus, [data-compute-content] select:focus'
    )
  )
}
export function useRefresh(cluster, page) {
  const key = [
    'compute.refresh',
    globals.user?.username || globals.user?.name || 'local',
    cluster,
    page,
  ].join(':')
  const [selection, set] = useState({})
  const [tick, bump] = useState(0)
  let seconds = selection[key]
  if (seconds == null) {
    try {
      const saved = localStorage.getItem(key)
      if (saved !== null && periods.includes(Number(saved)))
        seconds = Number(saved)
    } catch (e) {
      /* Private browsing may block storage. */
    }
  }
  if (seconds == null) seconds = defaultPeriod(page)
  function choose(n) {
    set(prev => ({ ...prev, [key]: n }))
    try {
      localStorage.setItem(key, String(n))
    } catch (e) {
      /* session only */
    }
  }
  useEffect(() => {
    if (!seconds) return undefined
    const timer = setInterval(() => {
      if (!paused()) bump(x => x + 1)
    }, seconds * 1000)
    return () => clearInterval(timer)
  }, [key, seconds])
  return { seconds, choose, tick }
}
const natural = new Intl.Collator('en', { numeric: true })
const id = x =>
  [
    x.namespace || x.metadata?.namespace,
    x.name || x.metadata?.name,
    x.metadata?.uid,
  ].join('/')
export const byName = (a, b) =>
  natural.compare(id(a), id(b)) || id(a).localeCompare(id(b))
const created = x => Date.parse(x.created || x.metadata?.creationTimestamp) || 0
export const newest = (a, b) => created(b) - created(a) || byName(a, b)
