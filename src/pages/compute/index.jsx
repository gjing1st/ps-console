import React, { useEffect, useMemo, useState } from 'react'
import { Link, Redirect } from 'react-router-dom'
import { Icon } from '@kube-design/components'
import CenterPicker from 'components/Clusters/CenterPicker'
import ClusterStore from 'stores/cluster'
import NodeStore from 'stores/node'
import NodeMonitoring from 'stores/monitoring/node'
import { computeNodes, readDevices } from './data'
import { Overview, Nodes, Devices } from './Views'
import { Inspection, Quotas } from './Operations'
import { Queue, Policies, Templates } from './Dispatch'
import Health from './Health'
import AI, { pages } from './AI'
import Scheduling from './Scheduling'
import { endpoint, call } from './schedule'
import { attachCapacity } from './insights'
import { periods, periodText, useRefresh, byName } from './refresh'
import Workbench from './Workbench'
import Environment, { sections } from './Environment'
import { useData } from './aiData'
import styles from './index.scss'

const personal = {
  home: '我的工作台',
  catalog: '开发环境',
  myQuota: '资源配额',
  myUsage: '使用统计',
  myQueue: '我的队列',
}
const tabs = {
  ...personal,
  ...pages,
  ...sections,
  overview: '算力概览',
  nodes: '算力节点',
  devices: '单卡监控',
  pools: '资源池',
  inventory: '设备中心',
  tasks: '算力任务',
  queue: '调度队列',
  policies: '调度策略',
  templates: '任务模板',
  health: '设备健康',
  alerts: '算力告警',
  faults: '故障记录',
  quotas: '资源配额',
  inspection: '集群巡检',
}

const development = [
  'AI 开发',
  'project',
  ['instances', 'catalog', 'workspaces'],
]
const models = ['模型服务', 'application', ['models', 'serving', 'playground']]
const commonTasks = ['tasks', 'templates']
const memberGroups = [
  development,
  ['任务调度', 'application', [...commonTasks, 'myQueue']],
  models,
  ['我的资源', 'storage', ['myQuota', 'myUsage']],
]
const adminGroups = [
  development,
  ['任务调度', 'application', [...commonTasks, 'queue', 'policies']],
  [models[0], models[1], [...models[2], 'inference']],
  ['算力资源', 'nodes', ['nodes', 'inventory', 'pools', 'quotas']],
  ['监控运营', 'monitor', ['alerts', 'usage', 'ranking', 'efficiency']],
  [
    '系统配置',
    'cogwheel',
    [
      'basicConfig',
      'storageConfig',
      'runtimes',
      'studioConfig',
      'servingConfig',
    ],
  ],
]
const secondary = {
  inventory: ['inventory', 'devices', 'health'],
  alerts: ['alerts', 'faults'],
  basicConfig: ['basicConfig', 'environment'],
}
const parentOf = section =>
  Object.keys(secondary).find(k => secondary[k].includes(section)) || section
const restricted = new Set([
  ...Object.values(secondary).flat(),
  'overview',
  'inspection',
  ...adminGroups.flatMap(group => group[2]),
])
memberGroups.forEach(group => group[2].forEach(key => restricted.delete(key)))
// Cache only within a mounted cluster, role and refresh cycle. Reuse in-flight work too.
export function shared(cache, key, load) {
  const old = cache.get(key)
  if (old && (!old.done || Date.now() - old.done < 30000)) return old.promise
  const item = {}
  item.promise = Promise.resolve()
    .then(load)
    .then(
      value => {
        item.done = Date.now()
        return value
      },
      error => {
        if (cache.get(key) === item) cache.delete(key)
        throw error
      }
    )
  cache.set(key, item)
  return item.promise
}

