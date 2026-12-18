import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import NodeMonitoring from 'stores/monitoring/node'
import { formatGiB } from '../clusters/containers/Nodes/accelerators'
import { average, totals, readDevices, trend } from './data'
import styles from './index.scss'

const unit = (value, suffix) =>
  value == null ? '—' : Number(value.toFixed(1)) + suffix
const percent = value => unit(value, '%')
const clock = seconds => new Date(seconds * 1000).toTimeString().slice(0, 8)

function Memory({ cards }) {
  const available = cards.filter(
    card =>
      card.memory_total_bytes > 0 &&
      card.memory_used_bytes >= 0 &&
      card.memory_used_bytes <= card.memory_total_bytes
  )
  if (!available.length) return '—'
  const used = available.reduce((sum, c) => sum + c.memory_used_bytes, 0)
  const total = available.reduce((sum, c) => sum + c.memory_total_bytes, 0)
  return (
    <div title={`有显存数据的设备 ${available.length} / ${cards.length}`}>
      {formatGiB(used)} / {formatGiB(total)} GiB
      <progress max={total} value={used} />
    </div>
  )
}

function Allocation({ resources }) {
  if (!resources.length) return '—'
  return resources.map(r => (
    <div key={r.resource} title={r.resource}>
      {r.partitioned ? `${r.resource.split('/').pop()} 份额` : r.kind} ·{' '}
      {r.allocated} / {r.allocatable}
    </div>
  ))
}

