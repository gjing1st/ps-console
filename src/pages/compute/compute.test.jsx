import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act, Simulate } from 'react-dom/test-utils'
import { MemoryRouter, Route } from 'react-router-dom'
import Compute, { ComputeMenu, shared } from './index'
import Assignments from './Assignments'
import {
  activity,
  liveActivity,
  allocatedZeros,
  byKind,
  distribution,
  historyPoints,
  metrics,
} from './dashboard'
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

test('NPU activity excludes missing metrics and counts devices, not processes', () => {
  const metric = { node: 'node1', id: '0' }
  const devices = readDevices({
    results: [
      sample('device_npu_utilization', metric, '0'),
      sample('device_npu_process_count', metric, '2'),
      sample('device_npu_utilization', { ...metric, node: 'node2' }, '34'),
      sample('device_npu_process_count', { ...metric, node: 'node2' }, '0'),
      sample('device_npu_temperature', { ...metric, node: 'node3' }, '40'),
    ],
  })
  expect(liveActivity(devices)).toEqual({
    running: 1,
    measured: 2,
    rate: 50,
    reported: 2,
    processes: 1,
    without: 1,
  })
  expect(liveActivity([]).rate).toBeNull()
  const report = {
    npu: { 'npu-0': { verified: true } },
    allocations: [{ deviceID: 'npu-0' }],
  }
  expect(allocatedZeros(['npu-0'], report)).toBe(1)
  expect(allocatedZeros(['npu-0', 'npu-1'], report)).toBeNull()
})

