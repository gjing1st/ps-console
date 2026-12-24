import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import Nav from 'components/Layout/Nav'
import ClusterTitle from '../../components/Selector/ClusterTitle'
import { nativeCall, api, nativePath } from './nativeApi'
import Change from './Change'
import styles from './workspace.scss'

const Terminal = React.lazy(() => import('components/Terminal/terminal'))
const labels = {
  overview: '集群概览',
  nodes: '节点',
  namespaces: '命名空间',
  deployments: '部署',
  statefulsets: '有状态副本集',
  daemonsets: '守护进程集',
  jobs: '任务',
  cronjobs: '定时任务',
  pods: 'Pod',
  services: '服务',
  configmaps: '配置字典',
  persistentvolumeclaims: '存储卷声明',
  persistentvolumes: '持久卷',
  storageclasses: '存储类型',
  ingresses: '应用路由',
  networkpolicies: '网络策略',
  customresourcedefinitions: '自定义资源定义',
  events: '事件',
}
function nativeNavigation(to) {
  const leaf = (name, icon) => ({
    name,
    title: labels[name],
    icon,
    navPath: to(name),
  })
  const group = (name, title, icon, keys) => ({
    name,
    title,
    icon,
    children: keys.map(k => leaf(k)),
  })
  return [
    {
      cate: 'native',
      items: [
        leaf('overview', 'dashboard'),
        leaf('nodes', 'nodes'),
        leaf('namespaces', 'project'),
        group('app-workloads', 'APPLICATION_WORKLOAD_PL', 'appcenter', [
          'deployments',
          'statefulsets',
          'daemonsets',
          'jobs',
          'cronjobs',
          'pods',
          'services',
        ]),
        leaf('configmaps', 'hammer'),
        group('network', 'NETWORK', 'earth', ['ingresses', 'networkpolicies']),
        leaf('customresourcedefinitions', 'select'),
        group('storage', 'STORAGE', 'database', [
          'persistentvolumeclaims',
          'persistentvolumes',
          'storageclasses',
        ]),
        leaf('events', 'monitor'),
      ],
    },
  ]
}

const scope = key =>
  ![
    'nodes',
    'namespaces',
    'storageclasses',
    'persistentvolumes',
    'customresourcedefinitions',
  ].includes(key)
