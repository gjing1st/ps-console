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
import { Drawer, Efficiency } from './InsightPanels'
import { estimate } from './insights'
import { formatGiB } from '../clusters/containers/Nodes/accelerators'
import { byKind, distribution, historyPoints, metrics } from './dashboard'
import { totals, readDevices, trend } from './data'
import Assignments from './Assignments'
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

const charts = [
  ['utilization', '平均利用率', '%', '#008965'],
  ['memory', '显存使用率', '%', '#4076cc'],
  ['temperature', '最高温度', ' °C', '#c87515'],
  ['power', '总功耗', ' W', '#7959bc'],
]
function Trends({ cluster, time, kind, base }) {
  const [metric, setMetric] = useState('utilization')
  const [key, name, suffix, color] = charts.find(([k]) => k === metric)
  const [hours, setHours] = useState(1)
  const [result, setResult] = useState({})
  useEffect(() => {
    let active = true
    const end = Math.floor(time.getTime() / 1000)
    const start = end - hours * 3600
    const step = hours * 30
    const failed = () => {
      if (active) setResult({ hours, error: true })
    }
    request
      .get(
        new NodeMonitoring({ cluster }).getApi(),
        {
          view: 'devices',
          start,
          end,
          step: `${step}s`,
          metrics_filter: `^device_${kind.toLowerCase()}_(utilization|memory_used_bytes|memory_total_bytes|temperature|power_watts)$`,
        },
        {},
        () => null
      )
      .then(response => {
        if (!active) return
        if (!response) return failed()
        const cards = readDevices(response, true).filter(c => c.kind === kind)
        setResult({
          hours,
          points: historyPoints(cards, start, end, step),
          partial: response.results?.some(r => r.error),
        })
      })
      .catch(failed)
    return () => {
      active = false
    }
  }, [hours, cluster, time, kind])
  const label = t =>
    hours < 24
      ? clock(t).slice(0, 5)
      : new Date(t * 1000).toLocaleString('zh-CN', {
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })
  return (
    <section>
      <h2>
        {kind} 算力趋势 · 集群汇总
        <select
          aria-label="趋势时间范围"
          value={hours}
          onChange={e => setHours(Number(e.target.value))}
        >
          {[1, 6, 24, 168].map(h => (
            <option key={h} value={h}>
              最近 {h === 168 ? '7 天' : `${h} 小时`}
            </option>
          ))}
        </select>
      </h2>
      <div className={styles.trendToolbar}>
        <div className={styles.segment} role="group" aria-label="集群趋势指标">
          {charts.map(([k, title]) => (
            <button
              key={k}
              aria-pressed={metric === k}
              onClick={() => setMetric(k)}
            >
              {title}
            </button>
          ))}
        </div>
        <Link to={`${base}/devices`}>单卡监控 →</Link>
      </div>
      {result.hours !== hours ? (
        <p>正在读取历史指标…</p>
      ) : result.error ? (
        <p>历史指标读取失败，请刷新重试</p>
      ) : (
        <>
          {result.partial && <small>部分历史指标读取失败</small>}
          <div className={styles.charts}>
            <div key={key}>
              {result.points.some(p => p[key] != null) ? (
                <ResponsiveContainer width="100%" height={210}>
                  <LineChart
                    data={result.points}
                    margin={{ top: 10, right: 20, bottom: 0, left: 0 }}
                  >
                    <CartesianGrid vertical={false} stroke="#e8eef5" />
                    <XAxis
                      dataKey="time"
                      type="number"
                      domain={['dataMin', 'dataMax']}
                      tickFormatter={label}
                      minTickGap={20}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, suffix === '%' ? 100 : 'auto']}
                      unit={suffix}
                      width={72}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      labelFormatter={label}
                      formatter={v => unit(v, suffix)}
                    />
                    <Line
                      dataKey={key}
                      name={name}
                      stroke={color}
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <p>暂无数据</p>
              )}
            </div>
          </div>
          <small>
            按各采样时刻上报的整卡统计，显存使用率按容量加权。缺少采样的时段留空。
          </small>
        </>
      )}
    </section>
  )
}

