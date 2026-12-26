import { safeLoadAll } from 'js-yaml'
import { accessTemplate } from './accessTemplates'

test.each(['reader', 'ops', 'admin'])(
  'renders reviewable bindings without credentials for %s',
  level => {
    const docs = safeLoadAll(accessTemplate(level, 'existing', 'team'))
    const binding = docs.pop()
    expect(binding.kind).toBe('ClusterRoleBinding')
    expect(binding.subjects).toEqual([
      { kind: 'ServiceAccount', name: 'existing', namespace: 'team' },
    ])
    if (level === 'admin') {
      expect(binding.roleRef.name).toBe('cluster-admin')
      expect(docs).toHaveLength(0)
    } else {
      expect(docs[0].metadata.name).toBe(binding.roleRef.name)
      const rule = docs[0].rules.find(r => r.resources?.includes('deployments'))
      expect(rule.verbs.includes('create')).toBe(level === 'ops')
      expect(docs[0].rules.some(r => r.resources?.includes('pods/exec'))).toBe(
        level === 'ops'
      )
    }
  }
)
test('invalid service account is rejected', () => {
  expect(() => accessTemplate('admin', 'bad name', 'default')).toThrow()
})
