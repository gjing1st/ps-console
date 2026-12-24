import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { render, unmountComponentAtNode } from 'react-dom'
import { act, Simulate } from 'react-dom/test-utils'
import { nativeCall, NativeDialog, NativeList } from './Native'

jest.mock('components/Base', () => ({ Modal: ({ children }) => children }))
jest.mock('@kube-design/components', () => ({
  Icon: () => null,
  Button: ({ children, onClick, disabled }) => (
    <button disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
}))
const record = {
  uid: 'east-id',
  name: 'east',
  nodeCount: 2,
  checkedAt: '2026-01-01T00:00:00Z',
  ready: true,
  revision: '12',
  nodes: ['worker'],
  endpoint: 'https://test:6443',
}
let root
beforeEach(() => {
  root = document.createElement('div')
  document.body.appendChild(root)
  global.request = {
    get: jest.fn(async () => ({ items: [record] })),
    post: jest.fn(async () => record),
    delete: jest.fn(async () => ({ removed: true })),
  }
})
afterEach(() => {
  unmountComponentAtNode(root)
  root.remove()
})
const button = label =>
  Array.from(document.body.querySelectorAll('button')).find(b =>
    b.textContent.includes(label)
  )
const click = async label => {
  await act(async () => {
    Simulate.click(button(label))
  })
}
test('native import requires preview, explicit identity confirmation and fresh credentials', async () => {
  const done = jest.fn()
  render(<NativeDialog mode="add" done={done} />, root)
  act(() => {
    Simulate.change(document.body.querySelector('input'), {
      target: { value: 'east' },
    })
    Simulate.change(document.body.querySelector('textarea'), {
      target: { value: 'private-config' },
    })
  })
  await click('只读预检')
  expect(request.post).toHaveBeenCalledTimes(1)
  expect(document.body.textContent).toContain('east-id')
  expect(document.body.textContent).not.toContain('private-config')
  expect(button('确认纳管').disabled).toBe(true)
  act(() => {
    Simulate.change(document.body.querySelector('[type=checkbox]'), {
      target: { checked: true },
    })
  })
  await click('确认纳管')
  expect(request.post.mock.calls[1][1]).toEqual({
    name: 'east',
    uid: 'east-id',
    kubeconfig: 'private-config',
  })
  expect(done).toHaveBeenCalled()
})
test('existing platform import does not call native enrollment', async () => {
  const legacy = jest.fn()
  render(<NativeDialog mode="add" legacy={legacy} />, root)
  await click('已有磐枢')
  expect(legacy).toHaveBeenCalled()
  expect(request.post).not.toHaveBeenCalled()
})
test('reader sees no credential or detach buttons', async () => {
  await act(async () => {
    render(
      <MemoryRouter>
        <NativeList manage={false}>
          {(rows, actions) =>
            rows.map(row => (
              <div key={row.uid}>
                {row.name}
                {actions(row).map(a => (
                  <button key={a.key}>{a.text}</button>
                ))}
              </div>
            ))
          }
        </NativeList>
      </MemoryRouter>,
      root
    )
  })
  expect(document.body.textContent).toContain('east')
  expect(button('更新凭据')).toBeUndefined()
  expect(button('解除纳管')).toBeUndefined()
})
test('detach is bound to the selected version and never calls remote delete', async () => {
  render(<NativeDialog mode="remove" cluster={record} done={jest.fn()} />, root)
  expect(button('解除纳管').disabled).toBe(true)
  act(() => {
    Simulate.change(document.body.querySelector('input'), {
      target: { value: 'east' },
    })
  })
  await click('解除纳管')
  expect(request.delete.mock.calls[0][0]).toMatch(
    /nativeclusters\/east-id\?revision=12$/
  )
})

test.each([true, false])(
  'expired platform session is actionable for JSON and text responses (%s)',
  async json => {
    const error = {
      status: 'Failure',
      message: 'Unauthorized: token not found in cache',
    }
    const response = { status: 401 }
    request.get.mockImplementation((url, body, options, reject) =>
      json ? reject(error, response) : reject(response, error)
    )
    await expect(nativeCall('get', 'clusters')).rejects.toMatchObject({
      status: 401,
      message: '平台登录已失效，请刷新页面并重新登录',
    })
  }
)

test('upgrade checks identity and requires explicit name without deleting from the browser', async () => {
  const done = jest.fn()
  request.post
    .mockResolvedValueOnce({ ...record, version: 'v3.4.1' })
    .mockResolvedValueOnce({ created: true })
  render(<NativeDialog mode="upgrade" cluster={record} done={done} />, root)
  act(() => {
    Simulate.change(document.body.querySelector('textarea'), {
      target: { value: 'config' },
    })
  })
  await click('只读预检')
  expect(request.post.mock.calls[0][1].confirm).toBeUndefined()
  expect(button('确认转为增强成员').disabled).toBe(true)
  act(() => {
    Simulate.change(document.body.querySelector('input'), {
      target: { value: 'east' },
    })
  })
  await click('确认转为增强成员')
  expect(request.post.mock.calls[1][1]).toMatchObject({
    uid: 'east-id',
    revision: '12',
    confirm: 'east',
  })
  expect(request.delete).not.toHaveBeenCalled()
  expect(done).toHaveBeenCalledWith({ created: true })
})

test('finish requests an identity and readiness check before retiring the source', async () => {
  const done = jest.fn()
  request.post.mockResolvedValueOnce({ finished: true })
  render(<NativeDialog mode="finish" cluster={record} done={done} />, root)
  act(() => {
    Simulate.change(document.body.querySelector('input'), {
      target: { value: 'east' },
    })
  })
  await click('完成增强切换')
  expect(request.post.mock.calls[0][1]).toEqual({
    uid: 'east-id',
    revision: '12',
    confirm: 'east',
    finish: true,
  })
  expect(request.delete).not.toHaveBeenCalled()
  expect(done).toHaveBeenCalledWith({ finished: true })
})
