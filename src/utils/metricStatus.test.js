import { metricNumber, requestFailure, projectSample } from './metricStatus'
import { release, buildInfo } from './release'

test('project samples preserve zero and distinguish missing and denied values', () => {
  for (const v of [null, undefined, '', '  ', NaN, Infinity, 'NaN', false])
    expect(metricNumber(v)).toBeNull()
  const data = {
    cpu: {
      data: { result: [{ metric: { namespace: 'a' }, value: [10, '0'] }] },
    },
    ram: { error: 'bad query' },
  }
  expect(projectSample(data, 'cpu', 'a')).toEqual({ value: 0, time: 10 })
  expect(projectSample(data, 'cpu', 'b').message).toBe('未采集')
  expect(projectSample(data, 'ram', 'a').message).toBe('查询失败')
  expect(requestFailure({ code: '403' })).toBe('无权查看')
})
test('product version and API compatibility are independent', () => {
  for (const v of ['unknown', '0.0.0', 'v0.0.0', undefined, ''])
    expect(release(v)).toBe('版本未标识')
  const rows = buildInfo({ ksVersion: 'v3.4.1', consoleVersion: '1.5.1-rc.1' })
  expect(rows[0][1]).toBe('版本未标识')
  expect(rows[1][1]).toBe('v1.5.1-rc.1')
  expect(rows[2][1]).toBe('v3.4.1')
})
