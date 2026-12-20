import React, { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { call, core, endpoint } from '../compute/schedule'
import confirmAction from '../compute/confirmAction'
import {
  diagnosticPath,
  errorText,
  maintain,
  preview,
  cpu,
  memory,
} from './model'
import styles from './index.scss'

export function Maintenance({ cluster, data, initial }) {
  const mounted = useRef(true)
  useEffect(
    () => () => {
      mounted.current = false
    },
    []
  )
  const [node, choose] = useState(initial || '')
  const [query, search] = useState('')
  const [plan, set] = useState(null)
  const draining = useRef(null)
  const [latest, update] = useState({})
  const previewPane = useRef(null)
  const [tick, refresh] = useState(0)
  const [busy, lock] = useState(false)
  const [result, notify] = useState('')
  const [error, fail] = useState('')
  useEffect(() => {
    let active = true
    let timer
    set(null)
    fail('')
    if (node && previewPane.current?.scrollIntoView)
      previewPane.current.scrollIntoView({ block: 'nearest' })
    if (node)
      preview(cluster, node)
        .then(p => {
          if (!active) return
          set(p)
          update(prev => ({
            ...prev,
            [node]: { cordoned: p.cordoned, pods: p.pods.length },
          }))
          const pending = draining.current
          if (!pending || pending.node !== node) return
          const left = p.pods.filter(row => pending.ids.has(row.uid)).length
          if (left && p.cordoned && Date.now() < pending.until) {
            notify(`驱逐请求已受理，等待 ${left} 个原 Pod 退出…`)
            timer = setTimeout(() => refresh(v => v + 1), 2000)
          } else {
            draining.current = null
            notify(
              left
                ? '仍有原 Pod 未退出，请刷新预览并检查状态。'
                : `已迁出 ${pending.ids.size} 个原 Pod，请核对其他节点上的新副本是否就绪。`
            )
          }
        })
        .catch(e => {
          if (active) fail(errorText(e))
        })
    return () => {
      clearTimeout(timer)
      active = false
    }
  }, [node, tick, cluster])
  async function run(action) {
    const msg = {
      resume: '恢复调度',
      cordon: '暂停新任务调度',
      drain: `暂停调度并逐个驱逐 ${
        plan.pods.filter(p => !p.skip).length
      } 个 Pod。业务可能中断，确认已检查存储、拓扑和剩余容量`,
    }[action]
    if (!(await confirmAction(`${node} · ${msg}？`))) return
    draining.current = null
    lock(true)
    notify('正在复核节点与 Pod 状态…')
    try {
      const message = await maintain(
        cluster,
        plan,
        action,
        notify,
        () => mounted.current
      )
      if (mounted.current) {
        if (action === 'drain')
          draining.current = {
            node,
            ids: new Set(targets.map(row => row.uid)),
            until: Date.now() + 90000,
          }
        notify(message)
      }
    } catch (e) {
      if (mounted.current) notify(errorText(e))
    } finally {
      if (mounted.current) {
        lock(false)
        refresh(v => v + 1)
      }
    }
  }
  const rows = data.nodes
    .map(n => ({ ...n, ...latest[n.name] }))
    .filter(n =>
      [n.name, n.ip, n.arch, n.runtime, n.os]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    )
  const targets = plan?.pods.filter(p => !p.skip) || []
  return (
    <>
      <section>
        <header>
          <h3>节点清单 · {rows.length}</h3>
          <input
            value={query}
            placeholder="节点、IP、系统或架构"
            onChange={e => search(e.target.value)}
          />
        </header>
        <div className={styles.nodeList}>
          <table>
            <thead>
              <tr>
                {[
                  '节点 / IP',
                  '状态',
                  '系统 / 内核',
                  '运行时 / kubelet',
                  '可分配资源',
                  'Pod',
                  '操作',
                ].map(t => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(n => (
                <tr key={n.name} aria-selected={n.name === node}>
                  <td>
                    <Link to={`/clusters/${cluster}/nodes/${n.name}`}>
                      {n.name}
                    </Link>
                    <small>{n.ip}</small>
                  </td>
                  <td>
                    {n.ready ? '就绪' : '未就绪'}
                    <small>{n.cordoned ? '暂停调度' : '允许调度'}</small>
                  </td>
                  <td>
                    {n.os} · {n.arch}
                    <small>{n.kernel}</small>
                  </td>
                  <td>
                    {n.runtime}
                    <small>{n.version}</small>
                  </td>
                  <td>
                    {cpu(n.capacity.cpu)}
                    <small>{memory(n.capacity.memory)}</small>
                  </td>
                  <td>
                    {n.pods}/{n.slots}
                  </td>
                  <td>
                    <button
                      disabled={busy}
                      onClick={() => {
                        draining.current = null
                        choose(n.name)
                        notify('')
                        refresh(tick + 1)
                      }}
                    >
                      维护预览
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {node && (
        <section ref={previewPane} className={styles.preview}>
          <header>
            <h3>{node} · 维护预览</h3>
            <button disabled={busy} onClick={() => refresh(tick + 1)}>
              刷新预览
            </button>
          </header>
          {result && <p role="status">{result}</p>}
          {error && <p role="alert">{error}</p>}
          {!plan && !error && <p>正在核对中断预算和目标节点容量…</p>}
          {plan && (
            <>
              <p>
                {plan.cordoned ? '已暂停调度' : '允许调度'} · 待驱逐{' '}
                {targets.length} · 保留 {plan.pods.length - targets.length} ·
                阻塞 {targets.filter(p => p.block.length).length}
              </p>
              {plan.protected && (
                <p role="alert">
                  控制平面或 etcd 节点需单独评估高可用性，已禁用自动排空。
                </p>
              )}
              <p>
                候选节点按可分配资源、标签和污点估算，实际落点由调度器决定。请先核对外置
                etcd、存储拓扑、亲和性和业务副本。驱逐期间请勿离开本页，中断后可重新预览或恢复调度。
              </p>
              {data.items
                .filter(i => i.target === node && i.check !== '已暂停调度')
                .map((i, j) => (
                  <article key={j}>
                    {i.check} · {i.advice}
                  </article>
                ))}
              {plan.pods.map(p => (
                <article key={p.uid}>
                  <Link to={diagnosticPath(cluster, p.namespace, p.name)}>
                    {p.namespace}/{p.name}
                  </Link>{' '}
                  · {p.owner || '无控制器'} ·{' '}
                  {p.skip ? '保留' : `候选节点 ${p.candidate || '无'}`}
                  {p.notes.length > 0 && <small>{p.notes.join('；')}</small>}
                  {p.block.length > 0 && (
                    <p role="alert">{p.block.join('；')}</p>
                  )}
                </article>
              ))}
              <header>
                {plan.cordoned ? (
                  <button disabled={busy} onClick={() => run('resume')}>
                    恢复调度
                  </button>
                ) : (
                  <button
                    disabled={busy || plan.protected}
                    onClick={() => run('cordon')}
                  >
                    进入维护模式
                  </button>
                )}
                <button
                  disabled={
                    busy ||
                    plan.protected ||
                    !targets.length ||
                    targets.some(p => p.block.length)
                  }
                  onClick={() => run('drain')}
                >
                  排空节点
                </button>
              </header>
            </>
          )}
        </section>
      )}
    </>
  )
}

export function Diagnosis({ cluster, data, initial, all }) {
  const [query, search] = useState('')
  const [only, toggle] = useState(!initial && !all)
  const [selected, choose] = useState(initial || '')
  const [report, set] = useState(null)
  const [error, fail] = useState('')
  const [logs, show] = useState('')
  const [container, pick] = useState('')
  const seq = useRef(0)
  const [ns, name] = selected.split('/')
  useEffect(() => {
    let active = true
    seq.current++
    set(null)
    fail('')
    show('')
    if (selected && /^[a-z0-9-]+\/[a-z0-9][a-z0-9.-]*$/.test(selected)) {
      call('get', `${endpoint(cluster)}/diagnoses/${ns}/${name}`)
        .then(r => {
          if (active) {
            set(r)
            pick(r.containers[0] || '')
          }
        })
        .catch(e => {
          if (active) fail(errorText(e))
        })
    }
    return () => {
      active = false
    }
  }, [cluster, selected])
  async function read(previous) {
    const id = ++seq.current
    show('读取中…')
    try {
      const pod = await call('get', `${core(cluster, ns)}/pods/${name}`)
      if (pod.metadata.uid !== report.uid)
        throw new Error('Pod 已更换，请刷新诊断')
      const text = await call('get', `${core(cluster, ns)}/pods/${name}/log`, {
        container,
        previous,
        tailLines: 100,
        timestamps: true,
        limitBytes: 65536,
      })
      if (id === seq.current)
        show(
          text
            ? typeof text === 'string'
              ? text
              : JSON.stringify(text)
            : '暂无日志'
        )
    } catch (e) {
      if (id === seq.current) show(errorText(e))
    }
  }
  const [limit, more] = useState(50)
  const rows = data.pods.filter(
    p =>
      (!only || p.state !== 'Ready' || p.restarts >= 5) &&
      [p.namespace, p.name, p.node, p.state]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  )
  return (
    <div className={styles.split}>
      <section>
        <h3>Pod 列表 · {rows.length}</h3>
        <header>
          <input
            value={query}
            placeholder="项目、Pod、节点或状态"
            onChange={e => search(e.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={only}
              onChange={e => toggle(e.target.checked)}
            />{' '}
            仅异常与高重启
          </label>
        </header>
        {!rows.length && <p>没有匹配的 Pod</p>}
        {rows.slice(0, limit).map(p => {
          const id = `${p.namespace}/${p.name}`
          return (
            <button
              className={styles.line}
              key={id}
              aria-pressed={id === selected}
              onClick={() => choose(id)}
            >
              <span>
                {id}
                <small>
                  {p.node || '尚未调度'} · 重启 {p.restarts}
                </small>
              </span>
              <b>{p.state}</b>
            </button>
          )
        })}
        {rows.length > limit && (
          <button onClick={() => more(limit + 50)}>加载更多</button>
        )}
      </section>
      <section>
        <header>
          <h3>{selected || '选择一个 Pod 查看诊断'}</h3>
          {report && (
            <Link to={`/clusters/${cluster}/projects/${ns}/pods/${name}`}>
              Pod 详情 →
            </Link>
          )}
        </header>
        {error && <p role="alert">{error}</p>}
        {report && (
          <>
            <p>
              {report.pod.state} · {report.pod.node || '尚未调度'} · 重启{' '}
              {report.pod.restarts} 次
            </p>
            {!report.eventsAvailable && (
              <p role="alert">事件不可用，当前仅显示 Pod 状态。</p>
            )}
            {!report.items.length && <p>未发现明确的异常记录</p>}
            {report.items.map((i, j) => (
              <article key={j}>
                <b className={styles.warn}>
                  {i.check} · {i.target}
                </b>
                <p>{i.detail}</p>
                {i.advice}
              </article>
            ))}
            <header>
              <select
                aria-label="容器"
                value={container}
                onChange={e => {
                  seq.current++
                  pick(e.target.value)
                  show('')
                }}
              >
                {report.containers.map(c => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <button onClick={() => read(false)}>当前日志</button>
              <button onClick={() => read(true)}>上次日志</button>
            </header>
            {logs && <pre>{logs}</pre>}
          </>
        )}
      </section>
    </div>
  )
}
