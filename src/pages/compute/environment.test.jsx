import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act, Simulate } from 'react-dom/test-utils'
import { MemoryRouter, Route } from 'react-router-dom'
import Compute from './index'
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
    '/compute/demo/studioConfig'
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
    Simulate.click(root.querySelector('button'))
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
