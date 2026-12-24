import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act } from 'react-dom/test-utils'
import { MemoryRouter, Route } from 'react-router-dom'
import Compute from './index'
import Operations from '../operations'

jest.mock('utils/events', () => ({ eventKeys: {} }))
jest.mock(
  'stores/cluster',
  () =>
    class ClusterStore {
      list = {
        data: [
          { name: 'member-176', nodeCount: 2, isReady: true },
          { name: 'host', isHost: true, nodeCount: 1, isReady: true },
        ],
      }

      async fetchGrantedList() {
        return this.list.data
      }
    }
)

test.each(['/compute', '/compute/member-176/overview', '/operations'])(
  'cluster entry %s',
  async url => {
    globals.app = { isMultiCluster: true }
    global.request = {
      get: jest.fn(async () => ({ image: 'legacy', projects: [] })),
    }
    const root = document.createElement('div')
    try {
      await act(async () => {
        render(
          <MemoryRouter initialEntries={[url]}>
            <Route path="/compute/:cluster?/:section?" component={Compute} />
            <Route
              path="/operations/:cluster?/:section?"
              component={Operations}
            />
          </MemoryRouter>,
          root
        )
        await new Promise(resolve => setTimeout(resolve, 30))
      })
      if (url === '/operations') {
        expect(root.querySelectorAll('main a')).toHaveLength(2)
        expect(root.querySelector('main a').getAttribute('href')).toBe(
          '/operations/host/overview'
        )
        expect(root.textContent).toContain('成员集群')
      } else {
        expect(root.textContent).toContain('未返回算力菜单权限')
        expect(root.textContent).not.toContain('正在读取权限')
        expect(root.querySelector('select').value).toBe(
          url === '/compute' ? 'host' : 'member-176'
        )
        expect(
          request.get.mock.calls.some(([path]) => path.endsWith('/nodes'))
        ).toBe(false)
      }
    } finally {
      unmountComponentAtNode(root)
    }
  }
)
