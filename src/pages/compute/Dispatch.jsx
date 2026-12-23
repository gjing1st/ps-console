import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { byName } from './refresh'
import { call, endpoint, core, dns } from './schedule'
import { duration } from './insights'
import { diagnosticPath } from '../operations/model'
import confirmAction from './confirmAction'
import styles from './index.scss'

export const placements = {
  balanced: '默认调度',
  pack: '集中放置',
  spread: '分散放置',
}
export const priorityNames = { high: '高', normal: '普通', low: '低' }
export function useList(api, time, labelSelector, load) {
  const [result, set] = useState({})
  useEffect(() => {
    if (!api) return undefined
    let active = true
    const query = load
      ? load()
      : call('get', api, labelSelector ? { labelSelector } : {})
    query
      .then(data => {
        if (active) set({ api, items: [...(data.items || [])].sort(byName) })
      })
      .catch(e => {
        if (active)
          set({ api, error: e?.message || '读取失败，请检查访问权限' })
      })
    return () => {
      active = false
    }
  }, [api, time, labelSelector, load])
  return result.api === api ? result : {}
}
function Header({ columns }) {
  return (
    <thead>
      <tr>
        {columns.map(c => (
          <th key={c}>{c}</th>
        ))}
      </tr>
    </thead>
  )
}

