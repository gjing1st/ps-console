export const poolKey = 'compute.panshu.io/pool'
export const modelKey = 'compute.panshu.io/model'
export const managedKey = 'compute.panshu.io/workload'
export const dns = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/

export function wholeResource(node) {
  const resources = node.resources.filter(r => r.allocatable > 0)
  if (
    resources.length !== 1 ||
    resources[0].partitioned ||
    node.cards.some(c => c.partition)
  )
    return null
  return resources[0]
}

export function available(node) {
  const r = wholeResource(node)
  return r && node.state === '就绪'
    ? Math.max(0, r.allocatable - r.allocated)
    : 0
}

export function choices(nodes, pool) {
  const options = new Map()
  nodes
    .filter(n => n.pool === pool && n.model)
    .forEach(n => {
      const r = wholeResource(n)
      if (!r) return
      const id = `${r.resource}:${n.model}`
      const option = options.get(id) || {
        id,
        model: n.model,
        resource: r.resource,
        kind: r.kind,
        free: 0,
        max: 0,
      }
      option.free += available(n)
      option.max = Math.max(option.max, available(n))
      options.set(id, option)
    })
  return [...options.values()]
}

export function workload(form, option) {
  const { name, namespace, pool, image, count, command, kind } = form
  if (!option || !Number.isInteger(count) || count < 1 || count > option.max)
    throw new Error('请求卡数超出单节点可用数量')
  if (
    !dns.test(name) ||
    name.length > 52 ||
    !dns.test(namespace) ||
    namespace.length > 63 ||
    !image.trim()
  )
    throw new Error('请检查项目、名称和镜像')
  const labels = { [managedKey]: name, [poolKey]: pool }
  const limits = { [option.resource]: String(count) }
  const container = {
    name: 'compute',
    image: image.trim(),
    imagePullPolicy: 'IfNotPresent',
    resources: { limits, requests: { ...limits } },
  }
  if (command.trim()) container.command = ['/bin/sh', '-c', command]
  const job = kind === 'Job'
  const spec = {
    automountServiceAccountToken: false,
    nodeSelector: { [poolKey]: pool, [modelKey]: option.model },
    tolerations: [
      { key: option.resource, operator: 'Exists', effect: 'NoSchedule' },
    ],
    containers: [container],
    restartPolicy: job ? 'Never' : 'Always',
  }
  const template = { metadata: { labels }, spec }
  return {
    kind,
    apiVersion: job ? 'batch/v1' : 'apps/v1',
    metadata: { name, namespace, labels },
    spec: job
      ? { template, backoffLimit: 0 }
      : {
          replicas: 1,
          strategy: { type: 'Recreate' },
          selector: {
            matchLabels: {
              [managedKey]: name,
              'compute.panshu.io/type': 'deployment',
            },
          },
          template: {
            ...template,
            metadata: {
              labels: { ...labels, 'compute.panshu.io/type': 'deployment' },
            },
          },
        },
  }
}

export function endpoint(cluster, kind, namespace) {
  const prefix = globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
  if (!kind) return `kapis${prefix}/compute.panshu.io/v1alpha1`
  const job = kind === 'Job'
  return `apis${prefix}${
    job ? '/batch/v1' : '/apps/v1'
  }/namespaces/${namespace}${job ? '/jobs' : '/deployments'}`
}

export function call(method, url, body) {
  return request[method](url, body || {}, {}, err => Promise.reject(err))
}