function Breakdown({ nodes, base }) {
  const rows = distribution(nodes)
  return (
    <section>
      <h2>
        资源分配<Link to={`${base}/nodes`}>查看算力节点 →</Link>
      </h2>
      {!rows.length ? (
        <p>暂无已注册的加速卡资源</p>
      ) : (
        <table>
          <thead>
            <tr>
              {[
                '设备型号',
                '节点数',
                '可分配总量',
                '已分配',
                '剩余',
                '总显存',
                '分配率',
              ].map(t => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}>
                <td>
                  <b>{r.model}</b>
                  <small>
                    {r.resource} · {r.partitioned ? '份额' : '整卡'}
                  </small>
                </td>
                <td title={[...r.names].join('、')}>{r.names.size}</td>
                <td>{r.capacity}</td>
                <td>{r.allocated}</td>
                <td>{r.remaining}</td>
                <td>{r.complete ? `${formatGiB(r.memory)} GiB` : '—'}</td>
                <td>
                  {r.capacity ? (
                    <>
                      {percent((100 * r.allocated) / r.capacity)}
                      <progress max={r.capacity} value={r.allocated} />
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <small>
        分配量按 Kubernetes
        资源请求统计，剩余量包含未就绪和暂停调度节点。混合型号按节点合并展示。
      </small>
    </section>
  )
}

export function Overview({ nodes, base, cluster, time }) {
  const [selected, setSelected] = useState('GPU')
  const sets = ['GPU', 'NPU']
    .map(kind => ({ kind, list: byKind(nodes, kind) }))
    .filter(s => s.list.length)
  if (!sets.length) return <section>暂无加速卡资源或监控数据</section>
  const { kind, list } = sets.find(s => s.kind === selected) || sets[0]
  const cards = list.flatMap(n => n.cards)
  const whole = list.flatMap(n => n.resources).filter(r => !r.partitioned)
  const { allocated, capacity, remaining } = totals(whole)
  const expected = list.reduce((v, n) => v + n.expected, 0)
  const m = metrics(cards, expected)
  const estimates = list
    .filter(n => n.resources.some(r => !r.partitioned))
    .map(estimate)
  const unknown = estimates.filter(e => e.value == null).length
  const stats = [
    [
      `${kind} 就绪节点`,
      `${list.filter(n => n.ready).length} / ${list.length}`,
      `就绪且未暂停 ${list.filter(n => n.state === '就绪').length} 台`,
    ],
    [`${kind} 整卡总量`, whole.length ? capacity : '—', 'Kubernetes 可分配'],
    [
      '已分配整卡',
      whole.length ? allocated : '—',
      `分配率 ${percent(capacity ? (100 * allocated) / capacity : null)}`,
    ],
    [
      '池内可调度估算',
      !estimates.length || unknown
        ? '—'
        : estimates.reduce((s, e) => s + e.value, 0),
      unknown ? `${unknown} 台节点数据不足` : '已启用资源池内的整卡',
    ],
    [
      '待核查节点',
      list.filter(n => n.check).length,
      '无整卡申请但显存占用 ≥ 1 GiB',
    ],
    ['剩余整卡', whole.length ? remaining : '—', '未被 Pod 申请'],
    [
      '平均利用率',
      percent(m.utilization),
      `采集 ${m.samples} / ${expected} 卡`,
    ],
    [
      '显存使用率',
      percent(m.memory),
      m.total
        ? `${formatGiB(m.used)} / ${formatGiB(m.total)} GiB`
        : '暂无显存数据',
    ],
  ]
  return (
    <div className={styles.dashboard}>
      {sets.length > 1 && (
        <div className={styles.switcher}>
          {sets.map(s => (
            <button
              key={s.kind}
              aria-pressed={s.kind === kind}
              onClick={() => setSelected(s.kind)}
            >
              {s.kind}
            </button>
          ))}
        </div>
      )}
      <div className={styles.stats}>
        {stats.map(([title, value, detail]) => (
          <section key={title}>
            {title}
            <strong>{value}</strong>
            <small>{detail}</small>
            {title === '显存使用率' && m.total > 0 && (
              <small>
                剩余 {formatGiB(m.total - m.used)} GiB
                {m.measured < expected ? '（部分采集）' : ''}
              </small>
            )}
          </section>
        ))}
      </div>
      <div className={styles.summaryLine}>
        剩余整卡包含未入池节点。池内可调度估算排除暂停、隔离、未就绪、需容忍污点及共享设备，显存占用仅作提示。实际调度还受项目配额、单
        Pod 限额和亲和性影响。
      </div>
      <Breakdown nodes={list} base={base} />
      <Trends key={cluster + kind} {...{ cluster, time, kind, base }} />
    </div>
  )
}

export function Nodes({ nodes, base }) {
  const [search, setSearch] = useState('')
  const [checkOnly, setCheckOnly] = useState(false)
  const types = ['GPU', 'NPU'].flatMap(kind =>
    byKind(nodes, kind).map(n => ({ ...n, kind }))
  )
  const [pool, setPool] = useState('*')
  const [detail, setDetail] = useState('')
  const current = types.find(n => `${n.name}/${n.kind}` === detail)
  const pools = new Map(types.map(n => [n.pool || '', n.poolLabel]))
  const warnings = types.filter(n => n.check).length
  const rows = types.filter(
    n =>
      (pool === '*' || pool === (n.pool || '')) &&
      (!checkOnly || n.check) &&
      [n.name, n.ip, n.models, n.kind]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase())
  )
  return (
    <section className={styles.inventory}>
      <h2>
        算力节点 · {new Set(rows.map(r => r.name)).size}
        <select
          aria-label="筛选资源池"
          value={pool}
          onChange={e => setPool(e.target.value)}
        >
          <option value="*">全部资源池</option>
          {Array.from(pools, ([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {(warnings > 0 || checkOnly) && (
          <button
            aria-pressed={checkOnly}
            onClick={() => setCheckOnly(!checkOnly)}
          >
            仅看待核查项 ({warnings})
          </button>
        )}
        <input
          aria-label="搜索算力节点"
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
              '剩余',
              '平均利用率',
              '显存用量',
              '资源池',
              '可调度估算',
              '',
            ].map(title => (
              <th key={title}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(n => {
            const link = `${base}/devices?node=${encodeURIComponent(n.name)}`
            const est = estimate(n)
            const m = n.usage
            return (
              <tr key={n.name + n.kind}>
                <td>
                  <button
                    title="查看节点详情"
                    onClick={() => setDetail(`${n.name}/${n.kind}`)}
                  >
                    {n.name} ›
                  </button>
                  <small>{n.ip}</small>
                </td>
                <td>
                  <span
                    className={n.state === '就绪' ? styles.ready : styles.note}
                  >
                    {n.state}
                  </span>
                  {n.isolated && (
                    <small className={styles.note}>算力已隔离</small>
                  )}
                </td>
                <td>
                  {n.models || n.kind}
                  {n.kind === 'GPU' && n.driver && (
                    <small>驱动 {n.driver}</small>
                  )}
                  {n.kind === 'NPU' && n.npuDriver && (
                    <small>驱动 {n.npuDriver}</small>
                  )}
                </td>
                <td>
                  <Allocation resources={n.resources} />
                </td>
                <td>
                  {n.resources.length
                    ? n.resources.map(r => (
                        <div key={r.resource}>
                          {Math.max(0, r.allocatable - r.allocated)}{' '}
                          {r.partitioned ? '份' : '卡'}
                        </div>
                      ))
                    : '—'}
                </td>
                <td>
                  {percent(m.utilization)}
                  {m.samples < n.expected && (
                    <small>
                      采集 {m.samples}/{n.expected}
                    </small>
                  )}
                </td>
                <td>
                  <Memory cards={n.cards} />
                  {m.measured > 0 && m.measured < n.expected && (
                    <small>部分采集</small>
                  )}
                  {n.check && (
                    <small className={styles.note}>未分配，有显存占用</small>
                  )}
                </td>
                <td className={styles.poolName}>{n.poolLabel}</td>
                <td title={est.reason}>
                  {est.value == null ? '—' : `${est.value} 卡`}
                  {est.reason && <small>{est.reason}</small>}
                </td>
                <td>
                  <Link to={link}>单卡监控 →</Link>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {current && (
        <Drawer node={current} base={base} close={() => setDetail('')} />
      )}
      {!rows.length && <p>没有匹配的节点</p>}
      <small>
        按节点和设备类型分行。剩余量按 Kubernetes 资源请求计算。
        {warnings > 0 &&
          '未申请设备但显存占用达到 1 GiB 时标记为待核查，可能来自宿主机进程或驱动。'}
      </small>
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

export function Devices({
  nodes,
  filter,
  onFilter,
  cluster,
  time,
  device,
  base,
}) {
  const [sort, order] = useState('')
  const [analysis, show] = useState(false)
  const cards = nodes
    .filter(n => !filter || n.name === filter)
    .flatMap(n => n.cards)
  if (sort) cards.sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1))
  const selected = device ? cards.find(c => c.id === device) : cards[0]
  return (
    <>
      <section>
        <h2>
          单卡监控 · {cards.length}
          <button aria-expanded={analysis} onClick={() => show(!analysis)}>
            {analysis ? '收起分析' : '空闲与低利用率'}
          </button>
          <select
            aria-label="设备排序"
            value={sort}
            onChange={e => order(e.target.value)}
          >
            <option value="">默认排序</option>
            {Object.entries({
              utilization: '利用率',
              memory_used_bytes: '显存用量',
              temperature: '温度',
              power_watts: '功耗',
            }).map(([k, title]) => (
              <option key={k} value={k}>
                {title} ↓
              </option>
            ))}
          </select>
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
          <CardTable
            cards={cards}
            selected={selected?.id}
            onSelect={id => onFilter(filter, id)}
          />
        </div>
      </section>
      {analysis &&
        ['GPU', 'NPU'].map(kind => {
          const whole = cards.filter(c => c.kind === kind && !c.partition)
          return (
            whole.length > 0 && (
              <Efficiency
                key={cluster + kind}
                cards={whole}
                {...{ cluster, kind, base, time }}
              />
            )
          )
        })}
      {device && !selected && (
        <section>选中的设备未上报数据，请选择其他设备。</section>
      )}
      {selected && (
        <>
          <Assignments
            key={cluster + selected.node}
            pool={nodes.find(n => n.name === selected.node)?.poolLabel}
            card={selected}
            cluster={cluster}
            time={time}
          />
          <History
            key={selected.id + (selected.uuid || '')}
            card={selected}
            cluster={cluster}
            time={time}
          />
        </>
      )}
    </>
  )
}

function History({ card, cluster, time }) {
  const [hours, setHours] = useState(1)
  const [points, setPoints] = useState(null)
  const { node, id, kind, uuid } = card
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
                  readDevices(response, true).find(
                    item => item.id === id && item.uuid === uuid
                  ) || {}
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
  }, [cluster, node, id, kind, uuid, time, hours])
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