export function Queue({ cluster, time, base }) {
  const { items, error } = useList(`${endpoint(cluster)}/tasks`, time)
  const [filter, set] = useState('')
  if (!items) return <section>{error || '正在读取队列…'}</section>
  const rows = items
    .filter(
      t =>
        t.queued &&
        [t.name, t.namespace, t.pool].join(' ').includes(filter.trim())
    )
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        Date.parse(a.created) - Date.parse(b.created) ||
        byName(a, b)
    )
  return (
    <section>
      <h2>
        待调度整卡 Pod · {rows.length}
        <input
          type="search"
          placeholder="项目、Pod 或资源池"
          value={filter}
          onChange={e => set(e.target.value)}
        />
        <Link to={`${base}/tasks`}>算力任务 →</Link>
      </h2>
      <small>
        按 Kubernetes 优先级、创建时间排序，仅显示尚未绑定节点的
        Pod。资源约束、调度退避会影响真实启动顺序。已绑定的初始化任务请到算力任务查看。
      </small>
      <table>
        <Header
          columns={[
            '项目 / Pod',
            '资源池',
            '优先级',
            '请求',
            '等待时间',
            '等待原因',
            '操作',
          ]}
        />
        <tbody>
          {rows.map(t => (
            <tr key={t.uid}>
              <td>
                {t.namespace}
                <small>{t.name}</small>
              </td>
              <td>{t.pool || '未指定'}</td>
              <td>
                {priorityNames[
                  t.priorityClass?.replace('panshu-compute-', '')
                ] ||
                  t.priorityClass ||
                  '普通'}
                <small>{t.priority}</small>
              </td>
              <td>
                {Object.entries(t.resources).map(([k, v]) => (
                  <div key={k}>
                    {k} × {v}
                  </div>
                ))}
              </td>
              <td>{duration(t.waitingSeconds)}</td>
              <td title={t.message}>
                {t.diagnosis || t.message || '等待调度器'}
              </td>
              <td>
                <Link to={diagnosticPath(cluster, t.namespace, t.name)}>
                  诊断 →
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>没有匹配的待调度任务</p>}
    </section>
  )
}

export function Policies({ cluster, time, refresh, pools }) {
  const api = `${endpoint(cluster)}/pools`
  const { items, error } = useList(api, time, undefined, pools)
  const [msg, notify] = useState('')
  const [busy, set] = useState(false)
  async function change(p, placement) {
    if (
      !(await confirmAction(
        `将「${p.title || p.name}」的新任务策略调整为${
          placements[placement]
        }？已有任务不迁移。`
      ))
    )
      return
    set(true)
    try {
      await call('put', `${api}/${p.name}`, { ...p, placement })
      notify('策略已保存')
      refresh()
    } catch (e) {
      notify(e?.message || '策略保存失败')
    } finally {
      set(false)
    }
  }
  return (
    <section className={styles.schedule}>
      <h2>资源池放置策略</h2>
      <small>
        集中放置优先选择已有同池任务的节点，分散放置优先选择其他节点。两者都是调度偏好，仍需满足设备、配额和节点限制。默认调度不附加偏好。
      </small>
      <table>
        <Header columns={['资源池', '新建任务', '单 Pod 限制', '调度偏好']} />
        <tbody>
          {items?.map(p => (
            <tr key={p.name}>
              <td>
                {p.title || p.name}
                <small>{p.name}</small>
              </td>
              <td>{p.enabled ? '允许' : '已暂停'}</td>
              <td>{p.maxCards || '不限'}</td>
              <td>
                <div
                  role="group"
                  aria-label={`${p.title || p.name}调度偏好`}
                  className={styles.segment}
                >
                  {Object.entries(placements).map(([k, label]) => (
                    <button
                      key={k}
                      aria-pressed={(p.placement || 'balanced') === k}
                      disabled={busy}
                      onClick={() =>
                        (p.placement || 'balanced') !== k && change(p, k)
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p role="status">
        {error || msg || (items?.length === 0 ? '请先创建资源池' : '')}
      </p>
    </section>
  )
}

const marker = 'compute.panshu.io/template'
const prefix = 'ps-template-'
export function templateFields(form) {
  const data = {}
  for (const k of [
    'image',
    'command',
    'mode',
    'kind',
    'pool',
    'option',
    'cpu',
    'memory',
    'shm',
    'port',
    'deadline',
    'pullPolicy',
    'priority',
    'directory',
  ]) {
    if (typeof form[k] === 'string') data[k] = form[k]
  }
  if (
    !['Job', 'Deployment'].includes(data.kind) ||
    !data.image?.trim() ||
    !Number.isInteger(form.count) ||
    form.count < 1
  )
    throw new Error('请检查模板镜像、类型和卡数')
  return {
    ...data,
    count: form.count,
    queue: !!form.queue,
    command: data.command || '',
  }
}
export function SaveTemplate({ cluster, form, run, busy }) {
  async function save() {
    if (
      !dns.test(form.namespace) ||
      form.namespace.length > 63 ||
      !dns.test(form.name) ||
      form.name.length > 52
    )
      throw new Error('请先填写项目与任务名称')
    const data = templateFields(form)
    await call('post', `${core(cluster, form.namespace)}/configmaps`, {
      kind: 'ConfigMap',
      apiVersion: 'v1',
      metadata: { name: prefix + form.name, labels: { [marker]: 'true' } },
      data: { spec: JSON.stringify(data) },
    })
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        if (
          await confirmAction(
            '以任务名保存项目模板？镜像和启动命令会明文存入项目 ConfigMap，请勿包含密钥。环境变量、凭据和挂载不保存。'
          )
        )
          run(save, `模板已保存至项目 ${form.namespace}`)
      }}
    >
      保存为模板
    </button>
  )
}
export function Templates({
  cluster,
  base,
  project,
  setProject,
  history,
  time,
}) {
  const [ns, set] = useState(project || 'default')
  const [tick, reload] = useState(0)
  const [msg, notify] = useState('')
  const api =
    dns.test(ns) && ns.length <= 63 ? `${core(cluster, ns)}/configmaps` : ''
  const { items, error } = useList(
    api,
    `${Number(time)}:${tick}`,
    `${marker}=true`
  )
  const rows = (items || []).filter(c => c.metadata.name.startsWith(prefix))
  async function remove(c) {
    if (!(await confirmAction(`删除项目 ${ns} 的模板 ${c.metadata.name}？`)))
      return
    try {
      await call('delete', `${api}/${c.metadata.name}`, {
        preconditions: {
          uid: c.metadata.uid,
          resourceVersion: c.metadata.resourceVersion,
        },
      })
      reload(tick + 1)
      notify('已删除模板')
    } catch (e) {
      notify(e?.message || '删除失败')
    }
  }
  return (
    <section className={styles.schedule}>
      <h2>
        项目任务模板
        <input
          aria-label="模板项目"
          value={ns}
          onChange={e => {
            set(e.target.value)
            notify('')
          }}
        />
        <Link to={`${base}/tasks`}>创建工作负载 →</Link>
      </h2>
      <small>
        在创建工作负载时可保存模板。使用后请确认镜像、命令和配额，并按需重新填写环境变量、凭据与挂载。
      </small>
      <table>
        <Header columns={['名称', '类型', '镜像', '资源池', '卡数', '操作']} />
        <tbody>
          {rows.map(c => {
            let data
            try {
              data = templateFields(JSON.parse(c.data.spec))
            } catch (e) {
              data = null
            }
            return (
              <tr key={c.metadata.uid}>
                <td>{c.metadata.name.slice(prefix.length)}</td>
                <td>{data?.kind || '模板异常'}</td>
                <td>{data?.image}</td>
                <td>{data?.pool}</td>
                <td>{data?.count}</td>
                <td>
                  <button
                    disabled={!data}
                    onClick={() => {
                      setProject(ns)
                      history.push(`${base}/tasks`, {
                        draft: {
                          ...data,
                          namespace: ns,
                          name: `${c.metadata.name.slice(
                            prefix.length,
                            prefix.length + 40
                          )}-${Date.now().toString(36)}`,
                        },
                      })
                    }}
                  >
                    使用模板
                  </button>
                  <button className={styles.danger} onClick={() => remove(c)}>
                    删除
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p>
        {!api
          ? '请填写有效项目'
          : error || msg || (items && !rows.length ? '该项目暂无模板' : '')}
      </p>
    </section>
  )
}
