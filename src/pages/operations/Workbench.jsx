import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { nodeMatches, podMatches, podCounts, readinessAge } from './scope'
import { call, endpoint } from '../compute/schedule'
import { path, diagnosticPath, errorText, suggestions } from './model'
import { incidents, forecast, timeline } from './triage'
import styles from './index.scss'

const groups = [
  ['故障诊断', ['issues', 'pods', 'diagnostics', 'events']],
  ['集群巡检', ['inspection', 'components', 'certificates', 'reports']],
  ['节点运维', ['nodes', 'history']],
  ['资源分析', ['resources', 'ranking', 'risks']],
]
export function Menu({ cluster, section, tabs }) {
  const item = k => (
    <Link
      key={k}
      aria-current={section === k ? 'page' : undefined}
      to={path(cluster, k)}
    >
      {tabs[k]}
    </Link>
  )
  return (
    <>
      {item('overview')}
      {groups.map(([title, keys]) => (
        <details
          key={title}
          open={
            keys.includes(section) ||
            (section === 'overview' && keys[0] === 'issues')
          }
        >
          <summary>{title}</summary>
          {keys.map(item)}
        </details>
      ))}
    </>
  )
}
const when = t =>
  t ? new Date(typeof t === 'number' ? t * 1000 : t).toLocaleString() : '—'
