import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { Simulate, act } from 'react-dom/test-utils'
import { MemoryRouter, Route } from 'react-router-dom'
import Nav from 'components/Layout/Nav'
import NativeWorkspace from './NativeWorkspace'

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
const originalTranslate = global.t
beforeEach(() => {
  global.t = key => key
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
afterEach(() => {
  unmountComponentAtNode(root)
  global.t = originalTranslate
})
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
  expect(root.querySelector('.h3').textContent).toBeTruthy()
})

test('uses the cluster sidebar and preserves namespace across every resource link', async () => {
  await show('pods')
  const nav = root.querySelector('.ks-page-side .ks-page-nav')
  expect(nav.querySelectorAll('ul ul').length).toBeGreaterThanOrEqual(5)
  const links = Array.from(nav.querySelectorAll('a'), a =>
    a.getAttribute('href')
  )
  expect(new Set(links).size).toBe(16)
  expect(
    links.every(
      href =>
        href.startsWith('/clusters/native/test-id/') &&
        href.endsWith('?namespace=alpha')
    )
  ).toBe(true)
  expect(
    nav.querySelector('a[href="/clusters/native/test-id/pods?namespace=alpha"]')
      .textContent
  ).toBe('POD_PL')
  expect(
    root.querySelector('.ks-page-side a[href="/clusters"]').textContent
  ).toContain('集群管理')
  expect(root.querySelector('.ks-page-side .h6').textContent).toBe(
    'demo-cluster'
  )
})

test('switching from Pods to storage with the shared menu keeps the selected namespace', async () => {
  await act(async () => {
    render(
      <MemoryRouter
        initialEntries={['/clusters/native/test-id/pods?namespace=alpha']}
      >
        <Route
          path="/clusters/native/:uid/:section"
          component={NativeWorkspace}
        />
      </MemoryRouter>,
      root
    )
  })
  const storage = root.querySelector('a[href*="/persistentvolumeclaims?"]')
  act(() => {
    Simulate.click(storage.closest('ul').previousElementSibling)
  })
  await act(async () => {
    Simulate.click(storage, { button: 0 })
  })
  expect(root.querySelector('.h3').textContent).toBe(
    'PERSISTENT_VOLUME_CLAIM_PL'
  )
  expect(
    request.get.mock.calls.some(
      ([url, p]) =>
        url.endsWith('/test-id/resources') &&
        p.resource === 'persistentvolumeclaims' &&
        p.namespace === 'alpha'
    )
  ).toBe(true)
})
test('original member navigation still derives links from the member URL', () => {
  const url = '/clusters/member-176'
  const navs = [
    {
      cate: 'default',
      items: [
        { name: 'overview', title: 'OVERVIEW' },
        {
          name: 'app',
          title: 'APP',
          children: [{ name: 'pods', title: 'POD_PL' }],
        },
      ],
    },
  ]
  const ref = React.createRef()
  render(
    <MemoryRouter>
      <Nav
        ref={ref}
        match={{ url }}
        location={{ pathname: `${url}/pods` }}
        navs={navs}
      />
    </MemoryRouter>,
    root
  )
  expect(ref.current.state.openedNav).toBe('app')
  expect(
    Array.from(root.querySelectorAll('a'), a => a.getAttribute('href'))
  ).toEqual([`${url}/overview`, `${url}/pods`])
  act(() => {
    Simulate.click(root.querySelector('li > div'))
  })
  expect(ref.current.state.openedNav).toBe('')
})

