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