test('matches Ascend assignments by node and device, distinguishing missing process data', async () => {
  globals.app = { isMultiCluster: false }
  const [card] = readDevices({
    results: [
      sample('device_npu_utilization', { node: 'worker', id: '0' }, '0'),
    ],
  })
  const report = {
    at: new Date(),
    kubelet: true,
    nvidia: true,
    allocations: [
      { deviceID: 'npu-0', namespace: 'team', pod: 'train', container: 'main' },
    ],
    processes: [{ deviceID: 'npu-1', pid: 111, name: 'other' }],
  }
  global.request = { get: jest.fn(async () => report) }
  const root = document.createElement('div')
  const show = async time => {
    await act(async () => {
      render(
        <MemoryRouter>
          <Assignments cluster="default" card={card} time={time} />
        </MemoryRouter>,
        root
      )
      await new Promise(resolve => setTimeout(resolve, 10))
    })
  }
  try {
    await show(1)
    expect(request.get.mock.calls[0][0]).toMatch(/assignments\/worker$/)
    expect(root.textContent).toContain('team / train / main')
    expect(root.textContent).toContain('归属采集不完整')
    report.allocations[0].waiting = true
    await show(1.5)
    expect(root.textContent).toContain('已分配，等待启动')
    report.allocations[0].waiting = false
    report.ascend = { 'npu-0': true }
    await show(2)
    expect(root.textContent).toContain('已分配，未发现计算进程')
    report.processes.push({
      deviceID: 'npu-0',
      pid: 112,
      name: 'python',
      memoryMiB: 320,
    })
    await show(3)
    expect(root.textContent).toContain('320 MiB')
    expect(root.textContent).not.toContain('other')
    report.kubelet = false
    report.ascend = {}
    report.processes = []
    report.npu = { 'npu-0': { serial: 'ABC123', verified: true } }
    card.process_count = 0
    await show(4)
    expect(root.textContent).toContain('SN ABC123')
    expect(root.textContent).toContain('team / train / main')
    expect(root.textContent).toContain('未检测到进程')
    card.process_count = 3
    await show(5)
    expect(root.textContent).toContain('3 个进程')
    report.npu['npu-0'] = { conflict: true }
    report.allocations = []
    await show(6)
    expect(root.textContent).not.toContain('team / train')
    expect(root.textContent).toContain('冲突')
  } finally {
    unmountComponentAtNode(root)
  }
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
      if (url.includes('/settings?')) return { admin: true }
      if (url.includes('resources.kubesphere.io')) return { items: [item] }
      if (params.start) {
        const series = sample('device_gpu_utilization', gpu, '0')
        series.data.result[0].values = [
          [params.start, '0'],
          [params.end, params.step === '30s' ? '20' : '40'],
        ]
        return { results: [series] }
      }
      if (url.endsWith('/configmaps'))
        return {
          items: [
            {
              metadata: { uid: 'tpl', name: 'ps-template-t4' },
              data: {
                spec: JSON.stringify({
                  kind: 'Job',
                  count: 1,
                  image: 'registry.local/team/train:1',
                  priority: 'high',
                  pool: 'pool1',
                }),
              },
            },
          ],
        }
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
      if (url.endsWith('/pools') && params.project === 'empty')
        return { items: [] }
      if (url.endsWith('/pools'))
        return {
          items: ['pool1', 'pool2'].map(name => ({
            name,
            title: '训练池',
            enabled: true,
          })),
        }
      if (url.includes('/events?fieldSelector=involvedObject.uid%3Dwaiting'))
        return {
          items: [
            {
              type: 'Warning',
              reason: 'FailedMount',
              involvedObject: { uid: 'waiting' },
              message: '/models is not a directory',
            },
          ],
        }
      if (url.endsWith('/tasks'))
        return {
          items: [
            {
              uid: 'queued',
              name: 'queued-job',
              namespace: 'test',
              queued: true,
              status: 'Pending',
              priority: 1000,
              resources: { 'nvidia.com/gpu': 1 },
            },
            {
              uid: 'waiting',
              namespace: 'ai',
              name: 'startup',
              status: 'PodInitializing',
              pending: true,
              waitingSeconds: 970,
              timing: {
                queue: 70,
                startup: 900,
                timeout: true,
                initContainer: 'setup',
              },
              diagnosis: '查看初始化容器日志',
              resources: { 'nvidia.com/gpu': 1 },
            },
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
    expect(root.textContent).not.toContain('待核查节点')
    expect(root.textContent).toContain('平均利用率 · 10%近 1 小时 · 峰值 20%')
    expect(root.textContent).toContain('实时 25%')
    expect(root.querySelectorAll('[data-kind="GPU"] > section')).toHaveLength(6)
    expect(
      request.get.mock.calls.some(([, params]) => params?.view === 'compute')
    ).toBe(true)
    const range = root.querySelector('[aria-label="趋势时间范围"]')
    await act(async () => {
      range.value = '6'
      range.dispatchEvent(new Event('change', { bubbles: true }))
      await settle()
    })
    expect(root.textContent).toContain('平均利用率 · 20%近 6 小时 · 峰值 40%')
    expect(root.textContent).toContain('历史样本不足')
    const ranges = () =>
      request.get.mock.calls.filter(([, p]) => p?.start).length
    const fetched = ranges()
    await act(async () => {
      range.value = '1'
      range.dispatchEvent(new Event('change', { bubbles: true }))
      await settle()
    })
    expect(root.textContent).toContain('平均利用率 · 10%近 1 小时 · 峰值 20%')
    expect(ranges()).toBe(fetched)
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
    const group = label =>
      Array.from(root.querySelectorAll('nav button')).find(
        b => b.textContent === label
      )
    const toggle = async label =>
      act(async () => {
        group(label).click()
        await settle()
      })
    expect(
      root.querySelectorAll('nav button[aria-expanded="true"]')
    ).toHaveLength(0)
    await toggle('算力资源')
    await toggle('算力资源')
    expect(group('算力资源').getAttribute('aria-expanded')).toBe('false')
    await toggle('算力资源')
    expect(root.textContent).not.toContain('设备排行')
    expect(
      root.querySelectorAll('[aria-label="集群趋势指标"] button')
    ).toHaveLength(4)
    await follow('设备中心')
    expect(root.textContent).toContain('demo / train / main')
    expect(root.textContent).toContain('python3')
    expect(root.textContent).not.toContain('hidden-process')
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
    expect(group('算力资源').getAttribute('aria-expanded')).toBe('true')
    await follow('设备健康')
    expect(root.textContent).toContain('缺少温度数据')
    expect(root.querySelector('a[href*="/inspection"]')).toBeTruthy()
    expect(
      Array.from(root.querySelectorAll('button')).filter(
        b => b.textContent === '隔离节点'
      )
    ).toHaveLength(1)
    await follow('告警与故障')
    expect(root.textContent).toContain('登记故障')
    await follow('故障记录')
    expect(root.textContent).toContain('条未关闭')
    await toggle('任务调度')
    await follow('调度策略')
    expect(root.textContent).toContain('集中放置')
    await toggle('任务调度')
    await follow('任务模板')
    expect(root.textContent).toContain('项目任务模板')
    await act(async () => {
      Array.from(root.querySelectorAll('button'))
        .find(b => b.textContent === '使用模板')
        .click()
      await settle()
    })
    expect(root.querySelector('input[aria-label="容器镜像"]').value).toBe(
      'registry.local/team/train:1'
    )
    expect(root.querySelector('input[aria-label="任务名称"]').value).toMatch(
      /^t4-/
    )
    await toggle('任务调度')
    await follow('调度队列')
    expect(root.textContent).toContain('待调度整卡 Pod · 1')
    expect(root.textContent).toContain('queued-job')
    await toggle('算力资源')
    await follow('资源配额')
    expect(root.textContent).toContain('research')
    expect(root.textContent).toContain('2 / 4')
    const click = async title => {
      await act(async () => {
        Array.from(root.querySelectorAll('button'))
          .find(b => b.textContent === title)
          .click()
        await settle()
      })
    }
    await follow('资源池')
    const select = label => root.querySelector(`select[aria-label="${label}"]`)
    expect(select('目标资源池')).toBeNull()
    await click('管理节点')
    expect(select('目标资源池').value).toBe('pool1')
    const change = (name, value) =>
      act(() => {
        const input = select(name)
        input.value = value
        input.dispatchEvent(new Event('change', { bubbles: true }))
      })
    change('选择节点', 'node1')
    expect(root.textContent).toContain('→ 训练池（pool1）')
    change('目标资源池', 'pool2')
    expect(select('选择节点').value).toBe('')
    expect(root.querySelector('input[aria-label="型号标签"]').value).toBe('')
    expect(
      Array.from(root.querySelectorAll('button')).find(
        b => b.textContent === '加入「训练池」'
      ).disabled
    ).toBe(true)
    await toggle('任务调度')
    await follow('算力任务')
    expect(root.textContent).toContain('启动超时')
    expect(root.textContent).toContain('初始化日志')
    expect(root.textContent).toContain('1 分 10 秒')
    expect(
      Array.from(root.querySelectorAll('td small')).map(el => el.textContent)
    ).toContain('启动 15 分 0 秒')
    expect(root.textContent).toContain('卷挂载失败，挂载路径不是目录')
    expect(root.querySelector('a[href*="pods?pod=ai%2Fstartup"]')).toBeTruthy()
    await click('＋ 创建算力任务')
    const chooseProject = async value => {
      await act(async () => {
        Simulate.change(root.querySelector('input[aria-label="命名空间"]'), {
          target: { value },
        })
      })
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 330))
      })
    }
    await chooseProject('empty')
    expect(root.textContent).toContain('此项目暂无获授权的资源池')
    expect(root.querySelector('fieldset').disabled).toBe(true)
    await chooseProject('research')
    expect(root.querySelector('fieldset').disabled).toBe(false)
    expect(root.querySelector('fieldset details').open).toBe(false)
    await click('收起表单')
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

