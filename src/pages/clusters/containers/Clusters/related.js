import { nativePath } from './nativeApi'

const resources = {
  Pod: 'pods',
  Service: 'services',
  Node: 'nodes',
  Namespace: 'namespaces',
  Deployment: 'deployments',
  StatefulSet: 'statefulsets',
  DaemonSet: 'daemonsets',
  CronJob: 'cronjobs',
  Job: 'jobs',
  ConfigMap: 'configmaps',
  PersistentVolume: 'persistentvolumes',
  PersistentVolumeClaim: 'persistentvolumeclaims',
  StorageClass: 'storageclasses',
  NetworkPolicy: 'networkpolicies',
  Ingress: 'ingresses',
  CustomResourceDefinition: 'customresourcedefinitions',
}
export function related(uid, kind, row, project) {
  const ns = row.namespace || project
  const links = new Map()
  function add(type, name, namespace = ns) {
    if (!type || !name || !namespace) return
    const url = `${nativePath(
      uid,
      type,
      namespace
    )}&object=${encodeURIComponent(name)}`
    links.set(url, { type, name, url })
  }
  for (const ref of [row.object, row.owner]) {
    const [type, name] = (ref || '').split('/')
    if (Object.prototype.hasOwnProperty.call(resources, type))
      add(resources[type], name)
  }
  add('nodes', row.node)
  add('storageclasses', row.storageClass)
  add('persistentvolumes', row.volume)
  if (row.claimNamespace)
    add('persistentvolumeclaims', row.claim, row.claimNamespace)
  for (const name of row.claims || []) add('persistentvolumeclaims', name)
  for (const name of row.configMaps || []) add('configmaps', name)
  for (const name of row.services || []) add('services', name)
  if (kind === 'namespaces')
    for (const type of ['deployments', 'pods', 'services', 'events']) {
      const url = nativePath(uid, type, row.name)
      links.set(url, { url, type, name: row.name })
    }
  return [...links.values()]
}
