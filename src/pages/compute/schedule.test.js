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

test('waits only for requests possible on one node and generates training settings', () => {
  const [option] = choices([node, node], 'a')
  const base = {
    ...form,
    count: 2,
    queue: true,
    cpu: '2',
    memory: '8Gi',
    shm: '1Gi',
    claim: 'data',
    mount: '/data',
    env: 'TOKEN=a=b',
    secret: 'pull',
    deadline: '300',
    node: 'gpu1',
  }
  const pod = workload(base, option).spec.template.spec
  expect(pod.volumes[1].emptyDir).toEqual({
    medium: 'Memory',
    sizeLimit: '1Gi',
  })
  expect(pod.containers[0].env).toEqual([{ name: 'TOKEN', value: 'a=b' }])
  expect(pod.containers[0].resources.requests).toEqual({
    cpu: '2',
    memory: '8Gi',
    'nvidia.com/gpu': '2',
  })
  expect(pod.activeDeadlineSeconds).toBe(300)
  expect(pod.nodeSelector['kubernetes.io/hostname']).toBe('gpu1')
  expect(() => workload({ ...base, count: 3 }, option)).toThrow()
  expect(() => workload({ ...base, mount: 'data' }, option)).toThrow()
  expect(() => workload({ ...base, env: 'broken' }, option)).toThrow()
})
