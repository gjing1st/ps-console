export const federationNamespace = 'kube-federation-system'

function centerTarget(pathname, center) {
  const match =
    pathname.match(/(?:^|\/)clusters\/([a-z0-9.-]+)(?:\/|$)/) ||
    pathname.match(/^\/(?:operations|compute)\/([a-z0-9.-]+)(?:\/|$)/)
  return match ? `/${center}/${match[1]}/overview` : `/${center}`
}

export const operationsTarget = pathname => centerTarget(pathname, 'operations')
export const computeTarget = pathname => centerTarget(pathname, 'compute')

export function visibleHistory(items, names, native = []) {
  return items.filter(item => {
    if (!item || typeof item.url !== 'string' || !item.url || !item.type)
      return false
    if (item.nativeUID || item.url.startsWith('/clusters/native/'))
      return (
        item.type === 'Cluster' &&
        native.some(
          m =>
            m.uid === item.nativeUID &&
            m.name === item.name &&
            m.entry === item.url
        )
      )
    const match = item.url.match(/(?:^|\/)clusters\/([^/?#]+)/)
    if (
      item.type === 'Cluster' &&
      (!item.name || !match || match[1] !== item.name)
    )
      return false
    return !match || names.includes(match[1])
  })
}

export function clusterIssue(error) {
  const code = Number(error?.code || error?.status || error?.response?.status)
  if (code === 404 || ['NotFound', 'Not Found'].includes(error?.reason))
    return '集群不存在或访问记录已失效'
  if (code === 403 || error?.reason === 'Forbidden')
    return '无权查看此集群，请联系管理员'
  if (code === 401) return '登录已过期，请重新登录'
  return '无法读取集群信息，请检查连接后重试'
}
