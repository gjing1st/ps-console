import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import ClusterStore from 'stores/cluster'
import NodeMonitoring from 'stores/monitoring/node'
import { call, endpoint } from '../compute/schedule'
import {
  path,
  diagnosticPath,
  errorText,
  series,
  display,
  cpu,
  memory,
  percent,
  suggestions,
} from './model'
import { Maintenance, Diagnosis } from './Tools'
import styles from './index.scss'

const tabs = {
  overview: '运维概览',
  inspection: '集群巡检',
  nodes: '节点维护',
  pods: 'Pod 诊断',
  resources: '资源分析',
}
const url = (c, k) =>
  new NodeMonitoring({ cluster: c }).getApi().replace(/nodes$/, k)
function useRead(loader, deps) {
  const [value, set] = useState({})
  useEffect(() => {
    let active = true
    set({})
    loader()
      .then(data => {
        if (active) set({ data })
      })
      .catch(err => {
        if (active) set({ error: errorText(err) })
      })
    return () => {
      active = false
    }
  }, deps)
  return value
}
export default function Operations({ match, location, history }) {
  const [retry, refresh] = useState(0)
  const { data, error } = useRead(async () => {
    const store = new ClusterStore()
    await store.fetchGrantedList({ limit: -1 })
    return store.list.data.map(c => c.name)
  }, [retry])
  if (error || !data?.length)
    return (
      <div className={styles.panel}>
        {error || (data ? '没有可访问的集群' : '正在加载集群…')}{' '}
        <button onClick={() => refresh(retry + 1)}>重试</button>
      </div>
    )
  const { cluster = data[0], section = 'overview' } = match.params
  if (!data.includes(cluster) || !Object.keys(tabs).includes(section))
    return <Link to="/operations">返回运维中心</Link>
  return (
    <div className={styles.layout}>
      <nav>
        <h1>运维中心</h1>
        <select
          aria-label="切换集群"
          value={cluster}
          onChange={e => history.push(path(e.target.value, section))}
        >
          {data.map(c => (
            <option key={c}>{c}</option>
          ))}
        </select>
        {Object.entries(tabs).map(([k, t]) => (
          <Link
            key={k}
            aria-current={k === section ? 'page' : undefined}
            to={path(cluster, k)}
          >
            {t}
          </Link>
        ))}
        <Link to={`/clusters/${cluster}/overview`}>返回集群 →</Link>
      </nav>
      <Report
        key={cluster + section + location.search}
        {...{ cluster, section, location }}
      />
    </div>
  )
}
export function ClusterSummary({ cluster }) {
  return <Report key={cluster} cluster={cluster} section="overview" embedded />
}
function Report({ cluster, section, location, embedded }) {
  const [tick, reload] = useState(0)
  const [hours, setHours] = useState(1)
  const full = section === 'inspection'
  const { data, error } = useRead(
    () =>
      call('get', `${endpoint(cluster)}/operations`, {
        full,
        summary: section === 'overview',
      }),
    [cluster, full, tick]
  )
  const { data: monitor } = useRead(async () => {
    if (!['overview', 'resources'].includes(section)) return {}
    if (globals.app.hasClusterModule?.(cluster, 'monitoring') === false)
      return {}
    const end = Math.floor(Date.now() / 1000)
    const kind = section === 'resources' ? 'nodes' : 'cluster'
    const params = {
      metrics_filter: `^${
        kind === 'nodes' ? 'node' : 'cluster'
      }_(cpu|memory|disk_size)_utilisation$`,
    }
    if (kind === 'cluster')
      Object.assign(params, {
        start: end - hours * 3600,
        end,
        step: `${hours * 60}s`,
      })
    return series(await call('get', url(cluster, kind), params))
  }, [cluster, section, hours, tick])
  const query = new URLSearchParams(location?.search || '')
  if (embedded && error)
    return (
      <div className={styles.panel}>
        运维摘要不可用 · {error}{' '}
        <button onClick={() => reload(tick + 1)}>重试</button>
      </div>
    )
  return (
    <div className={styles.panel}>
      <header>
        <h2>{embedded ? '集群运行概况' : tabs[section]}</h2>
        {data && <small>{new Date(data.time).toLocaleString()} 快照</small>}
        {embedded && <Link to={path(cluster)}>运维中心 →</Link>}
        <button onClick={() => reload(tick + 1)}>
          {full ? '重新巡检' : '刷新'}
        </button>
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p>正在读取集群状态…</p>
      ) : (
        <>
          {section === 'overview' && (
            <Summary
              {...{ cluster, data, monitor, hours, setHours, embedded }}
            />
          )}
          {full && <Inspection {...{ cluster, data }} />}
          {section === 'nodes' && (
            <Maintenance
              {...{ cluster, data }}
              initial={data.nodes.find(n => n.name === query.get('node'))?.name}
            />
          )}
          {section === 'pods' && (
            <Diagnosis
              {...{ cluster, data }}
              initial={query.get('pod')}
              all={query.get('all') === '1'}
            />
          )}
          {section === 'resources' && (
            <Analysis {...{ cluster, data, monitor }} />
          )}
        </>
      )}
    </div>
  )
}
function Summary({ cluster, data, monitor, hours, setHours, embedded }) {
  const { nodes, pods, items, components, total: podTotal = pods.length } = data
  const active = pods.filter(p => p.state !== 'Ready')
  const cards = {}
  nodes.forEach(n =>
    Object.entries(n.capacity.cards).forEach(([k, v]) => {
      cards[k] = (cards[k] || 0) + v
    })
  )
  const stats = [
    [
      '就绪节点',
      `${nodes.filter(n => n.ready).length} / ${nodes.length}`,
      'nodes',
    ],
    ['就绪 Pod', `${podTotal - active.length} / ${podTotal}`, 'pods'],
    ['未就绪或失败 Pod', active.length, 'pods'],
    ['暂停调度', nodes.filter(n => n.cordoned).length, 'nodes'],
    ['基础巡检提示', items.length, 'inspection'],
  ]
  const componentsList = Object.entries(components).sort(
    (a, b) =>
      Number(a[1][0] === a[1][1]) - Number(b[1][0] === b[1][1]) ||
      a[0].localeCompare(b[0])
  )
  return (
    <>
      <div className={styles.metrics}>
        {stats.map(([label, num, k]) => (
          <Link
            to={path(cluster, k) + (label === '就绪 Pod' ? '?all=1' : '')}
            key={label}
          >
            {label}
            <strong>{num}</strong>
          </Link>
        ))}
        {Object.entries(cards).map(([k, v]) => (
          <Link key={k} title={k} to={`/compute/${cluster}`}>
            {k === 'nvidia.com/gpu' ? 'GPU' : k.split('/').pop()} 可分配总量
            <strong>{v}</strong>
          </Link>
        ))}
      </div>
      {globals.app.hasClusterModule?.(cluster, 'monitoring') === false ? (
        <p>未启用监控，资源使用趋势不可用。</p>
      ) : (
        <section>
          <header>
            <h3>资源使用趋势</h3>
            <select
              aria-label="趋势时间范围"
              value={hours}
              onChange={e => setHours(+e.target.value)}
            >
              {[1, 6, 24].map(h => (
                <option key={h} value={h}>
                  最近 {h} 小时
                </option>
              ))}
            </select>
            <Link to={path(cluster, 'resources')}>资源分析 →</Link>
          </header>
          <div className={styles.trends}>
            {[
              ['cpu', 'CPU'],
              ['memory', '内存'],
              ['disk_size', '磁盘'],
            ].map(([key, label]) => {
              const points = monitor?.cluster?.[`${key}_utilisation`] || []
              const last = points[points.length - 1]
              return (
                <div key={key} className={styles.trend} data-metric={key}>
                  <div className={styles.trendHeading}>
                    {label}
                    <b>{last ? display(Math.round(last[1])) : '—'}</b>
                  </div>
                  {last ? (
                    <>
                      <svg
                        role="img"
                        aria-label={`${label} 使用率趋势`}
                        viewBox="0 0 300 64"
                        preserveAspectRatio="none"
                      >
                        <path
                          stroke="currentColor"
                          vectorEffect="non-scaling-stroke"
                          strokeWidth="2"
                          fill="none"
                          d={points
                            .map(
                              ([t, v], i) =>
                                `${(i && t - points[i - 1][0] <= hours * 120
                                  ? 'L'
                                  : 'M') +
                                  (300 - (last[0] - t) / (hours * 12))},${62 -
                                  Math.min(100, Math.max(0, v)) * 0.6}`
                            )
                            .join(' ')}
                        />
                      </svg>
                      <small>
                        {new Date(points[0][0] * 1000).toLocaleTimeString()} —{' '}
                        {new Date(last[0] * 1000).toLocaleTimeString()}
                      </small>
                    </>
                  ) : (
                    <small>暂无指标，请检查监控和访问权限</small>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}
      {embedded && (
        <section>
          <header>
            <h3>运维快捷入口</h3>
            {['inspection', 'nodes', 'pods', 'resources'].map(k => (
              <Link key={k} to={path(cluster, k)}>
                {tabs[k]} →
              </Link>
            ))}
          </header>
          {active.slice(0, 3).map(p => (
            <Link
              className={styles.line}
              key={`${p.namespace}/${p.name}`}
              to={diagnosticPath(cluster, p.namespace, p.name)}
            >
              {p.namespace}/{p.name}
              <b className={styles.warn}>{p.state}</b>
            </Link>
          ))}
        </section>
      )}
      {!embedded && (
        <div className={styles.split}>
          <section>
            <h3>系统组件 · 就绪 Pod</h3>
            {!componentsList.length && <p>暂无组件记录</p>}
            {componentsList.map(([key, [ready, total]]) => (
              <div className={styles.line} key={key}>
                <span>{key}</span>
                <b className={ready !== total ? styles.warn : styles.good}>
                  {ready} / {total}
                </b>
              </div>
            ))}
          </section>
          <section>
            <header>
              <h3>需要关注的 Pod</h3>
              <Link to={path(cluster, 'pods')}>全部 →</Link>
            </header>
            {!active.length && <p>当前未发现未就绪 Pod</p>}
            {active.slice(0, 10).map(p => (
              <Link
                className={styles.line}
                key={`${p.namespace}/${p.name}`}
                to={diagnosticPath(cluster, p.namespace, p.name)}
              >
                {p.namespace}/{p.name}
                <b className={styles.warn}>{p.state}</b>
              </Link>
            ))}
          </section>
        </div>
      )}
    </>
  )
}
function Inspection({ data, cluster }) {
  const [level, filter] = useState('')
  const [q, search] = useState('')
  const rows = data.items.filter(
    i =>
      (!level || i.level === level) &&
      [i.target, i.detail, i.check]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase())
  )
  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ cluster, ...data }, null, 2)], {
        type: 'application/json',
      })
    )
    a.download = `${cluster}-inspection-${Date.now()}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <section>
      <h3>
        节点 {data.nodes.length} · Pod {data.pods.length} · 异常{' '}
        {data.items.filter(i => i.level === 'error').length} · 警告{' '}
        {data.items.filter(i => i.level === 'warning').length}
      </h3>
      <p>
        检查节点压力、调度状态、整卡注册、资源余量、所有项目的 Pod、PVC 和
        Deployment。已成功结束的 Pod 不参与检查。
      </p>
      <header>
        <input
          placeholder="搜索对象或检查项"
          value={q}
          onChange={e => search(e.target.value)}
        />
        <select
          aria-label="严重程度"
          value={level}
          onChange={e => filter(e.target.value)}
        >
          <option value="">全部级别</option>
          <option value="error">异常</option>
          <option value="warning">警告</option>
        </select>
        <button onClick={download}>导出完整报告</button>
      </header>
      {rows.map((i, k) => {
        const [ns, name] = i.target.split('/')
        const to = !name
          ? `${path(cluster, 'nodes')}?node=${ns}`
          : i.check.startsWith('Pod') || i.check.includes('重启')
          ? diagnosticPath(cluster, ns, name)
          : null
        return (
          <article key={k}>
            <b className={i.level === 'error' ? styles.danger : styles.warn}>
              {i.level === 'error' ? '异常' : '警告'} · {i.check}
            </b>{' '}
            {to ? <Link to={to}>{i.target} →</Link> : i.target}
            <p>{i.detail}</p>
            {i.advice}
          </article>
        )
      })}
      {!rows.length && (
        <p>{data.items.length ? '没有匹配项' : '本次检查范围内未发现异常'}</p>
      )}
    </section>
  )
}
function Analysis({ data, monitor, cluster }) {
  const [ns, select] = useState('')
  const [metric, sort] = useState('cpu')
  const list = data.pods.filter(
    p => (!ns || ns === p.namespace) && p.phase !== 'Failed'
  )
  const sum = k => list.reduce((v, p) => v + p.requested[k], 0)
  return (
    <>
      <section>
        <h3>节点容量与优化建议</h3>
        {!Object.values(monitor || {}).some(m =>
          Object.values(m).some(v => v.length)
        ) && (
          <p>
            未获取节点用量指标，请检查监控服务及访问权限。仍可分析 Kubernetes
            资源申请。
          </p>
        )}
        <p>申请率按可分配资源计算。实际用量来自监控快照，无指标时显示 —。</p>
        <table>
          <thead>
            <tr>
              {[
                '节点',
                'CPU 申请 / 实际',
                '内存申请 / 实际',
                '磁盘实际',
                '建议',
              ].map(k => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.nodes.map(n => {
              const m = monitor?.[n.name]
              const usage = k =>
                display(
                  m?.[`${k}_utilisation`]?.length
                    ? Math.round(m[`${k}_utilisation`][0][1])
                    : null
                )
              return (
                <tr key={n.name}>
                  <td>{n.name}</td>
                  {['cpu', 'memory'].map(k => (
                    <td key={k}>
                      {display(percent(n.requested[k], n.capacity[k]))} /{' '}
                      {usage(k)}
                      <small>
                        {(k === 'cpu' ? cpu : memory)(n.requested[k])}
                      </small>
                    </td>
                  ))}
                  <td>{usage('disk_size')}</td>
                  <td>{suggestions(n, m).join('；') || '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
      <section>
        <header>
          <h3>Pod 资源申请排行 · 前 10</h3>
          <select
            aria-label="项目"
            value={ns}
            onChange={e => select(e.target.value)}
          >
            <option value="">全部项目</option>
            {Array.from(new Set(data.pods.map(p => p.namespace))).map(v => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <select
            aria-label="排序指标"
            value={metric}
            onChange={e => sort(e.target.value)}
          >
            <option value="cpu">CPU</option>
            <option value="memory">内存</option>
          </select>
        </header>
        <p>
          {list.length} 个 Pod 合计申请 {cpu(sum('cpu'))} CPU、
          {memory(sum('memory'))} 内存，含待调度 Pod。
        </p>
        {list
          .sort((a, b) => b.requested[metric] - a.requested[metric])
          .slice(0, 10)
          .map(p => (
            <Link
              className={styles.line}
              key={`${p.namespace}/${p.name}`}
              to={diagnosticPath(cluster, p.namespace, p.name)}
            >
              {p.namespace}/{p.name}
              <b>
                {cpu(p.requested.cpu)} · {memory(p.requested.memory)}
              </b>
            </Link>
          ))}
        <h3>容器缺少资源申请</h3>
        {list.filter(p => p.missing.length).length ? (
          list
            .filter(p => p.missing.length)
            .map(p => (
              <div key={`${p.namespace}/${p.name}`} className={styles.line}>
                {p.namespace}/{p.name}
                <span>{p.missing.join('、')}</span>
              </div>
            ))
        ) : (
          <p>未发现缺失</p>
        )}
      </section>
    </>
  )
}
