import { forecast, incidents, timeline } from './triage'

test('shared owner groups current symptoms, excluding failed pods', () => {
  const pods = ['a', 'b', 'c'].map(name => ({
    name,
    namespace: 'demo',
    owner: 'ReplicaSet/app',
    state: 'Pending',
    phase: name === 'c' ? 'Failed' : 'Pending',
  }))
  const rows = incidents({
    pods,
    nodes: [],
    items: pods.map(p => ({ target: `demo/${p.name}`, check: 'Pod 未就绪' })),
  })
  expect(rows).toHaveLength(1)
  expect(rows[0].objects).toHaveLength(2)
})
test('disk estimate rejects stale and short samples and treats flat usage separately', () => {
  const end = 700000
  const points = Array.from({ length: 85 }, (_, i) => [
    end - (84 - i) * 7200,
    42 + i / 12,
  ])
  expect(forecast(points, end)).toBeCloseTo(51, 0)
  expect(forecast(points.slice(0, 10), end)).toBeNull()
  expect(forecast(points, end + 20000)).toBeNull()
  expect(
    forecast(
      points.map(([t]) => [t, 42]),
      end
    )
  ).toBe(Infinity)
})
test('timeline counts observed resolutions only', () => {
  const bins = timeline({
    time: new Date(100000000),
    pods: [],
    resolved: [{ since: 99000, at: 99999 }],
  })
  expect(bins[11].added).toBe(1)
  expect(bins[11].recovered).toBe(1)
})
