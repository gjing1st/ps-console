import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { paused } from './refresh'
import { call, core } from './schedule'
import DeviceSelect from './DeviceSelect'
import { useData, fail } from './aiData'
import confirmAction from './confirmAction'
import styles from './index.scss'

const label = 'compute.panshu.io/workspace'
const tools = { jupyterlab: 'JupyterLab', 'code-server': 'VS Code Web' }
const phases = {
  Starting: '启动中',
  Ready: '运行中',
  Stopping: '关机中',
  Stopped: '已关机',
  Error: '异常',
}
const name = o => o.metadata.name
const deadline = hours =>
  hours ? new Date(Date.now() + hours * 3600000).toISOString() : undefined

function Connect({ instance, path, ns }) {
  const [error, setError] = useState('')
  const target = `dev-${name(instance)}`
  const endpoint = /^https:\/\/[a-z0-9.-]+$/.test(instance.status.endpoint)
    ? instance.status.endpoint
    : ''
  async function copy() {
    try {
      const secret = await call('get', `${path}/secrets/${target}`)
      if (
        !secret.metadata.ownerReferences?.some(
          ref => ref.uid === instance.metadata.uid && ref.controller
        )
      )
        throw new Error('实例凭据不匹配')
      await navigator.clipboard.writeText(atob(secret.data.password))
      setError('已复制，请粘贴到登录页')
    } catch (e) {
      setError('请检查 Secret 读取权限，或用下方命令获取凭据')
    }
  }
  return (
    <details>
      <summary>连接方式</summary>
      {!endpoint && (
        <>
          <p>先在本机终端执行端口转发，保持终端开启。</p>
          <code>
            kubectl -n {ns} port-forward svc/{target} 8888:8888
          </code>
        </>
      )}
      <div className={styles.actions}>
        <button onClick={copy}>复制登录凭据</button>
        <a
          href={endpoint || 'http://127.0.0.1:8888'}
          target="_blank"
          rel="noopener noreferrer"
        >
          打开 {tools[instance.spec.tool]} ↗
        </a>
      </div>
      <small>
        {error || 'JupyterLab 使用令牌登录，VS Code Web 使用密码登录。'}
      </small>
      <code>
        kubectl -n {ns} get secret {target} -o jsonpath='{'{.data.password}'}' |
        base64 -d
      </code>
    </details>
  )
}