export function ComputeMenu({
  cluster,
  base,
  section,
  admin,
  failed,
  unsupported,
}) {
  const groups = admin ? adminGroups : memberGroups
  const activePage = parentOf(section)
  const current = groups.find(([, , keys]) => keys.includes(activePage))?.[0]
  const [open, toggle] = useState(current)
  useEffect(() => toggle(current), [current, section])
  return (
    <aside className={styles.rail}>
      <div className={styles.brand}>
        <Icon name="cluster" size={32} type="light" />
        <div>
          算力中心<small title={cluster}>{cluster}</small>
        </div>
      </div>
      <nav aria-label="算力中心">
        {admin != null && (
          <Link
            className={styles.group}
            aria-current={
              section === (admin ? 'overview' : 'home') ? 'page' : undefined
            }
            to={base + (admin ? '/overview' : '/home')}
          >
            <Icon name={admin ? 'cluster' : 'project'} size={18} />
            {admin ? '算力概览' : '我的工作台'}
          </Link>
        )}
        {admin == null ? (
          <div role="status" className={styles.group}>
            {unsupported
              ? '权限接口不兼容'
              : failed
              ? '权限读取失败，请刷新'
              : '正在确认菜单权限…'}
          </div>
        ) : (
          groups.map(([label, icon, keys]) => {
            const expanded = open === label
            const id = `compute-menu-${keys[0]}`
            return (
              <div key={id}>
                <button
                  type="button"
                  className={styles.group}
                  aria-expanded={expanded}
                  aria-controls={id}
                  data-active={current === label}
                  onClick={() => toggle(expanded ? null : label)}
                >
                  <Icon name={icon} size={18} />
                  {label}
                  <span aria-hidden="true">
                    <Icon name="chevron-down" size={16} />
                  </span>
                </button>
                <div id={id} hidden={!expanded}>
                  {keys.map(key => (
                    <Link
                      key={key}
                      aria-current={key === activePage ? 'page' : undefined}
                      to={`${base}/${key}`}
                    >
                      {key === 'alerts' ? '告警与故障' : tabs[key]}
                    </Link>
                  ))}
                </div>
              </div>
            )
          })
        )}
      </nav>
    </aside>
  )
}

export default function Compute({ match, history, location }) {
  const [clusters, setClusters] = useState(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    const store = new ClusterStore()
    store
      .fetchGrantedList({ limit: -1 })
      .then(() => {
        if (active) setClusters(store.list.data.slice())
      })
      .catch(() => {
        if (active) setClusters([])
      })
    return () => {
      active = false
    }
  }, [retry])
  if (!clusters) return <div className={styles.empty}>正在读取集群…</div>
  if (!clusters.length)
    return (
      <div className={styles.empty}>
        未获取到可访问的集群。
        <button onClick={() => setRetry(retry + 1)}>重试</button>
      </div>
    )
  const names = clusters.map(c => c.name)
  const host = clusters.find(c => c.isHost && c.isReady)?.name
  const { cluster = host || names[0], section = 'overview' } = match.params
  if (!match.params.cluster && !host && names.length > 1)
    return <CenterPicker clusters={clusters} center="compute" />
  if (!match.params.cluster && globals.app.isMultiCluster)
    return <Redirect to={`/compute/${cluster}/overview`} />
  if (!names.includes(cluster) || !Object.keys(tabs).includes(section))
    return (
      <div className={styles.empty}>
        <Link to="/compute">返回算力概览</Link>
      </div>
    )
  return (
    <Center
      key={JSON.stringify([
        cluster,
        globals.user?.username || globals.user?.name,
      ])}
      clusters={names}
      host={host}
      {...{ cluster, section, history, location }}
    />
  )
}