const columns = {
  nodes: [
    ['version', 'Kubelet'],
    ['cpu', '可分配 CPU（核）'],
    ['memoryMi', '可分配内存（MiB）'],
    ['scheduling', '调度'],
  ],
  pods: [
    ['node', '所在节点'],
    ['fraction', '就绪容器'],
    ['restarts', '重启'],
    ['reason', '等待原因'],
  ],
  deployments: [
    ['fraction', '就绪 / 期望'],
    ['available', '可用'],
  ],
  jobs: [
    ['active', '运行'],
    ['succeeded', '成功'],
    ['failed', '失败'],
  ],
  cronjobs: [
    ['schedule', '调度计划'],
    ['active', '运行'],
  ],
  services: [
    ['address', '集群 IP'],
    ['ports', '端口'],
  ],
  configmaps: [
    ['keys', '配置键（隐藏值）'],
    ['immutable', '只读'],
  ],
  persistentvolumeclaims: [
    ['storageClass', '存储类型'],
    ['requested', '申请容量'],
  ],
  persistentvolumes: [
    ['storageClass', '存储类型'],
    ['capacity', '容量'],
    ['policy', '回收策略'],
  ],
  storageclasses: [
    ['policy', '回收策略'],
    ['binding', '绑定方式'],
  ],
  ingresses: [
    ['class', 'Ingress Class'],
    ['rules', '规则数'],
  ],
  networkpolicies: [
    ['types', '方向'],
    ['ingress', '入站规则'],
    ['egress', '出站规则'],
  ],
  customresourcedefinitions: [
    ['kind', 'Kind'],
    ['scope', '作用域'],
    ['versions', '服务版本'],
  ],
  events: [
    ['reason', '原因'],
    ['count', '次数'],
    ['last', '最近发生'],
  ],
}
const date = v => (v ? new Date(v).toLocaleString() : '—')
function field(row, key) {
  if (key === 'fraction')
    return `${row.ready} / ${row.containers ?? row.replicas}`
  if (key === 'last') return date(row.last)
  if (key === 'scheduling') return row.unschedulable ? '已禁止' : '允许'
  if (key === 'immutable') return row.immutable ? '是' : '否'
  if (Array.isArray(row[key])) return row[key].join('、') || '—'
  return row[key] ?? '—'
}
const valid = v => /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(v)
function useData(url, params = {}, refresh = 0) {
  const [data, set] = useState({})
  const key = JSON.stringify(params)
  useEffect(() => {
    let live = true
    set({})
    nativeCall('get', url, JSON.parse(key))
      .then(result => {
        if (live) set({ result })
      })
      .catch(e => {
        if (live) set({ error: e.message })
      })
    return () => {
      live = false
    }
  }, [url, key, refresh])
  return data
}
function Status({ row }) {
  const state =
    row.status === 'True'
      ? 'Ready'
      : row.status === 'False'
      ? 'NotReady'
      : row.status === 'Running' && row.podReady === false
      ? '未就绪'
      : row.status
  return (
    <span
      className={styles.state}
      data-warn={[
        'Warning',
        'False',
        'NotReady',
        'Pending',
        'Failed',
        'Lost',
        'Unknown',
        '未就绪',
        'Progressing',
      ].includes(state)}
    >
      {state || '—'}
    </span>
  )
}
function Card({ url, kind, ns, to }) {
  const { result, error } = useData(`${url}/resources`, {
    resource: kind,
    ...(scope(kind) ? { namespace: ns } : {}),
  })
  const rows = result?.items || []
  const ok = rows.filter(r =>
    kind === 'nodes'
      ? r.status === 'True'
      : kind === 'pods'
      ? r.podReady
      : kind === 'events'
      ? r.status === 'Warning'
      : r.status === 'Ready'
  ).length
  return (
    <Link className={styles.card} to={to(kind)}>
      <span>{labels[kind]} ↗</span>
      <b>
        {error
          ? '不可用'
          : !result
          ? '…'
          : kind === 'events'
          ? ok
          : `${ok} / ${rows.length}`}
      </b>
      <small>
        {error ||
          (result?.continue
            ? '仅统计前 200 条'
            : kind === 'events'
            ? '警告事件条目'
            : '就绪 / 总数')}
      </small>
    </Link>
  )
}
function Overview({ c, url, ns, to }) {
  return (
    <>
      <div className={styles.cards}>
        {['nodes', 'deployments', 'pods', 'events'].map(kind => (
          <Card key={kind} {...{ kind, url, ns, to }} />
        ))}
      </div>
      <section>
        <h3>连接信息</h3>
        <dl>
          {[
            ['接入方式', '原生 Kubernetes · 直连'],
            ['API 地址', c.endpoint],
            ['集群 UID', c.uid],
            ['Kubernetes', c.kubernetesVersion],
            ['上次检测', date(c.checkedAt)],
            ['凭据', c.expires ? `证书到期 ${date(c.expires)}` : '令牌认证'],
          ].map(([label, v]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p>
          节点统计覆盖集群，其余统计来自命名空间 {ns}。各项按当前授权独立读取。
        </p>
      </section>
      <section>
        <h3>API 发现</h3>
        <dl>
          {[
            ['workloads', '工作负载'],
            ['storage', '存储'],
            ['metrics', '资源指标'],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{v}</dt>
              <dd>
                {c.capabilities?.[k] === 'discovered' ? '已发现' : '未确认'}
              </dd>
            </div>
          ))}
        </dl>
        <p>API 发现结果来自上次连接检测，实际操作还需目标集群授权。</p>
      </section>
    </>
  )
}
function Logs({ url, params }) {
  const [lines, set] = useState(100)
  const [previous, toggle] = useState(false)
  const [refresh, reload] = useState(0)
  const { result, error } = useData(
    `${url}/logs`,
    { ...params, previous, lines },
    refresh
  )
  return (
    <>
      <div className={styles.bar}>
        <select
          aria-label="日志行数"
          value={lines}
          onChange={e => set(Number(e.target.value))}
        >
          {[100, 300, 1000].map(n => (
            <option key={n} value={n}>
              最近 {n} 行
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={previous}
            onChange={e => toggle(e.target.checked)}
          />{' '}
          上次运行
        </label>
        <button onClick={() => reload(refresh + 1)}>刷新日志</button>最多 256
        KiB
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <pre>{result ? result.text || '暂无日志' : '读取中…'}</pre>
      )}
    </>
  )
}
function PodPanel({ url, ns, row, mode }) {
  const [container, pick] = useState(row.containerNames[0])
  const [shell, choose] = useState('sh')
  const [connected, connect] = useState(false)
  const [ended, finish] = useState('')
  const params = { namespace: ns, name: row.name, uid: row.uid, container }
  const ws = `${(window.location.protocol === 'https:' ? 'wss://' : 'ws://') +
    window.location.host}/${url}/terminal?${new URLSearchParams({
    ...params,
    shell,
  })}`
  return (
    <>
      <div className={styles.bar}>
        容器
        <select
          aria-label="容器"
          disabled={connected}
          value={container}
          onChange={e => pick(e.target.value)}
        >
          {row.containerNames.map(n => (
            <option key={n}>{n}</option>
          ))}
        </select>
        {mode === '终端' && (
          <>
            <select
              aria-label="Shell"
              value={shell}
              disabled={connected}
              onChange={e => choose(e.target.value)}
            >
              <option>sh</option>
              <option>bash</option>
            </select>
            <button
              className={styles.primary}
              onClick={() => {
                finish('')
                connect(!connected)
              }}
            >
              {connected ? (ended ? '关闭终端' : '断开连接') : '连接终端'}
            </button>
          </>
        )}
      </div>
      {mode === '日志' ? (
        <Logs key={container} {...{ url, params }} />
      ) : (
        <>
          <p>
            连接后操作会直接影响该容器。需单独授权 pods/exec，单次连接最长 15
            分钟。
          </p>
          {ended && <p role="status">{ended}</p>}
          {connected && (
            <div className={styles.terminal}>
              <React.Suspense fallback="正在加载终端…">
                <Terminal
                  singleSession
                  onDisconnect={failed =>
                    finish(
                      failed
                        ? '连接失败，请检查容器及 pods/exec 权限'
                        : '会话已结束，请关闭后重新连接'
                    )
                  }
                  websocketUrl={ws}
                  initText="正在连接容器"
                />
              </React.Suspense>
            </div>
          )}
        </>
      )}
    </>
  )
}
function Scale({ url, ns, row, done }) {
  const [value, change] = useState(String(row.replicas))
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const params = { namespace: ns, name: row.name, resource: 'deployments' }
  const { result, error } = useData(`${url}/scale`, params)
  async function submit() {
    wait(true)
    try {
      await nativeCall('put', `${url}/scale?${new URLSearchParams(params)}`, {
        uid: row.uid,
        resourceVersion: row.resourceVersion,
        replicas: Number(value),
      })
      done()
    } catch (e) {
      fail(e.message)
      wait(false)
    }
  }
  return error || issue ? (
    <p role="alert">{error || issue}</p>
  ) : !result?.allowed ? (
    <p>正在检查工作负载权限…</p>
  ) : (
    <div className={styles.bar}>
      当前 {row.replicas} 个副本 →{' '}
      <input
        aria-label="目标副本数"
        type="number"
        min="0"
        value={value}
        onChange={e => change(e.target.value)}
      />
      {value === '0' && <strong>将停止全部副本</strong>}
      <button
        className={styles.primary}
        disabled={
          busy ||
          !/^\d+$/.test(value) ||
          Number(value) === row.replicas ||
          Number(value) > 2147483647
        }
        onClick={submit}
      >
        确认扩缩容
      </button>
    </div>
  )
}
function Inventory({ c, kind, url, ns, refresh }) {
  const [query, search] = useState('')
  const [pages, set] = useState([''])
  const [panel, open] = useState(null)
  const panelRef = React.useRef()
  useEffect(() => {
    if (panel) panelRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [panel])
  const [warnings, filter] = useState(false)
  const token = pages[pages.length - 1]
  const { result, error } = useData(`${url}/resources`, {
    resource: kind,
    ...(scope(kind) ? { namespace: ns } : {}),
    continue: token,
  })
  const cols =
    columns[kind] ||
    (['daemonsets', 'statefulsets'].includes(kind)
      ? [['fraction', '就绪 / 期望']]
      : [])
  const rows = (result?.items || []).filter(
    r =>
      (!warnings || r.status === 'Warning') &&
      [r.name, r.object, r.reason, r.kind].some(t =>
        t?.toLowerCase().includes(query.trim().toLowerCase())
      )
  )
  const events = kind === 'events'
  if (events) rows.sort((a, b) => new Date(b.last) - new Date(a.last))
  function page(next) {
    open(null)
    set(next)
    search('')
  }
  if (error)
    return (
      <section>
        <p role="alert">{error}</p>
        <button onClick={refresh}>重新加载</button>
      </section>
    )
  if (!result) return <section>正在读取{labels[kind]}…</section>
  const action = !events
  const system =
    scope(kind) && (ns.startsWith('kube-') || ns === 'panshu-system')
  return (
    <>
      {panel && (
        <section ref={panelRef}>
          <div className={styles.bar}>
            <h3>
              {panel.mode} · {c.name} / {scope(kind) ? ns : '集群范围'} /{' '}
              {panel.row.name || labels[kind]}
            </h3>
            <button onClick={() => open(null)}>关闭</button>
          </div>
          {panel.verb ? (
            <Change
              key={panel.verb + (panel.row.uid || '')}
              kind={kind}
              url={url}
              namespace={scope(kind) ? ns : ''}
              row={panel.row}
              verb={panel.verb}
              done={refresh}
            />
          ) : panel.mode === '扩缩容' ? (
            <Scale
              key={panel.row.uid}
              {...{ url, ns, row: panel.row, done: refresh }}
            />
          ) : (
            <PodPanel
              key={panel.mode + panel.row.uid}
              {...{ url, ns, ...panel }}
            />
          )}
        </section>
      )}
      <section>
        <div className={styles.bar}>
          <h3>
            {scope(kind) ? ns : '集群范围'} · {rows.length} 条
          </h3>
          {action && kind !== 'nodes' && !system && (
            <button
              className={styles.primary}
              onClick={() => open({ mode: '创建', verb: 'create', row: {} })}
            >
              创建 YAML
            </button>
          )}
          {events && (
            <label>
              <input
                type="checkbox"
                checked={warnings}
                onChange={e => filter(e.target.checked)}
              />{' '}
              仅警告
            </label>
          )}
          <input
            aria-label="搜索当前页"
            placeholder={events ? '搜索对象或原因' : '搜索当前页'}
            value={query}
            onChange={e => search(e.target.value)}
          />
        </div>
        <div className={styles.scroll}>
          <table>
            <thead>
              <tr>
                <th>{events ? '关联对象' : '名称'}</th>
                <th>{kind === 'storageclasses' ? '供应商' : '状态 / 类型'}</th>
                {cols.map(([k, label]) => (
                  <th key={k}>{label}</th>
                ))}
                {!events && <th>创建时间</th>}
                {action && <th>操作</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.uid}>
                  <td>
                    <b>{events ? row.object : row.name}</b>
                  </td>
                  <td>
                    <Status row={row} />
                  </td>
                  {cols.map(([k]) => (
                    <td key={k}>{field(row, k)}</td>
                  ))}
                  {!events && <td>{date(row.created)}</td>}
                  {action && (
                    <td>
                      {kind === 'namespaces' ? (
                        <Link to={nativePath(c.uid, 'pods', row.name)}>
                          查看 Pod
                        </Link>
                      ) : kind === 'pods' ? (
                        <>
                          {row.containerNames?.length > 0 && (
                            <>
                              <button
                                onClick={() => open({ mode: '日志', row })}
                              >
                                日志
                              </button>
                              {!system && row.status === 'Running' && (
                                <button
                                  onClick={() => open({ mode: '终端', row })}
                                >
                                  终端
                                </button>
                              )}
                            </>
                          )}
                        </>
                      ) : kind === 'deployments' && !system ? (
                        <button onClick={() => open({ mode: '扩缩容', row })}>
                          扩缩容
                        </button>
                      ) : null}
                      {system ||
                      (kind === 'namespaces' &&
                        (row.name === 'default' ||
                          row.name === 'panshu-system' ||
                          row.name.startsWith('kube-'))) ||
                      (kind === 'services' &&
                        ns === 'default' &&
                        row.name === 'kubernetes') ||
                      (kind === 'configmaps' &&
                        row.name === 'kube-root-ca.crt') ? (
                        '系统保护'
                      ) : kind === 'nodes' ? (
                        <button
                          onClick={() =>
                            open({
                              mode: row.unschedulable ? '恢复调度' : '禁止调度',
                              verb: 'update',
                              row,
                            })
                          }
                        >
                          {row.unschedulable ? '恢复调度' : '禁止调度'}
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() =>
                              open({ mode: '资源清单', verb: 'update', row })
                            }
                          >
                            YAML
                          </button>
                          <button
                            onClick={() =>
                              open({ mode: '删除', verb: 'delete', row })
                            }
                          >
                            删除
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <p>{query || warnings ? '当前页没有匹配结果' : '暂无资源'}</p>
        )}
        {(result.continue || pages.length > 1) && (
          <div className={styles.bar}>
            <button disabled={!token} onClick={() => page(pages.slice(0, -1))}>
              上一页
            </button>
            第 {pages.length} 页
            <button
              disabled={!result.continue}
              onClick={() => page([...pages, result.continue])}
            >
              下一页
            </button>
          </div>
        )}
      </section>
    </>
  )
}
function Scope({ ns, kind, c, history }) {
  const [draft, edit] = useState(ns)
  const { result } = useData(`${api}/${c.uid}/resources`, {
    resource: 'namespaces',
  })
  return (
    <form
      className={styles.bar}
      onSubmit={e => {
        e.preventDefault()
        if (valid(draft)) history.push(nativePath(c.uid, kind, draft))
      }}
    >
      命名空间{' '}
      <input
        aria-label="命名空间"
        list="native-ns"
        value={draft}
        onChange={e => edit(e.target.value)}
      />
      <datalist id="native-ns">
        {result?.items.map(n => (
          <option key={n.uid} value={n.name} />
        ))}
      </datalist>
      <button disabled={ns === draft || !valid(draft)}>切换</button>
    </form>
  )
}
export default function NativeWorkspace({ match, location, history }) {
  const { uid, section: kind } = match.params
  const ns = new URLSearchParams(location.search).get('namespace') || 'default'
  const [tick, reload] = useState(0)
  const { result, error } = useData(api, {}, tick)
  const c = result?.items?.find(r => r.uid === uid)
  const refresh = () => reload(v => v + 1)
  const to = k => nativePath(uid, k, ns)
  const url = `${api}/${uid}`
  if (!c || !valid(ns) || !Object.prototype.hasOwnProperty.call(labels, kind))
    return (
      <main className={styles.page}>
        <section>
          {error || (!result ? '正在加载集群…' : '集群不可访问或参数无效')}{' '}
          <Link to="/clusters">返回集群管理</Link>
        </section>
      </main>
    )
  const properties = { c, kind, ns, to, url, refresh }
  return (
    <div className="ks-page">
      <div className="ks-page-side">
        <Link
          to="/clusters"
          title="返回集群管理"
          aria-label={`返回集群管理 · ${c.name}`}
        >
          <ClusterTitle value={c.name} subtitle="原生 Kubernetes" />
        </Link>
        <Nav
          key={`${uid}/${kind}`}
          className="ks-page-nav"
          navs={nativeNavigation(to)}
          match={{ url: `/clusters/native/${uid}` }}
          location={{ pathname: `/clusters/native/${uid}/${kind}` }}
        />
      </div>
      <main className={`ks-page-main ${styles.page}`}>
        <header>
          <div>
            <small>
              <Link to="/clusters">集群管理</Link>　/　{c.name}　/　
              {c.kubernetesVersion}
            </small>
            <h1>{labels[kind]}</h1>
          </div>
          {result.items.length > 1 && (
            <select
              aria-label="切换原生集群"
              value={uid}
              onChange={e => history.push(nativePath(e.target.value, kind))}
            >
              {result.items.map(r => (
                <option key={r.uid} value={r.uid}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
          {(scope(kind) || kind === 'overview') && (
            <Scope key={uid + ns + kind} {...{ ns, kind, c, history }} />
          )}
          <Link to="/operations">运维中心</Link>
          <button className={styles.primary} onClick={refresh}>
            刷新
          </button>
        </header>
        {!c.ready && (
          <p role="alert">
            上次连接检查失败 · {c.issue}，请在集群管理重新检测。
          </p>
        )}
        <div key={[uid, kind, ns, tick].join('/')}>
          {kind === 'overview' ? (
            <Overview {...properties} />
          ) : (
            <Inventory {...properties} />
          )}
        </div>
      </main>
    </div>
  )
}