export default function Studio({
  section,
  ns,
  cluster,
  base,
  nodes,
  time,
  reload,
  images,
  defaults,
  requestCapacity,
  root,
}) {
  const volumes = section === 'workspaces'
  const path = core(cluster, ns)
  const pvcs = `${path}/persistentvolumeclaims`
  const api = `${root}/developmentinstances`
  const jobs = useData(api, time)
  const disks = useData(
    `${pvcs}?labelSelector=${encodeURIComponent(`${label}=true`)}`,
    time
  )
  const [recent, update] = useState({})
  const instances = (jobs.data?.items || []).map(item => {
    const fetched = recent[item.metadata.uid]
    return fetched && fetched.source === item ? fetched.value : item
  })
  const claims = disks.data?.items || []
  const [draft, set] = useState(null)
  const [tracked, track] = useState('')
  const wantsCard = draft?.cards > 0
  useEffect(() => {
    if (requestCapacity) requestCapacity(wantsCard ? section : '')
  }, [wantsCard, requestCapacity, section])
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const pools = useData(
    draft?.cards > 0 &&
      `kapis${
        globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
      }/compute.panshu.io/v1alpha1/pools?project=${ns}`,
    time
  )
  const available = claims.filter(
    c =>
      !c.metadata.deletionTimestamp &&
      c.status?.phase !== 'Lost' &&
      !instances.some(i => i.spec.claim === name(c))
  )
  useEffect(() => {
    if (!tracked || volumes || draft || !jobs.data) return undefined
    let live = true
    let timer
    let attempts = 0
    let pending = jobs.data.items.filter(
      item =>
        name(item) === tracked &&
        (item.status?.observedGeneration !== item.metadata.generation ||
          ['Starting', 'Stopping'].includes(item.status?.phase))
    )
    async function poll() {
      if (!paused()) {
        attempts += 1
        const next = []
        for (const item of pending) {
          if (!live) return
          try {
            const value = await call('get', `${api}/${name(item)}`)
            if (
              live &&
              value?.metadata &&
              value.metadata.uid === item.metadata.uid
            ) {
              update(prev => ({
                ...prev,
                [item.metadata.uid]: { source: item, value },
              }))
              if (
                value.status?.observedGeneration !==
                  value.metadata.generation ||
                ['Starting', 'Stopping'].includes(value.status?.phase)
              )
                next.push(item)
            }
          } catch (e) {
            if (e?.status !== 404 && e?.status !== 403) next.push(item)
          }
        }
        pending = next
      }
      if (live && pending.length && attempts < 40)
        timer = setTimeout(poll, 15000)
    }
    if (pending.length) timer = setTimeout(poll, 15000)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [jobs.data, api, volumes, draft, tracked])
  const issue = error || jobs.error || disks.error || pools.error
  async function perform(method, url, data) {
    wait(true)
    warn('')
    try {
      await call(method, url, data)
      if (!volumes)
        track(
          method === 'delete' ? '' : data.metadata?.name || url.split('/').pop()
        )
      set(null)
      reload()
    } catch (e) {
      warn(fail(e))
    } finally {
      wait(false)
    }
  }
  async function remove(o) {
    if (
      !(await confirmAction(
        volumes
          ? `永久删除工作空间 ${name(o)} 及其文件？`
          : `删除实例 ${name(o)}？将释放算力，保留工作空间。`
      ))
    )
      return
    perform('delete', `${volumes ? pvcs : api}/${name(o)}`, {
      kind: 'DeleteOptions',
      apiVersion: 'v1',
      preconditions: {
        uid: o.metadata.uid,
        resourceVersion: o.metadata.resourceVersion,
      },
    })
  }
  function change(o, spec) {
    perform('patch', `${api}/${name(o)}`, {
      metadata: { resourceVersion: o.metadata.resourceVersion },
      spec,
    })
  }
  function submit(e) {
    e.preventDefault()
    const metadata = { name: draft.id, namespace: ns }
    if (volumes) {
      metadata.labels = { [label]: 'true' }
      return perform('post', pvcs, {
        apiVersion: 'v1',
        kind: 'PersistentVolumeClaim',
        metadata,
        spec: {
          accessModes: ['ReadWriteOnce'],
          resources: { requests: { storage: `${draft.size}Gi` } },
          storageClassName: draft.sc || undefined,
        },
      })
    }
    if (draft.original) {
      const { original, tool, cpu, memory, cards, pool, gpu, hours } = draft
      const current = instances.find(
        i => i.metadata.uid === original.metadata.uid
      )
      if (
        !current ||
        current.status?.phase !== 'Stopped' ||
        current.metadata.generation !== original.metadata.generation
      )
        return warn('实例已变更，请重新选择')
      return change(current, {
        tool,
        cpu,
        memory,
        cards,
        pool: cards ? pool : null,
        resource: cards ? draft.resource || 'nvidia.com/gpu' : null,
        gpu: cards && gpu ? gpu : null,
        replicas: 1,
        stopAt: deadline(hours) || null,
      })
    }
    const disk = available.find(v => name(v) === draft.claim)
    if (!disk) return warn('工作空间已被使用或不存在')
    const { claim, tool, cpu, memory, cards, pool, gpu, hours } = draft
    metadata.annotations = { 'kubesphere.io/creator': globals.user?.username }
    return perform('post', api, {
      apiVersion: 'compute.panshu.io/v1alpha1',
      kind: 'DevelopmentInstance',
      metadata,
      spec: {
        claim,
        claimUID: disk.metadata.uid,
        tool,
        cpu,
        memory,
        cards,
        replicas: 1,
        ...(cards
          ? { pool, gpu: gpu || undefined, resource: draft.resource }
          : {}),
        stopAt: deadline(hours),
      },
    })
  }
  function field(k, title, options, max) {
    const props = {
      value: draft[k] ?? '',
      required: k !== 'sc',
      onChange: e =>
        set({
          ...draft,
          [k]: max ? Number(e.target.value) : e.target.value,
          ...(k === 'pool' ? { gpu: '', resource: undefined } : {}),
        }),
    }
    return (
      <label>
        {title}
        {options ? (
          <select {...props}>
            <option value="">请选择</option>
            {options.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        ) : max ? (
          <input
            {...props}
            type="number"
            min={['cards', 'hours'].includes(k) ? 0 : 1}
            max={max}
          />
        ) : (
          <input
            {...props}
            maxLength={k === 'id' ? 40 : 253}
            pattern={k === 'id' ? '[a-z0-9]([a-z0-9\\-]*[a-z0-9])?' : undefined}
            placeholder={
              k === 'id' ? '小写字母、数字和连字符' : '留空使用默认存储类'
            }
          />
        )}
      </label>
    )
  }
  const rows = volumes ? claims : instances
  const create = volumes ? '创建工作空间' : '创建实例'
  return (
    <section>
      <h2>
        <span>
          {volumes ? '工作空间' : '开发实例'} · {rows.length}
        </span>
        <button
          disabled={
            busy || !jobs.data || !disks.data || (!volumes && !available.length)
          }
          className={styles.primary}
          onClick={() =>
            set({
              id: '',
              size: defaults?.size || 20,
              sc: defaults?.storageClass || '',
              tool: Object.keys(images)[0],
              cpu: 2,
              memory: 4,
              cards: 0,
              hours: 0,
              claim: available[0]?.metadata.name,
            })
          }
        >
          ＋ {create}
        </button>
      </h2>
      <p>
        {volumes
          ? '项目内共享管理。仅 /workspace 下的文件持久保存，等待绑定的卷会在实例调度时申请存储。'
          : '关机后释放算力，仅保留 /workspace 文件。'}{' '}
        <Link to={base + (volumes ? '/instances' : '/workspaces')}>
          {volumes ? '前往开发实例' : '管理工作空间'} →
        </Link>
      </p>
      {!volumes &&
        jobs.data &&
        disks.data &&
        !instances.length &&
        !issue &&
        !draft && (
          <div className={styles.welcome}>
            <h3>创建您的第一个开发实例</h3>
            <p>
              选择开发工具，按需申请 CPU、内存和加速卡。
              {!available.length && '请先创建一个可用的工作空间。'}
            </p>
            {!available.length && (
              <Link to={`${base}/workspaces`}>创建工作空间 →</Link>
            )}
          </div>
        )}
      {issue && (
        <div role="alert" className={styles.warning}>
          {issue}
        </div>
      )}
      {draft && (
        <form className={styles.fields} onSubmit={submit}>
          {draft.original ? (
            <b>
              调整并开机 · {draft.id} · 工作空间 {draft.claim}
            </b>
          ) : (
            field('id', '名称')
          )}
          {volumes ? (
            <>
              {field('size', '容量（GiB）', null, 65536)}
              {field('sc', '存储类（可选）')}
            </>
          ) : (
            <>
              {field(
                'tool',
                '开发环境',
                Object.keys(images).map(x => [x, tools[x]])
              )}
              {!draft.original &&
                field(
                  'claim',
                  '工作空间',
                  available.map(o => [name(o), name(o)])
                )}
              {field('cpu', 'CPU 核数', null, 256)}
              {field('memory', '内存（GiB）', null, 4096)}
              {field('hours', '自动关机（小时，0 为不限）', null, 720)}
              {field('cards', '整卡数量（0 为 CPU）', null, 16)}
              {draft.cards > 0 && (
                <>
                  {field(
                    'pool',
                    '资源池',
                    (pools.data?.items || [])
                      .filter(o => o.enabled)
                      .map(o => [o.name, o.title || o.name])
                  )}
                  <DeviceSelect
                    nodes={nodes}
                    spec={draft}
                    allowAny
                    onChange={device => set({ ...draft, ...device })}
                  />
                </>
              )}
              <small className={styles.wide}>
                镜像 {images[draft.tool]} · GPU 开发需要 CUDA，昇腾 NPU
                开发需要匹配的 CANN 镜像。
              </small>
            </>
          )}
          <div className={styles.actions}>
            <button disabled={busy} className={styles.primary}>
              {draft.original ? '应用并开机' : create}
            </button>
            <button type="button" onClick={() => set(null)}>
              取消
            </button>
          </div>
        </form>
      )}
      <table>
        <thead>
          <tr>
            {(volumes
              ? ['工作空间', '容量', '存储类', '绑定状态', '关联实例', '操作']
              : ['开发实例', '规格', '工作空间', '状态', '操作']
            ).map(h => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(o => {
            const d = o.spec
            const used = instances.filter(i => i.spec.claim === name(o))
            const state =
              o.status?.observedGeneration === o.metadata.generation
                ? o.status?.phase
                : null
            const stopped = state === 'Stopped'
            return (
              <tr key={o.metadata.uid}>
                <td>
                  <b>{name(o)}</b>
                  {!volumes && <small>{tools[d.tool]}</small>}
                </td>
                {volumes ? (
                  <>
                    <td>{d.resources.requests.storage}</td>
                    <td>{d.storageClassName || '默认'}</td>
                    <td>
                      {o.metadata.deletionTimestamp
                        ? '删除中'
                        : o.status?.phase === 'Lost'
                        ? '卷丢失'
                        : o.status?.phase === 'Bound'
                        ? '已绑定'
                        : '等待绑定'}
                    </td>
                    <td>{used.map(name).join(', ') || '—'}</td>
                  </>
                ) : (
                  <>
                    <td>
                      {d.cpu} 核 · {d.memory} GiB
                      <small>
                        {d.cards
                          ? `${d.pool} · ${d.gpu ||
                              (d.resource === 'huawei.com/npu'
                                ? 'NPU'
                                : 'GPU')} × ${d.cards}`
                          : 'CPU'}
                      </small>
                    </td>
                    <td>{d.claim}</td>
                    <td>
                      <b
                        className={
                          state === 'Ready' ? styles.ready : styles.note
                        }
                      >
                        {phases[state] || '同步中'}
                      </b>
                      <small>{o.status?.message}</small>
                      {d.stopAt && !stopped && (
                        <small>
                          关机时间 {new Date(d.stopAt).toLocaleString()}
                        </small>
                      )}
                    </td>
                  </>
                )}
                <td>
                  <div className={styles.actions}>
                    {!volumes && (
                      <>
                        <button
                          disabled={busy || !state || state === 'Stopping'}
                          onClick={() =>
                            change(
                              o,
                              stopped
                                ? { replicas: 1, stopAt: null }
                                : { replicas: 0 }
                            )
                          }
                        >
                          {stopped ? '开机' : '关机'}
                        </button>
                        {stopped && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              set({ ...d, id: name(o), original: o, hours: 0 })
                            }
                          >
                            调整配置
                          </button>
                        )}
                        {state === 'Ready' && (
                          <button
                            disabled={busy}
                            onClick={async () => {
                              if (
                                await confirmAction(
                                  '重启实例？未保存的运行状态将丢失。'
                                )
                              )
                                change(o, { restart: String(Date.now()) })
                            }}
                          >
                            重启
                          </button>
                        )}
                      </>
                    )}
                    <button
                      className={styles.danger}
                      disabled={
                        busy || (volumes && (!jobs.data || !!used.length))
                      }
                      onClick={() => remove(o)}
                    >
                      删除
                    </button>
                  </div>
                  {!volumes && state === 'Ready' && (
                    <Connect instance={o} ns={ns} path={path} />
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!rows.length && !issue && (
        <div className={styles.empty}>
          {!jobs.data || !disks.data
            ? '正在读取…'
            : volumes
            ? '暂无工作空间，请先创建存储卷。'
            : available.length
            ? '暂无实例，选择开发环境开始。'
            : '请先创建可用的工作空间。'}
        </div>
      )}
    </section>
  )
}
