// Keep the platform menu hierarchy and translations, but never send a
// standalone cluster through platform-only routes or clusterRules.
const targets = {
  overview: 'overview',
  nodes: 'nodes',
  projects: 'namespaces',
  workloads: 'deployments',
  jobs: 'jobs',
  pods: 'pods',
  services: 'services',
  ingresses: 'ingresses',
  configmaps: 'configmaps',
  networkpolicies: 'networkpolicies',
  customresources: 'customresourcedefinitions',
  volumes: 'persistentvolumeclaims',
  storageclasses: 'storageclasses',
}

export function nativeNavigation(to) {
  return globals.config.clusterNavs
    .map(group => {
      const leaf = item => {
        const name = targets[item.name]
        if (!name) return null
        return {
          ...item,
          name: item.tabs ? item.name : name,
          navPath: to(name),
        }
      }
      const items = group.items
        .map(item => {
          if (!item.children) return leaf(item)
          const children = item.children.map(leaf).filter(Boolean)
          if (item.name === 'cluster-settings')
            children.push({
              name: 'permissions',
              title: '接入权限',
              navPath: to('permissions'),
            })
          if (item.name === 'storage')
            children.splice(1, 0, {
              name: 'persistentvolumes',
              title: '持久卷',
              navPath: to('persistentvolumes'),
            })
          if (item.name === 'monitoring-alerting')
            children.push({
              name: 'events',
              title: '事件',
              navPath: to('events'),
            })
          return children.length ? { ...item, children } : null
        })
        .filter(Boolean)
      return { ...group, items }
    })
    .filter(group => group.items.length)
}

export function bannerProps(navs, kind, history, to) {
  const leaves = navs.flatMap(group =>
    group.items.flatMap(item => item.children || [item])
  )
  const item = leaves.find(
    entry => entry.tabs?.some(tab => tab.name === kind) || entry.name === kind
  )
  if (!item) return {}
  const tabs = item.tabs && {
    value: kind,
    options: item.tabs.map(tab => ({ value: tab.name, label: t(tab.title) })),
    onChange: value => history.push(to(value)),
  }
  return { title: t(item.title), tabs }
}
