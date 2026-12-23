import {
  capacityBreakdown,
  attachCapacity,
  estimate,
  classify,
  duration,
} from './insights'
import { readDevices } from './data'
import { byKind } from './dashboard'

test('pool capacity uses backend eligibility independently of telemetry', () => {
  const a = {
    resource: 'nvidia.com/gpu',
    kind: 'GPU',
    allocatable: 2,
    allocated: 0,
  }
  const c = {
    kind: 'GPU',
    utilization: 0,
    memory_used_bytes: 0,
    memory_total_bytes: 8 * 2 ** 30,
  }
  const n = { name: 'node', pool: 'train', cards: [c, c], resources: [a] }
  const row = {
    node: n.name,
    pool: 'train',
    poolTitle: '训练',
    resource: a.resource,
    total: 2,
    eligible: 2,
    allocated: 0,
    reasons: [],
  }
  const get = (cards, extra) =>
    byKind(
      attachCapacity([{ ...n, cards }], { items: [{ ...row, ...extra }] }),
      'GPU'
    )[0]
  expect(get(n.cards).poolLabel).toBe('训练（train）')
  expect(estimate(get(n.cards)).value).toBe(2)
  expect(
    estimate(get(n.cards, { eligible: 0, reasons: ['暂停调度'] }))
  ).toEqual({ value: 0, reason: '暂停调度' })
  expect(estimate(get([c])).value).toBe(2)
  expect(estimate(get(n.cards, { pool: 'other' })).value).toBeNull()
  expect(estimate(get([c, { ...c, memory_used_bytes: 2 ** 30 }])).value).toBe(2)
  expect(estimate(get([c, { ...c, utilization: 10 }])).value).toBe(2)
})
test('require recent samples and matching identity for low utilization', () => {
  const card = { uuid: 'a', memory_used_bytes: 0 }
  const check = (v, count = 30, offset = 0, uuid = 'a') =>
    classify(
      card,
      {
        uuid,
        utilization: Array.from({ length: count }, (_, i) => [
          1800 - (i + offset) * 60,
          v,
        ]),
      },
      1800
    )
  expect(check('0', 27).label).toBe('疑似空闲')
  expect(check(9).label).toBe('低利用率')
  expect(check(10).attention).toBe(false)
  for (const r of [
    check(0, 26),
    check(0, 30, 1),
    check(0, 30, 0, 'b'),
    check('NaN'),
  ])
    expect(r.avg).toBeNull()
  const result = ['a', 'b'].map(UUID => ({
    metric: { node: 'n', gpu: '0', UUID },
    values: [[60, '0']],
  }))
  expect(
    readDevices(
      {
        results: [{ metric_name: 'device_gpu_utilization', data: { result } }],
      },
      true
    )
  ).toEqual([])
  expect(duration(70)).toBe('1 分 10 秒')
})

test('pool totals and single pod limits respect placement and incomplete data', () => {
  const row = (pool, remaining, eligible, singlePodMax) => ({
    capacityInfo: { pool, remaining, eligible, singlePodMax },
  })
  const rows = [
    row('', 3, 0, 0),
    row('a', 4, 4, 2),
    row('b', 2, 0, 0),
    row('b', 1, 1, 1),
  ]
  expect(capacityBreakdown(rows)).toEqual({
    unpooled: 3,
    restricted: 2,
    eligible: 5,
    single: 2,
  })
  expect(capacityBreakdown([...rows, {}])).toBeNull()
  expect(capacityBreakdown([row('a', 4, 4)]).single).toBeNull()
})
