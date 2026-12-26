import { safeDump } from 'js-yaml'

const apiVersion = 'rbac.authorization.k8s.io/v1'
export function accessTemplate(level, account, namespace) {
  if (
    ![account, namespace].every(v =>
      /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(v)
    )
  )
    throw new Error('请填写合法的服务账号名称及所在命名空间')
  const name = `panshu-${account}-${level}`
  const subjects = [{ kind: 'ServiceAccount', name: account, namespace }]
  const binding = {
    apiVersion,
    kind: 'ClusterRoleBinding',
    metadata: { name },
    subjects,
    roleRef: {
      apiGroup: 'rbac.authorization.k8s.io',
      kind: 'ClusterRole',
      name: level === 'admin' ? 'cluster-admin' : name,
    },
  }
  const rule = (group, resources, verbs) => ({
    apiGroups: [group],
    resources: resources.split(' '),
    verbs: verbs.split(' '),
  })
  const ops = level === 'ops'
  const verbs = ops ? 'get list create update delete' : 'list'
  const rules = [
    rule('', 'nodes namespaces persistentvolumes', 'list'),
    { ...rule('', 'namespaces', 'get'), resourceNames: ['kube-system'] },
    rule('', 'configmaps services pods persistentvolumeclaims', verbs),
    rule('', 'events', 'list'),
    rule('apps', 'deployments daemonsets statefulsets', verbs),
    rule('batch', 'jobs cronjobs', verbs),
    rule('networking.k8s.io', 'ingresses networkpolicies', verbs),
    rule('storage.k8s.io', 'storageclasses', 'list'),
    rule('apiextensions.k8s.io', 'customresourcedefinitions', 'list'),
    rule('metrics.k8s.io', 'nodes', 'list'),
    rule(
      'authorization.k8s.io',
      'selfsubjectaccessreviews selfsubjectrulesreviews',
      'create'
    ),
    { nonResourceURLs: ['/version', '/apis/*'], verbs: ['get'] },
  ]
  if (ops)
    rules.push(
      rule('', 'pods/log', 'get'),
      rule('', 'pods/exec', 'create'),
      rule('apps', 'deployments/scale statefulsets/scale', 'get update'),
      rule('apps', 'replicasets controllerrevisions', 'list')
    )
  return [
    ...(level === 'admin'
      ? []
      : [{ apiVersion, kind: 'ClusterRole', metadata: { name }, rules }]),
    binding,
  ]
    .map(x => safeDump(x, { noRefs: true }))
    .join('---\n')
}
