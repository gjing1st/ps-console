import { podCounts, podMatches, readinessAge, nodeMatches } from './scope'
import { certificateSummary } from './Workbench'

jest.mock('utils/events', () => ({ eventKeys: {} }))

const pods = [
  { state: 'Ready' },
  { state: 'Ready', recent: 6 },
  { state: 'Pending' },
  { state: 'Evicted', phase: 'Failed' },
  { state: 'Terminating', phase: 'Failed' },
  { phase: 'Succeeded' },
]
test('dashboard counts agree with the drill-down scopes', () => {
  const counts = podCounts({ pods })
  expect(counts).toEqual({
    active: 3,
    ready: 2,
    unready: 1,
    failed: 1,
    terminating: 1,
  })
  for (const key of ['active', 'unready', 'failed', 'terminating']) {
    expect(pods.filter(p => podMatches(p, key))).toHaveLength(counts[key])
  }
  expect(podMatches(pods[1], 'attention')).toBe(true)
  expect(podMatches(pods[1], 'unready')).toBe(false)
  expect(nodeMatches({ ready: true, cordoned: true }, 'unready')).toBe(false)
  expect(nodeMatches({ ready: true, cordoned: true }, 'cordoned')).toBe(true)
  expect(
    podCounts({
      pods: [],
      health: { pods: { total: 3, ready: 2 }, failed: 1, terminating: 1 },
    })
  ).toEqual(counts)
})
test('creation timestamps do not become failure durations', () => {
  const time = new Date(172801000).toISOString()
  expect(readinessAge([{ since: 1, sinceSource: 'created' }], time)).toContain(
    '起点未知'
  )
  expect(readinessAge([{ since: 1 }], time)).toContain('起点未知')
  expect(
    readinessAge([{ since: 1, sinceSource: 'readyTransition' }], time)
  ).toContain('2 天')
})
test('certificate risks are only computed from observed sources', () => {
  expect(certificateSummary({})).toEqual({ available: 0, total: 5, risks: '—' })
  expect(certificateSummary({ ca: 3384, monitorError: 1 })).toEqual({
    available: 1,
    total: 5,
    risks: 0,
  })
  expect(
    certificateSummary({
      ca: 0,
      clientCert: 30,
      serverCert: 31,
      managedCert: NaN,
    })
  ).toEqual({ available: 3, total: 5, risks: 2 })
})
