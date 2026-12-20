import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act } from 'react-dom/test-utils'
import { MemoryRouter, Route } from 'react-router-dom'
import Operations from './index'
import { maintain, series, suggestions, marker } from './model'

jest.mock('utils/events', () => ({ eventKeys: {} }))
const plan = {
  node: 'a',
  uid: 'uid-a',
  version: '4',
  marker: '',
  cordoned: false,
  protected: false,
  pods: [
    {
      uid: 'id',
      namespace: 'dev',
      name: 'test',
      block: [],
      notes: [],
      candidate: 'b',
    },
    { uid: 'ds', skip: true, block: [], notes: [] },
  ],
}
beforeEach(() => {
  globals.app = { isMultiCluster: false }
  global.request = {
    get: jest.fn(async () => plan),
    patch: jest.fn(),
    post: jest.fn(),
  }
})
test('dry preview prevents changed, blocked and protected drains without writing', async () => {
  for (const state of [
    { ...plan, uid: 'changed' },
    { ...plan, protected: true },
    { ...plan, pods: [{ ...plan.pods[0], block: ['PDB'] }] },
  ]) {
    request.get.mockResolvedValueOnce(state)
    await expect(
      maintain(
        'default',
        state.uid === 'changed' ? plan : state,
        'drain',
        jest.fn()
      )
    ).rejects.toThrow()
  }
  expect(request.patch).not.toHaveBeenCalled()
  expect(request.post).not.toHaveBeenCalled()
})
test('only patches selected node and evicts reviewed UID through policy/v1', async () => {
  globals.app.isMultiCluster = true
  let token
  request.patch.mockImplementation((url, body) => {
    token = body.metadata.annotations[marker]
  })
  request.get.mockImplementation(async url => {
    if (url.endsWith('/maintenance/a'))
      return token ? { ...plan, marker: token, cordoned: true } : plan
    if (url.endsWith('/nodes/a'))
      return {
        metadata: { uid: plan.uid, annotations: { [marker]: token } },
        spec: { unschedulable: true },
      }
    return { metadata: { uid: 'id' }, spec: { nodeName: 'a' } }
  })
  await maintain('west', plan, 'drain', jest.fn())
  expect(request.patch.mock.calls[0][0]).toBe('api/clusters/west/v1/nodes/a')
  expect(request.post).toHaveBeenCalledTimes(1)
  const [url, body] = request.post.mock.calls[0]
  expect(url).toBe('api/clusters/west/v1/namespaces/dev/pods/test/eviction')
  expect(body.deleteOptions.preconditions.uid).toBe('id')
  expect(body.apiVersion).toBe('policy/v1')
  request.post.mockRejectedValueOnce({ code: 429 })
  await expect(
    maintain(
      'west',
      { ...plan, marker: token, cordoned: true },
      'drain',
      jest.fn()
    )
  ).rejects.toThrow('中断预算')
  expect(request.patch).toHaveBeenCalledTimes(1)
  await maintain(
    'west',
    { ...plan, marker: token, cordoned: true },
    'resume',
    jest.fn()
  )
  expect(request.patch.mock.calls[1][1].spec.unschedulable).toBe(false)
})
test('zero utilization is distinct from unavailable monitoring', () => {
  const data = series({
    results: [
      {
        metric_name: 'node_cpu_utilisation',
        data: {
          result: [
            { metric: { node: 'a' }, value: [1, '0'] },
            { metric: { node: 'b' }, value: [1, 'NaN'] },
          ],
        },
      },
    ],
  })
  expect(data.a.cpu_utilisation[0][1]).toBe(0)
  const n = {
    capacity: { cpu: 1000, memory: 1000 },
    requested: { cpu: 700, memory: 100 },
    limits: {},
  }
  expect(suggestions(n, data.a)).toHaveLength(1)
  expect(suggestions(n, data.b)).toHaveLength(0)
})
test('operations routes display real report fields and current pod evidence', async () => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const pod = {
    name: 'test',
    namespace: 'dev',
    state: 'Pending',
    node: 'a',
    restarts: 0,
    missing: ['worker/cpu'],
    requested: { cpu: 250, memory: 1024 },
  }
  const node = {
    name: 'a',
    capacity: { cpu: 1000, memory: 2000, cards: {} },
    limits: {},
    requested: pod.requested,
  }
  request.get.mockImplementation(async url => {
    if (url.endsWith('/operations'))
      return {
        nodes: [node],
        pods: [pod],
        time: new Date(),
        items: [
          {
            level: 'warning',
            target: 'dev/test',
            check: 'Pod 未就绪',
            detail: 'Pending',
          },
        ],
        components: {},
      }
    if (url.endsWith('/diagnoses/dev/test'))
      return {
        pod,
        containers: ['worker'],
        items: [{ check: 'FailedScheduling', advice: '检查污点' }],
        eventsAvailable: true,
      }
    if (url.endsWith('/maintenance/a')) return plan
    return { results: [] }
  })
  try {
    for (const [route, value] of [
      ['overview', '未就绪或失败 Pod'],
      ['inspection', '导出完整报告'],
      ['nodes?node=a', '排空节点'],
      ['pods?pod=dev/test', '检查污点'],
      ['resources', 'worker/cpu'],
    ]) {
      await act(async () => {
        render(
          <MemoryRouter
            key={route}
            initialEntries={[`/operations/default/${route}`]}
          >
            <Route
              path="/operations/:cluster?/:section?"
              component={Operations}
            />
          </MemoryRouter>,
          root
        )
        await new Promise(resolve => setTimeout(resolve, 35))
      })
      expect(root.textContent).toContain(value)
    }
  } finally {
    unmountComponentAtNode(root)
    root.remove()
  }
})
