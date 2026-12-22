import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@kube-design/components'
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
import Environment, { sections } from './Environment'
import { useData } from './aiData'
import styles from './index.scss'

const tabs = {
  ...pages,
  ...sections,
  overview: '算力概览',
  nodes: '算力节点',
  devices: '单卡监控',
  pools: '资源池',
  inventory: '设备管理',
  tasks: '算力任务',
  queue: '调度队列',
  policies: '调度策略',
  templates: '任务模板',
  health: '设备健康',
  alerts: '算力告警',
  faults: '故障记录',
  quotas: '项目配额',
  inspection: '集群巡检',
}

const groups = [
  ['我的算力', 'project', ['instances', 'tasks', 'serving', 'playground']],
  ['AI 资产', 'application', ['workspaces', 'models', 'templates']],
  ['算力资源', 'nodes', ['nodes', 'inventory', 'pools', 'quotas']],
  ['调度管理', 'project', ['queue', 'policies']],
  [
    '监控运维',
    'monitor',
    ['devices', 'inference', 'health', 'alerts', 'faults'],
  ],
  ['算力运营', 'monitor', ['usage', 'ranking', 'efficiency']],
  ['系统配置', 'cogwheel', Object.keys(sections)],
]

export function ComputeMenu({ cluster, base, section, admin }) {
  const current = groups.find(([, , keys]) => keys.includes(section))?.[0]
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
        <Link
          className={styles.group}
          aria-current={section === 'overview' ? 'page' : undefined}
          to={`${base}/overview`}
        >
          <Icon name="cluster" size={18} />
          算力概览
        </Link>
        {groups
          .filter(([label]) => label !== '系统配置' || admin)
          .map(([label, icon, keys]) => {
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
                      aria-current={key === section ? 'page' : undefined}
                      to={`${base}/${key}`}
                    >
                      {tabs[key]}
                    </Link>
                  ))}
                </div>
              </div>
            )
          })}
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
        if (active) setClusters(store.list.data.map(item => item.name))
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
  const { cluster = clusters[0], section = 'overview' } = match.params
  if (!clusters.includes(cluster) || !Object.keys(tabs).includes(section))
    return (
      <div className={styles.empty}>
        <Link to="/compute">返回算力概览</Link>
      </div>
    )
  return (
    <Center
      key={cluster}
      {...{ clusters, cluster, section, history, location }}
    />
  )
}

function Center({ clusters, cluster, section, history, location }) {
  const [project, setProject] = useState('')
  const { seconds, choose, tick } = useRefresh(cluster, section)
  const [refresh, setRefresh] = useState(0)
  // Keep range results local to this cluster. Manual refresh bypasses them.
  const ranges = useMemo(() => new Map(), [cluster, refresh])
  const prefix = globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
  const ai = `kapis${prefix}/ai.panshu.io/v1alpha1`
  const view = ['instances', 'workspaces'].includes(section)
    ? 'studio'
    : section === 'models'
    ? 'models'
    : 'inference'
  const settings = useData(
    `${ai}/settings?view=${view}`,
    pages[section] || sections[section] ? `${refresh}:${tick}` : refresh
  )
  const [capacityPage, requestCapacity] = useState('')
  useEffect(() => requestCapacity(''), [section])
  const configured =
    !!settings.data?.projects?.length &&
    (view === 'studio'
      ? !!Object.keys(settings.data.studioImages || {}).length
      : !!settings.data.image)
  const needsNodes =
    [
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
    (configured && capacityPage === section)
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
  const [snapshot, setSnapshot] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const base = `/compute/${cluster}`
  useEffect(() => {
    let active = true
    if (!needsNodes) {
      setSnapshot({ time: new Date(), nodes: [], monitor: true })
      setError('')
      setBusy(false)
      return undefined
    }
    const nodesApi = new NodeStore().getResourceUrl({ cluster })
    const monitorApi = new NodeMonitoring({ cluster }).getApi()
    async function load() {
      setBusy(true)
      try {
        const [inventory, metrics, capacity] = await Promise.all([
          request.get(nodesApi, { limit: -1 }, {}, err => Promise.reject(err)),
          request
            .get(monitorApi, { view: 'devices' }, {}, () => null)
            .catch(() => null),
          needsCapacity
            ? call('get', `${endpoint(cluster)}/capacity`).catch(() => null)
            : null,
        ])
        if (!active) return
        const cards = metrics ? readDevices(metrics) : []
        setSnapshot({
          nodes: attachCapacity(
            computeNodes(inventory.items || [], cards),
            capacity
          ).sort(byName),
          time: new Date(),
          monitor:
            !!metrics && !(metrics.results || []).some(series => series.error),
        })
        setError('')
      } catch (err) {
        if (active && pages[section])
          setSnapshot(old => ({
            ...old,
            time: new Date(),
            nodes: old?.nodes || [],
          }))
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
  }, [cluster, refresh, tick, needsCapacity, needsNodes, section])
  const nodes = snapshot?.nodes || []
  const nodeFilter = new URLSearchParams(location.search).get('node') || ''
  return (
    <main aria-busy={busy} className={styles.center}>
      <ComputeMenu
        admin={settings.data?.admin}
        {...{ cluster, base, section }}
      />
      <div data-compute-content="true" className={styles.content}>
        <div className={styles.head}>
          <h1>{tabs[section]}</h1>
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
            {snapshot && `${snapshot.time.toLocaleTimeString()} 更新`}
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
        {sections[section] ? (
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
                {error} 当前显示上次成功获取的数据。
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
                draft={location.state?.draft}
                key={section}
                {...{ section, cluster, nodes, base, project, setProject }}
                time={snapshot.time}
                refresh={() => setRefresh(x => x + 1)}
              />
            ) : !nodes.length ? (
              <div className={styles.empty}>
                当前集群未发现 GPU 或
                NPU。请检查设备插件是否已注册资源，以及监控采集是否已启用。
              </div>
            ) : (
              <>
                {section === 'overview' && (
                  <Overview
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
