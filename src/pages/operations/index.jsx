import { requestFailure } from 'utils/metricStatus'
import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import CenterPicker from 'components/Clusters/CenterPicker'
import ClusterStore from 'stores/cluster'
import NodeMonitoring from 'stores/monitoring/node'
import {
  nativeCall,
  api as nativeAPI,
  nativePath,
} from '../clusters/containers/Clusters/nativeApi'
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
import { podCounts } from './scope'
import { capabilityError, readOverview } from './compatibility'
import HealthRadar from './HealthRadar'
import { Menu, Workbench, Signals } from './Workbench'
import Trend from './Trend'
import { resources } from './capacity'
import styles from './index.scss'

const tabs = {
  overview: '运维概览',
  inspection: '健康巡检',
  issues: '异常中心',
  diagnostics: '节点诊断',
  events: '集群事件',
  components: '核心组件',
  certificates: '证书检查',
  reports: '巡检报告',
  history: '维护记录',
  ranking: '资源排行',
  risks: '优化建议',
  nodes: '节点维护',
  pods: 'Pod 诊断',
  resources: '容量分析',
}
const url = (c, k) =>
  new NodeMonitoring({ cluster: c }).getApi().replace(/nodes$/, k)
function useRead(loader, deps, retain = false) {
  const [value, set] = useState({})
  useEffect(() => {
    let active = true
    if (!retain) set({})
    loader()
      .then(data => {
        if (active) set({ data })
      })
      .catch(err => {
        if (active)
          set({
            error:
              requestFailure(err) === '无权查看'
                ? '无权查看，请联系管理员确认访问权限'
                : capabilityError(err) || errorText(err),
          })
      })
    return () => {
      active = false
    }
  }, deps)
  return value
}
function ProjectPodLink({ match, location }) {
  const { cluster, section } = match.params
  const query = new URLSearchParams(location.search)
  const pod = query.get('pod')
  const ws = query.get('workspace')
  if (
    section !== 'pods' ||
    !cluster ||
    !/^[a-z0-9-]+\/[a-z0-9][a-z0-9.-]*$/.test(pod)
  )
    return null
  const [ns, name] = pod.split('/')
  const base = ws && /^[a-z0-9-]+$/.test(ws) ? `/${ws}` : ''
  return (
    <Link to={`${base}/clusters/${cluster}/projects/${ns}/pods/${name}`}>
      返回 Pod 详情 →
    </Link>
  )
}
export default function Operations({ match, location, history }) {
  const [retry, refresh] = useState(0)
  const { data, error } = useRead(async () => {
    const store = new ClusterStore()
    await store.fetchGrantedList({ limit: -1 })
    return store.list.data.slice()
  }, [retry])
  const enabled = !!globals.app?.isMultiCluster
  const native = useRead(async () => {
    if (!enabled) return []
    try {
      const result = await nativeCall('get', nativeAPI)
      return (result.items || []).map(c => ({
        ...c,
        isReady: c.ready,
        nativeURL: nativePath(c.uid, 'events'),
      }))
    } catch (e) {
      if ([403, 404].includes(e.status)) return []
      throw e
    }
  }, [retry, enabled])
  const extra = native.data || []
  if (
    !match.params.cluster &&
    enabled &&
    ((!native.data && !native.error) || (!data && !error))
  )
    return <div className={styles.panel}>正在加载集群…</div>
  if (!match.params.cluster && (extra.length || native.error))
    return (
      <>
        {native.error && (
          <p role="alert">
            原生集群列表加载失败{' '}
            <button onClick={() => refresh(retry + 1)}>重试</button>
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <CenterPicker clusters={[...(data || []), ...extra]} />
      </>
    )
  if (error || !data?.length)
    return (
      <div className={styles.panel}>
        {error || (data ? '没有可访问的集群' : '正在加载集群…')}{' '}
        <button onClick={() => refresh(retry + 1)}>重试</button>
        <ProjectPodLink {...{ match, location }} />
      </div>
    )
  const {
    cluster = data.length === 1 ? data[0].name : undefined,
    section = 'overview',
  } = match.params
  if (!cluster) return <CenterPicker clusters={data} />
  if (
    !data.some(c => c.name === cluster) ||
    !Object.keys(tabs).includes(section)
  )
    return (
      <>
        <ProjectPodLink {...{ match, location }} />
        <p>此集群不可访问或页面已失效，请重新选择集群。</p>
        <Link to="/operations">返回运维中心</Link>
      </>
    )
  return (
    <div className={styles.layout}>
      <nav>
        <h1>运维中心</h1>
        <select
          aria-label="切换集群"
          value={cluster}
          onChange={e => history.push(path(e.target.value, section))}
        >
          {data.map(({ name: c }) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        {extra.length > 0 && <Link to="/operations">返回全部集群 →</Link>}
        <ProjectPodLink {...{ match, location }} />
        <Menu {...{ cluster, section, tabs }} />
        <Link to={`/clusters/${cluster}/overview`}>返回集群 →</Link>
      </nav>
      <Report
        key={cluster + section + location.search}
        {...{ cluster, section, location }}
      />
    </div>
  )
}
export function ClusterSummary({ cluster, version }) {
  return (
    <Report
      key={cluster}
      cluster={cluster}
      section="overview"
      version={version}
      embedded
    />
  )
}
function Report({ cluster, section, location, embedded, version }) {
  const [tick, reload] = useState(0)
  const [interval, setIntervalSeconds] = useState(0)
  const auto = !embedded && section === 'overview'
  useEffect(() => {
    if (!auto || !interval) return undefined
    const timer = setInterval(() => {
      if (!document.hidden) reload(v => v + 1)
    }, interval * 1000)
    return () => clearInterval(timer)
  }, [auto, interval])
  const [hours, setHours] = useState(1)
  const basic =
    section === 'inspection' &&
    new URLSearchParams(location?.search).get('scope') === 'basic'
  const full = !basic && ['inspection', 'reports'].includes(section)
  const { data: signals, error: signalError } = useRead(
    () =>
      !embedded &&
      ['overview', 'components', 'certificates', 'reports'].includes(section)
        ? call('get', `${endpoint(cluster)}/operations-health`, {
            certOnly: section === 'overview' || section === 'certificates',
          })
        : Promise.resolve({}),
    [cluster, section, tick],
    auto
  )
  const standalone = ['events', 'history', 'certificates'].includes(section)
  const { data, error } = useRead(
    () =>
      standalone
        ? Promise.resolve({})
        : section === 'overview'
        ? readOverview(summary =>
            call('get', `${endpoint(cluster)}/operations`, { full, summary })
          )
        : call('get', `${endpoint(cluster)}/operations`, {
            full,
            summary: false,
          }),
    [cluster, full, tick],
    auto
  )
  const [monitorTick, retryMonitor] = useState(0)
  const { data: metrics, error: monitorError } = useRead(async () => {
    if (!embedded && !['resources', 'risks'].includes(section)) return {}
    const end = Math.floor(Date.now() / 1000)
    const kind = embedded ? 'cluster' : 'nodes'
    const params = {
      metrics_filter:
        kind === 'nodes'
          ? '^node_(cpu|memory|disk_size)_utilisation$'
          : `^cluster_(${resources.map(r => r.slice(2).join('|')).join('|')})$`,
    }
    if (kind === 'cluster')
      Object.assign(params, {
        start: end - hours * 3600,
        end,
        step: `${hours * 60}s`,
      })
    if (section === 'risks')
      Object.assign(params, { start: end - 604800, end, step: '7200s' })
    const response = await call('get', url(cluster, kind), params).catch(
      err => {
        throw Object.assign(new Error(requestFailure(err)), {
          status: err?.status,
          code: err?.code,
        })
      }
    )
    if (!response || response.error || response.status === 'error')
      throw new Error('查询失败')
    const values = series(response)
    const errors = (response.results || []).filter(
      row => row.error || row.status === 'error'
    )
    if (section === 'risks')
      Object.values(values).forEach(row =>
        Object.values(row).forEach(list => list.sort((a, b) => b[0] - a[0]))
      )
    return { values, errors }
  }, [cluster, section, hours, tick, monitorTick])
  const monitor = metrics?.values
  const failures = metrics?.errors || []
  const query = new URLSearchParams(location?.search || '')
  if (embedded && error)
    return (
      <div className={styles.panel}>
        运维摘要不可用 · {error}{' '}
        <button
          onClick={() => {
            reload(tick + 1)
          }}
        >
          重试
        </button>
      </div>
    )
  return (
    <div className={styles.panel}>
      <header>
        <h2>{embedded ? '集群运行概况' : tabs[section]}</h2>
        {data?.time && (
          <small>{new Date(data.time).toLocaleString()} 快照</small>
        )}
        {embedded && <small>Kubernetes {version || '—'}</small>}
        {embedded && <Link to={path(cluster)}>运维中心 →</Link>}
        {auto && (
          <select
            aria-label="自动刷新"
            value={interval}
            onChange={e => setIntervalSeconds(Number(e.target.value))}
          >
            <option value={0}>手动刷新</option>
            <option value={30}>每 30 秒</option>
            <option value={60}>每分钟</option>
            <option value={300}>每 5 分钟</option>
          </select>
        )}
        <button
          onClick={() => {
            reload(tick + 1)
          }}
        >
          {full ? '重新巡检' : '刷新'}
        </button>
      </header>
      {error ? (
        <p role="alert">
          {error}{' '}
          {section === 'pods' &&
            '可返回原 Pod 详情查看已有状态、事件和获授权的日志。'}
        </p>
      ) : !data ? (
        <p>正在读取集群状态…</p>
      ) : (
        <>
          {(monitorError || failures.length > 0) && (
            <p role="alert">
              监控{monitorError || '部分指标查询失败'}，资源状态仍可查看。{' '}
              <button onClick={() => retryMonitor(n => n + 1)}>重试监控</button>
            </p>
          )}
          {signals?.monitorError === 1 && (
            <p role="alert">监控查询失败，当前只显示可读取的数据。</p>
          )}
          {data.derived && (
            <p role="status">
              兼容模式 · 缺失的就绪率由同一次快照明细计算。高重启单独统计。
            </p>
          )}
          {signalError && (
            <p role="alert">
              扩展健康检查 · {signalError}。未评估的检查项不计为健康。{' '}
              <button onClick={() => reload(tick + 1)}>重试检查</button>
            </p>
          )}
          {!embedded &&
            [
              'overview',
              'issues',
              'history',
              'events',
              'components',
              'diagnostics',
              'certificates',
              'risks',
            ].includes(section) && (
              <Workbench
                key={tick}
                {...{ cluster, section, data, query, signals, monitor }}
              />
            )}
          {embedded && (
            <Summary
              {...{
                cluster,
                data,
                monitor: monitorError ? {} : monitor,
                failures,
                monitorError,
                hours,
                setHours,
                embedded,
              }}
            />
          )}
          {(basic || full) && (
            <Inspection
              {...{ cluster, data, signals, section, query, basic }}
            />
          )}
          {section === 'nodes' && (
            <Maintenance
              {...{ cluster, data }}
              initial={data.nodes.find(n => n.name === query.get('node'))?.name}
            />
          )}
          {section === 'pods' && (
            <Diagnosis
              {...{ cluster, data }}
              scope={query.get('scope')}
              expectedUid={query.get('uid')}
              initial={query.get('pod')}
              all={query.get('all') === '1'}
            />
          )}
          {['resources', 'ranking'].includes(section) && (
            <Analysis {...{ cluster, data, monitor, section }} />
          )}
        </>
      )}
    </div>
  )
}
function Summary({
  cluster,
  data,
  monitor,
  failures,
  monitorError,
  hours,
  setHours,
  embedded,
}) {
  const { nodes, items, components } = data
  const counts = podCounts(data)
  const affected = Object.entries(components).filter(([, v]) => v[0] !== v[1])
    .length
  const critical = items.filter(i => i.level === 'error').length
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
      'diagnostics?scope=all',
    ],
    [
      '活跃 Pod 就绪',
      `${counts.ready} / ${counts.active}`,
      'pods?scope=active',
    ],
    ['当前未就绪 Pod', counts.unready, 'pods?scope=unready'],
    [
      '暂停调度',
      nodes.filter(n => n.cordoned).length,
      'diagnostics?scope=cordoned',
    ],
    ['基础检查项', items.length, 'inspection?scope=basic'],
    ['已失败留存', counts.failed, 'issues?filter=failed'],
    ['正在终止', counts.terminating, 'pods?scope=terminating'],
  ]
  return (
    <>
      <div className={styles.metrics} data-layout="cluster">
        {stats.map(([label, num, k]) => (
          <Link to={path(cluster, k)} key={label}>
            {label}
            <strong
              className={
                k === 'pods?scope=unready' && num > 0 ? styles.warn : undefined
              }
            >
              {num}
            </strong>
          </Link>
        ))}
        {embedded &&
          globals.config?.computeEnabled !== false &&
          Object.entries(cards).map(([k, v]) => (
            <Link key={k} title={k} to={`/compute/${cluster}`}>
              {k === 'nvidia.com/gpu' ? 'GPU' : k.split('/').pop()} 可分配总量
              <strong>{v}</strong>
            </Link>
          ))}
      </div>
      <details className={styles.countHelp}>
        <summary>统计说明</summary>活跃 Pod
        不含已成功、已失败和正在终止的对象。当前未就绪包含尚未启动的活跃
        Pod。失败留存只统计集群中仍存在且未在删除的失败对象。基础检查按检查项计数，完整巡检还会检查
        PVC 和 Deployment。
      </details>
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
          {resources.map(resource => (
            <Trend
              key={resource[0] + hours}
              resource={resource}
              error={
                monitorError ||
                failures
                  .filter(row =>
                    resource
                      .slice(2)
                      .includes(row.metric_name?.replace(/^cluster_/, ''))
                  )
                  .map(row => requestFailure(row.error || row))[0]
              }
              data={monitor === undefined ? undefined : monitor?.cluster || {}}
              hours={hours}
              embedded={embedded}
            />
          ))}
        </div>
      </section>
      {embedded && (
        <div className={styles.overviewGrid}>
          <HealthRadar
            cluster={cluster}
            health={data.health}
            monitor={monitor}
          />
          <section>
            <header>
              <h3>需要关注</h3>
              <Link to={path(cluster)}>运维中心 →</Link>
            </header>
            <Link
              className={styles.line}
              to={path(cluster, 'diagnostics?scope=unready')}
            >
              未就绪节点<b>{nodes.filter(n => !n.ready).length} 台 →</b>
            </Link>
            <Link className={styles.line} to={path(cluster, 'components')}>
              未完全就绪的系统组件
              <b>
                {Object.keys(components).length ? `${affected} 组` : '暂无样本'}{' '}
                →
              </b>
            </Link>
            <Link
              className={styles.line}
              to={path(cluster, 'pods?scope=unready')}
            >
              当前未就绪 Pod<b>{counts.unready} 个 →</b>
            </Link>
            <Link
              className={styles.line}
              to={`${path(cluster, 'issues')}?filter=failed`}
            >
              已失败 Pod<b>{counts.failed} 个 →</b>
            </Link>
            <Link
              className={styles.line}
              to={path(cluster, 'pods?scope=restarts')}
            >
              累计重启 ≥ 5 次
              <b>
                {data.derived && data.total === data.pods.length
                  ? `${
                      data.pods.filter(
                        p => p.phase !== 'Succeeded' && p.restarts >= 5
                      ).length
                    } 个`
                  : '查看'}{' '}
                →
              </b>
            </Link>
            <Link
              className={styles.line}
              to={path(cluster, 'inspection?scope=basic&level=error')}
            >
              基础检查<b>{critical} 项错误 →</b>
            </Link>
          </section>
        </div>
      )}
    </>
  )
}
function Inspection({ data, cluster, signals, section, query, basic }) {
  const [level, filter] = useState(query.get('level') || '')
  const [q, search] = useState(query.get('check') || '')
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
      new Blob([JSON.stringify({ cluster, ...data, signals }, null, 2)], {
        type: 'application/json',
      })
    )
    a.download = `${cluster}-inspection-${Date.now()}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  if (section === 'reports') {
    const counts = new Map()
    data.items.forEach(i => counts.set(i.check, (counts.get(i.check) || 0) + 1))
    return (
      <>
        <section>
          <header>
            <h3>{cluster} · 巡检快照</h3>
            <button onClick={download}>
              {basic ? '导出基础检查' : '导出完整报告'}
            </button>
          </header>
          <p>
            本次检查覆盖 {data.nodes.length} 台节点和 {data.pods.length}{' '}
            个未成功结束的 Pod。报告包含当前快照及诊断建议。
          </p>
          {Array.from(counts)
            .sort((a, b) => b[1] - a[1])
            .map(([label, count]) => (
              <Link
                className={styles.line}
                key={label}
                to={`${path(cluster, 'inspection')}?check=${encodeURIComponent(
                  label
                )}`}
              >
                {label}
                <b>{count} 项 →</b>
              </Link>
            ))}
          {!counts.size && <p>本次巡检未发现异常项</p>}
        </section>
        <div className={styles.overviewGrid}>
          <Signals signals={signals} />
          <Signals signals={signals} cert />
        </div>
      </>
    )
  }
  return (
    <section>
      <h3>
        节点 {data.nodes.length} · Pod {data.pods.length} · 异常{' '}
        {data.items.filter(i => i.level === 'error').length} · 警告{' '}
        {data.items.filter(i => i.level === 'warning').length}
      </h3>
      <p>
        {basic ? (
          <>基础检查 · 节点与 Pod，共 {data.items.length} 项提示。</>
        ) : (
          '完整巡检 · 含节点、Pod、PVC 和 Deployment。'
        )}
        已成功结束的 Pod 不参与检查。{' '}
        <Link
          to={path(cluster, basic ? 'inspection' : 'inspection?scope=basic')}
        >
          {basic ? '切换完整巡检 →' : '仅看基础检查 →'}
        </Link>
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
        <button onClick={download}>
          {basic ? '导出基础检查' : '导出完整报告'}
        </button>
      </header>
      {rows.map((i, k) => {
        const [ns, name] = i.target.split('/')
        const to = !name
          ? `${path(cluster, 'nodes')}?node=${ns}`
          : i.check.startsWith('Pod') ||
            i.check.includes('重启') ||
            i.check.includes('内存溢出')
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
function Analysis({ data, monitor, cluster, section }) {
  const [ns, select] = useState('')
  const [metric, sort] = useState('cpu')
  const list = data.pods.filter(
    p => (!ns || ns === p.namespace) && p.phase !== 'Failed'
  )
  const sum = k => list.reduce((v, p) => v + p.requested[k], 0)
  return (
    <>
      {section === 'resources' && (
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
      )}
      {section === 'ranking' && (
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
      )}
    </>
  )
}
