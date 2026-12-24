import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act, Simulate } from 'react-dom/test-utils'
import Clusters from './index'

jest.mock('mobx-react', () => ({ inject: () => C => C, observer: C => C }))
jest.mock('utils/action', () => ({ trigger: C => C }))
jest.mock('stores/cluster', () => jest.fn())
jest.mock('components/Tables/Base/FilterInput', () => () => null)
jest.mock('components/Cards/Banner', () => ({ extra }) => extra)
jest.mock('components/Cards/EmptyList', () => () => null)
jest.mock('clusters/components/Cards/Cluster', () => () => null, {
  virtual: true,
})
jest.mock('clusters/components/Modals/EditBasicInfo', () => () => null, {
  virtual: true,
})
jest.mock('components/Base', () => ({ Modal: ({ children }) => children }))
jest.mock('@kube-design/components', () => ({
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
