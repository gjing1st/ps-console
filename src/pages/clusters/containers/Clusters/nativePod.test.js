import { validateContainers, validateStorage, updateMounts } from './nativePod'

const main = {
  name: 'api',
  image: 'test',
  env: [
    {
      name: 'TOKEN',
      valueFrom: { secretKeyRef: { name: 'api-secret', key: 'token' } },
    },
  ],
}
const p = {
  containers: [
    main,
    {
      name: 'sidecar',
      image: 'logs',
      volumeMounts: [{ name: 'cache', mountPath: '/logs', subPath: 'dir' }],
    },
  ],
  volumes: [{ name: 'cache', emptyDir: {} }],
}
test('containers and references are validated independently', () => {
  expect(validateContainers(p)).toBeUndefined()
  expect(validateContainers({ ...p, initContainers: [main] })).toMatch(/重复/)
  expect(
    validateContainers({
      containers: [
        {
          ...main,
          env: [{ name: 'X', valueFrom: { configMapKeyRef: { name: 'api' } } }],
        },
      ],
    })
  ).toMatch(/引用/)
})
test('shared volumes preserve other containers and nested data', () => {
  const containers = updateMounts(p, 'cache', [
    { containerName: 'api', mountPath: '/data', readOnly: 'true' },
  ])
  expect(containers[0].volumeMounts[0]).toEqual({
    name: 'cache',
    mountPath: '/data',
    readOnly: true,
  })
  expect(containers[1]).toEqual(p.containers[1])
  expect(main.volumeMounts).toBeUndefined()
  expect(validateStorage({ ...p, containers })).toBeUndefined()
  expect(
    updateMounts({ ...p, containers }, 'cache', [
      { containerName: 'api', readOnly: 'null' },
    ])[0].volumeMounts
  ).toEqual([])
})
test('mounts respect claim templates and reject collisions', () => {
  expect(validateStorage({ ...p, volumes: [] })).toMatch(/不存在/)
  expect(
    validateStorage({ ...p, volumes: [] }, [{ metadata: { name: 'cache' } }])
  ).toBeUndefined()
  expect(
    validateStorage({
      ...p,
      volumes: [{ name: 'cache', persistentVolumeClaim: {} }],
    })
  ).toMatch(/来源/)
  expect(
    validateStorage({
      ...p,
      containers: [
        {
          ...main,
          volumeMounts: Array(2).fill({ name: 'cache', mountPath: '/a' }),
        },
      ],
    })
  ).toMatch(/重复/)
})

test('multiple mounts can be edited and detached independently', () => {
  const original = {
    name: 'cache',
    mountPath: '/first',
    subPath: 'one',
    readOnly: true,
  }
  const pod = {
    ...p,
    initContainers: [{ name: 'init', image: 'test', volumeMounts: [original] }],
    containers: [{ ...main, volumeMounts: [original] }, p.containers[1]],
  }
  const second = {
    containerName: 'api',
    mountPath: '/second',
    subPath: 'two',
    readOnly: 'false',
  }
  const [init, api, side] = updateMounts(pod, 'cache', [second], 1)
  expect(init).toEqual(pod.initContainers[0])
  expect(side).toEqual(pod.containers[1])
  expect(api.volumeMounts).toEqual([
    original,
    { name: 'cache', mountPath: '/second', subPath: 'two', readOnly: false },
  ])
  const next = { ...pod, containers: [api, side] }
  expect(validateStorage(next)).toBeUndefined()
  expect(
    updateMounts(
      next,
      'cache',
      [{ containerName: 'api', readOnly: 'null' }],
      0
    )[1].volumeMounts
  ).toEqual([api.volumeMounts[1]])
  expect(
    updateMounts(next, 'cache', [{ ...second, mountPath: '/changed' }], 1)[1]
      .volumeMounts[0]
  ).toEqual(original)
  expect(
    validateStorage({
      ...next,
      containers: [{ ...api, volumeMounts: [original, original] }],
    })
  ).toMatch(/重复/)
})
test('all grpc checks require numeric ports in range', () => {
  for (const k of ['startupProbe', 'livenessProbe', 'readinessProbe']) {
    const validate = port =>
      validateContainers({ containers: [{ ...main, [k]: { grpc: { port } } }] })
    for (const port of [0, 'service', 1.5, 65536])
      expect(validate(port)).toMatch(/gRPC/)
    for (const port of [1, 50051, 65535]) expect(validate(port)).toBeUndefined()
  }
})
test('validate paths in init containers', () => {
  const check = subPath =>
    validateStorage({
      ...p,
      initContainers: [
        {
          name: 'init',
          volumeMounts: [{ name: 'cache', mountPath: '/cache', subPath }],
        },
      ],
    })
  expect(check('data/cache')).toBeUndefined()
  expect(check('../cache')).toMatch(/相对/)
  expect(check('/data')).toMatch(/相对/)
})