function Center({ clusters, host, cluster, section, history, location }) {
  const [project, setProject] = useState('')
  const { seconds, choose, tick } = useRefresh(cluster, section)
  const [refresh, setRefresh] = useState(0)
  // Keep range results local to this cluster. Manual refresh bypasses them.
  const ranges = useMemo(() => new Map(), [cluster, refresh])
  const prefix = globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
  const ai = `kapis${prefix}/ai.panshu.io/v1alpha1`
  const view =
    section === 'tasks' || personal[section]
      ? 'all'
      : ['instances', 'workspaces'].includes(section)
      ? 'studio'
      : section === 'models'
      ? 'models'
      : 'inference'
  // The role belongs to the active account and cluster, not the current tab.
  const revision = `${refresh}:${tick}`
  const access = useData(`${ai}/settings?view=access`, revision)
  const role =
    typeof access.data?.admin === 'boolean' ? access.data.admin : undefined
  const unsupported = !!access.url && !access.error && role === undefined
  const [lastRole, rememberRole] = useState()
  useEffect(() => {
    if (typeof role === 'boolean') rememberRole(role)
    else if (access.denied) rememberRole(undefined)
  }, [role, access.denied])
  // A previous role can keep navigation stable, never authorize a request.
  const menuRole = unsupported
    ? undefined
    : role ?? (access.denied ? undefined : lastRole)
  const needsSettings =
    section === 'tasks' ||
    personal[section] ||
    sections[section] ||
    (pages[section] && !['usage', 'ranking', 'efficiency'].includes(section))
  const settings = useData(
    needsSettings && `${ai}/settings?view=${view}`,
    revision
  )
  const projects = settings.data?.projects
  useEffect(() => {
    if (
      projects?.length &&
      !projects.includes(project) &&
      (section !== 'tasks' || !project)
    )
      setProject(projects[0])
  }, [projects, project, section])
  const cache = useMemo(() => new Map(), [cluster, revision, role])
  const pools = useMemo(
    () => () =>
      shared(cache, 'pools', () => call('get', `${endpoint(cluster)}/pools`)),
    [cache, cluster]
  )
  const blocked = restricted.has(section) && role !== true
  useEffect(() => {
    if (role === false && section === 'overview')
      history.replace(`/compute/${cluster}/home`)
  }, [role, section, cluster, history])
  const [capacityPage, requestCapacity] = useState('')
  useEffect(() => requestCapacity(''), [section])
  const configured =
    !!settings.data?.projects?.length &&
    (view === 'studio'
      ? !!(
          Object.keys(settings.data.studioImages || {}).length ||
          settings.data.profiles?.length
        )
      : !!settings.data.image)
  const needsNodes =
    !blocked &&
    ([
      'overview',
      'nodes',
      'devices',
      'pools',
      'tasks',
      'inventory',
      'health',
      'alerts',
      'faults',
      'inspection',
      'quotas',
    ].includes(section) ||
      (configured && capacityPage === section))
  const needsCapacity = [
    'overview',
    'nodes',
    'devices',
    'pools',
    'serving',
    'instances',
    'tasks',
    'inventory',
  ].includes(section)
  const [resources, setSnapshot] = useState(null)
  const pageSnapshot = useMemo(
    () => ({ time: new Date(), nodes: [], monitor: true }),
    [section, refresh, tick]
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const snapshot =
    needsNodes && !(section === 'tasks' && error && !resources)
      ? resources
      : pageSnapshot
  const base = `/compute/${cluster}`
  useEffect(() => {
    let active = true
    if (!needsNodes) {
      if (role === false || access.denied) setSnapshot(null)
      setError('')
      setBusy(false)
      return undefined
    }
    const nodesApi = new NodeStore().getResourceUrl({ cluster })
    const monitorApi = new NodeMonitoring({ cluster }).getApi()
    async function load() {
      setBusy(true)
      try {
        const inventoryQuery = shared(cache, 'nodes', () =>
          request.get(nodesApi, { limit: -1, view: 'compute' }, {}, err =>
            Promise.reject(err)
          )
        )
        const metricsQuery = shared(cache, 'metrics', () =>
          request.get(monitorApi, { view: 'devices' }, {}, err =>
            Promise.reject(err)
          )
        ).catch(() => null)
        const capacityQuery = needsCapacity
          ? shared(cache, 'capacity', () =>
              call('get', `${endpoint(cluster)}/capacity`)
            ).catch(() => null)
          : Promise.resolve(null)
        const inventory = await inventoryQuery
        if (!active) return
        if (!Array.isArray(inventory?.items))
          throw new Error('Invalid node inventory')
        const time = new Date()
        const baseNodes = computeNodes(inventory.items, []).sort(byName)
        // The inventory is useful before Prometheus responds. Do not replace a complete snapshot on refresh.
        if (baseNodes.length && ['overview', 'nodes'].includes(section)) {
          setSnapshot(
            old =>
              old || {
                nodes: attachCapacity(baseNodes, null),
                time,
                monitor: true,
                pending: true,
              }
          )
        }
        const metrics = await metricsQuery
        if (!active) return
        const monitor =
          Array.isArray(metrics?.results) &&
          !metrics.results.some(series => series.error)
        const cards = metrics ? readDevices(metrics) : []
        const currentNodes = computeNodes(inventory.items, cards).sort(byName)
        if (section === 'overview' && currentNodes.length && monitor)
          setSnapshot(old =>
            old && !old.pending
              ? old
              : {
                  nodes: attachCapacity(currentNodes, null),
                  time,
                  monitor,
                  waitingCapacity: true,
                }
          )
        const capacity = await capacityQuery
        if (!active) return
        setSnapshot(old => {
          if (!monitor && old?.monitor && !old.pending && !old.waitingCapacity)
            return { ...old, stale: true }
          return {
            nodes: attachCapacity(currentNodes, capacity),
            time,
            monitor,
          }
        })
        setError('')
      } catch (err) {
        if (active && (err?.status === 403 || err?.code === 403))
          setSnapshot(null)
        if (active)
          setError(
            err?.status === 403 || err?.code === 403
              ? '当前账号没有读取集群节点的权限。'
              : '节点数据读取失败，请重试。'
          )
      } finally {
        if (active) {
          setBusy(false)
        }
      }
    }
    load()
    return () => {
      active = false
    }
  }, [cache, cluster, section, needsCapacity, needsNodes, role, access.denied])
  const nodes = snapshot?.nodes || []
  const nodeFilter = new URLSearchParams(location.search).get('node') || ''
  return (
    <main aria-busy={busy} className={styles.center}>
      <ComputeMenu
        admin={menuRole}
        failed={!!access.error}
        unsupported={unsupported}
        {...{ cluster, base, section }}
      />
      <div data-compute-content="true" className={styles.content}>
        <div className={styles.head}>
          <h1>{tabs[section]}</h1>
          {role &&
            ['myQuota', 'myQueue', 'myUsage', 'catalog'].includes(section) && (
              <Link to={`${base}/home`}>← 我的工作台</Link>
            )}
          {role &&
            [
              'overview',
              'nodes',
              'inventory',
              'usage',
              'efficiency',
              'ranking',
              'queue',
            ].includes(section) && <small>集群范围 · 所有项目</small>}
          {role && section === 'overview' && (
            <Link to={`${base}/home`}>我的工作台 →</Link>
          )}
          <select
            aria-label="选择集群"
            value={cluster}
            onChange={event =>
              history.push(`/compute/${event.target.value}/${section}`)
            }
          >
            {clusters.map(name => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <span>
            {busy
              ? '正在更新…'
              : snapshot &&
                !blocked &&
                `${snapshot.time.toLocaleTimeString()} 更新`}
          </span>
          <select
            aria-label="自动刷新间隔"
            value={seconds}
            onChange={e => choose(Number(e.target.value))}
          >
            {periods.map(n => (
              <option key={n} value={n}>
                {n ? `每 ${periodText(n)}刷新` : periodText(n)}
              </option>
            ))}
          </select>
          <button disabled={busy} onClick={() => setRefresh(refresh + 1)}>
            <Icon name="refresh" size={16} />
            刷新
          </button>
        </div>
        {!blocked && secondary[parentOf(section)] && (
          <div className={styles.subtabs}>
            {secondary[parentOf(section)].map(key => (
              <Link
                key={key}
                to={`${base}/${key}`}
                aria-current={key === section ? 'page' : undefined}
              >
                {key === 'inventory' ? '设备列表' : tabs[key]}
              </Link>
            ))}
          </div>
        )}
        {unsupported && (
          <section role="status">
            <h3>当前集群未返回算力菜单权限</h3>
            <p>
              {cluster}{' '}
              的接口缺少权限标识，无法确认管理员权限。请升级成员平台或切换集群。
            </p>
            {host && host !== cluster && (
              <Link to={`/compute/${host}/overview`}>
                查看主集群 {host} 的算力概览 →
              </Link>
            )}
          </section>
        )}
        {blocked && unsupported ? null : blocked ? (
          <section>
            {access.error ||
              (role == null
                ? '正在读取权限…'
                : '此页面仅向平台管理员开放。')}{' '}
            {role === false && <Link to={`${base}/home`}>我的工作台 →</Link>}
          </section>
        ) : personal[section] ? (
          <Workbench
            {...{ settings, section, project, setProject, base, cluster }}
            time={`${refresh}:${tick}`}
          />
        ) : sections[section] ? (
          <Environment
            key={cluster + section}
            {...{ ai, section, settings, base }}
            time={snapshot?.time}
            reload={() => setRefresh(x => x + 1)}
          />
        ) : pages[section] ? (
          <>
            {error && needsCapacity && (
              <div role="alert" className={styles.warning}>
                {error} 设备型号和余量可能不完整，请核实后提交。
              </div>
            )}
            <AI
              provided={settings}
              launch={location?.state}
              requestCapacity={requestCapacity}
              key={cluster + section}
              {...{ cluster, section, base, project, setProject, nodes }}
              time={snapshot?.time || refresh}
              reload={() => setRefresh(x => x + 1)}
            />
          </>
        ) : section === 'inspection' ? (
          <Inspection cluster={cluster} time={snapshot?.time} nodes={nodes} />
        ) : section === 'quotas' ? (
          <Quotas
            cluster={cluster}
            time={snapshot?.time}
            refresh={() => setRefresh(x => x + 1)}
            nodes={nodes}
          />
        ) : error && !snapshot ? (
          <div role="alert" className={styles.empty}>
            {error}
          </div>
        ) : !snapshot ? (
          <div className={styles.empty}>正在读取算力资源…</div>
        ) : (
          <>
            {error && (
              <div role="alert" className={styles.warning}>
                {error}{' '}
                {resources
                  ? '当前显示上次成功获取的数据。'
                  : '可按项目查看已有任务，无法核对新任务所需的算力。'}
              </div>
            )}
            {snapshot.pending && (
              <div role="status">节点已加载，正在读取设备监控…</div>
            )}
            {snapshot.waitingCapacity && (
              <div role="status">正在读取资源分配…</div>
            )}
            {snapshot.stale && (
              <div role="alert" className={styles.warning}>
                监控刷新失败，保留上次成功读取的数据。
              </div>
            )}
            {!snapshot.monitor && (
              <div role="alert" className={styles.warning}>
                无法读取设备监控，请检查监控服务和查看权限。
              </div>
            )}
            {['health', 'alerts', 'faults'].includes(section) ? (
              <Health
                key={section}
                {...{ section, cluster, base, nodes }}
                time={snapshot.time}
                refresh={() => setRefresh(x => x + 1)}
              />
            ) : section === 'queue' ? (
              <Queue cluster={cluster} time={snapshot.time} base={base} />
            ) : section === 'policies' ? (
              <Policies
                pools={pools}
                cluster={cluster}
                time={snapshot.time}
                refresh={() => setRefresh(x => x + 1)}
              />
            ) : section === 'templates' ? (
              <Templates
                time={snapshot.time}
                {...{ cluster, base, project, setProject, history }}
              />
            ) : ['pools', 'inventory', 'tasks'].includes(section) ? (
              <Scheduling
                admin={role === true}
                projects={projects || []}
                loadPools={pools}
                draft={location.state?.draft}
                key={section}
                {...{ section, cluster, nodes, base, project, setProject }}
                time={snapshot.time}
                refresh={() => setRefresh(x => x + 1)}
              />
            ) : !nodes.length ? (
              <div className={styles.empty}>
                {snapshot.monitor
                  ? '当前集群未发现 GPU 或 NPU。请检查设备插件是否已注册资源。'
                  : '设备监控暂不可用，无法确认设备数量。'}
              </div>
            ) : (
              <>
                {section === 'overview' && (
                  <Overview
                    pending={snapshot.pending}
                    waitingCapacity={snapshot.waitingCapacity}
                    ranges={ranges}
                    cluster={cluster}
                    time={snapshot.time}
                    nodes={nodes}
                    base={base}
                  />
                )}
                {section === 'nodes' && <Nodes nodes={nodes} base={base} />}
                {section === 'devices' && (
                  <Devices
                    nodes={nodes}
                    base={base}
                    filter={nodeFilter}
                    cluster={cluster}
                    time={snapshot.time}
                    device={new URLSearchParams(location.search).get('device')}
                    onFilter={(value, device) =>
                      history.push(
                        `${base}/devices${
                          value || device
                            ? `?${new URLSearchParams({
                                ...(value ? { node: value } : {}),
                                ...(device ? { device } : {}),
                              }).toString()}`
                            : ''
                        }`
                      )
                    }
                  />
                )}
              </>
            )}
          </>
        )}
      </div>
    </main>
  )
}
