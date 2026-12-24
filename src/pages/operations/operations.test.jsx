import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act } from 'react-dom/test-utils'
import { MemoryRouter, Route } from 'react-router-dom'
import Operations, { ClusterSummary } from './index'
import { submitMaintenance, series, suggestions } from './model'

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
test('blocked and protected plans cannot be submitted', () => {
  for (const p of [
    { ...plan, protected: true },
    { ...plan, pods: [{ ...plan.pods[0], block: ['PDB'] }] },
  ])
    expect(() => submitMaintenance('default', p, 'drain')).toThrow()
  expect(request.post).not.toHaveBeenCalled()
})
test('submits the complete plan once, without browser-side eviction', async () => {
  globals.app.isMultiCluster = true
  await submitMaintenance('west', plan, 'drain')
  expect(request.post.mock.calls[0][0]).toContain('/maintenance/a')
  expect(request.post.mock.calls[0][1]).toEqual({ plan, action: 'drain' })
  expect(request.patch).not.toHaveBeenCalled()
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
      ['overview', '优先处理'],
      ['issues', 'Pending'],
      ['components', 'etcd'],
      ['certificates', '未采集'],
      ['events', '集群事件'],
      ['diagnostics', '节点状态'],
      ['history', '最近维护操作'],
      ['risks', '磁盘趋势样本不足'],
      ['reports', '巡检快照'],
      ['inspection', '导出完整报告'],
      ['inspection?scope=basic', '导出基础检查'],
      ['pods?scope=unready', 'Pod 列表 · 1'],
      ['pods?scope=terminating', 'Pod 列表 · 0'],
      ['diagnostics?scope=cordoned', '没有匹配的节点'],
      ['pods?pod=dev/test&uid=old', '原 Pod 已不存在'],
      ['nodes?node=a', '排空节点'],
      ['pods?pod=dev/test', '检查污点'],
      ['resources', '节点容量'],
      ['ranking', 'worker/cpu'],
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
      if (route === 'overview') {
        expect(root.textContent).toContain('未发现组件样本')
        expect(root.textContent).not.toContain('0 组未完全就绪')
      }
    }
  } finally {
    unmountComponentAtNode(root)
    root.remove()
  }
})

test('embedded dashboard keeps counts and links when monitoring is unavailable', async () => {
  const root = document.createElement('div')
  request.get.mockImplementation(async url => {
    if (!url.endsWith('/operations'))
      throw Object.assign(new Error('forbidden'), { status: 403 })
    return {
      time: new Date(),
      nodes: [],
      pods: [],
      items: [],
      components: {},
      health: { pods: { ready: 2, total: 3 }, terminating: 4, failed: 806 },
    }
  })
  await act(async () => {
    render(
      <MemoryRouter>
        <ClusterSummary cluster="west" version="v1.30.0" />
      </MemoryRouter>,
      root
    )
  })
  try {
    expect(request.get).toHaveBeenCalledWith(
      expect.stringMatching(/operations$/),
      expect.objectContaining({ summary: true, full: false }),
      expect.anything(),
      expect.anything()
    )
    const value = path =>
      root.querySelector(`a[href="/operations/west/${path}"] strong`)
        .textContent
    expect(value('pods?scope=active')).toBe('2 / 3')
    expect(value('pods?scope=unready')).toBe('1')
    expect(value('pods?scope=terminating')).toBe('4')
    expect(value('issues?filter=failed')).toBe('806')
    expect(root.textContent).toContain('无权查看')
    expect(root.textContent).toContain('暂无样本')
  } finally {
    unmountComponentAtNode(root)
  }
})