const adapter = {
  leader: ['etcd · 有 Leader', '', 1],
  etcdSize: ['etcd · 最大数据库', ' GiB'],
  etcdDisk: ['etcd · WAL 刷盘 P99', ' ms'],
  api: ['API Server · 5xx', '%'],
  latency: ['API Server · 请求 P99', ' ms'],
  dns: ['CoreDNS · SERVFAIL', ' 次/秒'],
  queue: ['调度器 · 无法调度', ' 个'],
  controller: ['控制器 · 有 Leader', '', 1],
  kubelet: ['kubelet · 全部采集目标在线', '', 1],
  network: ['网络不可用节点', ' 台'],
  storage: ['存储 · 待绑定或丢失 PVC', ' 个'],
  etcdMembers: ['etcd · 上报实例', ' 个'],
  etcdLeaderCount: ['etcd · 当前 Leader 数', ' 个'],
}
const certs = {
  ca: '集群 CA 信任包',
  serverCert: 'kubelet 服务端',
  clientCert: 'kubelet 客户端',
  ingressCert: 'NGINX Ingress',
  managedCert: 'cert-manager',
}
export function certificateSummary(signals) {
  const sources = Object.keys(certs)
  const available = sources.filter(k => Number.isFinite(signals?.[k]))
  return {
    total: sources.length,
    available: available.length,
    risks: available.length
      ? available.filter(k => signals[k] <= 30).length
      : '—',
  }
}
function CertificateCoverage({ summary }) {
  return (
    <small>
      已采集 {summary.available}/{summary.total} · 待确认{' '}
      {summary.total - summary.available} 项
    </small>
  )
}
function signalRisk(k, n) {
  if (n == null) return false
  if (['leader', 'controller', 'kubelet', 'etcdLeaderCount'].includes(k))
    return n !== 1
  if (['network', 'storage', 'queue', 'dns'].includes(k)) return n > 0
  return (
    (k === 'etcdDisk' && n > 10) ||
    (k === 'api' && n >= 1) ||
    (k === 'latency' && n >= 1000)
  )
}
export function Signals({ signals, cert }) {
  return (
    <section>
      <h3>{cert ? '证书最短剩余有效期' : '控制面与基础服务'}</h3>
      <p>
        {cert
          ? '按采集来源取最短有效期，30 天以内提醒。检查集群公开 CA 和已暴露指标的证书，不读取私钥。'
          : '请求、延迟和 DNS 速率统计最近 5 分钟。橙色表示需核查，未采集的项目请检查监控目标。'}
      </p>
      {cert && <CertificateCoverage summary={certificateSummary(signals)} />}
      {Object.entries(cert ? certs : adapter).map(([k, item]) => {
        const n = Number.isFinite(signals?.[k]) ? signals[k] : null
        const risk = cert ? n != null && n <= 30 : signalRisk(k, n)
        const text = cert
          ? n <= 0
            ? '已过期'
            : `${Math.ceil(n)} 天`
          : item[2]
          ? n
            ? '是'
            : '否'
          : Number(n?.toFixed(3)) + item[1]
        return (
          <div className={styles.line} key={k}>
            <span>
              {cert ? item : item[0]}
              {cert && (
                <small>
                  {k === 'ca' ? '集群 CA 挂载文件' : 'Prometheus'}
                  {n == null &&
                    (k === 'ca'
                      ? ' · 请核对 CA 挂载及有效证书'
                      : ' · 请确认组件和监控目标')}
                </small>
              )}
            </span>
            <b
              className={
                cert && n != null && n <= 0
                  ? styles.danger
                  : risk
                  ? styles.warn
                  : undefined
              }
            >
              {n == null
                ? k !== 'ca' && signals?.monitorError === 1
                  ? '查询失败'
                  : '未采集'
                : text}
            </b>
          </div>
        )
      })}
    </section>
  )
}
function Components({ cluster, data, compact }) {
  const rows = Object.entries(data.components).sort(
    (a, b) =>
      Number(a[1][0] === a[1][1]) - Number(b[1][0] === b[1][1]) ||
      a[0].localeCompare(b[0])
  )
  const bad = rows.filter(([, v]) => v[0] !== v[1])
  return (
    <section>
      <header>
        <h3>
          系统组件
          {rows.length > 0 && ` · ${bad.length} 组未完全就绪`}
        </h3>
        {compact && <Link to={path(cluster, 'components')}>查看全部 →</Link>}
      </header>
      {!rows.length && <p>未发现组件样本</p>}
      {(compact ? bad.slice(0, 5) : rows).map(([name, [ok, total]]) => (
        <div key={name} className={styles.line}>
          {name}
          <b className={ok === total ? styles.good : styles.warn}>
            {ok} / {total}
          </b>
          {data.pods
            .filter(p => p.component === name && p.state !== 'Ready')
            .map(p => (
              <Link
                key={p.name}
                to={diagnosticPath(cluster, p.namespace, p.name)}
              >
                {p.name} →
              </Link>
            ))}
        </div>
      ))}
      {compact && !!rows.length && (
        <p>
          共 {rows.length} 组，{rows.length - bad.length} 组全部就绪
        </p>
      )}
    </section>
  )
}
function Issues({ cluster, data, query, compact }) {
  const [mode, set] = useState(query.get('filter') || 'all')
  const [q, search] = useState('')
  const rows = incidents(data).filter(
    i =>
      (mode === 'all' ||
        mode === i.level ||
        (mode === 'nodes' && i.node) ||
        (mode === 'work' && i.objects.length)) &&
      [i.target, i.check, i.detail, ...i.objects.map(p => p.name)]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase())
  )
  const history = mode === 'resolved' || mode === 'failed'
  return (
    <section>
      <header>
        <h3>{compact ? '优先处理' : '异常中心'}</h3>
        {compact ? (
          <Link to={path(cluster, 'issues')}>全部异常 →</Link>
        ) : (
          <>
            <select value={mode} onChange={e => set(e.target.value)}>
              {Object.entries({
                all: '当前异常',
                error: '严重',
                warning: '一般',
                nodes: '节点',
                work: '工作负载',
                failed: '已失败 Pod',
                resolved: '已恢复 Pod',
              }).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {!history && (
              <input
                placeholder="对象、原因或 Pod"
                value={q}
                onChange={e => search(e.target.value)}
              />
            )}
          </>
        )}
      </header>
      {!compact && !history && (
        <p>
          {rows.length} 个异常组 · {new Set(rows.map(i => i.target)).size}{' '}
          个目标。按直接控制器或独立 Pod
          与状态聚合，短暂未就绪可能尚未达到告警阈值。
        </p>
      )}
      {mode === 'resolved' && (
        <>
          <p>
            仅记录本 API 实例自 {when(data.observedSince)}{' '}
            起观察到的就绪恢复，保留最近 24 小时内最多 500 条。
          </p>
          {!(data.resolved || []).length && <p>暂无恢复记录</p>}
          {[...(data.resolved || [])].reverse().map((r, i) => (
            <div className={styles.line} key={i}>
              {r.target} · {r.state}
              <b className={styles.good}>{when(r.at)} 恢复</b>
            </div>
          ))}
        </>
      )}
      {mode === 'failed' && (
        <>
          {!data.pods.some(p => podMatches(p, 'failed')) && (
            <p>暂无已失败 Pod</p>
          )}
          {data.pods
            .filter(p => podMatches(p, 'failed'))
            .map(p => (
              <Link
                key={`${p.namespace}/${p.name}`}
                className={styles.line}
                to={diagnosticPath(cluster, p.namespace, p.name)}
              >
                {p.namespace}/{p.name} · {p.state} →
              </Link>
            ))}
        </>
      )}
      {!history && !rows.length && <p>当前无匹配异常</p>}
      {!history &&
        rows.slice(0, compact ? 5 : rows.length).map(i => (
          <article key={i.key}>
            <b className={i.level === 'error' ? styles.severe : styles.warn}>
              {i.level === 'error' ? '严重' : '一般'} · {i.check}
            </b>{' '}
            {i.target}
            <p>
              {i.detail}{' '}
              {i.objects.length > 0 && ` · ${i.objects.length} 个 Pod`}{' '}
              {i.check.includes('Pod 未就绪') &&
                i.objects.length > 0 &&
                ` · ${readinessAge(i.objects, data.time)}`}
            </p>
            {!compact && <p>{i.advice}</p>}
            {i.node && (
              <Link to={`${path(cluster, 'diagnostics')}?node=${i.target}`}>
                节点诊断 →
              </Link>
            )}
            {i.objects.slice(0, compact ? 1 : i.objects.length).map(p => (
              <Link
                key={p.name}
                to={diagnosticPath(cluster, p.namespace, p.name)}
              >
                {compact ? 'Pod 诊断' : p.name} →{' '}
                {!compact &&
                  i.objects.length > 1 &&
                  i.check.includes('Pod 未就绪') && (
                    <small>{readinessAge([p], data.time)}</small>
                  )}
              </Link>
            ))}
          </article>
        ))}
    </section>
  )
}
function History({ cluster, compact }) {
  const [state, set] = useState({})
  useEffect(() => {
    let active = true
    let timer
    async function load() {
      try {
        const result = await call(
          'get',
          `${endpoint(cluster)}/maintenance-history`
        )
        if (!active) return
        set(result)
        if (result.items?.some(j => j.status === '执行中'))
          timer = setTimeout(load, 10000)
      } catch (e) {
        if (active) set({ error: errorText(e) })
      }
    }
    load()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [cluster])
  return (
    <section>
      <header>
        <h3>最近维护操作</h3>
        {compact && <Link to={path(cluster, 'history')}>维护记录 →</Link>}
      </header>
      {state.error ||
        (!state.items
          ? '正在加载…'
          : !state.items.length
          ? '暂无维护操作'
          : '')}
      {state.items?.slice(0, compact ? 3 : 100).map(j => (
        <article key={j.id}>
          <Link to={`${path(cluster, 'nodes')}?node=${j.node}`}>
            {j.node} →
          </Link>{' '}
          {j.actor} ·{' '}
          {{ drain: '排空', cordon: '暂停调度', resume: '恢复调度' }[j.action]}{' '}
          · {j.status} {j.total > 0 && `${j.done}/${j.total}`}
          <p>
            {when(j.start)} · {j.message}
          </p>
        </article>
      ))}
    </section>
  )
}
function Events({ cluster }) {
  const [page, set] = useState({})
  const [cursor, next] = useState('')
  const [q, search] = useState('')
  useEffect(() => {
    let active = true
    call('get', `${endpoint(cluster)}/operations-events`, { continue: cursor })
      .then(v => {
        if (active) set(v)
      })
      .catch(e => {
        if (active) set({ error: errorText(e) })
      })
    return () => {
      active = false
    }
  }, [cluster, cursor])
  return (
    <section>
      <header>
        <h3>集群事件 · 每页按最近发生时间排序</h3>
        <input
          placeholder="本页搜索原因或对象"
          value={q}
          onChange={e => search(e.target.value)}
        />
        {cursor && <button onClick={() => next('')}>首页</button>}
        {page.next && <button onClick={() => next(page.next)}>下一页</button>}
      </header>
      {page.error ||
        (!page.items ? '正在读取…' : page.items.length === 0 ? '暂无事件' : '')}
      {page.items
        ?.filter(e =>
          [e.name, e.namespace, e.reason, e.message]
            .join(' ')
            .toLowerCase()
            .includes(q.toLowerCase())
        )
        .map(e => (
          <article key={e.id}>
            <b className={e.type === 'Warning' ? styles.warn : undefined}>
              {e.reason}
            </b>{' '}
            · {e.namespace}/{e.name} · {when(e.time)} · {e.count || 1} 次
            <p>{e.message}</p>
            {e.type === 'Warning' && e.advice}{' '}
            {e.kind === 'Pod' && (
              <Link to={diagnosticPath(cluster, e.namespace, e.name)}>
                Pod 诊断 →
              </Link>
            )}
          </article>
        ))}
    </section>
  )
}
function Risks({ data, monitor, cluster }) {
  const cpu = data.nodes
    .map(n => monitor?.[n.name]?.cpu_utilisation?.[0]?.[1])
    .filter(Number.isFinite)
  return (
    <section>
      <header>
        <h3>资源风险与优化建议</h3>
        <Link to={path(cluster, 'resources')}>容量分析 →</Link>
      </header>
      <p>
        磁盘按近 7 天使用率线性估算，需要覆盖至少 5 天、24 个样本。CPU
        节点差距达到 40 个百分点时提示。
      </p>
      {cpu.length > 1 && Math.max(...cpu) - Math.min(...cpu) >= 40 && (
        <b className={styles.warn}>
          CPU 负载不均，建议核查高负载节点的工作负载分布。
        </b>
      )}
      {data.nodes.map(n => {
        const m = monitor?.[n.name]
        const memory = m?.memory_utilisation || []
        const cpuSeries = m?.cpu_utilisation || []
        const idle =
          cpuSeries.length >= 60 &&
          cpuSeries.every(([, v]) => v < 10) &&
          n.requested.cpu >= n.capacity.cpu * 0.5 &&
          n.capacity.cpu > 0
        const rising =
          memory.length >= 60 &&
          memory[0][1] >= 80 &&
          memory[0][1] - memory[memory.length - 1][1] >= 15
        const days = forecast(
          m?.disk_size_utilisation?.slice().reverse(),
          Date.parse(data.time) / 1000
        )
        return (
          <article key={n.name}>
            <Link to={`${path(cluster, 'diagnostics')}?node=${n.name}`}>
              {n.name} →
            </Link>{' '}
            {days == null
              ? '磁盘趋势样本不足'
              : days === Infinity
              ? '磁盘未见明显增长'
              : `按当前趋势约 ${days} 天后磁盘用尽`}
            {idle && (
              <p>
                近 7 天 CPU 采样均低于 10%，申请超过一半，建议复核闲置预留。
              </p>
            )}
            {rising && (
              <p>
                内存使用率已达 80%，较首个样本增加至少 15
                个百分点，建议排查内存增长。
              </p>
            )}
            <p>{suggestions(n, m).join('；')}</p>
          </article>
        )
      })}
      {data.pods
        .filter(p => p.oom)
        .map(p => (
          <Link
            className={styles.line}
            key={`${p.namespace}/${p.name}`}
            to={diagnosticPath(cluster, p.namespace, p.name)}
          >
            近期 OOM · {p.namespace}/{p.name} →
          </Link>
        ))}
    </section>
  )
}
export function Workbench(props) {
  const { cluster, section, data, query, signals } = props
  if (section === 'history') return <History cluster={cluster} />
  if (section === 'events') return <Events cluster={cluster} />
  if (section === 'issues') return <Issues {...props} />
  if (section === 'components')
    return (
      <div className={styles.overviewGrid}>
        <Signals signals={signals} />
        <Components {...props} />
      </div>
    )
  if (section === 'certificates') return <Signals signals={signals} cert />
  if (section === 'risks') return <Risks {...props} />
  if (section === 'diagnostics') {
    const scope = query.get('scope')
    const nodes = data.nodes.filter(
      n =>
        (!query.get('node') || n.name === query.get('node')) &&
        nodeMatches(n, scope)
    )
    return (
      <section>
        <header>
          <h3>
            节点状态和受影响 Pod ·{' '}
            {scope === 'cordoned'
              ? '暂停调度'
              : scope === 'unready'
              ? '未就绪'
              : '全部'}{' '}
            · {nodes.length} 台
          </h3>
          {(query.get('node') ||
            scope === 'cordoned' ||
            scope === 'unready') && (
            <Link to={path(cluster, section)}>所有节点</Link>
          )}
        </header>
        {!nodes.length && <p>没有匹配的节点</p>}
        {nodes.map(n => (
          <article key={n.name}>
            <b>
              {n.name} · {n.ip} · {n.ready ? '就绪' : '未就绪'}
              {n.cordoned && ' · 暂停调度'}
            </b>{' '}
            <Link to={`${path(cluster, 'nodes')}?node=${n.name}`}>
              维护预检 →
            </Link>
            <p>
              {n.os} · {n.kernel} · {n.runtime} · kubelet {n.version} · {n.pods}{' '}
              个 Pod
            </p>
            {n.conditions?.map(c => (
              <p key={c.type}>
                {c.type} · {c.status} · {c.reason} · 心跳{' '}
                {when(c.lastHeartbeatTime)} {c.message}
              </p>
            ))}
            {data.pods
              .filter(
                p =>
                  p.node === n.name &&
                  p.phase !== 'Failed' &&
                  (!n.ready || p.state !== 'Ready')
              )
              .map(p => (
                <Link
                  className={styles.line}
                  key={`${p.namespace}/${p.name}`}
                  to={diagnosticPath(cluster, p.namespace, p.name)}
                >
                  {p.namespace}/{p.name} · {p.state} →
                </Link>
              ))}
          </article>
        ))}
      </section>
    )
  }
  const coverage = certificateSummary(signals)
  const rows = incidents(data)
  const bins = timeline(data)
  const max = Math.max(1, ...bins.map(b => Math.max(b.added, b.recovered)))
  const stats = [
    [
      '严重异常',
      rows.filter(i => i.level === 'error').length,
      'issues?filter=error',
    ],
    [
      '一般异常',
      rows.filter(i => i.level === 'warning').length,
      'issues?filter=warning',
    ],
    [
      '异常节点',
      new Set(rows.filter(i => i.node).map(i => i.target)).size,
      'issues?filter=nodes',
    ],
    [
      '异常工作负载',
      new Set(rows.filter(i => i.objects.length).map(i => i.target)).size,
      'issues?filter=work',
    ],
    ['证书已知风险', coverage.risks, 'certificates'],
  ]
  return (
    <>
      <div className={styles.metrics}>
        {stats.map(([label, n, k]) => (
          <Link key={k} to={path(cluster, k)}>
            {label}
            <strong
              className={
                n > 0
                  ? label === '严重异常'
                    ? styles.danger
                    : styles.warn
                  : undefined
              }
            >
              {n}
            </strong>
            {k === 'certificates' && <CertificateCoverage summary={coverage} />}
          </Link>
        ))}
      </div>
      <header>
        <h3>当前异常与风险</h3>
        <Link to={`${path(cluster, 'issues')}?filter=failed`}>
          已失败 Pod · {podCounts(data).failed} →
        </Link>
        <Link to={path(cluster, 'events')}>集群事件 →</Link>
      </header>
      <div className={styles.overviewGrid}>
        <Issues {...props} compact />
        <Components {...props} compact />
      </div>
      <div className={styles.overviewGrid}>
        <section>
          <h3>近 24 小时 Pod 未就绪与恢复</h3>
          <p>
            橙色为未就绪起点，绿色为已观察到的恢复。每格 2
            小时，已删除对象可能缺失。恢复记录起始于 {when(data.observedSince)}
            。
          </p>
          {max === 1 && !bins.some(b => b.added || b.recovered) && (
            <p>观察范围内暂无状态变化</p>
          )}
          <div className={styles.bars}>
            {bins.map(b => (
              <div
                key={b.at}
                title={`${when(b.at)} 起 · 未就绪 ${b.added} · 恢复 ${
                  b.recovered
                }`}
              >
                <span style={{ height: (80 * b.added) / max }} />
                <span style={{ height: (80 * b.recovered) / max }} />
                <small>{new Date(b.at * 1000).getHours()}时</small>
              </div>
            ))}
          </div>
          <Link to={`${path(cluster, 'issues')}?filter=resolved`}>
            恢复记录 →
          </Link>
        </section>
        <section>
          <header>
            <h3>资源风险</h3>
            <Link to={path(cluster, 'risks')}>趋势与建议 →</Link>
          </header>
          {['CPU 或内存申请达到 90%', '近期 OOM', '频繁重启'].map((s, i) => (
            <div className={styles.line} key={s}>
              {s}
              <b>
                {
                  data.items.filter(
                    v =>
                      v.check ===
                      ['调度余量不足', '近期内存溢出', '频繁重启'][i]
                  ).length
                }{' '}
                项
              </b>
            </div>
          ))}
        </section>
      </div>
      <History cluster={cluster} compact />
    </>
  )
}
