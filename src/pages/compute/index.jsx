import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@kube-design/components'
import ClusterStore from 'stores/cluster'
import NodeStore from 'stores/node'
import NodeMonitoring from 'stores/monitoring/node'
import { computeNodes, readDevices } from './data'
import { Overview, Nodes, Devices } from './Views'
import styles from './index.scss'

const tabs = { overview: '算力概览', nodes: '算力节点', devices: '单卡监控' }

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
  const [snapshot, setSnapshot] = useState(null)
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [error, setError] = useState('')
  const base = `/compute/${cluster}`
  useEffect(() => {
    let active = true
    let timer
    const nodesApi = new NodeStore().getResourceUrl({ cluster })
    const monitorApi = new NodeMonitoring({ cluster }).getApi()
    async function load() {
      setBusy(true)
      try {
        const [inventory, metrics] = await Promise.all([
          request.get(nodesApi, { limit: -1 }, {}, err => Promise.reject(err)),
          request
            .get(monitorApi, { view: 'devices' }, {}, () => null)
            .catch(() => null),
        ])
        if (!active) return
        const cards = metrics ? readDevices(metrics) : []
        setSnapshot({
          nodes: computeNodes(inventory.items || [], cards),
          time: new Date(),
          monitor:
            !!metrics && !(metrics.results || []).some(series => series.error),
        })
        setError('')
      } catch (err) {
        if (active)
          setError(
            err?.status === 403 || err?.code === 403
              ? '当前账号没有读取集群节点的权限。'
              : '节点数据读取失败，请重试。'
          )
      } finally {
        if (active) {
          setBusy(false)
          timer = setTimeout(load, 30000)
        }
      }
    }
    load()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [cluster, refresh])
  const nodes = snapshot?.nodes || []
  const nodeFilter = new URLSearchParams(location.search).get('node') || ''
  return (
    <main className={styles.center}>
      <div className={styles.head}>
        <h1>
          <Icon name="cluster" size={32} />
          算力中心
        </h1>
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
          {snapshot &&
            `${snapshot.time.toLocaleTimeString()} 更新 · 每 30 秒刷新`}
        </span>
        <button disabled={busy} onClick={() => setRefresh(refresh + 1)}>
          <Icon name="refresh" size={16} />
          刷新
        </button>
      </div>
      <nav>
        {Object.entries(tabs).map(([key, title]) => (
          <Link
            key={key}
            aria-current={key === section ? 'page' : undefined}
            to={`${base}/${key}`}
          >
            {title}
          </Link>
        ))}
      </nav>
      {error ? (
        <div role="alert" className={styles.empty}>
          {error}
        </div>
      ) : !snapshot ? (
        <div className={styles.empty}>正在读取算力资源…</div>
      ) : (
        <>
          {!snapshot.monitor && (
            <div role="alert" className={styles.warning}>
              无法读取设备监控，请检查监控服务和查看权限。
            </div>
          )}
          {!nodes.length ? (
            <div className={styles.empty}>
              当前集群未发现 GPU 或
              NPU。请检查设备插件是否已注册资源，以及监控采集是否已启用。
            </div>
          ) : (
            <>
              {section === 'overview' && <Overview nodes={nodes} base={base} />}
              {section === 'nodes' && <Nodes nodes={nodes} base={base} />}
              {section === 'devices' && (
                <Devices
                  nodes={nodes}
                  filter={nodeFilter}
                  cluster={cluster}
                  time={snapshot.time}
                  onFilter={value =>
                    history.push(
                      `${base}/devices${
                        value ? `?node=${encodeURIComponent(value)}` : ''
                      }`
                    )
                  }
                />
              )}
            </>
          )}
        </>
      )}
    </main>
  )
}
