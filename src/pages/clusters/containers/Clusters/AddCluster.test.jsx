import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act, Simulate } from 'react-dom/test-utils'
import ClusterStore from 'stores/cluster'
import Clusters from './index'

jest.mock('mobx-react', () => ({ inject: () => C => C, observer: C => C }))
jest.mock('utils/action', () => ({ trigger: C => C }))
jest.mock('stores/cluster', () => jest.fn())
jest.mock('components/Tables/Base/FilterInput', () => () => null)
jest.mock('components/Cards/Banner', () => ({ extra }) => extra)
jest.mock('components/Cards/EmptyList', () => () => null)
jest.mock(
  'clusters/components/Cards/Cluster',
  () => ({ data, onEnter, itemActions }) => (
    <button data-member={data.name} onClick={() => onEnter(data.name)}>
      {data.name}
      {itemActions.map(a => a.text).join(',')}
    </button>
  ),
  {
    virtual: true,
  }
)
jest.mock('clusters/components/Modals/EditBasicInfo', () => () => null, {
  virtual: true,
})
jest.mock('components/Base', () => ({ Modal: ({ children }) => children }))
jest.mock('@kube-design/components', () => ({
  Pagination: ({ total }) => <span data-total={total} />,
  Button: ({ children, onClick }) => (
    <button onClick={onClick}>{children}</button>
  ),
}))

test('toolbar offers native import before launching the existing platform wizard', () => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const original = {
    globals: global.globals,
    t: global.t,
    request: global.request,
  }
  global.globals = { app: { getActions: () => ['create'] } }
  global.t = key => key
  global.request = { get: jest.fn(() => new Promise(() => {})) }
  jest
    .spyOn(Clusters.prototype, 'componentDidMount')
    .mockImplementation(() => {})
  jest.spyOn(Clusters.prototype, 'renderList').mockReturnValue(<div>host</div>)
  try {
    const page = render(<Clusters rootStore={{ routing: {} }} />, root)
    page.trigger = jest.fn()
    const click = text =>
      Simulate.click(
        Array.from(document.body.querySelectorAll('button')).find(b =>
          b.textContent.includes(text)
        )
      )
    act(() => {
      click('ADD_CLUSTER')
    })
    expect(page.state.dialog).toMatchObject({ mode: 'add' })
    expect(document.body.textContent).toContain('原生 Kubernetes')
    expect(page.trigger).not.toHaveBeenCalled()
    act(() => {
      click('已有磐枢平台')
    })
    expect(page.trigger).toHaveBeenCalledWith('cluster.add', expect.anything())
    expect(page.state.dialog).toBeNull()
  } finally {
    unmountComponentAtNode(root)
    root.remove()
    jest.restoreAllMocks()
    Object.assign(global, original)
  }
})

test('both registries render under the same heading and use distinct routes', async () => {
  const root = document.createElement('div')
  const original = {
    globals: global.globals,
    t: global.t,
    request: global.request,
  }
  global.globals = { app: { getActions: () => ['create'] } }
  global.t = key => key
  global.request = {
    get: jest.fn(async () => ({
      items: [{ uid: 'bare-id', name: 'bare', actions: ['get'] }],
    })),
  }
  const routing = { push: jest.fn() }
  jest
    .spyOn(Clusters.prototype, 'componentDidMount')
    .mockImplementation(() => {})
  ClusterStore.mockImplementation(() => ({
    list: { data: [{ name: 'enhanced' }] },
  }))
    .mockImplementationOnce(() => ({ list: { data: [{ name: 'enhanced' }] } }))
    .mockImplementationOnce(() => ({ list: { data: [] } }))
  try {
    await act(async () => {
      render(<Clusters rootStore={{ routing }} />, root)
    })
    expect(root.querySelector('[data-total="2"]')).toBeTruthy()
    expect(root.textContent.match(/MEMBER_CLUSTER_TCAP_PL/g)).toHaveLength(1)
    expect(
      root.querySelector('[data-member="bare"]').textContent
    ).not.toContain('解除纳管')
    for (const name of ['enhanced', 'bare'])
      Simulate.click(root.querySelector(`[data-member="${name}"]`))
    expect(routing.push.mock.calls).toEqual([
      ['/clusters/enhanced/overview'],
      ['/clusters/native/bare-id/overview?namespace=default'],
    ])
  } finally {
    unmountComponentAtNode(root)
    jest.restoreAllMocks()
    Object.assign(global, original)
  }
})
