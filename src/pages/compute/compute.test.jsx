import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act } from 'react-dom/test-utils'
import { MemoryRouter, Route } from 'react-router-dom'
import Compute from './index'
import { byKind, distribution, historyPoints, metrics } from './dashboard'
import { computeNodes, readDevices, trend } from './data'

jest.mock('utils/events', () => ({ eventKeys: {} }))

const gpu = { node: 'node1', gpu: '0', UUID: 'abc', modelName: 'A100' }
const sample = (name, metric, value) => ({
  metric_name: name,
  data: { result: [{ metric, value: [100, value] }] },
})

test('keeps zero utilization, distinct node, MIG and NPU samples and missing values', () => {
  const devices = readDevices({
    results: [
      sample('device_gpu_utilization', gpu, '0'),
      sample('device_gpu_utilization', { ...gpu, node: 'node2' }, '33'),
      sample('device_gpu_utilization', { ...gpu, GPU_I_ID: '0' }, '44'),
      sample('device_npu_temperature', { node: 'node1', id: '0' }, '60'),
    ],
  })
  expect(devices).toHaveLength(4)
  expect(devices[0].utilization).toBe(0)
  expect(devices.find(d => d.partition).utilization).toBe(44)
  expect(devices.find(d => d.kind === 'NPU').utilization).toBeUndefined()
  expect(
    trend({
      memory_used_bytes: [
        [1, '2'],
        [2, '3'],
      ],
      memory_total_bytes: [[1, '10']],
    }).map(p => p.memory)
  ).toEqual([20, null])
})

test('opens compute overview, nodes and selected card history through the actual stores', async () => {
  globals.app = { isMultiCluster: false }
  const item = {
    metadata: {
      name: 'node1',
      labels: { gpu_type: 'old-model' },
      annotations: {
        'node.kubesphere.io/accelerators': JSON.stringify([
          {
            kind: 'GPU',
            resource: 'nvidia.com/gpu',
            allocated: 1,
            allocatable: 2,
          },
        ]),
      },
    },
    status: { conditions: [{ type: 'Ready', status: 'True' }] },
  }
  global.request = {
    get: jest.fn(async (url, params) => {
      if (url.includes('resources.kubesphere.io')) return { items: [item] }
      if (params.start) return { results: [] }
      if (url.endsWith('/inspections'))
        return {
          time: new Date(),
          nodes: [{ name: 'node1', kernel: '5.4.0' }],
          pods: 4,
          items: [{ level: 'warning', target: 'node1', check: '磁盘压力' }],
        }
      if (url.endsWith('/assignments/node1'))
        return {
          at: new Date(),
          kubelet: true,
          nvidia: true,
          allocations: [
            { uuid: 'abc', namespace: 'demo', pod: 'train', container: 'main' },
          ],
          processes: [
            { uuid: 'abc', pid: 111, name: 'python3' },
            { uuid: 'other', pid: 222, name: 'hidden-process' },
          ],
        }
      if (url.endsWith('/quotas'))
        return {
          items: [
            {
              project: 'research',
              hard: { 'nvidia.com/gpu': 4 },
              used: { 'nvidia.com/gpu': 2 },
            },
          ],
        }
      if (url.endsWith('/pools'))
        return { items: [{ name: 'pool1', enabled: true }] }
      if (url.endsWith('/tasks'))
        return {
          items: [
            {
              uid: 'podid',
              namespace: 'ai',
              name: 'run1',
              containers: ['worker'],
              resources: { 'nvidia.com/gpu': 1 },
            },
          ],
        }
      if (url.endsWith('/pods/run1'))
        return {
          metadata: { uid: 'podid' },
          spec: { containers: [] },
          status: { phase: 'Running' },
        }
      if (url.endsWith('/pods/run1/log')) return 'training started'
      return { results: [sample('device_gpu_utilization', gpu, '25')] }
    }),
  }
  const root = document.createElement('div')
  document.body.appendChild(root)
  const settle = () => new Promise(resolve => setTimeout(resolve, 20))
  try {
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/compute']}>
          <Route path="/compute/:cluster?/:section?" component={Compute} />
        </MemoryRouter>,
        root
      )
      await settle()
    })
    expect(root.textContent).not.toContain('NPU')
    expect(root.textContent).toContain('GPU 算力趋势')
    expect(
      request.get.mock.calls.some(
        ([url, p]) =>
          url.endsWith('/nodes') &&
          p.start &&
          p.metrics_filter.includes('power_watts')
      )
    ).toBe(true)
    expect(root.textContent).toContain('A100')
    const follow = async label => {
      const link = Array.from(root.querySelectorAll('a')).find(
        a => a.textContent === label
      )
      await act(async () => {
        link.click()
        await settle()
      })
    }
    await follow('算力节点')
    expect(root.textContent).toContain('A100')
    expect(root.textContent).not.toContain('old-model')
    expect(root.textContent).toContain('GPU · 1 / 2')
    await follow('单卡监控 →')
    expect(root.textContent).toContain('GPU-0')
    expect(root.textContent).toContain('demo / train / main')
    expect(root.textContent).toContain('python3')
    expect(root.textContent).not.toContain('hidden-process')
    expect(root.textContent).toContain('来源待确认')
    await follow('集群巡检')
    expect(root.textContent).toContain('磁盘压力')
    expect(root.textContent).toContain('5.4.0')
    await follow('项目配额')
    expect(root.textContent).toContain('research')
    expect(root.textContent).toContain('2 / 4')
    await follow('算力任务')
    const click = async title => {
      await act(async () => {
        Array.from(root.querySelectorAll('button'))
          .find(b => b.textContent === title)
          .click()
        await settle()
      })
    }
    await click('run1')
    await click('日志')
    expect(root.textContent).toContain('training started')
    expect(root.querySelector('a[href*="/terminal/"]').href).toContain(
      '/projects/ai/pods/run1/containers/worker'
    )
    expect(
      request.get.mock.calls.some(
        ([url, params]) =>
          url.endsWith('/nodes/node1') &&
          params.view === 'devices' &&
          params.end - params.start === 3600
      )
    ).toBe(true)
  } finally {
    unmountComponentAtNode(root)
    root.remove()
    delete global.request
  }
})

