import { templateFields } from './Dispatch'
import { signals } from './Health'
import {
  retryDraft,
  choices,
  wholeResource,
  workload,
  modelKey,
  poolKey,
} from './schedule'

const node = {
  pool: 'a',
  model: 'T4',
  state: '就绪',
  cards: [],
  resources: [
    {
      resource: 'nvidia.com/gpu',
      kind: 'GPU',
      allocatable: 2,
      allocated: 1,
      capacityInfo: { eligible: 1 },
    },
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
test('requests 950DT cards using the device plugin resource name', () => {
  const npu = {
    ...node,
    model: 'Ascend950DT',
    resources: [
      { ...node.resources[0], kind: 'NPU', resource: 'huawei.com/npu' },
    ],
  }
  const [option] = choices([npu], 'a')
  const spec = workload(form, option).spec.template.spec
  expect(spec.nodeSelector[modelKey]).toBe('Ascend950DT')
  expect(spec.containers[0].resources).toEqual({
    limits: { 'huawei.com/npu': '1' },
    requests: { 'huawei.com/npu': '1' },
  })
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

test('non-preempting priority and pool placement apply to both workload kinds', () => {
  expect(choices([{ ...node, isolated: true }], 'a')).toEqual([])
  for (const [placement, key] of [
    ['pack', 'podAffinity'],
    ['spread', 'podAntiAffinity'],
  ]) {
    for (const kind of ['Job', 'Deployment']) {
      const [o] = choices([node], 'a')
      const spec = workload(
        { ...form, kind, queue: true, count: 2, priority: 'high' },
        { ...o, placement }
      ).spec.template.spec
      expect(spec.priorityClassName).toBe('panshu-compute-high')
      expect(
        spec.affinity[key].preferredDuringSchedulingIgnoredDuringExecution[0]
          .podAffinityTerm.labelSelector.matchLabels[poolKey]
      ).toBe('a')
      expect(
        spec.affinity.nodeAffinity
          .requiredDuringSchedulingIgnoredDuringExecution.nodeSelectorTerms[0]
          .matchExpressions[0].key
      ).toBe('compute.panshu.io/isolated')
    }
  }
})

test('templates omit credentials and device checks keep missing data separate', () => {
  const t = templateFields({
    ...form,
    env: 'KEY=value',
    secret: 'pull',
    claim: 'data',
    priority: 'high',
  })
  expect(t).toMatchObject({ image: form.image, priority: 'high' })
  for (const k of ['env', 'secret', 'claim', 'namespace', 'name'])
    expect(t[k]).toBeUndefined()
  const rows = signals([
    {
      ...node,
      ready: true,
      cards: [
        { kind: 'GPU', temperature: 85, xid: 31, ecc: 1 },
        { kind: 'GPU' },
      ],
    },
  ])
  expect(rows[0].issues).toHaveLength(3)
  expect(rows[1].issues).toEqual(['缺少温度数据'])
})

test('pool availability follows capacity even if all telemetry is idle', () => {
  const blocked = {
    ...node,
    resources: [
      {
        ...node.resources[0],
        capacityInfo: { eligible: 0, reasons: ['污点'] },
      },
    ],
  }
  expect(choices([blocked], 'a')[0].free).toBe(0)
  const missing = {
    ...node,
    resources: [{ ...node.resources[0], capacityInfo: null }],
  }
  expect(choices([missing], 'a')[0].free).toBeNull()
  expect(choices([missing], 'a')[0].max).toBe(0)
})

test('editable Job retries preserve supported fields and reject secret references', () => {
  const [o] = choices([node], 'a')
  const job = workload(
    {
      ...form,
      env: 'PORT=8080',
      command: 'train',
      claim: 'dataset',
      mount: '/data',
      priority: 'high',
    },
    o
  )
  const draft = retryDraft(job)
  expect(draft).toMatchObject({
    namespace: 'demo',
    name: '',
    option: o.id,
    claim: 'dataset',
    command: 'train',
    env: 'PORT=8080',
  })
  expect(workload({ ...draft, name: form.name }, o)).toEqual(job)
  job.spec.template.spec.containers[0].env = [
    { name: 'PASSWORD', valueFrom: { secretKeyRef: { name: 'x' } } },
  ]
  expect(retryDraft(job)).toBeNull()
})

test('NPU health does not infer NVIDIA errors and still checks for missing telemetry', () => {
  const rows = signals([
    {
      ...node,
      ready: true,
      resources: [{ kind: 'NPU', resource: 'huawei.com/npu', allocatable: 3 }],
      cards: [
        { kind: 'NPU', temperature: 42 },
        { kind: 'NPU', temperature: 87 },
        { kind: 'NPU' },
      ],
    },
  ])
  expect(rows.map(r => r.issues)).toEqual([
    [],
    ['温度过高 87 °C'],
    ['缺少温度数据'],
  ])
})
