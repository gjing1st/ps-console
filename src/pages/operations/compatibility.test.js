import {
  syncText,
  readOverview,
  fromSnapshot,
  capabilityError,
} from './compatibility'
import { podMatches, podCounts } from './scope'

const old = {
  nodes: [{ ready: true }],
  components: { dns: [1, 1], network: [1, 2] },
  total: 3,
  pods: [
    { state: 'Ready', restarts: 5 },
    { state: 'Terminating' },
    { phase: 'Failed' },
  ],
}
test('legacy overview reads the complete snapshot before counting', async () => {
  const load = jest
    .fn()
    .mockResolvedValueOnce({ ...old, pods: [] })
    .mockResolvedValueOnce(old)
  const data = await readOverview(load)
  expect(load.mock.calls).toEqual([[true], [false]])
  expect(data.health.components).toEqual({ ready: 1, total: 2 })
  expect(podCounts(data)).toEqual({
    ready: 1,
    active: 1,
    unready: 0,
    failed: 1,
    terminating: 1,
  })
  expect(old.pods.filter(p => podMatches(p, 'unready'))).toHaveLength(0)
  expect(old.pods.filter(p => podMatches(p, 'restarts'))).toHaveLength(1)
  expect(() => fromSnapshot({ ...old, pods: [] })).toThrow()
  const modern = jest.fn().mockResolvedValue(data)
  await readOverview(modern)
  expect(modern).toHaveBeenCalledTimes(1)
})
test('partial summaries preserve pod counters without inferring unavailable fields', async () => {
  const data = await readOverview(async () => ({
    ...old,
    pods: [],
    health: { pods: { ready: 1, total: 3 }, failed: 4 },
  }))
  expect(data.health.pods.ready).toBe(1)
  expect(data.health.failed).toBe(4)
  expect(data.health.nodes.ready).toBe(1)
})
test('separate missing API, authorization and timeout', () => {
  expect(capabilityError({ status: 404 })).toContain('未提供')
  expect(capabilityError({ code: 403 })).toContain('无权')
  expect(capabilityError({ status: 504 })).toContain('超时')
})
test('only the host can retain a local notification manager', () => {
  const record = {
    clusters: [{ name: 'a', status: 'ManagedLabelFalse' }],
    generation: 2,
    observedGeneration: 2,
  }
  expect(syncText(record, { name: 'a', isHost: true })).toBe('本地保留')
  expect(syncText(record, { name: 'a' })).toBe('ManagedLabelFalse')
  expect(syncText({ ...record, generation: 3 }, { name: 'a' })).toBe('等待同步')
})
