import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Button, Dropdown, Icon, Menu } from '@kube-design/components'
import Nav from 'components/Layout/Nav'
import Banner from 'components/Cards/Banner'
import BaseTable from 'components/Tables/Base'
import Avatar from 'components/Base/Avatar'
import { ICON_TYPES } from 'utils/constants'
import { nativeCall, api, nativePath } from './nativeApi'
import Selector from '../../components/Selector'
import ProjectSelect from '../../components/ResourceTable/ProjectSelect'
import { nativeNavigation, bannerProps } from './nativeNavigation'
import { related } from './related'
import { useInventory } from './nativeInventory'
import Change from './Change'
import styles from './workspace.scss'

const Workload = React.lazy(() => import('./NativeWorkload'))
const Permissions = React.lazy(() => import('./NativePermissions'))
const Terminal = React.lazy(() => import('components/Terminal/terminal'))
const labels = {
  overview: '集群概览',
  permissions: '接入权限',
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
      {{
        Ready: '就绪',
        NotReady: '未就绪',
        Running: '运行中',
        Pending: '等待中',
        Progressing: '更新中',
        Failed: '失败',
        Succeeded: '成功',
        Unknown: '未知',
      }[state] ||
        state ||
        '—'}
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
function NodeMetrics({ url }) {
  const { result, error } = useData(`${url}/metrics`)
  if (error)
    return <p role="alert">{error}，请检查 Metrics Server 和节点指标权限。</p>
  if (!result) return <p>读取指标中…</p>
  if (!result.items.length) return <p>暂未收到节点指标样本</p>
  return (
    <dl>
      {result.items.map(row => (
        <div key={row.name}>
          <dt>{row.name}</dt>
          <dd>
            CPU {row.cpuMilli} m · 内存 {row.memoryMi} MiB
          </dd>
          <small>{date(row.timestamp)}</small>
        </div>
      ))}
    </dl>
  )
}
function Overview({ c, url, ns, to }) {
  const [showMetrics, toggle] = useState(false)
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
            ['monitoring', 'Prometheus Operator'],
            ['snapshots', '卷快照'],
            ['logging', '日志扩展'],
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
        <button onClick={() => toggle(!showMetrics)}>
          {showMetrics ? '收起指标' : '查看节点实时指标'}
        </button>
        {showMetrics && <NodeMetrics url={url} />}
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
function Scale({ url, ns, row, done, kind }) {
  const [value, change] = useState(String(row.replicas))
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const params = { namespace: ns, name: row.name, resource: kind }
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
function ProjectFilter({ projects, c, ns, kind, history }) {
  const [search, filter] = useState('')
  const [draft, set] = useState(ns === '*' ? '' : ns)
  const go = value => history.push(nativePath(c.uid, kind, value || '*'))
  if (!projects)
    return (
      <form
        className={styles.manual}
        onSubmit={e => {
          e.preventDefault()
          if (valid(draft)) go(draft)
        }}
      >
        <input
          aria-label="命名空间"
          placeholder="输入命名空间"
          value={draft}
          onChange={e => set(e.target.value)}
        />
        <button disabled={!valid(draft)}>切换</button>
      </form>
    )
  const data = projects.filter(p => p.name.includes(search))
  return (
    <ProjectSelect
      namespace={ns === '*' ? undefined : ns}
      list={{
        data,
        total: data.length,
        page: 1,
        limit: Math.max(10, data.length),
      }}
      onChange={go}
      onFetch={params => filter(params?.name || '')}
    />
  )
}

function ResourceSummary({ c, kind, row, cols, ns }) {
  const links = related(c.uid, kind, row, ns)
  return (
    <>
      <dl>
        {[
          [t('NAME'), row.name],
          ['UID', row.uid],
          ['创建时间', date(row.created)],
          ['状态 / 类型', row.status],
          ...cols.map(([key, title]) => [title, field(row, key)]),
        ].map(([title, value]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>{value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      {links.length > 0 && (
        <div className={styles.bar}>
          <h3>关联资源</h3>
          {links.map(link => (
            <Link key={link.url} to={link.url}>
              {labels[link.type]} · {link.name}
            </Link>
          ))}
        </div>
      )}
      {row.namespace && kind !== 'events' && (
        <Link
          to={`${nativePath(
            c.uid,
            'events',
            row.namespace
          )}&involved=${encodeURIComponent(row.uid)}`}
        >
          查看关联事件
        </Link>
      )}
    </>
  )
}
function Inventory({ c, kind, url, ns, refresh, history, object, involved }) {
  const [query, search] = useState('')
  const [panel, open] = useState(null)
  const panelRef = React.useRef()
  useEffect(() => {
    if (panel) panelRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [panel])
  const [warnings, filter] = useState(false)
  const [selection, select] = useState([])
  const [page, changePage] = useState(1)
  const [limit, changeLimit] = useState(10)
  const [sort, order] = useState({})
  const isWorkload = ['deployments', 'daemonsets', 'statefulsets'].includes(
    kind
  )
  const scoped = scope(kind)
  const {
    items,
    projects,
    missing,
    issues,
    error,
    loading,
    grants,
  } = useInventory(url, kind, scoped ? ns : '')
  const cols =
    columns[kind] ||
    (['daemonsets', 'statefulsets'].includes(kind)
      ? [['fraction', '就绪 / 期望']]
      : [])
  const events = kind === 'events'
  const action = !events
  const locked = value => value.startsWith('kube-') || value === 'panshu-system'
  const panelNS = scoped ? panel?.row.namespace || ns : ''
  const can = (actionName, namespace) =>
    !grants?.[namespace] || !!grants[namespace][actionName]
  const targets = (ns === '*' ? Object.keys(grants || {}) : [ns]).filter(
    n => !locked(n) && can('create', n)
  )
  const showCreate =
    action &&
    !loading &&
    !error &&
    kind !== 'nodes' &&
    (scoped ? targets.length > 0 : can('create', ''))
  const rows = items.filter(
    r =>
      (!object || r.name === object) &&
      (!involved || r.involvedUID === involved) &&
      (!warnings || r.status === 'Warning') &&
      [r.name, r.object, r.reason, r.kind, r.namespace].some(v =>
        v?.toLowerCase().includes(query.trim().toLowerCase())
      )
  )
  if (sort.sortBy)
    rows.sort(
      (a, b) =>
        String(a[sort.sortBy]).localeCompare(String(b[sort.sortBy])) *
        (sort.ascending ? 1 : -1)
    )
  else
    rows.sort(
      (a, b) =>
        new Date(events ? b.last : b.created) -
        new Date(events ? a.last : a.created)
    )
  function fetchTable(params, isSearch) {
    select([])
    if (isSearch) {
      search(params.name || '')
      changePage(1)
    } else if ('sortBy' in params) {
      order(params)
      changePage(1)
    } else if (params.page === page && params.limit === limit) refresh()
    else {
      changePage(params.page || 1)
      changeLimit(params.limit || limit)
    }
  }
  function actions(row) {
    const allowed = verb =>
      row.grants ? !!row.grants[verb] : can(verb, row.namespace || '')
    const rowNS = row.namespace || ''
    const system = scoped && locked(rowNS)
    if (isWorkload) {
      if (system) return '系统保护'
      const edit = allowed('get') && allowed('update')
      const choices = [
        ...(edit
          ? [
              ['编辑', 'pen'],
              ['编辑 YAML', 'code'],
            ]
          : []),
        ...(kind !== 'daemonsets' && allowed('scale')
          ? [['扩缩容', 'scaling']]
          : []),
        ...(edit ? [['重新部署', 'refresh']] : []),
        ...(edit && allowed('history') ? [['回滚', 'timed-task']] : []),
        ...(allowed('delete') ? [['删除', 'trash']] : []),
      ]
      if (!choices.length) return '只读'
      const menu = (
        <Menu
          onClick={(event, mode) => {
            if (mode === '删除') open({ mode, verb: 'delete', row })
            else open({ mode, row, workload: mode !== '扩缩容' })
          }}
        >
          {choices.map(([title, icon]) => (
            <Menu.MenuItem key={title}>
              <Icon name={icon} /> {title}
            </Menu.MenuItem>
          ))}
        </Menu>
      )
      return (
        <Dropdown content={menu} trigger="click" placement="bottomRight">
          <Button
            aria-label={`${row.name} 更多操作`}
            data-test="workload-actions"
            icon="more"
            type="flat"
          />
        </Dropdown>
      )
    }
    return (
      <span className={styles.actions}>
        {kind === 'namespaces' ? (
          <Link to={nativePath(c.uid, 'pods', row.name)}>查看 Pod</Link>
        ) : kind === 'pods' ? (
          <>
            {row.containerNames?.length > 0 && (
              <>
                {allowed('logs') && (
                  <button onClick={() => open({ mode: '日志', row })}>
                    日志
                  </button>
                )}
                {allowed('terminal') && !system && row.status === 'Running' && (
                  <button onClick={() => open({ mode: '终端', row })}>
                    终端
                  </button>
                )}
              </>
            )}
          </>
        ) : null}
        {system ||
        (kind === 'namespaces' &&
          (row.name === 'default' ||
            row.name === 'panshu-system' ||
            row.name.startsWith('kube-'))) ||
        (kind === 'services' &&
          rowNS === 'default' &&
          row.name === 'kubernetes') ||
        (kind === 'configmaps' && row.name === 'kube-root-ca.crt') ? (
          '系统保护'
        ) : kind === 'nodes' ? (
          allowed('get') &&
          allowed('update') && (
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
          )
        ) : (
          <>
            {allowed('get') && allowed('update') && (
              <button
                onClick={() => open({ mode: '资源清单', verb: 'update', row })}
              >
                YAML
              </button>
            )}
            {allowed('delete') && (
              <button
                onClick={() => open({ mode: '删除', verb: 'delete', row })}
              >
                删除
              </button>
            )}
          </>
        )}
      </span>
    )
  }
  const tableColumns = [
    {
      title: events ? '关联对象' : t('NAME'),
      dataIndex: 'name',
      sorter: true,
      sortOrder:
        sort.sortBy === 'name'
          ? sort.ascending
            ? 'ascend'
            : 'descend'
          : false,
      render: (_, row) => (
        <Avatar
          icon={ICON_TYPES[kind] || 'catalog'}
          iconSize={40}
          title={
            <button
              className={styles.resourceName}
              onClick={() => open({ mode: '资源详情', row })}
            >
              {events ? row.object : row.name}
            </button>
          }
          desc={events ? row.name : '-'}
        />
      ),
    },
    {
      title: kind === 'storageclasses' ? '供应商' : '状态 / 类型',
      dataIndex: 'status',
      render: (_, row) => <Status row={row} />,
    },
    ...cols.map(([key, title]) => ({
      title,
      dataIndex: key,
      isHideable: true,
      render: (_, row) => (
        <span className={styles.cell}>{field(row, key)}</span>
      ),
    })),
    ...(scoped
      ? [
          {
            title: t('PROJECT'),
            dataIndex: 'namespace',
            isHideable: true,
            render: v => <Link to={nativePath(c.uid, kind, v)}>{v}</Link>,
          },
        ]
      : []),
    ...(!events
      ? [
          {
            title: '创建时间',
            dataIndex: 'created',
            isHideable: true,
            render: date,
          },
          {
            title: '操作',
            key: 'actions',
            dataIndex: 'uid',
            render: (_, row) => actions(row),
          },
        ]
      : []),
  ]
  function exportSelected() {
    const data = items.filter(r => selection.includes(r.uid))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    )
    link.download = `${c.name}-${kind}.json`
    link.click()
    URL.revokeObjectURL(link.href)
  }
  const customFilter =
    scoped || events ? (
      <div className={styles.filter}>
        <ProjectFilter {...{ projects, c, ns, kind, history }} />
        {isWorkload && (
          <Link
            to={`${nativePath(
              c.uid,
              'permissions',
              ns === '*' ? 'default' : ns
            )}&resource=${kind}`}
          >
            权限检测
          </Link>
        )}
        {events && (
          <label>
            <input
              type="checkbox"
              checked={warnings}
              onChange={e => {
                filter(e.target.checked)
                changePage(1)
                select([])
              }}
            />{' '}
            仅警告
          </label>
        )}
      </div>
    ) : null
  return (
    <>
      {panel?.workload && (
        <React.Suspense fallback={<p>正在加载工作负载向导…</p>}>
          <Workload
            kind={kind}
            cluster={c.name}
            url={url}
            targets={panel.row.uid ? [panel.row.namespace] : targets}
            panel={panel}
            close={() => open(null)}
            done={refresh}
          />
        </React.Suspense>
      )}
      {panel && !panel.workload && (
        <section className={`${styles.page} ${styles.panel}`} ref={panelRef}>
          <div className={styles.bar}>
            <h3>
              {panel.mode} · {c.name} / {panelNS || '集群范围'} /{' '}
              {panel.row.name || labels[kind]}
            </h3>
            <button onClick={() => open(null)}>关闭</button>
          </div>
          {panel.pick ? (
            <select
              aria-label="目标项目"
              defaultValue=""
              onChange={e =>
                open({
                  mode: '创建',
                  verb: 'create',
                  row: { namespace: e.target.value },
                })
              }
            >
              <option disabled value="">
                选择目标项目
              </option>
              {targets.map(n => (
                <option key={n}>{n}</option>
              ))}
            </select>
          ) : panel.mode === '资源详情' ? (
            <ResourceSummary {...{ c, kind, cols, ns, row: panel.row }} />
          ) : panel.verb ? (
            <Change
              key={panel.verb + (panel.row.uid || '')}
              kind={kind}
              url={url}
              namespace={panelNS}
              row={panel.row}
              verb={panel.verb}
              done={refresh}
            />
          ) : panel.mode === '扩缩容' ? (
            <Scale
              key={panel.row.uid}
              {...{ url, ns: panelNS, row: panel.row, done: refresh, kind }}
            />
          ) : (
            <PodPanel
              key={panel.mode + panel.row.uid}
              {...{ url, ns: panelNS, ...panel }}
            />
          )}
        </section>
      )}

      {error && (
        <p className={styles.notice} role="alert">
          {error}
        </p>
      )}
      {missing?.length > 0 && (
        <details className={styles.coverage} role="status">
          <summary>
            已隐藏 {missing.length} 个无权访问或读取失败的项目 · 查看详情
          </summary>
          {missing.map(n => (
            <p key={n}>
              {n} · {issues[n]}
            </p>
          ))}
        </details>
      )}
      {isWorkload && !loading && !error && !targets.length && (
        <p className={styles.coverage}>
          {locked(ns) ? '系统项目受保护' : '当前范围内没有可创建工作负载的项目'}{' '}
          ·{' '}
          <Link
            to={`${nativePath(
              c.uid,
              'permissions',
              ns === '*' ? 'default' : ns
            )}&resource=${kind}`}
          >
            检查平台权限和接入凭据
          </Link>
        </p>
      )}
      {(object || involved) && (
        <p className={styles.notice}>
          {object ? `资源名称 · ${object}` : `关联对象 UID · ${involved}`}　
          <Link to={nativePath(c.uid, kind, ns)}>清除筛选</Link>
        </p>
      )}
      <BaseTable
        alwaysUpdate
        tableId={`native-${kind}`}
        module={kind}
        rowKey="uid"
        columns={tableColumns}
        data={rows.slice((page - 1) * limit, page * limit)}
        isLoading={loading}
        showEmpty={false}
        customFilter={customFilter}
        searchType="name"
        filters={{ name: query }}
        placeholder={events ? '搜索对象或原因' : t('SEARCH')}
        onFetch={fetchTable}
        pagination={{ page, limit, total: rows.length }}
        selectedRowKeys={selection}
        onSelectRowKeys={select}
        selectActions={[
          { key: 'export', text: '导出所选摘要', onClick: exportSelected },
        ]}
        emptyText={
          error
            ? '读取失败，请核对项目权限'
            : query || warnings
            ? '没有匹配结果'
            : '暂无资源'
        }
        createText={isWorkload ? '创建' : '创建 YAML'}
        onCreate={
          showCreate
            ? () =>
                open(
                  isWorkload
                    ? { mode: `创建${labels[kind]}`, row: {}, workload: true }
                    : ns === '*'
                    ? { mode: '选择目标项目', row: {}, pick: true }
                    : { mode: '创建', verb: 'create', row: {} }
                )
            : undefined
        }
      />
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
  const project =
    new URLSearchParams(location.search).get('namespace') || 'default'
  const ns = kind === 'overview' && project === '*' ? 'default' : project
  const [tick, reload] = useState(0)
  const { result, error } = useData(api, {}, tick)
  const c = result?.items?.find(r => r.uid === uid)
  useEffect(() => {
    if (c?.ready && typeof globals !== 'undefined')
      globals.app?.cacheHistory?.(nativePath(uid), {
        type: 'Cluster',
        name: c.name,
        nativeUID: uid,
      })
  }, [uid, c?.ready, c?.name])
  const refresh = () => reload(v => v + 1)
  const to = k => nativePath(uid, k, ns)
  const url = `${api}/${uid}`
  if (
    !c ||
    (ns !== '*' && !valid(ns)) ||
    !Object.prototype.hasOwnProperty.call(labels, kind)
  )
    return (
      <main className={styles.page}>
        <section>
          {error || (!result ? '正在加载集群…' : '集群不可访问或参数无效')}{' '}
          <Link to="/clusters">返回集群管理</Link>
        </section>
      </main>
    )
  const params = new URLSearchParams(location.search)
  const object = params.get('object')
  const involved = kind === 'events' ? params.get('involved') : null
  const properties = {
    c,
    kind,
    ns,
    to,
    url,
    refresh,
    history,
    object,
    involved,
  }
  const navs = nativeNavigation(to)
  const banner = bannerProps(navs, kind, history, to)
  const workload = ['deployments', 'statefulsets', 'daemonsets'].includes(kind)
  return (
    <div className="ks-page">
      <div className="ks-page-side">
        <Selector
          value={c.name}
          subtitle={
            <span>
              原生成员　
              <Link
                style={{ color: '#b3e8cd' }}
                onClick={event => event.stopPropagation()}
                to="/clusters"
              >
                集群管理
              </Link>
            </span>
          }
          onNavigate={target => history.push(target)}
          onChange={name => history.push(`/clusters/${name}/overview`)}
        />
        <Nav
          key={`${uid}/${kind}`}
          className="ks-page-nav"
          navs={navs}
          match={{ url: `/clusters/native/${uid}` }}
          location={{ pathname: `/clusters/native/${uid}/${kind}` }}
        />
      </div>
      <main className="ks-page-main">
        {kind === 'overview' ? (
          <div className={styles.page}>
            <header>
              <div>
                <small>
                  <Link to="/clusters">集群管理</Link>　/　{c.name}　/　
                  {c.kubernetesVersion}
                </small>
                <h1>{labels[kind]}</h1>
              </div>
              {(scope(kind) || kind === 'overview') && (
                <Scope key={uid + ns + kind} {...{ ns, kind, c, history }} />
              )}
              <Link to="/operations">运维中心</Link>
              <button className={styles.primary} onClick={refresh}>
                刷新
              </button>
            </header>
          </div>
        ) : (
          <Banner
            module={kind}
            title={banner.title || labels[kind]}
            description={
              workload
                ? t('WORKLOAD_DESC')
                : kind === 'namespaces'
                ? '项目对应原生 Kubernetes 命名空间。'
                : `${c.name} · 原生 Kubernetes · ${labels[kind]}`
            }
            tabs={banner.tabs}
          />
        )}
        {!c.ready && (
          <p role="alert">
            上次连接检查失败 · {c.issue}，请在集群管理重新检测。
          </p>
        )}
        <div key={[uid, kind, ns, tick, object, involved].join('/')}>
          {kind === 'overview' ? (
            <div className={styles.page}>
              <Overview {...properties} />
            </div>
          ) : kind === 'permissions' ? (
            <React.Suspense fallback={<p>加载权限信息…</p>}>
              <Permissions
                url={url}
                ns={ns}
                resource={params.get('resource')}
              />
            </React.Suspense>
          ) : (
            <Inventory {...properties} />
          )}
        </div>
      </main>
    </div>
  )
}