test('separates accelerator types, mixed models and MIG without duplicating memory', () => {
  const resources = [
    { kind: 'GPU', resource: 'nvidia.com/gpu', allocated: 0, allocatable: 2 },
    {
      kind: 'GPU',
      resource: 'nvidia.com/mig-1g',
      allocated: 0,
      allocatable: 7,
      partitioned: true,
    },
    {
      kind: 'NPU',
      resource: 'huawei.com/Ascend910',
      allocated: 1,
      allocatable: 1,
    },
  ]
  const cards = ['A100', 'H100', '910C'].map((model, i) => ({
    node: 'n',
    kind: i === 2 ? 'NPU' : 'GPU',
    model,
    memory_used_bytes: 2 ** 30,
    memory_total_bytes: 2 ** 35,
  }))
  const nodes = computeNodes(
    [
      {
        metadata: {
          name: 'n',
          annotations: {
            'node.kubesphere.io/accelerators': JSON.stringify(resources),
          },
        },
        status: {},
      },
    ],
    [...cards, { ...cards[0], partition: true }]
  )
  const gpuNodes = byKind(nodes, 'GPU')
  expect(gpuNodes[0].check).toBe(true)
  expect(distribution(gpuNodes)).toMatchObject([
    { model: 'A100 / H100', capacity: 2, memory: 2 ** 36, complete: true },
    { capacity: 7, complete: false },
  ])
  const npu = byKind(nodes, 'NPU')
  expect(npu[0].check).toBe(false)
  expect(distribution(npu)).toMatchObject([
    { model: '910C', capacity: 1, remaining: 0 },
  ])
  const onlyNpu = computeNodes(
    [{ metadata: { name: 'n' }, status: {} }],
    [cards[2]]
  )
  expect(byKind(onlyNpu, 'GPU')).toEqual([])
  expect(byKind(onlyNpu, 'NPU')).toHaveLength(1)
})

test('weights memory by capacity, preserves gaps and distinguishes missing samples from zero', () => {
  const series = (util, total, temp, power) => ({
    utilization: [[10, util]],
    memory_used_bytes: [[10, '2']],
    memory_total_bytes: [[10, total]],
    temperature: [[10, temp]],
    power_watts: [[10, power]],
  })
  const points = historyPoints(
    [
      series('0', '10', '41', '10'),
      series('0.8', '30', '43', '30'),
      { ...series('100', '50', '60', '50'), partition: true },
    ],
    10,
    20,
    10
  )
  expect(points).toMatchObject([
    { time: 10, utilization: 0.4, memory: 10, temperature: 43, power: 40 },
    {
      time: 20,
      utilization: null,
      memory: null,
      temperature: null,
      power: null,
    },
  ])
  expect(metrics([{ power_watts: 0 }], 2).power).toBeNull()
})
