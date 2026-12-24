const { EventEmitter } = require('events')
const httpProxy = require('http-proxy')
const register = require('./wsProxy')

jest.mock('http-proxy', () => ({ createProxyServer: jest.fn() }))
jest.mock('../libs/utils', () => ({
  getServerConfig: () => ({ server: { apiServer: { wsUrl: 'ws://api' } } }),
}))

test('every upgrade uses its own cookie, including the first connection', () => {
  const server = new EventEmitter()
  const proxy = new EventEmitter()
  const setHeader = jest.fn()
  proxy.ws = req => proxy.emit('proxyReqWs', { setHeader }, req)
  httpProxy.createProxyServer.mockReturnValue(proxy)
  register({ server })
  for (const cookie of ['token=first', 'a=b; token=second; c=d', undefined]) {
    server.emit('upgrade', { headers: { cookie } }, {}, null)
  }
  expect(setHeader.mock.calls).toEqual([
    ['Authorization', 'Bearer first'],
    ['Authorization', 'Bearer second'],
  ])
  expect(proxy.listenerCount('proxyReqWs')).toBe(1)
})

test('native terminal preserves the browser host for the upstream origin check', () => {
  const server = new EventEmitter()
  const proxy = new EventEmitter()
  const setHeader = jest.fn()
  proxy.ws = req => proxy.emit('proxyReqWs', { setHeader }, req)
  httpProxy.createProxyServer.mockReturnValue(proxy)
  register({ server })
  server.emit(
    'upgrade',
    {
      url: '/kapis/native.panshu.io/v1alpha1/nativeclusters/test/terminal',
      headers: { host: 'console:30880' },
    },
    {},
    null
  )
  expect(setHeader).toHaveBeenCalledWith('host', 'console:30880')
})
