import { useEffect, useState } from 'react'
import { newest, byName } from './refresh'
import { call } from './schedule'

export const fail = e =>
  e?.status === 403
    ? '权限不足，请检查当前项目授权'
    : e?.message || '请求失败，请检查组件版本与权限'

export function useData(url, time) {
  const [state, set] = useState({})
  useEffect(() => {
    if (!url) return undefined
    let live = true
    call('get', url)
      .then(data => {
        if (live) {
          const order =
            url.includes('developmentinstances') ||
            url.includes('inferenceservices')
              ? newest
              : byName
          set({
            url,
            data: Array.isArray(data?.items)
              ? { ...data, items: [...data.items].sort(order) }
              : data,
          })
        }
      })
      .catch(e => {
        if (live)
          set({
            url,
            error: fail(e),
            denied: e?.status === 403 || e?.code === 403,
          })
      })
    return () => {
      live = false
    }
  }, [url, time])
  return state.url === url ? state : {}
}
