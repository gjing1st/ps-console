import { formatAmount, rateLabel, historyPoints } from './capacity'
import { series } from './model'

test('matches capacity by timestamp, preserving zero and missing samples', () => {
  const raw = series({
    results: [
      {
        metric_name: 'cluster_cpu_usage',
        data: {
          result: [
            {
              values: [
                [1, '0'],
                [2, '8'],
                [3, '8'],
                [4, '8'],
                [5, 'NaN'],
              ],
            },
          ],
        },
      },
      {
        metric_name: 'cluster_cpu_total',
        data: {
          result: [
            {
              values: [
                [1, '10'],
                [2, '10'],
                [3, '20'],
                [4, '0'],
                [5, '10'],
              ],
            },
          ],
        },
      },
    ],
  })
  const points = historyPoints(raw.cluster, 'cpu_usage', 'cpu_total')
  expect(points.map(p => p.rate)).toEqual([0, 80, 40])
  expect(points[2].size).toBe(20)
  expect(historyPoints({}, 'a', 'b')).toEqual([])
})
test('formats low utilization, overcommit, cores, byte units and missing metrics', () => {
  expect(rateLabel(1.123)).toBe('1.12%')
  expect(rateLabel(125)).toBe('125%')
  expect(rateLabel(null)).toBe('—')
  expect(formatAmount('memory', 1024 ** 4)).toBe('1 TiB')
  expect(formatAmount('disk_size', 1024 ** 3)).toBe('1 GiB')
  expect(formatAmount('cpu', 0.125)).toBe('0.125 核')
  expect(formatAmount('cpu', null)).toBe('—')
})
