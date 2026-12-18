import { choices, wholeResource, workload, modelKey, poolKey } from './schedule'

const node = {
  pool: 'a',
  model: 'T4',
  state: '就绪',
  cards: [],
  resources: [
    { resource: 'nvidia.com/gpu', kind: 'GPU', allocatable: 2, allocated: 1 },
  ],
}
const form = {
  pool: 'a',
  kind: 'Job',
  count: 1,
  name: 'test',
  namespace: 'demo',
  image: 'example:v1',
  command: '',
}

test('only counts free cards on schedulable nodes and enforces single-node capacity', () => {
  const [o] = choices(
    [node, node, { ...node, state: '未就绪' }, { ...node, pool: 'b' }],
    'a'
  )
  expect(o.free).toBe(2)
  expect(o.max).toBe(1)
  for (const count of [0, 0.5, 2])
    expect(() => workload({ ...form, count }, o)).toThrow()
  expect(
    wholeResource({
      ...node,
      resources: [{ ...node.resources[0], partitioned: true }],
    })
  ).toBeNull()
})
test('whole cards are requested and limited, with pool and model constraints', () => {
  const [o] = choices([node], 'a')
  for (const kind of ['Deployment', 'Job']) {
    const spec = workload({ ...form, kind }, o).spec.template.spec
    expect(spec.nodeSelector).toEqual({ [poolKey]: 'a', [modelKey]: 'T4' })
    expect(spec.containers[0].resources).toEqual({
      limits: { 'nvidia.com/gpu': '1' },
      requests: { 'nvidia.com/gpu': '1' },
    })
    expect(spec.nodeName).toBeUndefined()
  }
})
