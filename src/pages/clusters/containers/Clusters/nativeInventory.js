import { useState, useEffect } from 'react'
import { nativeCall } from './nativeApi'

// The gateway authorizes each namespace independently. Never turn "all"
// into an unscoped resource request or silently fall back to default.
export function useInventory(url, kind, namespace) {
  const [state, set] = useState({ items: [], loading: true })
  useEffect(() => {
    let active = true
    const grants = {}
    const issues = {}
    async function list(resource, ns) {
      const items = []
      let token = ''
      do {
        const page = await nativeCall('get', `${url}/resources`, {
          resource,
          ...(ns ? { namespace: ns } : {}),
          ...(resource === kind ? { permissions: true } : {}),
          continue: token,
        })
        if (!active) return []
        if (resource === kind) grants[ns || ''] = page.grants
        items.push(...page.items)
        token = page.continue
      } while (active && token)
      return items
    }
    async function load() {
      const scoped = !!namespace
      const all = namespace === '*'
      const projects = scoped
        ? await list('namespaces').catch(() => null)
        : null
      if (!active) return
      const names = projects?.map(row => row.name).filter(Boolean) || []
      if (all && !projects)
        throw new Error('无法列出项目，请输入有权限的命名空间。')
      const targets = all ? names : [namespace]
      const rows = []
      const missing = []
      let cursor = 0
      async function next() {
        while (active && cursor < targets.length) {
          const ns = targets[cursor++]
          try {
            const result = await list(kind, ns)
            for (const row of result)
              rows.push(ns ? { ...row, namespace: ns } : row)
          } catch (e) {
            if (!all || e.status === 401) throw e
            missing.push(ns)
            issues[ns] = e.message
          }
        }
      }
      if (active) set({ items: [], projects, loading: true })
      await Promise.all(
        Array.from({ length: Math.min(3, targets.length) }, next)
      )
      if (active)
        set({
          projects: all
            ? projects.filter(p => !missing.includes(p.name))
            : projects,
          items: rows,
          missing,
          issues,
          grants,
        })
    }
    load().catch(e => {
      if (active) set(old => ({ ...old, loading: false, error: e.message }))
    })
    return () => {
      active = false
    }
  }, [url, kind, namespace])
  return state
}