export function Overview({ nodes, base }) {
  const cards = nodes.flatMap(n => n.cards)
  const resources = nodes.flatMap(n => n.resources)
  const groups = new Map()
  resources.forEach(r => {
    const key = r.resource + (r.partitioned ? ' · 份额' : ' · 整卡')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r)
  })
  const stats = [
    ['就绪节点', `${nodes.filter(n => n.ready).length} / ${nodes.length}`],
  ]
  for (const kind of ['GPU', 'NPU']) {
    const whole = resources.filter(r => r.kind === kind && !r.partitioned)
    const counts = totals(whole)
    stats.push([
      `${kind} 整卡已分配`,
      whole.length ? `${counts.allocated} / ${counts.capacity}` : '—',
    ])
    stats.push([
      `${kind} 平均利用率`,
      percent(average(cards.filter(c => c.kind === kind && !c.partition))),
    ])
  }
  return (
    <>
      <div className={styles.stats}>
        {stats.map(([label, value]) => (
          <section key={label}>
            {label}
            <strong>{value}</strong>
          </section>
        ))}
      </div>
      <section>
        <h2>
          资源分配 <Link to={`${base}/nodes`}>查看算力节点 →</Link>
        </h2>
        {!groups.size ? (
          <p>暂无已注册的加速卡资源</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>资源类型</th>
                <th>可分配总量</th>
                <th>已分配</th>
                <th>剩余</th>
                <th>分配率</th>
              </tr>
            </thead>
            <tbody>
              {[...groups].map(([name, list]) => {
                const { capacity, allocated, remaining } = totals(list)
                return (
                  <tr key={name}>
                    <td>{name}</td>
                    <td>{capacity}</td>
                    <td>{allocated}</td>
                    <td>{remaining}</td>
                    <td>
                      {capacity ? (
                        <>
                          {percent((100 * allocated) / capacity)}
                          <progress max={capacity} value={allocated} />
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h2>
          设备利用率排行 <Link to={`${base}/devices`}>查看单卡监控 →</Link>
        </h2>
        <CardTable
          cards={cards
            .filter(c => c.utilization != null)
            .sort((a, b) => b.utilization - a.utilization)
            .slice(0, 5)}
        />
      </section>
    </>
  )
}

export function Nodes({ nodes, base }) {
  const [search, setSearch] = useState('')
  const rows = nodes.filter(n =>
    [n.name, n.ip, n.models]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  )
  return (
    <section>
      <h2>
        算力节点 · {rows.length}
        <input
          type="search"
          placeholder="搜索节点、IP 或型号"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </h2>
      <table>
        <thead>
          <tr>
            {[
              '节点 / IP',
              '状态',
              '设备型号',
              '已分配 / 总量',
              '平均利用率',
              '显存用量',
              '',
            ].map(title => (
              <th key={title}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(n => (
            <tr key={n.name}>
              <td>
                <b>{n.name}</b>
                <small>{n.ip}</small>
              </td>
              <td>{n.state}</td>
              <td>{n.models || '—'}</td>
              <td>
                <Allocation resources={n.resources} />
              </td>
              <td>{percent(average(n.cards.filter(c => !c.partition)))}</td>
              <td>
                <Memory cards={n.cards} />
              </td>
              <td>
                <Link to={`${base}/devices?node=${encodeURIComponent(n.name)}`}>
                  单卡监控 →
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>没有匹配的节点</p>}
    </section>
  )
}

function CardTable({ cards, selected, onSelect }) {
  if (!cards.length)
    return (
      <p>
        {onSelect
          ? '暂无单卡指标，请检查设备采集器和 Prometheus 采集状态。'
          : '暂无计算利用率数据'}
      </p>
    )
  return (
    <table>
      <thead>
        <tr>
          {['设备', '节点', '利用率', '显存用量', '温度', '功耗'].map(title => (
            <th key={title}>{title}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {cards.map(c => (
          <tr
            key={c.id}
            className={selected === c.id ? styles.selected : undefined}
          >
            <td title={c.uuid}>
              {onSelect ? (
                <button onClick={() => onSelect(c.id)}>{c.name}</button>
              ) : (
                c.name
              )}
              <small>{c.model}</small>
            </td>
            <td>{c.node}</td>
            <td>{percent(c.utilization)}</td>
            <td>
              <Memory cards={[c]} />
            </td>
            <td>{unit(c.temperature, ' °C')}</td>
            <td>{unit(c.power_watts, ' W')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Devices({ nodes, filter, onFilter, cluster, time }) {
  const [id, setId] = useState('')
  const cards = nodes
    .filter(n => !filter || n.name === filter)
    .flatMap(n => n.cards)
  const selected = cards.find(c => c.id === id) || cards[0]
  return (
    <>
      <section>
        <h2>
          单卡监控 · {cards.length}
          <select
            aria-label="筛选节点"
            value={filter}
            onChange={e => onFilter(e.target.value)}
          >
            <option value="">全部算力节点</option>
            {nodes.map(n => (
              <option key={n.name}>{n.name}</option>
            ))}
          </select>
        </h2>
        <div className={styles.cardList}>
          <CardTable cards={cards} selected={selected?.id} onSelect={setId} />
        </div>
      </section>
      {selected && (
        <History
          key={selected.id}
          card={selected}
          cluster={cluster}
          time={time}
        />
      )}
    </>
  )
}

function History({ card, cluster, time }) {
  const [hours, setHours] = useState(1)
  const [points, setPoints] = useState(null)
  const { node, id, kind } = card
  useEffect(() => {
    let active = true
    const end = Math.floor(time.getTime() / 1000)
    const api = `${new NodeMonitoring({
      cluster,
    }).getApi()}/${encodeURIComponent(node)}`
    request
      .get(
        api,
        {
          view: 'devices',
          start: end - hours * 3600,
          end,
          step: `${hours * 30}s`,
          metrics_filter: `^device_${kind.toLowerCase()}_(utilization|memory_used_bytes|memory_total_bytes)$`,
        },
        {},
        () => null
      )
      .then(response => {
        if (active)
          setPoints(
            response
              ? trend(
                  readDevices(response, true).find(item => item.id === id) || {}
                )
              : []
          )
      })
      .catch(() => {
        if (active) setPoints([])
      })
    return () => {
      active = false
    }
  }, [cluster, node, id, kind, time, hours])
  return (
    <section>
      <h2>
        {node} · {card.name}{' '}
        <select
          aria-label="时间范围"
          value={hours}
          onChange={e => {
            setPoints(null)
            setHours(Number(e.target.value))
          }}
        >
          {[1, 6, 24].map(h => (
            <option key={h} value={h}>
              最近 {h} 小时
            </option>
          ))}
        </select>
      </h2>
      <small>{card.uuid}</small>
      {points?.length ? (
        <>
          <div className={styles.legend}>
            <span>计算利用率</span>
            <span>显存使用率</span>
          </div>
          <ResponsiveContainer width="100%" height={230}>
            <LineChart
              data={points}
              margin={{ top: 12, right: 28, bottom: 0, left: 0 }}
            >
              <CartesianGrid vertical={false} stroke="#edf1f6" />
              <XAxis
                dataKey="time"
                type="number"
                domain={['dataMin', 'dataMax']}
                tickFormatter={clock}
                minTickGap={45}
              />
              <YAxis domain={[0, 100]} unit="%" />
              <Tooltip labelFormatter={clock} formatter={percent} />
              <Line
                dataKey="utilization"
                name="计算利用率"
                stroke="#009b70"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="memory"
                name="显存使用率"
                stroke="#4878cf"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </>
      ) : (
        <p>{points ? '所选时间段暂无监控数据' : '正在读取历史指标…'}</p>
      )}
    </section>
  )
}
