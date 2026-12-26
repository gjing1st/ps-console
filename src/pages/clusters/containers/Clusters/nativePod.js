const validName = s =>
  typeof s === 'string' && /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(s)
export const volumeTypes = {
  emptyDir: '临时卷',
  persistentVolumeClaim: '持久卷声明',
  configMap: '配置字典',
  secret: '保密字典',
}
export const sourceKeys = {
  persistentVolumeClaim: 'claimName',
  configMap: 'name',
  secret: 'secretName',
}
export const sourceType = v => Object.keys(volumeTypes).find(k => v[k])
export const allContainers = p => [...(p.initContainers || []), ...p.containers]
export function validateContainers(p) {
  const seen = new Set()
  for (const c of allContainers(p)) {
    if (!validName(c.name) || seen.has(c.name))
      return '请填写有效且不重复的容器名称'
    seen.add(c.name)
    if (typeof c.image !== 'string' || !c.image.trim())
      return `${c.name} 缺少镜像`
    for (const key of ['readinessProbe', 'startupProbe', 'livenessProbe']) {
      const grpc = c[key]?.grpc
      if (
        grpc &&
        (!Number.isInteger(grpc.port) || grpc.port < 1 || grpc.port > 65535)
      )
        return `${c.name} 的 gRPC 端口应为 1 至 65535`
    }
    const names = new Set()
    for (const e of c.env || []) {
      if (!e.name || e.name.includes('=') || names.has(e.name))
        return `${c.name} 的环境变量名为空、重复或包含等号`
      names.add(e.name)
      const ref = e.valueFrom?.configMapKeyRef || e.valueFrom?.secretKeyRef
      if (ref && (!ref.name || !ref.key))
        return `${c.name} 的环境变量引用缺少名称或键`
    }
    for (const port of c.ports || []) {
      if (
        !Number.isInteger(port.containerPort) ||
        port.containerPort < 1 ||
        port.containerPort > 65535
      )
        return `${c.name} 的容器端口应为 1 至 65535`
    }
  }
}
export function validateStorage(p, claims = []) {
  const seen = new Set(claims.map(v => v.metadata.name))
  for (const v of p.volumes || []) {
    if (!validName(v.name) || seen.has(v.name)) return '卷名无效或重复'
    seen.add(v.name)
    const type = sourceType(v)
    if (sourceKeys[type] && !v[type][sourceKeys[type]])
      return `请填写 ${v.name} 的来源名称`
  }
  for (const c of allContainers(p)) {
    const paths = new Set()
    for (const m of c.volumeMounts || []) {
      if (!seen.has(m.name)) return `${c.name} 引用了不存在的卷 ${m.name}`
      if (!m.mountPath?.startsWith('/') || paths.has(m.mountPath))
        return `${c.name} 需要不重复的绝对挂载路径`
      if (
        m.subPath &&
        (m.subPath.startsWith('/') ||
          m.subPath.split('/').includes('..') ||
          m.subPathExpr)
      )
        return `${c.name} 的子路径应为相对路径，不能包含上级目录或与子路径表达式同时使用`
      paths.add(m.mountPath)
    }
  }
}
export function updateMounts(p, name, values, occurrence = 0) {
  return allContainers(p).map(c => {
    const item = values.find(v => v.containerName === c.name)
    const prev = c.volumeMounts || []
    let index = 0
    const i = prev.findIndex(m => m.name === name && index++ === occurrence)
    if (!item) return c
    const mounts = prev.slice()
    if (item.readOnly === 'null') {
      if (i !== -1) mounts.splice(i, 1)
    } else {
      const { containerName, readOnly, ...rest } = item
      mounts[i === -1 ? prev.length : i] = {
        ...rest,
        name,
        readOnly: String(readOnly) === 'true',
      }
    }
    return { ...c, volumeMounts: mounts }
  })
}
