import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { Simulate, act } from 'react-dom/test-utils'
import { MemoryRouter } from 'react-router-dom'
import NativeWorkspace from './NativeWorkspace'

jest.mock('@kube-design/components', () => ({ Icon: () => null }))
let root
const pod = {
  name: 'demo',
  uid: 'pod-1',
  status: 'Running',
  containerNames: ['main'],
  ready: 1,
  containers: 1,
  resourceVersion: '10',
  podReady: true,
}
beforeEach(() => {
  root = document.createElement('div')
  global.request = {
    get: jest.fn(async (url, params) => {
      if (url.endsWith('/logs')) return { text: 'example log line' }
      if (url.endsWith('/resources'))
        return { items: params.resource === 'pods' ? [pod] : [] }
      return { items: [{ uid: 'test-id', name: 'demo-cluster', ready: true }] }
    }),
    post: jest.fn(async () => ({ applied: false })),
  }
})
afterEach(() => unmountComponentAtNode(root))
async function show(section, uid = 'test-id') {
  await act(async () => {
    render(
      <MemoryRouter>
        <NativeWorkspace
          match={{ params: { uid, section } }}
          location={{ search: '?namespace=alpha' }}
        />
      </MemoryRouter>,
      root
    )
  })
}
const button = t =>
  Array.from(root.querySelectorAll('button')).find(b => b.textContent === t)
const click = async t => {
  await act(async () => {
    Simulate.click(button(t))
  })
}
test('restricts log query to selected cluster, pod UID, namespace and container', async () => {
  await show('pods')
  await click('日志')
  expect(root.textContent).toContain('example log line')
  expect(
    request.get.mock.calls.find(([url]) => url.endsWith('/logs')).slice(0, 2)
  ).toEqual([
    expect.stringContaining('/test-id/logs'),
    expect.objectContaining({
      uid: 'pod-1',
      namespace: 'alpha',
      container: 'main',
    }),
  ])
  await click('关闭')
  await click('终端')
  expect(button('连接终端')).toBeDefined()
})
test('rejects a stale cluster route without falling back to host', async () => {
  await show('pods', 'gone')
  expect(root.textContent).toContain('集群不可访问')
  expect(request.get).toHaveBeenCalledTimes(1)
})
test('requires dry run and object name before delete', async () => {
  await show('pods')
  await click('删除')
  expect(request.post).not.toHaveBeenCalled()
  await click('服务端预检')
  expect(request.post.mock.calls[0][1]).toMatchObject({
    verb: 'delete',
    uid: 'pod-1',
    resourceVersion: '10',
  })
  expect(button('确认执行').disabled).toBe(true)
})
test('CRD list is cluster scoped', async () => {
  await show('customresourcedefinitions')
  expect(request.get.mock.calls[1][1]).not.toHaveProperty('namespace')
})

test('overview counters link to this cluster and namespace', async () => {
  await show('overview')
  expect(root.textContent).toContain('1 / 1')
  expect(
    root.querySelector(
      'a[href="/clusters/native/test-id/pods?namespace=alpha"]'
    )
  ).not.toBeNull()
  expect(
    request.get.mock.calls.filter(
      ([url, p]) => url.endsWith('/resources') && p.resource === 'nodes'
    )[0][1]
  ).not.toHaveProperty('namespace')
})
test('new configuration is previewed and requires matching confirmation', async () => {
  await show('configmaps')
  await click('创建 YAML')
  const editor = root.querySelector('textarea')
  expect(editor.value).toContain('namespace: alpha')
  act(() => {
    Simulate.change(editor, {
      target: {
        value:
          'apiVersion: v1\nkind: ConfigMap\nmetadata: {name: my-config, namespace: alpha}\ndata: {key: value}',
      },
    })
  })
  await click('服务端预检')
  expect(request.post.mock.calls[0][1].manifest.data).toEqual({ key: 'value' })
  const field = root.querySelector('input[aria-label="确认对象名称"]')
  act(() => {
    Simulate.change(field, { target: { value: 'other' } })
  })
  expect(button('确认执行').disabled).toBe(true)
  act(() => {
    Simulate.change(field, { target: { value: 'my-config' } })
  })
  expect(button('确认执行').disabled).toBe(false)
})
test.each([
  'nodes',
  'namespaces',
  'deployments',
  'daemonsets',
  'statefulsets',
  'jobs',
  'cronjobs',
  'services',
  'persistentvolumes',
  'persistentvolumeclaims',
  'storageclasses',
  'ingresses',
  'networkpolicies',
  'events',
])('routes %s to the native gateway', async kind => {
  await show(kind)
  expect(
    request.get.mock.calls.some(
      ([url, p]) => url.endsWith('/test-id/resources') && p.resource === kind
    )
  ).toBe(true)
  expect(root.querySelector('h1').textContent).toBeTruthy()
})
