import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act, Simulate } from 'react-dom/test-utils'
import { MemoryRouter, Route } from 'react-router-dom'
import Compute from './index'
import Workbench from './Workbench'
import AI from './AI'
import Environment from './Environment'
import { byName, newest, defaultPeriod, useRefresh } from './refresh'

jest.mock('utils/events', () => ({ eventKeys: {} }))

let root
beforeEach(() => {
  globals.app = { isMultiCluster: false }
  root = document.createElement('div')
  document.body.appendChild(root)
})
afterEach(() => {
  unmountComponentAtNode(root)
  root.remove()
  jest.useRealTimers()
})
test('stable node and Pod order when the backend shuffles equal timestamps', () => {
  const rows = ['worker10', 'worker2', 'worker1'].map(name => ({
    name,
    created: '2026-01-01',
  }))
  expect(
    rows
      .slice()
      .sort(byName)
      .map(x => x.name)
  ).toEqual(['worker1', 'worker2', 'worker10'])
  expect(
    rows
      .slice()
      .reverse()
      .sort(newest)
  ).toEqual(rows.slice().sort(byName))
})
test('no implicit task polling, user choice persists per page and pauses in dialogs', () => {
  expect(defaultPeriod('tasks')).toBe(0)
  expect(defaultPeriod('overview')).toBe(60)
  expect(defaultPeriod('queue')).toBe(30)
  jest.useFakeTimers()
  let state
  function Demo({ page }) {
    state = useRefresh('dev', page)
    return null
  }
  const show = page =>
    act(() => {
      render(<Demo page={page} />, root)
    })
  show('tasks')
  act(() => {
    jest.advanceTimersByTime(60000)
  })
  expect(state.tick).toBe(0)
  act(() => state.choose(30))
  const overlay = document.createElement('div')
  overlay.setAttribute('role', 'dialog')
  root.appendChild(overlay)
  act(() => {
    jest.advanceTimersByTime(30000)
  })
  expect(state.tick).toBe(0)
  overlay.remove()
  act(() => {
    jest.advanceTimersByTime(30000)
  })
  expect(state.tick).toBe(1)
  show('instances')
  expect(state.seconds).toBe(0)
  act(() => {
    unmountComponentAtNode(root)
  })
  show('tasks')
  expect(state.seconds).toBe(30)
  act(() => state.choose(0))
})
test('different guidance for missing setup, missing permissions and administrators', () => {
  const show = data =>
    act(() => {
      render(
        <MemoryRouter>
          <AI section="instances" base="/compute/demo" provided={{ data }} />
        </MemoryRouter>,
        root
      )
    })
  show({})
  expect(root.textContent).toContain('联系平台管理员')
  expect(root.textContent).not.toContain('ai_projects')
  show({ configured: true, projects: [] })
  expect(root.textContent).toContain('暂无可访问')
  show({ admin: true })
  expect(root.querySelector('a').getAttribute('href')).toBe(
    '/compute/demo/basicConfig'
  )
})
test('configuration requires management permission and saves the selected project', async () => {
  const reload = jest.fn()
  global.request = {
    get: jest.fn(async () => ({
      namespaces: ['research'],
      classes: [],
      architectures: ['arm64'],
    })),
    put: jest.fn(async () => ({ saved: true })),
  }
  const show = async admin =>
    act(async () => {
      render(
        <MemoryRouter>
          <Environment
            section="basicConfig"
            settings={{ data: { admin, version: '12', size: 20 } }}
            ai="ai"
            reload={reload}
          />
        </MemoryRouter>,
        root
      )
    })
  await show(false)
  expect(request.get).not.toHaveBeenCalled()
  await show(true)
  act(() =>
    Simulate.change(root.querySelector('input'), { target: { checked: true } })
  )
  await act(async () => {
    Simulate.click(
      Array.from(root.querySelectorAll('button')).find(el =>
        el.textContent.includes('保存配置')
      )
    )
  })
  expect(request.put.mock.calls[0][1]).toMatchObject({
    projects: ['research'],
    version: '12',
  })
  expect(reload).toHaveBeenCalled()
})

