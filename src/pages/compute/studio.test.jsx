import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act, Simulate } from 'react-dom/test-utils'
import { MemoryRouter } from 'react-router-dom'
import AI from './AI'
import DeviceSelect from './DeviceSelect'

jest.mock('utils/events', () => ({ eventKeys: {} }))

test('selects the 950DT resource for both model and unrestricted requests', () => {
  const root = document.createElement('div')
  const onChange = jest.fn()
  const nodes = [
    {
      pool: 'ai',
      model: 'Ascend950DT',
      cards: [],
      resources: [{ kind: 'NPU', resource: 'huawei.com/npu', allocatable: 8 }],
    },
  ]
  act(() => {
    render(
      <DeviceSelect
        nodes={nodes}
        spec={{ pool: 'ai' }}
        onChange={onChange}
        allowAny
      />,
      root
    )
  })
  const select = root.querySelector('select')
  expect(select.value).toBe('')
  for (const option of Array.from(select.options).slice(1)) {
    act(() => Simulate.change(select, { target: { value: option.value } }))
  }
  expect(onChange.mock.calls).toEqual([
    [{ resource: 'huawei.com/npu', gpu: '' }],
    [{ resource: 'huawei.com/npu', gpu: 'Ascend950DT' }],
  ])
  unmountComponentAtNode(root)
})

test('creates an instance without vLLM, then stops it without removing the volume', async () => {
  globals.app = { isMultiCluster: false }
  const root = document.createElement('div')
  const volume = {
    metadata: { name: 'files', uid: 'abc' },
    spec: { resources: { requests: { storage: '10Gi' } } },
  }
  let jobs = []
  global.request = {
    get: jest.fn(async url => {
      if (url.endsWith('/settings'))
        return {
          projects: ['demo'],
          studioImages: { jupyterlab: 'lab', 'code-server': 'code' },
        }
      if (url.includes('persistentvolumeclaims')) return { items: [volume] }
      return { items: jobs }
    }),
    post: jest.fn(async () => ({})),
    patch: jest.fn(async () => ({})),
    delete: jest.fn(),
  }
  const load = async (section, time) =>
    act(async () => {
      render(
        <MemoryRouter>
          <AI
            key={section}
            base="/compute/default"
            section={section}
            cluster="default"
            project="demo"
            nodes={[]}
            time={time}
            reload={() => {}}
          />
        </MemoryRouter>,
        root
      )
      await new Promise(resolve => setTimeout(resolve, 20))
    })
  await load('workspaces', 1)
  expect(root.textContent).toContain('10Gi')
  await load('instances', 2)
  await act(async () => {
    await new Promise(r => setTimeout(r, 20))
  })
  act(() => Simulate.click(root.querySelector('button')))
  const form = root.querySelector('form')
  act(() =>
    Simulate.change(form.querySelector('input'), { target: { value: 'lab' } })
  )
  act(() =>
    Simulate.change(form.querySelector('select'), {
      target: { value: 'code-server' },
    })
  )
  await act(async () => {
    Simulate.submit(form)
  })
  const [url, body] = request.post.mock.calls[0]
  expect(url).toContain('/demo/developmentinstances')
  expect(body.spec).toMatchObject({
    tool: 'code-server',
    claimUID: 'abc',
    cards: 0,
    claim: 'files',
  })
  jobs = [
    {
      ...body,
      metadata: {
        ...body.metadata,
        generation: 1,
        resourceVersion: '12',
        uid: 'xyz',
      },
      status: { phase: 'Ready', observedGeneration: 1 },
    },
  ]
  await load('instances', 3)
  expect(root.textContent).toContain('打开 VS Code Web')
  await act(async () => {
    Simulate.click(
      Array.from(root.querySelectorAll('button')).find(
        b => b.textContent === '关机'
      )
    )
  })
  expect(request.patch.mock.calls[0][1].spec.replicas).toBe(0)
  expect(request.delete).not.toHaveBeenCalled()
  jobs[0].status.phase = 'Stopped'
  await load('instances', 4)
  act(() =>
    Simulate.click(
      Array.from(root.querySelectorAll('button')).find(
        b => b.textContent === '调整配置'
      )
    )
  )
  const adjust = root.querySelector('form')
  act(() =>
    Simulate.change(adjust.querySelector('select'), {
      target: { value: 'jupyterlab' },
    })
  )
  await act(async () => {
    Simulate.submit(adjust)
  })
  expect(request.patch.mock.calls[1][1].spec).toMatchObject({
    replicas: 1,
    tool: 'jupyterlab',
    stopAt: null,
  })
  await load('workspaces', 5)
  expect(root.querySelector('tbody button').disabled).toBe(true)
  unmountComponentAtNode(root)
})

test('launches a template and binds the newly created workspace by UID', async () => {
  globals.app = { isMultiCluster: false }
  const root = document.createElement('div')
  global.request = {
    get: jest.fn(async () => ({ items: [] })),
    post: jest.fn(async (url, body) => ({
      metadata: { ...body.metadata, uid: 'fresh' },
    })),
  }
  const provided = {
    data: {
      projects: ['demo'],
      runtimes: [
        { id: 'lab', arch: 'arm64', device: 'cpu', tool: 'jupyterlab' },
      ],
      profiles: [
        {
          id: 'dev',
          title: 'Python',
          enabled: true,
          runtime: 'lab',
          cpu: 2,
          memory: 4,
          cards: 0,
          hours: 8,
          size: 20,
        },
      ],
    },
  }
  await act(async () => {
    render(
      <MemoryRouter>
        <AI
          provided={provided}
          launch={{ project: 'demo', profile: 'dev' }}
          section="instances"
          cluster="default"
          project="demo"
          nodes={[]}
          time={1}
          reload={() => {}}
        />
      </MemoryRouter>,
      root
    )
    await new Promise(resolve => setTimeout(resolve, 30))
  })
  const form = root.querySelector('form')
  expect(form).toBeTruthy()
  act(() =>
    Simulate.change(form.querySelector('input'), {
      target: { value: 'sample' },
    })
  )
  await act(async () => {
    Simulate.submit(form)
  })
  expect(request.post.mock.calls[0][1].metadata.name).toBe('ws-sample')
  expect(request.post.mock.calls[1][1].spec).toMatchObject({
    profile: 'dev',
    claimUID: 'fresh',
    claim: 'ws-sample',
    cards: 0,
  })
  act(() => {
    unmountComponentAtNode(root)
  })
})
