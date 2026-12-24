import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act } from 'react-dom/test-utils'
import Projects from './index'

jest.mock('utils/events', () => ({ eventKeys: {} }))
jest.mock('components/Base', () => ({}))
jest.mock('components/Cards/Banner', () => () => null)
jest.mock('components/HOCs/withList', () => ({
  __esModule: true,
  default: () => C => C,
  ListPage: ({ children }) => children,
}))
jest.mock('components/Tables/List', () => ({ columns, data, isLoading }) =>
  isLoading
    ? 'blocked'
    : data.map(row =>
        columns.find(col => col.key === 'namespace_pod_count').render(row)
      )
)
jest.mock('stores/project', () => class {})
test('monitoring does not block project rows and late samples cannot overwrite a new page', async () => {
  globals.app = { isMultiCluster: true }
  const root = document.createElement('div')
  const list = { data: [{ name: 'test' }] }
  const store = { list, fetchList: async () => list.data }
  const pending = []
  global.request = {
    get: jest.fn(() => new Promise(resolve => pending.push(resolve))),
  }
  const view = render(
    <Projects
      match={{ params: { cluster: 'west' } }}
      getSortOrder={() => null}
      store={store}
      tableProps={{ data: list.data, filters: {} }}
    />,
    root
  )
  try {
    await act(async () => {
      await view.getData()
    })
    expect(root.textContent).toContain('加载中')
    expect(request.get.mock.calls[0][0]).toContain('clusters/west/')
    await act(async () => {
      await view.getData({ page: 2 })
    })
    const sample = n => ({
      results: [
        {
          metric_name: 'namespace_pod_count',
          data: { result: [{ metric: { namespace: 'test' }, value: [1, n] }] },
        },
      ],
    })
    await act(async () => {
      pending[1](sample('0'))
    })
    await act(async () => {
      pending[0](sample('9'))
    })
    expect(root.textContent).toBe('0')
    await act(async () => {
      await view.getData({ silent: true })
      pending[2]({ results: [] })
    })
    expect(root.textContent).toContain('未采集')
    await act(async () => {
      await view.getData({ silent: true })
    })
    expect(root.textContent).toContain('未采集')
    await act(async () => {
      pending[3](sample('0'))
    })
    expect(root.textContent).toBe('0')
    request.get.mockRejectedValueOnce({ status: 403 })
    await act(async () => {
      await view.loadMonitor()
    })
    expect(root.textContent).toContain('无权查看')
    expect(root.textContent).not.toContain('blocked')
  } finally {
    unmountComponentAtNode(root)
  }
})
