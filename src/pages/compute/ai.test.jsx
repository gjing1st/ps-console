import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act, Simulate } from 'react-dom/test-utils'
import { MemoryRouter } from 'react-router-dom'
import { TextDecoder, TextEncoder } from 'util'
import AI from './AI'
import { summarize, exportSheet } from './Accounting'
import { stream } from './Chat'
import { call } from './schedule'

jest.mock('utils/events', () => ({ eventKeys: {} }))

test('preserves the usage API message for plain text failures', async () => {
  const error = {
    status: 503,
    message: '计量查询失败，请检查 Prometheus 和记录规则',
  }
  global.request = {
    get: (url, params, options, reject) => reject({ status: 503 }, error),
  }
  await expect(call('get', '/usage')).rejects.toEqual(error)
})

test('aggregates utilization by observed card time, excluding missing telemetry', () => {
  const rows = summarize(
    [
      { namespace: 'demo', cards: 2, observed: 1, busy: 80, idle: 0 },
      { namespace: 'demo', cards: 1, observed: 0.5, busy: 0, idle: 0.5 },
    ],
    'namespace'
  )
  expect(rows).toEqual([
    { id: 'demo', cards: 3, observed: 1.5, busy: 80, idle: 0.5 },
  ])
  expect(exportSheet([['a&b', '<tag>', 2]])).toContain('a&amp;b')
  expect(exportSheet([['<tag>']])).not.toContain('<tag>')
})

test('handles split UTF-8 and split SSE records', async () => {
  global.TextDecoder = TextDecoder
  const data = new TextEncoder().encode(
    'data: {"answer":"你好"}\r\n\r\ndata: [DONE]\n'
  )
  let i = 0
  const chunks = []
  await stream(
    {
      read: async () => ({ done: i >= data.length, value: data.slice(i, ++i) }),
    },
    v => chunks.push(v)
  )
  expect(chunks).toEqual([{ answer: '你好' }])
})

test('renders the model, deployment, monitoring, chat and accounting pages', async () => {
  globals.app = { isMultiCluster: false }
  const root = document.createElement('div')
  const obj = {
    metadata: { name: 'qwen', generation: 1, uid: 'test' },
    status: {
      observedGeneration: 1,
      phase: 'Ready',
      updated: 1,
      available: 1,
      endpoint: 'http://ai-qwen.demo.svc:8000/v1',
    },
    spec: { model: 'qwen', claim: 'models', version: 'v1', replicas: 1 },
  }
  global.request = {
    get: jest.fn(async url => {
      if (url.endsWith('/settings'))
        return { projects: ['demo'], image: 'local/vllm:v0.11.0' }
      if (url.includes('/metrics/'))
        return { metrics: { input: 45, output: 0 } }
      if (url.includes('/usage?'))
        return { items: [{ namespace: 'demo', node: 'node1', cards: 3 }] }
      return { items: [obj] }
    }),
  }
  for (const [section, expected] of Object.entries({
    models: '导入模型',
    serving: '自定义部署',
    inference: '45 Token/s',
    playground: 'OpenAI',
    usage: '分配与使用',
    ranking: 'demo',
    efficiency: 'node1',
  })) {
    await act(async () => {
      render(
        <MemoryRouter>
          <AI
            key={section}
            section={section}
            base="/compute/default"
            project="demo"
            cluster="default"
            time={1}
            nodes={[]}
          />
        </MemoryRouter>,
        root
      )
      await new Promise(r => setTimeout(r, 10))
    })
    expect(root.textContent).toContain(expected)
    if (section === 'serving') {
      expect(root.textContent).toContain('已更新 1 · 可用 1')
      expect(root.textContent).toContain(
        'http://ai-qwen.demo.svc:8000/v1/chat/completions'
      )
      expect(
        root.querySelector('a[href$="/playground?service=qwen"]')
      ).toBeTruthy()
    }
  }
  unmountComponentAtNode(root)
})

test('ready model to single-card deployment submits only on explicit click', async () => {
  const root = document.createElement('div')
  const model = {
    metadata: { name: 'qwen', generation: 1 },
    status: { phase: 'Ready', observedGeneration: 1, weightBytes: 4 * 2 ** 30 },
    spec: { version: 'v1' },
  }
  const node = {
    model: '4090',
    name: 'demo',
    pool: 'lab',
    state: '就绪',
    resources: [
      {
        resource: 'nvidia.com/gpu',
        allocated: 0,
        kind: 'GPU',
        allocatable: 1,
        capacityInfo: { eligible: 1 },
      },
    ],
    cards: [
      { kind: 'GPU', memory_used_bytes: 0, memory_total_bytes: 24 * 2 ** 30 },
    ],
  }
  global.request = {
    get: jest.fn(async url => ({
      items: url.includes('/pools')
        ? [{ name: 'lab', enabled: true }]
        : url.endsWith('/aimodels')
        ? [model]
        : [],
    })),
    post: jest.fn(async () => ({})),
  }
  await act(async () => {
    render(
      <MemoryRouter>
        <AI
          provided={{ data: { projects: ['demo'], image: 'registry/vllm:1' } }}
          base="/compute/default"
          nodes={[node]}
          section="serving"
          project="demo"
          cluster="default"
          time={1}
          reload={() => {}}
        />
      </MemoryRouter>,
      root
    )
  })
  expect(request.post).not.toHaveBeenCalled()
  const button = Array.from(root.querySelectorAll('button')).find(
    el => el.textContent === '一键部署'
  )
  expect(button.disabled).toBe(false)
  await act(async () => {
    Simulate.click(button)
  })
  expect(request.post.mock.calls[0][1]).toMatchObject({
    kind: 'InferenceService',
    metadata: { namespace: 'demo', name: 'qwen-api' },
    spec: {
      model: 'qwen',
      access: 'ClusterIP',
      gpu: '4090',
      cards: 1,
      pool: 'lab',
    },
  })
  unmountComponentAtNode(root)
})
