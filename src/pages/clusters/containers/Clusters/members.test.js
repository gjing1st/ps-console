import { related } from './related'
import { memberPage, platformMember } from './members'

test('member pagination and entry are bound to registry and identity', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    name: `east${i}`,
    connectionType: 'proxy',
  }))
  const native = [{ name: 'east0', uid: 'u', ready: true }]
  expect(memberPage(rows, native, 1).items[0]).toMatchObject({
    mode: 'enhanced',
    connectionType: 'proxy',
    entry: '/clusters/east0/overview',
  })
  expect(memberPage(rows, native, 2)).toMatchObject({
    page: 2,
    total: 11,
    items: [
      {
        memberKey: 'native:u',
        role: 'member',
        entry: '/clusters/native/u/overview?namespace=default',
      },
    ],
  })
  expect(memberPage(rows, [], 2).page).toBe(1)
  expect(platformMember({ isHost: true }).role).toBe('host')
})

test('references stay on the same member and use the actual claim namespace', () => {
  expect(
    related(
      'test-id',
      'persistentvolumes',
      { claim: 'data', claimNamespace: 'ops' },
      'default'
    )[0].url
  ).toBe(
    '/clusters/native/test-id/persistentvolumeclaims?namespace=ops&object=data'
  )
  expect(
    related(
      'test-id',
      'ingresses',
      { services: ['web', 'web'], namespace: 'ops' },
      '*'
    )
  ).toHaveLength(1)
  expect(
    related('test-id', 'events', { object: 'Secret/private' }, 'ops')
  ).toEqual([])
})
