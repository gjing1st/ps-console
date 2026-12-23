import { plans, quickSpec } from './inferencePlan'

const gib = 2 ** 30
const cluster = [{ name: 'pool', enabled: true }]
function plan(used = 0, weight = 3, cap = 2, localNode) {
  const nodes = [
    {
      pool: 'pool',
      name: 'worker',
      state: '就绪',
      model: '4090',
      arch: 'amd64',
      resources: [
        {
          resource: 'nvidia.com/gpu',
          kind: 'GPU',
          allocated: 0,
          allocatable: 2,
          capacityInfo: { eligible: cap },
        },
      ],
      cards: [0, 1].map(() => ({
        kind: 'GPU',
        memory_total_bytes: 24 * gib,
        memory_used_bytes: used * gib,
        utilization: 0,
      })),
    },
  ]
  return plans(
    nodes,
    cluster,
    { status: { localNode, weightBytes: weight * gib } },
    { arch: 'amd64', device: 'gpu' }
  )[0]
}
test('quick deployment uses a fitting whole node, internal access and no overcommit', () => {
  expect(quickSpec(plan(0, 21), 'demo')).toMatchObject({
    cards: 2,
    parallel: 2,
    access: 'ClusterIP',
    model: 'demo',
    pool: 'pool',
  })
  expect(plan(0, 3, 2, 'other')).toBeUndefined()
  expect(plan(5).nodes).toEqual([])
  expect(plan(0, 21, 1).nodes).toEqual([])
  expect(plan(0, 3, 0).nodes).toEqual([])
})