test('uses the 950DT chip label with or without exporter samples', () => {
  const item = {
    metadata: {
      name: 'n',
      labels: {
        'node.kubernetes.io/npu.chip.name': 'Ascend950DT',
        'huawei.com/driver.version': '25.6.rc3.1',
      },
      annotations: {
        'node.kubesphere.io/accelerators': JSON.stringify([
          {
            kind: 'NPU',
            resource: 'huawei.com/npu',
            allocated: 8,
            allocatable: 8,
          },
        ]),
      },
    },
    status: {},
  }
  const card = { node: 'n', kind: 'NPU', model: 'Ascend950DT-Ascend-V120' }
  for (const cards of [[], [card]]) {
    const nodes = computeNodes([item], cards)
    expect(nodes[0].models).toBe('Ascend950DT')
    expect(nodes[0].npuDriver).toBe('25.6.rc3.1')
    expect(distribution(byKind(nodes, 'NPU'))[0]).toMatchObject({
      model: 'Ascend950DT',
      capacity: 8,
      allocated: 8,
      remaining: 0,
    })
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

test('counts sampled activity and confirms only fully covered, assigned idle cards', () => {
  const cards = [0, 1, 2, 3, 4].map(id => ({
    id,
    kind: 'NPU',
    deviceID: `npu-${id}`,
    utilization: 0,
  }))
  const rows = cards.map(c => ({
    ...c,
    utilization: Array.from({ length: 11 }, (_, t) => [t, '0']),
  }))
  rows[1].utilization[0][1] = '11'
  rows[2].utilization[0][1] = '100'
  rows[2].utilization[1][1] = '10'
  rows[3].utilization.pop()
  rows[4].utilization.shift()
  const r = {
    resource: 'huawei.com/npu',
    allocated: 5,
    allocatable: 5,
    capacityInfo: {},
  }
  const node = { name: 'worker', cards, resources: [r] }
  const stats = () =>
    activity([node], rows, historyPoints(rows, 0, 10, 1), 0, 10, 1)
  expect(stats()).toMatchObject({
    active: 2,
    low: 1,
    covered: 4,
    complete: 3,
    idle: 1,
    pending: [],
  })
  r.allocated = 3
  expect(stats().pending).toEqual([{ node: 'worker', ids: ['npu-0'] }])
  expect(allocatedZeros(['npu-0'], null)).toBeNull()
  expect(
    allocatedZeros(['npu-0'], { kubelet: true, ascendConflict: true })
  ).toBeNull()
  expect(
    allocatedZeros(['npu-0'], {
      kubelet: true,
      allocations: [{ deviceID: 'npu-1' }],
    })
  ).toBe(0)
  expect(
    allocatedZeros(['GPU-a'], {
      kubelet: true,
      allocations: [{ uuid: 'GPU-a' }],
    })
  ).toBe(1)
  expect(activity([node], [], [], 0, 10, 1)).toMatchObject({
    mean: null,
    peak: null,
    covered: 0,
  })
})

it('keeps the menu distinct while resolving access, for members and for admins', () => {
  const root = document.createElement('div')
  for (const [role, count] of [
    [undefined, 1],
    [false, 5],
    [true, 7],
  ]) {
    act(() => {
      render(
        <MemoryRouter>
          <ComputeMenu
            cluster="default"
            base="/compute/default"
            section="overview"
            admin={role}
          />
        </MemoryRouter>,
        root
      )
    })
    expect(root.querySelector('nav').children).toHaveLength(count)
    expect(!!root.querySelector('a[href$="/overview"]')).toBe(!!role)
  }
  act(() => {
    unmountComponentAtNode(root)
  })
})

it('shares concurrent queries, expires results and retries failed loads', async () => {
  const cache = new Map()
  const load = jest
    .fn()
    .mockResolvedValueOnce(1)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(2)
  const query = () => shared(cache, 'nodes', load)
  const first = query()
  expect(query()).toBe(first)
  await expect(first).resolves.toBe(1)
  expect(query()).toBe(first)
  cache.get('nodes').done -= 31000
  await expect(query()).rejects.toThrow('offline')
  await expect(query()).resolves.toBe(2)
  expect(load).toHaveBeenCalledTimes(3)
})