test('platform workload menu opens three banner tabs and retains the selected project', async () => {
  await act(async () => {
    render(
      <MemoryRouter
        initialEntries={[
          '/clusters/native/test-id/deployments?namespace=alpha',
        ]}
      >
        <Route
          path="/clusters/native/:uid/:section"
          component={NativeWorkspace}
        />
      </MemoryRouter>,
      root
    )
  })
  const nav = root.querySelector('.ks-page-nav')
  const menu = nav.querySelector('a[href*="/deployments?"]')
  expect(menu.textContent).toBe('WORKLOAD_PL')
  expect(
    Array.from(menu.closest('ul').querySelectorAll('a'), a => a.textContent)
  ).toEqual(['WORKLOAD_PL', 'JOB_PL', 'POD_PL', 'SERVICE_PL', 'ROUTE_PL'])
  expect(root.querySelector('.h3').textContent).toBe('WORKLOAD_PL')
  expect(root.querySelector('.ks-table')).toBeTruthy()
  const tabs = Array.from(root.querySelectorAll('.radio-group-button input'))
  expect(tabs).toHaveLength(3)
  await act(async () => {
    Simulate.change(tabs[1], {
      target: { value: 'statefulsets', checked: true },
    })
  })
  expect(
    request.get.mock.calls.some(
      ([url, p]) =>
        url.endsWith('/test-id/resources') &&
        p.resource === 'statefulsets' &&
        p.namespace === 'alpha'
    )
  ).toBe(true)
})
test('all projects keeps the source namespace on pod log requests and reports partial access', async () => {
  request.get.mockImplementation(async (url, p) => {
    if (url.endsWith('/resources')) {
      if (p.resource === 'namespaces')
        return { items: [{ name: 'blue' }, { name: 'restricted' }] }
      if (p.namespace === 'restricted')
        throw Object.assign(new Error('denied'), { status: 403 })
      return { items: [pod] }
    }
    if (url.endsWith('/logs')) return { text: 'ok' }
    return { items: [{ name: 'east', uid: 'test-id', ready: true }] }
  })
  await act(async () => {
    render(
      <MemoryRouter
        initialEntries={['/clusters/native/test-id/pods?namespace=*']}
      >
        <Route
          path="/clusters/native/:uid/:section"
          component={NativeWorkspace}
        />
      </MemoryRouter>,
      root
    )
  })
  expect(root.querySelector('[role="status"]').textContent).toContain(
    'restricted'
  )
  await click('日志')
  expect(
    request.get.mock.calls.find(([url]) => url.endsWith('/logs'))[1].namespace
  ).toBe('blue')
})

test('list only grants suppress write and session controls but allow scoped details', async () => {
  request.get.mockImplementation(async (url, params) => {
    if (url.endsWith('/resources'))
      return {
        items:
          params.resource === 'pods'
            ? [{ ...pod, node: 'node-a', claims: ['data'] }]
            : [],
        grants: {
          logs: false,
          terminal: false,
          update: false,
          delete: false,
          create: false,
        },
      }
    return { items: [{ uid: 'test-id', name: 'demo-cluster', ready: true }] }
  })
  await show('pods')
  for (const name of ['日志', '终端', '删除', 'YAML', '创建 YAML'])
    expect(button(name)).toBeFalsy()
  act(() => {
    Simulate.click(button('demo'))
  })
  for (const target of [
    'nodes?namespace=alpha&object=node-a',
    'persistentvolumeclaims?namespace=alpha&object=data',
    'events?namespace=alpha&involved=pod-1',
  ]) {
    expect(
      root.querySelector(`a[href="/clusters/native/test-id/${target}"]`)
    ).toBeTruthy()
  }
})

test('node metrics load only on demand for this member', async () => {
  await show('overview')
  expect(request.get.mock.calls.some(([url]) => url.endsWith('/metrics'))).toBe(
    false
  )
  request.get.mockResolvedValueOnce({
    items: [{ name: 'node1', cpuMilli: 200, memoryMi: 48 }],
  })
  await act(async () => {
    Simulate.click(button('查看节点实时指标'))
  })
  expect(request.get.mock.calls.pop()[0]).toMatch(/test-id\/metrics$/)
  expect(root.textContent).toContain('200 m')
})

test('per-object permissions retain a named log grant without granting other sessions', async () => {
  request.get.mockImplementation(async (url, params) => {
    if (url.endsWith('/resources'))
      return {
        items:
          params.resource === 'pods'
            ? [
                { ...pod, grants: { logs: true } },
                { ...pod, name: 'other', uid: 'pod-2', grants: {} },
              ]
            : [],
        grants: {},
      }
    return { items: [{ uid: 'test-id', name: 'demo-cluster', ready: true }] }
  })
  await show('pods')
  expect(
    request.get.mock.calls.some(
      ([, p]) => p.resource === 'pods' && p.permissions
    )
  ).toBe(true)
  expect(
    [...root.querySelectorAll('button')].filter(b => b.textContent === '日志')
  ).toHaveLength(1)
  expect(button('终端')).toBeFalsy()
  expect(button('删除')).toBeFalsy()
})

test('creation from all projects needs a writable non-system project', async () => {
  let writable = false
  request.get.mockImplementation(async (url, p) => {
    if (!url.endsWith('/resources'))
      return { items: [{ uid: 'test-id', name: 'east', ready: true }] }
    if (p.resource === 'namespaces')
      return { items: [{ name: 'blue' }, { name: 'kube-system' }] }
    return {
      items: [],
      grants: { create: writable || p.namespace === 'kube-system' },
    }
  })
  const display = key =>
    act(async () => {
      render(
        <MemoryRouter key={key}>
          <NativeWorkspace
            match={{ params: { uid: 'test-id', section: 'deployments' } }}
            location={{ search: '?namespace=*' }}
          />
        </MemoryRouter>,
        root
      )
    })
  await display('before')
  expect(button('创建')).toBeFalsy()
  writable = true
  await display('after')
  expect(button('创建')).toBeTruthy()
})