test('disabled development environment requests no inventory, device metrics or capacity', async () => {
  global.request = {
    get: jest.fn(async url =>
      url.includes('/settings') ? { admin: true, projects: [] } : { items: [] }
    ),
  }
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/compute/default/instances']}>
        <Route path="/compute/:cluster?/:section?" component={Compute} />
      </MemoryRouter>,
      root
    )
    await new Promise(resolve => setTimeout(resolve, 20))
  })
  expect(root.textContent).toContain('前往配置')
  expect(root.textContent).toContain('系统配置')
  expect(root.querySelector('[aria-label="自动刷新间隔"]').value).toBe('0')
  expect(
    request.get.mock.calls.some(([url]) =>
      /nodes|monitoring|capacity/.test(url)
    )
  ).toBe(false)
})

test('member lands on project home without loading administrator inventory', async () => {
  global.request = {
    get: jest.fn(async url =>
      url.includes('/settings')
        ? { admin: false, projects: ['demo'] }
        : { items: [] }
    ),
  }
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/compute']}>
        <Route path="/compute/:cluster?/:section?" component={Compute} />
      </MemoryRouter>,
      root
    )
    await new Promise(resolve => setTimeout(resolve, 50))
  })
  expect(root.textContent).not.toContain('选择环境开始开发')
  expect(root.textContent).toContain('本项目尚未开放开发环境')
  expect(root.textContent).not.toContain('系统配置')
  expect(root.textContent).not.toContain('调度管理')
  expect(
    request.get.mock.calls.some(([url]) =>
      /nodes|monitoring|capacity/.test(url)
    )
  ).toBe(false)
})

test('admin navigation stays stable and pending nodes never show an empty cluster', async () => {
  let finish
  const pending = new Promise(resolve => {
    finish = resolve
  })
  global.request = {
    get: jest.fn(async url =>
      url.includes('/settings?') ? { admin: true, projects: ['demo'] } : pending
    ),
  }
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/compute/default/home']}>
        <Route path="/compute/:cluster?/:section?" component={Compute} />
      </MemoryRouter>,
      root
    )
    await new Promise(resolve => setTimeout(resolve, 30))
  })
  expect(root.textContent).toContain('系统配置')
  await act(async () => {
    root.querySelector('a[href$="/overview"]').click()
  })
  expect(root.textContent).toContain('系统配置')
  expect(root.textContent).toContain('正在读取算力资源')
  expect(root.textContent).not.toContain('未发现 GPU')
  expect(
    request.get.mock.calls.filter(([url]) => url.includes('view=access'))
  ).toHaveLength(1)
  await act(async () => {
    finish({ items: [], results: [] })
  })
  expect(root.textContent).toContain('未发现 GPU')
})

test('transient access errors preserve the admin menu without granting access', async () => {
  let attempt = 0
  global.request = {
    get: jest.fn(async url => {
      if (!url.includes('/settings?')) return { items: [], results: [] }
      attempt += 1
      if (attempt === 2) throw new Error('timeout')
      return { admin: attempt === 1, projects: [] }
    }),
  }
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/compute/default/overview']}>
        <Route path="/compute/:cluster?/:section?" component={Compute} />
      </MemoryRouter>,
      root
    )
    await new Promise(resolve => setTimeout(resolve, 25))
  })
  const reload = () =>
    act(async () => {
      Simulate.click(
        Array.from(root.querySelectorAll('button')).find(
          x => x.textContent.trim() === '刷新'
        )
      )
    })
  await reload()
  expect(root.textContent).toContain('系统配置')
  expect(root.textContent).toContain('timeout')
  await reload()
  expect(root.textContent).not.toContain('系统配置')
  expect(root.textContent).toContain('暂无可访问的项目')
})

test('project workbench separates waiting, assigned and unavailable data', async () => {
  global.request = {
    get: jest.fn(async url => {
      if (url.includes('view=usage'))
        return url.includes('team2')
          ? { quotas: {} }
          : {
              tasks: [
                {
                  name: 'one',
                  resources: { 'huawei.com/Ascend910': 2 },
                  queued: true,
                },
                {
                  name: 'bound',
                  resources: { 'huawei.com/Ascend910': 1 },
                  queued: false,
                },
              ],
              quotas: {
                research: {
                  hard: { 'requests.huawei.com/Ascend910': '8' },
                  used: { 'requests.huawei.com/Ascend910': '1' },
                },
              },
            }
      return { items: [] }
    }),
  }
  const show = (project, section) =>
    act(async () => {
      render(
        <MemoryRouter>
          <Workbench
            settings={{ data: { projects: ['team1', 'team2'] } }}
            section={section}
            project={project}
            base="/compute/demo"
            cluster="demo"
            time={1}
          />
        </MemoryRouter>,
        root
      )
    })
  await show('team1', 'home')
  expect(root.textContent).toContain('Ascend910 × 3')
  expect(root.textContent).toContain('Ascend910 1 / 8')
  await show('team1', 'myQueue')
  expect(root.textContent).toContain('one')
  expect(root.textContent).not.toContain('bound')
  await show('team2', 'myUsage')
  expect(root.textContent).toContain('没有查看权限')
  expect(root.textContent).not.toContain('Ascend910')
})

