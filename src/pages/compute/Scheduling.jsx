import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  available,
  call,
  choices,
  dns,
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
  name: '',
  pool: '',
  option: '',
  image: '',
  count: 1,
  command: '',
}
const status = { Pending: '等待调度', Running: '运行中', Terminating: '释放中' }

function Pools({ pools, nodes, run, api, busy }) {
  const [edit, setEdit] = useState(null)
  const [selected, setSelected] = useState('')
  const [target, setTarget] = useState('')
  const [model, setModel] = useState('')
  const pool = pools.find(p => p.name === selected) || pools[0]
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
      const data = await call(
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
      setSelected(data.name)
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
                  '可用',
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
                return (
                  <tr key={p.name} className={pool === p ? styles.current : ''}>
                    <td>
                      <button onClick={() => setSelected(p.name)}>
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
                    <td>{group.reduce((a, n) => a + available(n), 0)}</td>
                    <td>
                      <div className={styles.actions}>
                        <button onClick={() => setSelected(p.name)}>
                          管理节点
                        </button>
                        <button onClick={() => setEdit(p)}>编辑</button>
                        <button
                          disabled={busy || !!group.length}
                          onClick={async () =>
                            (await confirmAction(
                              `确认删除空资源池 ${p.name}？`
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
        <section>
          <h2>{pool.title || pool.name} · 节点管理</h2>
          <div className={styles.fields}>
            <label>
              选择节点
              <select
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
                maxLength={63}
                value={model}
                placeholder="例如 GRID-T4-4Q"
                onChange={e => setModel(e.target.value)}
              />
            </label>
            <button
              className={styles.primary}
              disabled={busy || !node || !model}
              onClick={() =>
                run(async () => {
                  await call('put', `${path}/nodes/${target}`, { model })
                  setTarget('')
                  setModel('')
                }, '节点已加入资源池')
              }
            >
              加入资源池
            </button>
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
                {n.state} · 可用 {available(n)} 卡
              </span>
              <button
                disabled={busy}
                onClick={async () =>
                  (await confirmAction(`确认移出节点 ${n.name}？`)) &&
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

function Inventory({ nodes, tasks, base }) {
  return (
    <section>
      <h2>
        设备管理<Link to={`${base}/pools`}>管理资源池 →</Link>
      </h2>
      <table>
        <thead>
          <tr>
            {[
              '设备 / UUID',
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
          {nodes.map(n => {
            const list = n.cards.length
              ? n.cards
              : [{ id: n.name, name: '未采集' }]
            return list.map(c => {
              const resource = wholeResource(n)
              const exact =
                resource?.allocatable === 1 &&
                list.length === 1 &&
                !c.partition &&
                resource.kind === c.kind
              const jobs = tasks.filter(
                t =>
                  t.node === n.name &&
                  (!c.kind ||
                    Object.keys(t.resources).some(k =>
                      k.startsWith(c.kind === 'GPU' ? 'nvidia.' : 'huawei.')
                    ))
              )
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
                    <small>{c.uuid}</small>
                  </td>
                  <td>
                    {n.name}
                    <small>{n.state}</small>
                  </td>
                  <td>{n.pool || '未入池'}</td>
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
                    {exact
                      ? resource.allocated
                        ? '已分配'
                        : '未分配'
                      : resource
                      ? `节点已分配 ${resource.allocated} / ${resource.allocatable}`
                      : '无整卡数据'}
                  </td>
                  <td>
                    {!exact && jobs.length > 0 && (
                      <small>节点级，未绑定具体卡号</small>
                    )}
                    {jobs.length
                      ? jobs.map(j => (
                          <div key={`${j.namespace}/${j.name}`}>
                            {j.namespace} / {j.name}
                          </div>
                        ))
                      : '—'}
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
function Tasks({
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
  })
  const [search, setSearch] = useState('')
  const visible = tasks.filter(t =>
    [t.name, t.node, t.namespace, t.pool, status[t.status], t.status]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  )
  const [detail, setDetail] = useState(null)
  const [creating, setCreating] = useState(false)
  const [managed, setManaged] = useState([])
  const [warning, setWarning] = useState('')
  const set = patch => setForm({ ...form, ...patch })
  const pool = pools.find(p => p.name === form.pool && p.enabled)
  const options = pool ? choices(nodes, form.pool) : []
  const [access, setAccess] = useState(null)
  useEffect(() => {
    if (!creating || !dns.test(form.namespace) || form.namespace.length > 63)
      return undefined
    let active = true
    const timer = setTimeout(
      () =>
        call('get', `${endpoint(cluster)}/pools`, { project: form.namespace })
          .then(result => {
            if (active)
              setAccess({ project: form.namespace, pools: result.items })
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
  const chosen = form.node
    ? choices(
        nodes.filter(n => n.hostname === form.node),
        form.pool
      ).find(o => o.id === form.option)
    : null
  const option = options.find(o => o.id === form.option)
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
    run(async () => {
      if (!dns.test(form.namespace) || form.namespace.length > 63)
        throw new Error('项目名称无效')
      const target = await ensurePool(cluster, form.namespace, form.pool)
      if (target.maxCards && form.count > target.maxCards)
        throw new Error('超过资源池单 Pod 卡数上限')
      if (form.kind === 'Deployment' && form.expose && !form.port)
        throw new Error('创建服务需要填写容器端口')
      const body = workload(form, option)
      const created = await call(
        'post',
        endpoint(cluster, form.kind, form.namespace),
        body
      )
      setProject(form.namespace)
      setCreating(false)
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
          {creating ? '创建算力任务' : '整卡任务'}
          <button
            className={styles.primary}
            onClick={() => {
              set({ namespace: project || form.namespace })
              setCreating(!creating)
            }}
          >
            {creating ? '收起表单' : '＋ 创建工作负载'}
          </button>
        </h2>
        {creating && (
          <form onSubmit={submit}>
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
                项目（命名空间）
                <input
                  required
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
                      {o.kind} · {o.model} · 可用 {o.free} 卡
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
              <Options {...{ form, set, option, nodes }} />
            </div>
            <div className={styles.actions}>
              <button
                disabled={busy || !option || limit < form.count}
                className={styles.primary}
              >
                提交任务
              </button>
              <button type="button" onClick={() => setCreating(false)}>
                取消
              </button>
              {option ? (
                `单节点当前最多 ${option.max} 卡 · 此次上限 ${limit} 卡 · ${
                  form.queue ? '资源不足时由 Kubernetes 等待调度' : '单副本'
                }`
              ) : (
                <Link to={`${base}/pools`}>管理资源池</Link>
              )}
            </div>
          </form>
        )}
        <h2>
          正在申请或使用整卡的 Pod · {visible.length}
          <input
            type="search"
            placeholder="项目、Pod、节点、资源池或状态"
            aria-label="筛选任务"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </h2>
        <table>
          <thead>
            <tr>
              {['项目', 'Pod', '资源池', '节点', '资源与卡数', '状态'].map(
                t => (
                  <th key={t}>{t}</th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map(t => (
              <tr key={`${t.namespace}/${t.name}`}>
                <td>{t.namespace}</td>
                <td>
                  <button onClick={() => setDetail(t)}>{t.name}</button>
                  <small>{new Date(t.created).toLocaleString()}</small>
                </td>
                <td>
                  {t.pool || nodes.find(n => n.name === t.node)?.pool || '—'}
                </td>
                <td>{t.node || '待调度'}</td>
                <td>
                  {Object.entries(t.resources).map(([k, v]) => (
                    <div key={k}>
                      {k} × {v}
                    </div>
                  ))}
                </td>
                <td>
                  {status[t.status] || t.status}
                  <small>{t.diagnosis}</small>
                  <small>{t.message}</small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && <p>暂无匹配的整卡任务</p>}
      </section>
      {detail && (
        <TaskDetail
          key={detail.uid}
          task={tasks.find(t => t.uid === detail.uid) || detail}
          {...{ cluster, base, time, nodes }}
          close={() => setDetail(null)}
        />
      )}
      <section>
        <h2>
          由算力中心创建的工作负载
          <input
            aria-label="查询项目"
            placeholder="输入项目名称"
            value={project}
            onChange={e => setProject(e.target.value)}
          />
        </h2>
        {warning && <p>{warning}</p>}
        {!project ? (
          <p>输入项目名称查看和删除工作负载。提交任务后将自动显示对应项目。</p>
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
            <Controls item={m} {...{ cluster, busy, run }} />
            <button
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
      call('get', `${api}/pools`),
      section === 'pools'
        ? Promise.resolve({ items: [] })
        : call('get', `${api}/tasks`).catch(err => {
            if (section === 'tasks' && err?.status === 403)
              return { items: [], denied: true }
            throw err
          }),
    ])
      .then(([p, t]) => {
        if (active)
          setData({ pools: p.items, tasks: t.items, limited: t.denied })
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
  }, [api, section, time])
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
          无权查看集群所有任务，可在下方按项目查看授权的工作负载。
        </div>
      )}
      {data && (
        <View
          {...{
            ...data,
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
