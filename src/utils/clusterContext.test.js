import {
  operationsTarget,
  computeTarget,
  visibleHistory,
  clusterIssue,
} from './clusterContext'

test('preserve explicit target, never pick the first cluster', () => {
  expect(operationsTarget('/clusters/host/overview')).toBe(
    '/operations/host/overview'
  )
  expect(
    operationsTarget('/workspaces/dev/clusters/member-176/projects/p')
  ).toBe('/operations/member-176/overview')
  expect(operationsTarget('/operations/host/nodes')).toBe(
    '/operations/host/overview'
  )
  expect(operationsTarget('/compute/member-176/overview')).toBe(
    '/operations/member-176/overview'
  )
  expect(computeTarget('/operations/host/pods')).toBe('/compute/host/overview')
  expect(computeTarget('/clusters/member-176/nodes')).toBe(
    '/compute/member-176/overview'
  )
  expect(computeTarget('/dashboard')).toBe('/compute')
  expect(operationsTarget('/dashboard')).toBe('/operations')
})
test('hide stale entries, keep legitimate default and unrelated history', () => {
  const old = { type: 'Cluster', url: '/clusters/default', name: 'default' }
  const other = { type: 'Workspace', url: '/workspaces/test' }
  expect(visibleHistory([old, other], ['host'])).toEqual([other])
  expect(visibleHistory([old, other], ['default'])).toEqual([old, other])
  expect(visibleHistory([{ ...old, name: undefined }], ['default'])).toEqual([])
})
test('separate inaccessible, missing and unavailable', () => {
  expect(clusterIssue({ code: 404 })).toContain('不存在')
  expect(clusterIssue({ status: 403 })).toContain('无权')
  expect(clusterIssue({ status: 500 })).toContain('重试')
})

test('native history must match a currently granted UID and route', () => {
  const row = {
    uid: 'id',
    name: 'bare',
    entry: '/clusters/native/id/overview?namespace=default',
  }
  const item = {
    url: row.entry,
    name: row.name,
    nativeUID: row.uid,
    type: 'Cluster',
  }
  expect(visibleHistory([item], ['native'])).toEqual([])
  expect(visibleHistory([item], [], [row])).toEqual([item])
  expect(visibleHistory([{ ...item, url: `${item.url}x` }], [], [row])).toEqual(
    []
  )
})
