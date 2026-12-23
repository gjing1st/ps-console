import { axesFor } from './HealthRadar'

test('health uses readiness and free capacity, without pod capacity', () => {
  const axes = axesFor(
    {
      nodes: { ready: 3, total: 4 },
      pods: { ready: 0, total: 2 },
      components: { ready: 2, total: 2 },
    },
    {
      cluster: {
        cpu_usage: [[1, 3]],
        cpu_total: [[1, 4]],
        memory_usage_wo_cache: [[1, 0]],
        memory_total: [[1, 4]],
        disk_size_usage: [[1, 12]],
        disk_size_capacity: [[1, 12]],
      },
    }
  )
  expect(axes.map(a => a.rate)).toEqual([0.75, 0, 1, 0.25, 1, 0])
  expect(axes.map(a => a.alert)).toEqual([
    true,
    true,
    false,
    false,
    false,
    true,
  ])
})
test('missing monitoring and empty groups are unknown', () => {
  expect(
    axesFor({ pods: { ready: 0, total: 0 } }, {}).every(a => a.rate === null)
  ).toBe(true)
})