test('external metering and setup guidance remain independent', async () => {
  global.request = {
    get: jest.fn(async url =>
      url.includes('accounting')
        ? { status: 'missing' }
        : {
            namespaces: ['test'],
            controller: true,
            classes: ['local'],
            defaultClass: 'local',
            architectures: ['arm64'],
          }
    ),
  }
  await act(async () => {
    render(
      <MemoryRouter>
        <Environment
          section="basicConfig"
          base="/compute/default"
          ai="ai"
          settings={{
            data: {
              admin: true,
              projects: ['test'],
              runtimes: [{ arch: 'amd64', tool: 'jupyter' }],
            },
          }}
        />
      </MemoryRouter>,
      root
    )
  })
  expect(root.textContent).toContain('下一步 · 开发镜像')
  expect(root.textContent).toContain('未找到算力计量规则')
})

test('skip is reversible and scoped to the current cluster; catalogs stay separate', async () => {
  global.request = {
    get: jest.fn(async url =>
      url.includes('accounting')
        ? { status: 'missing' }
        : {
            namespaces: ['team'],
            controller: true,
            classes: [],
            architectures: ['arm64'],
          }
    ),
  }
  const data = {
    admin: true,
    projects: ['team'],
    size: 20,
    runtimes: [
      {
        tool: 'jupyterlab',
        arch: 'arm64',
        device: 'cpu',
        id: 'dev',
        image: 'local/dev:1',
      },
      {
        tool: 'vllm',
        arch: 'arm64',
        device: 'gpu',
        id: 'infer',
        image: 'local/llm:1',
      },
    ],
  }
  const show = async (section, base = '/compute/demo') =>
    act(async () => {
      render(
        <MemoryRouter>
          <Environment
            key={section + base}
            section={section}
            base={base}
            ai="ai"
            settings={{ data }}
          />
        </MemoryRouter>,
        root
      )
    })
  const click = label =>
    act(() => {
      Simulate.click(
        Array.from(root.querySelectorAll('button')).find(el =>
          el.textContent.includes(label)
        )
      )
    })
  await show('basicConfig')
  click('跳过开发准备')
  expect(root.textContent).toContain('推理准备 · 2 / 3')
  expect(root.textContent).toContain('下一步 · 推理镜像')
  await show('servingConfig')
  expect(root.textContent).toContain('推理准备 · 2 / 3')
  expect(root.querySelectorAll('fieldset')).toHaveLength(1)
  expect(root.querySelector('legend').textContent).toBe('infer')
  click('＋ vLLM')
  const input = root.querySelectorAll('fieldset')[1].querySelectorAll('input')
  expect(input[0].value).toBe('vllm-gpu-arm64')
  act(() => {
    Simulate.change(input[2], { target: { value: 'local/custom:v3.3.1' } })
  })
  expect(input[1].value).toContain('v3.3.1')
  act(() => {
    Simulate.change(input[2], { target: { value: 'local/llm:1' } })
  })
  expect(root.textContent).toContain('该推理镜像已登记')
  expect(
    Array.from(root.querySelectorAll('button')).find(el =>
      el.textContent.includes('保存配置')
    ).disabled
  ).toBe(true)
  await show('runtimes', '/compute/other')
  expect(root.textContent).toContain('开发准备')
  expect(root.querySelectorAll('fieldset')).toHaveLength(1)
  expect(root.querySelector('legend').textContent).toBe('dev')
  click('VS Code Web')
  expect(root.textContent).toContain('code-server-cpu-arm64')
  await show('basicConfig')
  click('恢复开发准备')
  expect(root.textContent).toContain('下一步 · 存储与访问')
})
