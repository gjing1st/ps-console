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
  if (!r || node.isolated || node.state !== '就绪' || !node.pool || !node.model)
    return 0
  return r.capacityInfo?.eligible ?? null
}

export function choices(nodes, pool) {
  const options = new Map()
  nodes
    .filter(n => n.pool === pool && !n.isolated && n.model)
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
        capacity: 0,
      }
      option.capacity = Math.max(option.capacity, r.allocatable)
      const count = available(n)
      option.free =
        option.free == null || count == null ? null : option.free + count
      option.max = Math.max(option.max, count ?? 0)
      options.set(id, option)
    })
  return [...options.values()]
}

export function workload(form, option) {
  const { name, namespace, pool, image, count, command, kind } = form
  if (
    !option ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > (form.queue ? option.capacity : option.max)
  )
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
  if (form.cpu) limits.cpu = form.cpu.trim()
  if (form.memory) limits.memory = form.memory.trim()
  const container = {
    name: 'compute',
    image: image.trim(),
    imagePullPolicy: form.pullPolicy || 'IfNotPresent',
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
  const priority = form.priority || 'normal'
  if (!['normal', 'low', 'high'].includes(priority))
    throw new Error('不支持的优先级')
  if (priority !== 'normal')
    spec.priorityClassName = `panshu-compute-${priority}`
  spec.affinity = {
    nodeAffinity: {
      requiredDuringSchedulingIgnoredDuringExecution: {
        nodeSelectorTerms: [
          {
            matchExpressions: [
              {
                key: 'compute.panshu.io/isolated',
                operator: 'NotIn',
                values: ['true'],
              },
            ],
          },
        ],
      },
    },
  }
  if (['pack', 'spread'].includes(option.placement)) {
    const k = option.placement === 'pack' ? 'podAffinity' : 'podAntiAffinity'
    spec.affinity[k] = {
      preferredDuringSchedulingIgnoredDuringExecution: [
        {
          weight: 100,
          podAffinityTerm: {
            topologyKey: 'kubernetes.io/hostname',
            namespaceSelector: {},
            labelSelector: {
              matchLabels: { [poolKey]: pool },
              matchExpressions: [{ key: managedKey, operator: 'Exists' }],
            },
          },
        },
      ],
    }
  }
  if (form.mode === 'Development') {
    container.stdin = true
    container.tty = true
  }
  if (form.node) spec.nodeSelector['kubernetes.io/hostname'] = form.node
  if (form.secret) spec.imagePullSecrets = [{ name: form.secret }]
  if (form.directory) container.workingDir = form.directory
  if (form.args) container.args = form.args.split('\n')
  if (form.env)
    container.env = form.env
      .split('\n')
      .filter(s => s.trim())
      .map(line => {
        const eq = line.indexOf('=')
        if (eq < 1) throw new Error('环境变量请按每行 NAME=value 填写')
        return { name: line.slice(0, eq).trim(), value: line.slice(eq + 1) }
      })
  if (form.port) {
    if (
      !Number.isInteger(Number(form.port)) ||
      Number(form.port) < 1 ||
      Number(form.port) > 65535
    )
      throw new Error('端口应在 1 到 65535 之间')
    container.ports = [{ name: 'http', containerPort: Number(form.port) }]
  }
  const volumes = []
  const mounts = []
  if (form.claim) {
    if (!form.mount?.startsWith('/')) throw new Error('请填写 PVC 绝对挂载路径')
    volumes.push({
      name: 'data',
      persistentVolumeClaim: { claimName: form.claim },
    })
    mounts.push({
      name: 'data',
      mountPath: form.mount,
      readOnly: !!form.readOnly,
    })
  }
  if (form.shm) {
    volumes.push({
      name: 'shm',
      emptyDir: { medium: 'Memory', sizeLimit: form.shm },
    })
    mounts.push({ name: 'shm', mountPath: '/dev/shm' })
  }
  if (volumes.length) {
    spec.volumes = volumes
    container.volumeMounts = mounts
  }
  if (job && form.deadline) spec.activeDeadlineSeconds = Number(form.deadline)
  labels['compute.panshu.io/type'] = job ? 'job' : 'deployment'
  const template = { metadata: { labels }, spec }
  return {
    kind,
    apiVersion: job ? 'batch/v1' : 'apps/v1',
    metadata: {
      name,
      namespace,
      labels,
      ...(form.description
        ? { annotations: { 'kubernetes.io/description': form.description } }
        : {}),
    },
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
  return request[method](url, body || {}, {}, (err, detail) =>
    Promise.reject(detail?.message && !err?.message ? detail : err)
  )
}

export function core(cluster, namespace) {
  return `api${
    globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
  }/v1/namespaces/${namespace}`
}

export async function publishService(cluster, form, created) {
  if (form.kind !== 'Deployment' || !form.expose) return
  const { name, namespace, host } = form
  const port = Number(form.port)
  const meta = {
    name,
    namespace,
    ownerReferences: [
      {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name,
        uid: created.metadata.uid,
      },
    ],
  }
  await call('post', `${core(cluster, namespace)}/services`, {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: meta,
    spec: {
      selector: created.spec.selector.matchLabels,
      ports: [{ name: 'http', port, targetPort: port }],
    },
  })
  if (host) {
    const path = `apis${
      globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
    }/networking.k8s.io/v1/namespaces/${namespace}/ingresses`
    await call('post', path, {
      apiVersion: 'networking.k8s.io/v1',
      kind: 'Ingress',
      metadata: meta,
      spec: {
        rules: [
          {
            host,
            http: {
              paths: [
                {
                  path: '/',
                  pathType: 'Prefix',
                  backend: { service: { name, port: { number: port } } },
                },
              ],
            },
          },
        ],
      },
    })
  }
}

// Reconstruct only fields supported by the editor. Never replay a live Job object.
export function retryDraft(job) {
  const pod = job.spec.template.spec
  const c = pod.containers?.[0]
  if (
    !c ||
    pod.imagePullSecrets?.length > 1 ||
    c.ports?.length > 1 ||
    (pod.serviceAccountName && pod.serviceAccountName !== 'default')
  )
    return null
  const limits = c.resources?.limits || {}
  const keys = Object.keys(limits).filter(k => k.includes('/'))
  const pool = pod.nodeSelector?.[poolKey]
  const model = pod.nodeSelector?.[modelKey]
  if (
    !pool ||
    !model ||
    keys.length !== 1 ||
    pod.containers.length !== 1 ||
    pod.initContainers?.length ||
    c.envFrom?.length ||
    c.env?.some(e => e.valueFrom || e.value?.includes('\n')) ||
    c.args?.some(a => a.includes('\n')) ||
    (c.command?.length &&
      (c.command.length !== 3 ||
        c.command[0] !== '/bin/sh' ||
        c.command[1] !== '-c')) ||
    pod.volumes?.some(v => !['data', 'shm'].includes(v.name))
  )
    return null
  const mount = c.volumeMounts?.find(v => v.name === 'data')
  const key = keys[0]
  return {
    kind: 'Job',
    name: '',
    namespace: job.metadata.namespace,
    queue: true,
    pool,
    option: `${key}:${model}`,
    image: c.image,
    count: Number(limits[key]),
    command: c.command?.[2] || '',
    args: c.args?.join('\n') || '',
    directory: c.workingDir,
    env: c.env?.map(e => `${e.name}=${e.value || ''}`).join('\n') || '',
    cpu: limits.cpu,
    memory: limits.memory,
    pullPolicy: c.imagePullPolicy,
    secret: pod.imagePullSecrets?.[0]?.name,
    node: pod.nodeSelector['kubernetes.io/hostname'],
    priority: pod.priorityClassName?.replace('panshu-compute-', '') || 'normal',
    port: c.ports?.[0]?.containerPort,
    claim: pod.volumes?.find(v => v.name === 'data')?.persistentVolumeClaim
      ?.claimName,
    mount: mount?.mountPath,
    readOnly: mount?.readOnly,
    shm: pod.volumes?.find(v => v.name === 'shm')?.emptyDir?.sizeLimit,
    deadline: pod.activeDeadlineSeconds,
    description: job.metadata.annotations?.['kubernetes.io/description'],
  }
}
