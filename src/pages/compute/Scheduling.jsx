import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { newest, byName } from './refresh'
import { SaveTemplate, placements, priorityNames } from './Dispatch'
import { diagnosticPath } from '../operations/model'
import { status, duration, estimate } from './insights'
import { assignmentID, processAvailable, processLabel } from './data'
import { useData } from './aiData'
import {
  available,
  call,
  choices,
  core,
  dns,
  retryDraft,
  endpoint,
  managedKey,
  publishService,
  wholeResource,
  workload,
} from './schedule'
import {
  Options,
  Controls,
  TaskDetail,
  ensurePool,
  WorkloadHistory,
} from './TaskTools'
import confirmAction from './confirmAction'
import styles from './index.scss'

const blank = { name: '', title: '', enabled: true }
const initial = {
  namespace: 'default',
  kind: 'Job',
  queue: true,
  name: '',
  pool: '',
  option: '',
  image: '',
  count: 1,
  command: '',
}

function Pools({ pools, nodes, run, api, busy }) {
  const [edit, setEdit] = useState(null)
  const [selected, setSelected] = useState('')
  const [target, setTarget] = useState('')
  const [model, setModel] = useState('')
  const panel = useRef(null)
  const pool = pools.find(p => p.name === selected)
  const label =
    pool && (pool.title ? `${pool.title}（${pool.name}）` : pool.name)
  function manage(name, focus = true) {
    if (name !== selected) {
      setTarget('')
      setModel('')
      setSelected(name)
    }
    if (focus && name) requestAnimationFrame(() => panel.current?.focus())
  }
  useEffect(() => {
    if (selected && !pool) {
      setSelected('')
      setTarget('')
      setModel('')
    }
  }, [selected, pool])
  const members = nodes.filter(n => pool && n.pool === pool.name)
  const candidates = nodes.filter(
    n =>
      !n.pool &&
      wholeResource(n) &&
      new Set(n.cards.map(c => c.model).filter(Boolean)).size <= 1
  )
  const node = candidates.find(n => n.name === target)
  const path = pool && `${api}/pools/${pool.name}`
  function save(e) {
    e.preventDefault()
    run(async () => {
      await call(
        edit.version ? 'put' : 'post',
        `${api}/pools${edit.version ? `/${edit.name}` : ''}`,
        {
          ...edit,
          projects:
            edit.projectText === undefined
              ? edit.projects
              : edit.projectText.split(/[,，\s]+/).filter(Boolean),
          workspaces:
            edit.workspaceText === undefined
              ? edit.workspaces
              : edit.workspaceText.split(/[,，\s]+/).filter(Boolean),
        }
      )
      setEdit(null)
    }, '资源池已保存')
  }
  return (
    <>
      <section>
        <h2>
          算力资源池
          <button
            className={styles.primary}
            disabled={busy}
            onClick={() => setEdit(blank)}
          >
            ＋ 创建资源池
          </button>
        </h2>
        {edit && (
          <form className={styles.fields} onSubmit={save}>
            <label>
              资源池标识
              <input
                aria-label="资源池标识"
                required
                disabled={!!edit.version}
                pattern="[a-z0-9]([a-z0-9\x2d]*[a-z0-9])?"
                maxLength={63}
                placeholder="例如 training"
                value={edit.name}
                onChange={e => setEdit({ ...edit, name: e.target.value })}
              />
            </label>
            <label>
              显示名称
              <input
                aria-label="显示名称"
                maxLength={80}
                placeholder="例如 训练资源池"
                value={edit.title}
                onChange={e => setEdit({ ...edit, title: e.target.value })}
              />
            </label>
            <label>
              新建任务
              <select
                value={String(edit.enabled)}
                onChange={e =>
                  setEdit({ ...edit, enabled: e.target.value === 'true' })
                }
              >
                <option value="true">允许</option>
                <option value="false">暂停</option>
              </select>
            </label>
            <label>
              授权项目
              <input
                placeholder="多个项目以逗号分隔"
                value={edit.projectText ?? edit.projects?.join(',') ?? ''}
                onChange={e =>
                  setEdit({ ...edit, projectText: e.target.value })
                }
              />
            </label>
            <label>
              授权企业空间
              <input
                placeholder="多个空间以逗号分隔"
                value={edit.workspaceText ?? edit.workspaces?.join(',') ?? ''}
                onChange={e =>
                  setEdit({ ...edit, workspaceText: e.target.value })
                }
              />
            </label>
            <label>
              单 Pod 卡数上限
              <input
                type="number"
                min="0"
                step="1"
                value={edit.maxCards || ''}
                placeholder="0 表示不限制"
                onChange={e =>
                  setEdit({ ...edit, maxCards: Number(e.target.value) })
                }
              />
            </label>
            <small className={styles.wide}>
              授权项目或所属企业空间匹配任一项即可使用，两项都留空则允许所有项目。严格限制原生
              Pod 需启用资源池准入，状态见项目配额。
            </small>
            <div className={styles.actions}>
              <button disabled={busy} className={styles.primary}>
                保存资源池
              </button>
              <button type="button" onClick={() => setEdit(null)}>
                取消
              </button>
            </div>
          </form>
        )}
        {!pools.length ? (
          <p>创建资源池后，将同型号的整卡节点加入池中，再按型号申请算力。</p>
        ) : (
          <table>
            <thead>
              <tr>
                {[
                  '名称',
                  '新建任务',
                  '节点',
                  '设备型号',
                  '已分配 / 总卡数',
                  '剩余 / 池内可调度估算',
                  '操作',
                ].map(h => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pools.map(p => {
                const group = nodes.filter(n => n.pool === p.name)
                const rs = group.map(wholeResource).filter(Boolean)
                const free = group.map(available)
                const remaining = rs.reduce(
                  (a, r) => a + Math.max(0, r.allocatable - r.allocated),
                  0
                )
                const count = !p.enabled
                  ? 0
                  : free.includes(null)
                  ? '—'
                  : free.reduce((a, v) => a + v, 0)
                return (
                  <tr key={p.name} className={pool === p ? styles.current : ''}>
                    <td>
                      <button disabled={busy} onClick={() => manage(p.name)}>
                        {p.title || p.name}
                      </button>
                      {p.title && <small>{p.name}</small>}
                    </td>
                    <td>
                      {p.enabled ? '允许' : '已暂停'}
                      <small>
                        {[
                          ...(p.projects || []),
                          ...(p.workspaces || []).map(x => `空间 ${x}`),
                        ].join('、') || '全部项目'}
                        {p.maxCards > 0 ? ` · 每 Pod ≤ ${p.maxCards} 卡` : ''}
                      </small>
                    </td>
                    <td>{group.length}</td>
                    <td>
                      {[...new Set(group.map(n => n.model))].join('、') || '—'}
                    </td>
                    <td>
                      {rs.reduce((a, r) => a + r.allocated, 0)} /{' '}
                      {rs.reduce((a, r) => a + r.allocatable, 0)}
                    </td>
                    <td>
                      {remaining} / {count}
                      {count !== remaining && (
                        <small>
                          {p.enabled ? '查看节点限制 ↓' : '资源池已暂停'}
                        </small>
                      )}
                    </td>
                    <td>
                      <div className={styles.actions}>
                        <button
                          disabled={busy}
                          aria-pressed={pool === p}
                          onClick={() => manage(p.name)}
                        >
                          管理节点
                        </button>
                        <button disabled={busy} onClick={() => setEdit(p)}>
                          编辑
                        </button>
                        <button
                          className={styles.danger}
                          title={
                            group.length
                              ? '请先移出池内所有节点'
                              : '删除空资源池'
                          }
                          disabled={busy || !!group.length}
                          onClick={async () =>
                            (await confirmAction(
                              `确认删除空资源池 ${p.title || p.name}（标识 ${
                                p.name
                              }）？`
                            )) &&
                            run(
                              () => call('delete', `${api}/pools/${p.name}`),
                              '资源池已删除'
                            )
                          }
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
      {pool && (
        <section
          className={styles.poolPanel}
          data-editing="true"
          tabIndex={-1}
          ref={panel}
          aria-label={`管理节点 · ${label}`}
        >
          <h2>
            资源池节点管理
            <button disabled={busy} onClick={() => manage('')}>
              收起
            </button>
          </h2>
          <div className={styles.fields}>
            <label>
              目标资源池
              <select
                aria-label="目标资源池"
                value={selected}
                disabled={busy}
                onChange={e => manage(e.target.value, false)}
              >
                {pools.map(p => (
                  <option key={p.name} value={p.name}>
                    {p.title ? `${p.title}（${p.name}）` : p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              待加入节点
              <select
                disabled={busy || !candidates.length}
                aria-label="选择节点"
                value={target}
                onChange={e => {
                  const next = candidates.find(n => n.name === e.target.value)
                  setTarget(e.target.value)
                  setModel(
                    (next?.models || '')
                      .replace(/[^a-zA-Z0-9_.-]+/g, '-')
                      .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '')
                  )
                }}
              >
                <option value="">
                  {candidates.length
                    ? '请选择整卡节点'
                    : '没有可加入的整卡节点'}
                </option>
                {candidates.map(n => (
                  <option key={n.name} value={n.name}>
                    {n.name} · {n.models || wholeResource(n).kind}
                  </option>
                ))}
              </select>
            </label>
            <label>
              型号标签
              <input
                aria-label="型号标签"
                disabled={busy || !node}
                maxLength={63}
                value={model}
                placeholder="例如 GRID-T4-4Q"
                onChange={e => setModel(e.target.value)}
              />
            </label>
            <div className={styles.joinRow}>
              <span>
                {node
                  ? `${node.name}（${node.ip}） → ${label}`
                  : '请选择要加入的节点'}
              </span>
              <button
                className={styles.primary}
                disabled={busy || !node || !model.trim()}
                onClick={async () => {
                  if (
                    !(await confirmAction(
                      `确认将节点 ${node.name}（${
                        node.ip
                      }）加入资源池 ${label}？型号标签为 ${model.trim()}。`
                    ))
                  )
                    return
                  run(async () => {
                    await call('put', `${path}/nodes/${target}`, {
                      model: model.trim(),
                    })
                    setTarget('')
                    setModel('')
                  }, `节点 ${target} 已加入资源池 ${label}`)
                }}
              >
                加入「{pool.title || pool.name}」
              </button>
            </div>
          </div>
          <p>
            型号标签用于匹配整台节点，加入前请核对所有卡的型号。仅支持单一型号，移出前请先释放算力任务。
          </p>
          {members.map(n => (
            <div className={styles.member} key={n.name}>
              <b>{n.name}</b>
              <span>{n.ip}</span>
              <span>{n.model}</span>
              <span>
                {n.state} · 池内可调度估算 {available(n) ?? '—'} 卡{' '}
                <small>{estimate(n).reason}</small>
              </span>
              <button
                className={styles.danger}
                disabled={busy}
                onClick={async () =>
                  (await confirmAction(
                    `确认将节点 ${n.name} 移出资源池 ${label}？`
                  )) &&
                  run(
                    () => call('delete', `${path}/nodes/${n.name}`),
                    '节点已移出'
                  )
                }
              >
                移出节点
              </button>
            </div>
          ))}
        </section>
      )}
    </>
  )
}

function Inventory({ nodes, cluster, base, time }) {
  const [reports, setReports] = useState({})
  const [page, setPage] = useState(0)
  const [filter, search] = useState('')
  const matching = React.useMemo(
    () =>
      nodes.filter(n =>
        [n.name, n.ip, n.poolLabel, n.model]
          .join(' ')
          .toLowerCase()
          .includes(filter.trim().toLowerCase())
      ),
    [nodes, filter]
  )
  const pages = Math.max(1, Math.ceil(matching.length / 6))
  const current = Math.min(page, pages - 1)
  const visible = matching.slice(current * 6, current * 6 + 6)
  useEffect(() => {
    let active = true
    const queue = matching
      .slice(current * 6, current * 6 + 6)
      .filter(n => n.cards.some(assignmentID))
    async function worker() {
      while (active && queue.length) {
        const { name } = queue.shift()
        const report = await call(
          'get',
          `${endpoint(cluster)}/assignments/${encodeURIComponent(name)}`
        ).catch(() => null)
        if (active)
          setReports(prev => ({
            cluster,
            time,
            items: {
              ...(prev.time === time && prev.cluster === cluster
                ? prev.items
                : {}),
              [name]: report,
            },
          }))
      }
    }
    Array.from({ length: Math.min(queue.length, 4) }, worker)
    return () => {
      active = false
    }
  }, [cluster, matching, time, current])

  return (
    <section>
      <h2>
        设备列表 · {matching.length} 台节点
        <input
          aria-label="筛选设备节点"
          value={filter}
          placeholder="节点、IP、资源池或型号"
          onChange={e => {
            search(e.target.value)
            setPage(0)
          }}
        />
        {pages > 1 && (
          <div className={styles.actions}>
            <button disabled={!current} onClick={() => setPage(current - 1)}>
              上一页
            </button>
            {current + 1} / {pages}
            <button
              disabled={current + 1 === pages}
              onClick={() => setPage(current + 1)}
            >
              下一页
            </button>
          </div>
        )}
        <Link to={`${base}/pools`}>管理资源池 →</Link>
      </h2>
      <table>
        <thead>
          <tr>
            {[
              '设备 / SN 或 UUID',
              '节点',
              '资源池',
              '型号',
              '显存用量',
              '分配状态',
              '项目 / Pod',
            ].map(t => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visible.map(n => {
            const list = n.cards.length
              ? n.cards
              : [{ id: n.name, name: '未采集' }]
            return list.map(c => {
              const resource = wholeResource(n)
              const id = assignmentID(c)
              const report =
                reports.cluster === cluster && reports.time === time && id
                  ? reports.items[n.name]
                  : null
              const loading =
                id &&
                (report === undefined ||
                  reports.cluster !== cluster ||
                  reports.time !== time)
              const info = report?.npu?.[id]
              const owners =
                !info?.conflict && (report?.kubelet || info?.verified)
                  ? (report.allocations || []).filter(
                      a => (a.deviceID || a.uuid) === id
                    )
                  : []
              const processes = processAvailable(report, c)
                ? (report.processes || []).filter(
                    a => (a.deviceID || a.uuid) === id
                  )
                : []
              return (
                <tr key={c.id}>
                  <td>
                    <Link
                      to={`${base}/devices?node=${encodeURIComponent(
                        n.name
                      )}&device=${encodeURIComponent(c.id)}`}
                    >
                      {c.name}
                    </Link>
                    <small>
                      {c.kind === 'NPU'
                        ? loading
                          ? '正在读取 SN…'
                          : info?.serial
                          ? `SN ${info.serial}`
                          : `本地编号 ${id || '—'}`
                        : id || c.uuid}
                    </small>
                  </td>
                  <td>
                    {n.name}
                    <small>{n.state}</small>
                  </td>
                  <td>{n.poolLabel || n.pool || '未入池'}</td>
                  <td>{c.model || n.model || n.models || '—'}</td>
                  <td>
                    {c.memory_total_bytes > 0 && c.memory_used_bytes >= 0
                      ? `${(c.memory_used_bytes / 2 ** 30).toFixed(2)} / ${(
                          c.memory_total_bytes /
                          2 ** 30
                        ).toFixed(2)} GiB`
                      : '—'}
                  </td>
                  <td>
                    {loading
                      ? '正在核对归属…'
                      : id && !report
                      ? '归属读取失败，请刷新重试'
                      : info?.conflict
                      ? '归属冲突，待确认'
                      : owners.length
                      ? owners.some(a => a.waiting)
                        ? '已分配，等待启动'
                        : '已分配'
                      : report?.kubelet &&
                        !(c.kind === 'NPU' && report.ascendConflict)
                      ? processes.length
                        ? '有进程，无整卡分配记录'
                        : '无整卡分配记录'
                      : '单卡归属待确认'}
                    {c.kind === 'NPU' && (
                      <small>
                        {processAvailable(report, c)
                          ? `${processes.length} 个进程`
                          : processLabel(c)}
                      </small>
                    )}
                    {resource && (
                      <small>
                        节点已分配 {resource.allocated} / {resource.allocatable}
                      </small>
                    )}
                  </td>
                  <td>
                    {owners.map(a => (
                      <div key={[a.namespace, a.pod, a.container].join('/')}>
                        <Link to={diagnosticPath(cluster, a.namespace, a.pod)}>
                          {a.namespace} / {a.pod} / {a.container}
                        </Link>
                      </div>
                    ))}
                    {processes.map(proc => (
                      <small key={proc.pid}>
                        {proc.name} · PID {proc.pid} · {proc.memoryMiB ?? '—'}{' '}
                        MiB ·{' '}
                        {proc.owner
                          ? [
                              proc.owner.namespace,
                              proc.owner.pod,
                              proc.owner.container,
                            ].join('/')
                          : '进程归属待确认'}
                      </small>
                    ))}
                    {!owners.length &&
                      !processes.length &&
                      (loading ? '加载中…' : '—')}
                  </td>
                </tr>
              )
            })
          })}
        </tbody>
      </table>
      {!nodes.length && <p>暂无设备</p>}
    </section>
  )
}
function StartupWarning({ cluster, task, time }) {
  const { data } = useData(
    `${core(
      cluster,
      task.namespace
    )}/events?fieldSelector=involvedObject.uid%3D${task.uid}`,
    Math.floor(time / 60000)
  )
  const timestamp = e =>
    Date.parse(
      e.series?.lastObservedTime ||
        e.lastTimestamp ||
        e.eventTime ||
        e.metadata?.creationTimestamp
    )
  const latest = data?.items
    ?.filter(e => e.type === 'Warning' && e.involvedObject?.uid === task.uid)
    .sort((a, b) => timestamp(b) - timestamp(a))[0]
  if (!latest)
    return <small title={task.message}>{task.diagnosis || task.message}</small>
  const reason = latest.reason === 'FailedMount' ? '卷挂载失败' : latest.reason
  return (
    <small title={latest.message}>
      最近告警 · {reason}
      {latest.message?.includes('is not a directory') && '，挂载路径不是目录'}
    </small>
  )
}

function Tasks({
  limited,
  admin,
  projects,
  draft,
  cluster,
  nodes,
  pools,
  tasks,
  run,
  busy,
  time,
  base,
  project,
  setProject,
}) {
  const [form, setForm] = useState({
    ...initial,
    namespace: project || initial.namespace,
    ...draft,
  })
  const [search, setSearch] = useState('')
  const poolName = t => t.pool || nodes.find(n => n.name === t.node)?.pool
  const taskStatus = t =>
    (t.timing?.timeout ? '启动超时 · ' : '') + (status[t.status] || t.status)
  const visible = tasks.filter(t =>
    [t.name, t.node, t.namespace, poolName(t), taskStatus(t), t.status]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  )
  const [detail, setDetail] = useState(null)
  const [creating, setCreating] = useState(!!draft)
  const [source, copyFrom] = useState('')
  const taskForm = React.useRef(null)
  function editCopy(item) {
    const next = retryDraft(item.object)
    if (!next) return
    setForm(next)
    copyFrom(item.name)
    setCreating(true)
    requestAnimationFrame(() =>
      taskForm.current?.scrollIntoView?.({ block: 'center' })
    )
  }
  const [managed, setManaged] = useState([])
  const [warning, setWarning] = useState('')
  const set = patch => setForm({ ...form, ...patch })
  const [access, setAccess] = useState(null)
  useEffect(() => {
    if (!creating || !dns.test(form.namespace) || form.namespace.length > 63)
      return undefined
    let active = true
    setAccess(old => (old?.project === form.namespace ? old : null))
    const timer = setTimeout(
      () =>
        call('get', `${endpoint(cluster)}/pools`, { project: form.namespace })
          .then(result => {
            if (active)
              setAccess({ project: form.namespace, pools: result.items || [] })
          })
          .catch(() => {
            if (active)
              setAccess({ project: form.namespace, error: true, pools: [] })
          }),
      250
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [cluster, creating, form.namespace, time])
  const allowed = access?.project === form.namespace ? access.pools : []
  const pool = allowed.find(p => p.name === form.pool && p.enabled)
  const options = pool ? choices(nodes, form.pool) : []
  const blocker =
    !dns.test(form.namespace) || form.namespace.length > 63
      ? '请先填写有效的项目名称'
      : access?.project !== form.namespace
      ? '正在核对项目授权…'
      : access.error
      ? '无法核对项目授权，请刷新重试'
      : !allowed.length
      ? admin && !limited && !pools.length
        ? '尚未创建资源池，请先创建资源池并加入整卡节点'
        : '此项目暂无获授权的资源池，请更换项目或联系管理员'
      : !allowed.some(p => p.enabled)
      ? '已授权资源池均暂停接收新任务'
      : ''
  const chosen = form.node
    ? choices(
        nodes.filter(n => n.hostname === form.node),
        form.pool
      ).find(o => o.id === form.option)
    : null
  const selection = options.find(o => o.id === form.option)
  const option = selection && { ...selection, placement: pool?.placement }
  const limit =
    option && allowed.some(p => p.name === form.pool)
      ? Math.min(
          form.queue ? option.capacity : option.max,
          form.node
            ? (form.queue ? chosen?.capacity : chosen?.max) || 0
            : Infinity,
          pool?.maxCards || Infinity
        )
      : 0
  useEffect(() => {
    let active = true
    setManaged(old => old.filter(m => m.namespace === project))
    setWarning('')
    if (!dns.test(project) || project.length > 63) return undefined
    const timer = setTimeout(async () => {
      const results = await Promise.all(
        ['Job', 'Deployment'].map(async kind => {
          try {
            const url = endpoint(cluster, kind, project)
            const res = await call('get', url, { labelSelector: managedKey })
            return res.items.map(item => ({
              kind,
              object: item,
              url,
              namespace: project,
              deleting: !!item.metadata.deletionTimestamp,
              name: item.metadata.name,
              uid: item.metadata.uid,
              finished: item.metadata.deletionTimestamp
                ? '释放中'
                : item.spec.suspend || item.spec.replicas === 0
                ? '已停止'
                : item.status?.succeeded
                ? '已完成'
                : item.status?.failed
                ? '失败'
                : item.status?.readyReplicas || item.status?.active
                ? '运行中'
                : '等待中',
            }))
          } catch (e) {
            return null
          }
        })
      )
      if (active) {
        setWarning(
          results.includes(null)
            ? '部分工作负载不可见，请检查项目和访问权限。'
            : ''
        )
        setManaged(results.reduce((a, b) => a.concat(b || []), []))
      }
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [cluster, project, time])
  function submit(e) {
    e.preventDefault()
    if (blocker || !option || limit < form.count) return
    run(async () => {
      if (!dns.test(form.namespace) || form.namespace.length > 63)
        throw new Error('项目名称无效')
      const target = await ensurePool(cluster, form.namespace, form.pool)
      if (target.maxCards && form.count > target.maxCards)
        throw new Error('超过资源池单 Pod 卡数上限')
      if (form.kind === 'Deployment' && form.expose && !form.port)
        throw new Error('创建服务需要填写容器端口')
      if ((target.placement || 'balanced') !== (option.placement || 'balanced'))
        throw new Error('资源池策略已变更，请刷新后重新确认')
      const body = workload(form, option)
      if (globals.user?.username) {
        body.spec.template.metadata.annotations = {
          'kubesphere.io/creator': globals.user.username,
        }
      }
      if (body.spec.template.spec.priorityClassName) {
        const supported = await call('get', `${endpoint(cluster)}/priorities`)
        if (
          !supported.items?.includes(body.spec.template.spec.priorityClassName)
        )
          throw new Error(
            '当前集群未安装对应的非抢占优先级，请升级 ps-installer 或选择普通优先级'
          )
      }
      const created = await call(
        'post',
        endpoint(cluster, form.kind, form.namespace),
        body
      )
      setProject(form.namespace)
      setCreating(false)
      copyFrom('')
      setForm({ ...initial, namespace: form.namespace })
      try {
        await publishService(cluster, form, created)
      } catch (err) {
        throw new Error(
          `工作负载已创建，请检查 Service / Ingress，避免重复提交。${err?.message ||
            ''}`
        )
      }
    }, '任务已提交，等待 Kubernetes 调度')
  }
  return (
    <>
      <section>
        <h2>
          <datalist id="compute-projects">
            {projects.map(ns => (
              <option key={ns} value={ns} />
            ))}
          </datalist>
          {creating ? '创建算力任务' : '整卡任务'}
          <button
            className={styles.primary}
            onClick={() => {
              if (source) {
                copyFrom('')
                setForm({ ...initial, namespace: project || initial.namespace })
              } else if (!creating && project && form.namespace !== project)
                setForm({ ...initial, namespace: project })
              setCreating(!creating)
            }}
          >
            {creating ? '收起表单' : '＋ 创建算力任务'}
          </button>
        </h2>
        {creating && (
          <form ref={taskForm} onSubmit={submit}>
            {source && (
              <p role="status">
                从 {source}{' '}
                复制可编辑参数。请填写新名称，核对资源、环境变量和挂载后提交。原任务保持不变。
              </p>
            )}
            <div className={styles.fields}>
              <label>
                工作负载类型
                <select
                  value={form.mode || form.kind}
                  onChange={e =>
                    set({
                      mode: e.target.value,
                      kind: e.target.value === 'Job' ? 'Job' : 'Deployment',
                      expose: false,
                    })
                  }
                >
                  <option value="Job">训练任务 · Job</option>
                  <option value="Deployment">推理服务 · Deployment</option>
                  <option value="Development">开发环境 · Deployment</option>
                </select>
              </label>
              <label>
                项目
                <input
                  required
                  list="compute-projects"
                  readOnly={!!source}
                  aria-label="命名空间"
                  value={form.namespace}
                  onChange={e =>
                    set({
                      namespace: e.target.value,
                      pool: '',
                      option: '',
                      node: '',
                    })
                  }
                />
              </label>
            </div>
            {blocker && (
              <div className={styles.guide} role="status">
                {blocker}
                {admin && <Link to={`${base}/pools`}>管理资源池 →</Link>}
              </div>
            )}
            <fieldset
              className={styles.fields}
              hidden={!!blocker}
              disabled={!!blocker}
            >
              <label>
                任务名称
                <input
                  required
                  aria-label="任务名称"
                  maxLength={52}
                  value={form.name}
                  onChange={e => set({ name: e.target.value })}
                />
              </label>
              <label>
                资源池
                <select
                  required
                  aria-label="资源池"
                  value={pool?.name || ''}
                  onChange={e =>
                    set({
                      pool: e.target.value,
                      option: '',
                      node: '',
                      count: 1,
                    })
                  }
                >
                  <option value="">
                    {access?.project !== form.namespace
                      ? '请填写有效项目'
                      : access.error
                      ? '无法读取项目授权'
                      : allowed.length
                      ? '请选择'
                      : '暂无获授权的资源池'}
                  </option>
                  {allowed
                    .filter(p => p.enabled)
                    .map(p => (
                      <option key={p.name} value={p.name}>
                        {p.title || p.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                设备型号
                <select
                  required
                  aria-label="设备型号"
                  value={option?.id || ''}
                  onChange={e =>
                    set({ option: e.target.value, node: '', count: 1 })
                  }
                >
                  <option value="">请选择</option>
                  {options.map(o => (
                    <option key={o.id} value={o.id}>
                      {o.kind} · {o.model} · 池内可调度估算 {o.free ?? '—'} 卡
                    </option>
                  ))}
                </select>
              </label>
              <label>
                整卡数量
                <input
                  aria-label="整卡数量"
                  required
                  type="number"
                  min="1"
                  step="1"
                  max={limit}
                  value={form.count}
                  onChange={e => set({ count: Number(e.target.value) })}
                />
              </label>
              <label className={styles.wide}>
                {option && form.count > option.max && (
                  <small className={styles.warning}>
                    申请 {form.count} 卡，当前单节点最多可用 {option.max} 卡。
                    {form.queue
                      ? '提交后可能需要排队。'
                      : '请减少卡数或允许排队。'}
                  </small>
                )}
                容器镜像
                <input
                  required
                  aria-label="容器镜像"
                  placeholder="registry.example.com/team/image:tag"
                  value={form.image}
                  onChange={e => set({ image: e.target.value })}
                />
              </label>
              <label className={styles.wide}>
                启动命令（可选）
                <input
                  aria-label="启动命令"
                  placeholder="使用 /bin/sh -c 执行，留空使用镜像默认命令"
                  value={form.command}
                  onChange={e => set({ command: e.target.value })}
                />
              </label>
              {pool && !options.length && (
                <small role="status">
                  当前资源池没有匹配的整卡节点，请检查节点状态和型号。
                </small>
              )}
              <details className={styles.advanced}>
                <summary>高级设置 · 优先级、排队、节点与挂载</summary>
                <div className={styles.fields}>
                  <label>
                    任务优先级
                    <select
                      value={form.priority || 'normal'}
                      onChange={e => set({ priority: e.target.value })}
                    >
                      {Object.entries(priorityNames).map(([v, title]) => (
                        <option key={v} value={v}>
                          {title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <small>
                    放置策略 · {placements[pool?.placement || 'balanced']}
                    。高、低优先级需先安装 PanShu
                    PriorityClass，不抢占运行中任务。
                  </small>
                  <Options {...{ form, set, option, nodes }} />
                </div>
              </details>
            </fieldset>
            {!blocker && (
              <p>
                将提交到项目 <b>{form.namespace || '未选择'}</b> ·{' '}
                {pool?.title || form.pool || '未选择资源池'} ·{' '}
                {option?.model || '未选择型号'} × {form.count}
              </p>
            )}
            <div className={styles.actions}>
              <button
                disabled={!!blocker || busy || !option || limit < form.count}
                className={styles.primary}
              >
                提交任务
              </button>
              <button
                type="button"
                onClick={() => {
                  copyFrom('')
                  setForm({
                    ...initial,
                    namespace: project || initial.namespace,
                  })
                  setCreating(false)
                }}
              >
                取消
              </button>
              <Link to={`${base}/templates`}>使用已有模板 →</Link>
              {!blocker && <SaveTemplate {...{ cluster, form, run, busy }} />}
              {blocker ? null : option ? (
                `单节点当前最多 ${option.max} 卡 · 此次上限 ${limit} 卡 · ${
                  form.queue ? '资源不足时由 Kubernetes 等待调度' : '单副本'
                }`
              ) : admin ? (
                <Link to={`${base}/pools`}>管理资源池</Link>
              ) : (
                <small>请先选择已授权的资源池和设备型号</small>
              )}
            </div>
          </form>
        )}
        <h2>
          {limited ? '授权范围' : '集群范围'} · 正在申请或使用整卡的 Pod ·{' '}
          {visible.length}
          <input
            type="search"
            placeholder="项目、Pod、节点、资源池或状态"
            aria-label="筛选任务"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </h2>
        <table className={styles.taskTable}>
          <thead>
            <tr>
              {[
                '项目',
                'Pod',
                '资源池',
                '节点',
                '资源与卡数',
                '状态与诊断',
                '阶段时长',
                '操作',
              ].map(t => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map(t => (
              <tr key={t.uid}>
                <td title={t.namespace}>{t.namespace}</td>
                <td>
                  <button title={t.name} onClick={() => setDetail(t)}>
                    {t.name}
                  </button>
                  <small>{new Date(t.created).toLocaleString()}</small>
                </td>
                <td title={poolName(t)}>{poolName(t) || '—'}</td>
                <td title={t.node}>{t.node || '待调度'}</td>
                <td>
                  {Object.entries(t.resources).map(([k, v]) => (
                    <div key={k}>
                      {k} × {v}
                    </div>
                  ))}
                </td>
                <td>
                  <b
                    className={
                      t.status === 'Running' ? styles.ready : styles.note
                    }
                    title={t.status}
                  >
                    {taskStatus(t)}
                  </b>
                  {t.timing?.timeout ? (
                    <StartupWarning cluster={cluster} task={t} time={time} />
                  ) : (
                    <small title={t.message}>{t.diagnosis || t.message}</small>
                  )}
                </td>
                <td>
                  {t.timing ? (
                    <>
                      <small>排队 {duration(t.timing.queue)}</small>
                      {t.pending && !t.queued && (
                        <small>
                          <span className={t.timing.timeout ? styles.note : ''}>
                            启动 {duration(t.timing.startup)}
                          </span>
                        </small>
                      )}
                      {t.timing.runtime != null && (
                        <small>运行 {duration(t.timing.runtime)}</small>
                      )}
                    </>
                  ) : t.pending || t.waitingSeconds > 0 ? (
                    duration(t.waitingSeconds)
                  ) : (
                    '—'
                  )}
                </td>
                <td>
                  <div className={styles.actions}>
                    {t.timing?.timeout && (
                      <>
                        <button
                          onClick={() => setDetail({ ...t, tab: '事件' })}
                        >
                          查看事件
                        </button>
                        {t.timing.initContainer && (
                          <button
                            onClick={() => setDetail({ ...t, tab: '日志' })}
                          >
                            初始化日志
                          </button>
                        )}
                      </>
                    )}
                    <Link to={diagnosticPath(cluster, t.namespace, t.name)}>
                      Pod 诊断 →
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && <p>暂无匹配的整卡任务</p>}
      </section>
      {detail && (
        <TaskDetail
          key={detail.uid + detail.tab}
          initialTab={detail.tab}
          task={tasks.find(t => t.uid === detail.uid) || detail}
          {...{ cluster, base, time, nodes }}
          close={() => setDetail(null)}
        />
      )}
      <section>
        <h2>
          由算力中心创建的工作负载
          <input
            list="compute-projects"
            disabled={creating}
            aria-label="查询项目"
            placeholder="选择或输入项目"
            value={project}
            onChange={e => setProject(e.target.value)}
          />
        </h2>
        {warning && <p>{warning}</p>}
        {!project ? (
          <p>选择项目查看和管理工作负载。提交任务后将自动显示对应项目。</p>
        ) : (
          !managed.length && !warning && <p>该项目暂无可见任务</p>
        )}
        {managed.map(m => (
          <div className={styles.member} key={m.uid}>
            <b>{m.name}</b>
            <small>
              {
                m.object.status?.conditions?.find(
                  c => c.status === 'True' && c.type === 'ReplicaFailure'
                )?.message
              }
            </small>
            <span>{m.kind}</span>
            <span>{m.finished}</span>
            <WorkloadHistory item={m} {...{ cluster, time }} open={setDetail} />
            {m.kind === 'Job' && !m.deleting && retryDraft(m.object) && (
              <button disabled={busy || creating} onClick={() => editCopy(m)}>
                {m.finished === '失败' ? '修改后重试' : '复制任务'}
              </button>
            )}
            <Controls item={m} {...{ cluster, busy, run }} />
            <button
              className={styles.danger}
              disabled={busy || m.deleting}
              onClick={async () =>
                (await confirmAction(
                  `确认删除 ${project} 中的 ${m.kind} ${m.name} 及其 Pod？`
                )) &&
                run(
                  () =>
                    call('delete', `${m.url}/${m.name}`, {
                      apiVersion: 'v1',
                      kind: 'DeleteOptions',
                      propagationPolicy: 'Foreground',
                      preconditions: { uid: m.uid },
                    }),
                  '已提交删除请求，Pod 退出后自动释放整卡'
                )
              }
            >
              {m.deleting ? '释放中' : '删除任务'}
            </button>
          </div>
        ))}
      </section>
    </>
  )
}

export default function Scheduling({
  admin,
  projects = [],
  loadPools,
  draft,
  section,
  cluster,
  nodes,
  time,
  refresh,
  base,
  project,
  setProject,
}) {
  const api = endpoint(cluster)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    Promise.all([
      section === 'inventory'
        ? Promise.resolve({ items: [] })
        : (loadPools ? loadPools() : call('get', `${api}/pools`)).catch(err => {
            if (section === 'tasks' && err?.status === 403)
              return { items: [], denied: true }
            throw err
          }),
      section !== 'tasks'
        ? Promise.resolve({ items: [] })
        : call('get', `${api}/tasks`).catch(err => {
            if (section === 'tasks' && err?.status === 403)
              return { items: [], denied: true }
            throw err
          }),
    ])
      .then(([p, t]) => {
        if (active)
          setData({
            pools: [...(p.items || [])].sort(byName),
            tasks: [...(t.items || [])].sort(newest),
            limited: t.denied || p.denied,
          })
      })
      .catch(err => {
        if (active) {
          setData(null)
          setError(
            err?.status === 403
              ? '没有算力管理权限，请联系管理员。'
              : '读取算力资源失败，请刷新重试。'
          )
        }
      })
    return () => {
      active = false
    }
  }, [api, section, time, loadPools])
  async function run(fn, message) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await fn()
      setNotice(message)
      refresh()
    } catch (e) {
      setError(
        e?.status === 403
          ? '没有操作权限，请检查集群或项目权限。'
          : e?.message || '操作失败，请刷新重试'
      )
    } finally {
      setBusy(false)
    }
  }
  const View = { pools: Pools, inventory: Inventory, tasks: Tasks }[section]
  return (
    <div className={styles.schedule}>
      {error && (
        <div className={styles.warning} role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className={styles.notice} role="status">
          {notice}
        </div>
      )}
      {data?.limited && (
        <div className={styles.warning}>
          集群任务或资源池的查看权限受限，可按项目查看已授权的工作负载。
        </div>
      )}
      {data && (
        <View
          {...{
            ...data,
            admin,
            projects,
            draft,
            cluster,
            nodes,
            api,
            run,
            busy,
            base,
            time,
            project,
            setProject,
          }}
        />
      )}
    </div>
  )
}
