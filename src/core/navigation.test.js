import GlobalValue from './global'

const features = [
  'serviceaccounts',
  'volume-snapshots',
  'volume-snapshot-classes',
  'alerts',
  'alert-rules',
  'custom-monitoring',
]

function items(navs) {
  return navs.reduce(
    (result, nav) =>
      result.concat(...nav.items.map(item => item.children || [])),
    []
  )
}

beforeEach(() => {
  globals.app = new GlobalValue()
  globals.ksConfig = { ksVersion: 'v0.0.0', monitoring: true, alerting: true }
  globals.user = {
    clusterRules: { default: {} },
    projectRules: { default: { demo: {} } },
  }
  globals.app.hasPermission = jest.fn(() => true)
})

test.each(['v0.0.0', 'v1.2.0-ops1', '', 'v3.4.1'])(
  'cluster and project features are independent of build tag %s',
  version => {
    globals.ksConfig.ksVersion = version
    const cluster = items(globals.app.getClusterNavs('default'))
    const project = items(
      globals.app.getProjectNavs({ cluster: 'default', project: 'demo' })
    )
    for (const name of features) {
      expect(cluster.find(item => item.name === name)).toBeDefined()
      expect(cluster.find(item => item.name === name).disabled).toBeFalsy()
      if (name !== 'volume-snapshot-classes') {
        expect(project.find(item => item.name === name).disabled).toBeFalsy()
      }
    }
  }
)

test('disabled alerting and missing permissions still hide entries', () => {
  globals.ksConfig.alerting = false
  globals.app.hasPermission = ({ module }) => module !== 'serviceaccounts'
  const names = items(globals.app.getClusterNavs('default')).map(i => i.name)
  for (const name of ['alerts', 'alert-rules', 'serviceaccounts']) {
    expect(names).not.toContain(name)
  }
})

test('core-only clusters keep resource navigation without monitoring', () => {
  globals.ksConfig.monitoring = false
  globals.ksConfig.alerting = false
  const cluster = items(globals.app.getClusterNavs('default'))
  const project = items(
    globals.app.getProjectNavs({ cluster: 'default', project: 'demo' })
  )
  for (const navs of [cluster, project]) {
    const names = navs.map(i => i.name)
    expect(names).toContain('serviceaccounts')
    for (const name of [
      'alerts',
      'alert-rules',
      'monitor-cluster',
      'monitor-resource',
      'custom-monitoring',
    ]) {
      expect(names).not.toContain(name)
    }
  }
})
