import React, { useState } from 'react'
import { saveAs } from 'file-saver'
import accountingStatus from './accountingStatus'
import styles from './index.scss'
import { useData } from './aiData'

const fields = {
  namespace: '项目',
  creator: '用户',
  node: '节点',
  pool: '资源池',
  device: '设备型号',
  resource: '资源类型',
}
export function summarize(items, key) {
  const groups = new Map()
  Object.values(items).forEach(row => {
    const id = row[key] || '未标注'
    const item = groups.get(id) || {
      id,
      cards: 0,
      observed: 0,
      busy: 0,
      idle: 0,
    }
    for (const k of ['cards', 'observed', 'busy', 'idle'])
      item[k] += row[k] || 0
    groups.set(id, item)
  })
  return Array.from(groups.values()).sort((a, b) => b.cards - a.cards)
}
export function exportSheet(rows) {
  const escape = s =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="算力统计"><Table>${rows
    .map(
      row =>
        `<Row>${row
          .map(
            v =>
              `<Cell><Data ss:Type="${
                typeof v === 'number' ? 'Number' : 'String'
              }">${escape(v)}</Data></Cell>`
          )
          .join('')}</Row>`
    )
    .join('')}</Table></Worksheet></Workbook>`
}
export function Usage({ section, api, time }) {
  const [period, select] = useState('24h')
  const [group, change] = useState(
    section === 'efficiency' ? 'node' : 'namespace'
  )
  const [filter, search] = useState('')
  const { data, error } = useData(`${api}/usage?period=${period}`, time)
  const list = summarize(data?.items || {}, group).filter(r =>
    r.id.includes(filter.trim())
  )
  if (section === 'efficiency') list.sort((a, b) => b.idle - a.idle)
  const header = [
    fields[group],
    '分配卡时',
    '采集卡时',
    '平均利用率',
    '低利用率卡时',
  ]
  const round = v => Number(v.toFixed(2))
  const rows = list.map(r => [
    r.id,
    round(r.cards),
    round(r.observed),
    r.observed ? `${round(r.busy / r.observed)}%` : '—',
    r.observed ? round(r.idle) : '—',
  ])
  return (
    <div className={styles.schedule}>
      <section>
        <h2>
          {
            {
              usage: '分配与使用',
              ranking: '按分配卡时排名',
              efficiency: '按低利用率卡时排序',
            }[section]
          }
          <div className={styles.actions}>
            <select
              aria-label="统计周期"
              value={period}
              onChange={e => select(e.target.value)}
            >
              {Object.entries({
                '1h': '近 1 小时',
                '24h': '近 24 小时',
                '7d': '近 7 天',
                '30d': '近 30 天',
              }).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {section !== 'ranking' && (
              <select
                aria-label="统计维度"
                value={group}
                onChange={e => {
                  change(e.target.value)
                  search('')
                }}
              >
                {Object.entries(fields).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            )}
            <input
              placeholder={`搜索${fields[group]}`}
              value={filter}
              onChange={e => search(e.target.value)}
            />
            <button
              disabled={!rows.length}
              className={styles.primary}
              onClick={() =>
                saveAs(
                  new Blob([exportSheet([header, ...rows])], {
                    type: 'application/xml;charset=utf-8',
                  }),
                  `算力统计-${period}.xml`
                )
              }
            >
              导出 Excel XML
            </button>
          </div>
        </h2>
        <table>
          <thead>
            <tr>
              {header.map(k => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row[0]}>
                {row.map((v, i) => (
                  <td key={i}>
                    {v}
                    {i === 3 && v !== '—' && (
                      <progress value={parseFloat(v)} max={100} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p>
            {error ||
              (!data
                ? '正在读取用量…'
                : filter.trim()
                ? '暂无匹配的计量样本'
                : accountingStatus(data?.accounting))}
          </p>
        )}
        <small>
          每分钟累计已绑定 Pod 的整卡申请量。利用率按可关联 Pod 的 GPU / NPU
          样本统计，低于 10%
          计入低利用率卡时。缺失样本不补零，用户取自创建者注解，数据仅供分析。
        </small>
      </section>
    </div>
  )
}
