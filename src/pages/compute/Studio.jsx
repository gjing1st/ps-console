import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { paused } from './refresh'
import { profilesFor, devices } from './Catalog'
import { call, core, choices } from './schedule'
import DeviceSelect from './DeviceSelect'
import { useData, fail } from './aiData'
import confirmAction from './confirmAction'
import styles from './index.scss'

const label = 'compute.panshu.io/workspace'
const tools = { jupyterlab: 'JupyterLab', 'code-server': 'VS Code Web' }
export const stages = {
  Starting: '启动中',
  Ready: '运行中',
  Stopping: '关机中',
  Stopped: '已关机',
  Error: '异常',
}
const name = o => o.metadata.name
const deadline = hours =>
  hours ? new Date(Date.now() + hours * 3600000).toISOString() : undefined

function Connect({ instance, path, ns, cluster }) {
  const [error, setError] = useState('')
  const target = `dev-${name(instance)}`
  const endpoint = /^https:\/\/[a-z0-9.-]+$/.test(instance.status.endpoint)
    ? instance.status.endpoint
    : ''
  if (instance.status.access === 'portal') {
    const open = async () => {
      setError('')
      const targetWindow = window.open('about:blank', '_blank')
      if (!targetWindow) return setError('请允许浏览器打开新窗口')
      try {
        targetWindow.opener = null
        const prefix = globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
        const result = await call(
          'post',
          `kapis${prefix}/ai.panshu.io/v1alpha1/namespaces/${ns}/sessions/${name(
            instance
          )}?uid=${instance.metadata.uid}`,
          {}
        )
        if (
          !endpoint ||
          result.endpoint !== endpoint ||
          !result.ticket ||
          new URL(endpoint).hostname === window.location.hostname
        )
          throw new Error('请配置隔离的开发域名')
        const doc = targetWindow.document
        const form = doc.createElement('form')
        form.method = 'post'
        form.action = `${endpoint}/_ps/open`
        const input = doc.createElement('input')
        input.type = 'hidden'
        input.name = 'ticket'
        input.value = result.ticket
        form.appendChild(input)
        doc.body.appendChild(form)
        form.submit()
      } catch (e) {
        targetWindow.close()
        setError(fail(e))
      }
    }
    return (
      <>
        <button className={styles.primary} onClick={open}>
          打开 {tools[instance.spec.tool]} ↗
        </button>
        {error && <small role="alert">{error}</small>}
      </>
    )
  }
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
  launch,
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
  const profiles = profilesFor(defaults || {}, ns)
  const chosen = profiles.find(t => t.id === draft?.profile)
  const wantsCard = draft?.cards > 0
  const pools = useData(
    draft?.cards > 0 &&
      `kapis${
        globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
      }/compute.panshu.io/v1alpha1/pools?project=${ns}${
        chosen ? '&studio=true' : ''
      }`,
    time
  )
  const options = chosen
    ? (pools.data?.options || []).filter(
        x =>
          x.pool === draft.pool &&
          (chosen.im.arch === 'multi' || chosen.im.arch === x.arch) &&
          x.resource ===
            (chosen.im.device === 'gpu'
              ? 'nvidia.com/gpu'
              : 'huawei.com/npu') &&
          (!chosen.model || chosen.model === x.model)
      )
    : choices(nodes || [], draft?.pool)
  const best = options
    .filter(x => !draft?.gpu || x.model === draft.gpu)
    .sort((a, b) => b.max - a.max)[0]
  const insufficient = wantsCard && chosen && (!best || best.max < draft.cards)
  function applyProfile(t, prev) {
    return {
      ...prev,
      profile: t.id,
      tool: t.im.tool,
      cpu: t.cpu,
      memory: t.memory,
      cards: t.cards,
      hours: t.hours,
      size: t.size,
      pool: t.pool || '',
      gpu: t.model || '',
      resource: t.im.device === 'gpu' ? 'nvidia.com/gpu' : 'huawei.com/npu',
    }
  }
  function begin(t) {
    const baseDraft = {
      id: '',
      size: defaults?.size || 20,
      sc: defaults?.storageClass || '',
      tool: Object.keys(images)[0],
      cpu: 2,
      memory: 4,
      cards: 0,
      hours: 0,
      claim: available[0]?.metadata.name || '',
    }
    set(t ? applyProfile(t, { ...baseDraft, claim: '' }) : baseDraft)
    warn('')
  }
  useEffect(() => {
    if (requestCapacity) requestCapacity(wantsCard && !chosen ? section : '')
  }, [wantsCard, !!chosen, requestCapacity, section])
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [started, markStarted] = useState(false)
  useEffect(() => {
    if (
      !volumes &&
      !started &&
      jobs.data &&
      disks.data &&
      launch?.project === ns
    ) {
      const t = profiles.find(x => x.id === launch.profile)
      if (t) {
        markStarted(true)
        begin(t)
      }
    }
  }, [jobs.data, disks.data, started, launch, ns, volumes])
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
  async function submit(e) {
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
    if (insufficient)
      return warn('当前没有满足条件的单节点余量，请调整资源池或卡数')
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
        profile: draft.profile || null,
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
    let disk = available.find(v => name(v) === draft.claim)
    if (!draft.claim) {
      wait(true)
      try {
        disk = await call('post', pvcs, {
          apiVersion: 'v1',
          kind: 'PersistentVolumeClaim',
          metadata: {
            name: `ws-${draft.id}`,
            namespace: ns,
            labels: { [label]: 'true' },
          },
          spec: {
            accessModes: ['ReadWriteOnce'],
            resources: { requests: { storage: `${draft.size}Gi` } },
            storageClassName: draft.sc || undefined,
          },
        })
        if (!disk?.metadata?.uid)
          throw new Error('未获取工作空间标识，请刷新列表')
        set({ ...draft, claim: name(disk) })
        reload()
      } catch (err) {
        wait(false)
        return warn(`创建工作空间失败，请检查名称、存储和权限。${fail(err)}`)
      }
    }

    if (!disk) return warn('工作空间已被使用或不存在')
    const { tool, cpu, memory, cards, pool, gpu, hours } = draft
    metadata.annotations = { 'kubesphere.io/creator': globals.user?.username }
    return perform('post', api, {
      apiVersion: 'compute.panshu.io/v1alpha1',
      kind: 'DevelopmentInstance',
      metadata,
      spec: {
        claim: name(disk),
        profile: draft.profile || undefined,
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
  function field(k, title, entries, max) {
    const props = {
      value: draft[k] ?? '',
      required: k !== 'sc',
      onChange: e =>
        set({
          ...draft,
          [k]: max ? Number(e.target.value) : e.target.value,
          ...(k === 'pool'
            ? {
                gpu: chosen?.model || '',
                resource: chosen ? draft.resource : undefined,
              }
            : {}),
        }),
    }
    return (
      <label>
        {title}
        {entries ? (
          <select {...props}>
            <option value="">请选择</option>
            {entries.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        ) : max ? (
          <input
            {...props}
            type="number"
            min={k === 'hours' || (k === 'cards' && !chosen) ? 0 : 1}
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
  const focus = launch?.project === ns && launch.instance
  const rows = volumes
    ? claims
    : !focus
    ? instances
    : [...instances].sort(
        (x, y) =>
          Number(y.metadata.uid === focus) - Number(x.metadata.uid === focus)
      )
  const create = volumes ? '创建工作空间' : '创建实例'
  return (
    <section>
      <h2>
        <span>
          {volumes ? '工作空间' : '开发实例'} · {rows.length}
        </span>
        <button
          disabled={
            busy ||
            !jobs.data ||
            !disks.data ||
            (!volumes && !profiles.length && !Object.keys(images).length)
          }
          className={styles.primary}
          onClick={() => begin(!volumes && profiles[0])}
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
              {!available.length && '创建实例时会自动创建工作空间。'}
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
              <h3 className={styles.wide}>1　选择开发环境</h3>
              {profiles.length > 0 && (
                <div className={styles.steps}>
                  {profiles.map(t => (
                    <button
                      type="button"
                      key={t.id}
                      aria-pressed={chosen?.id === t.id}
                      onClick={() => set(applyProfile(t, draft))}
                    >
                      <b>{t.title}</b>
                      <small>
                        {tools[t.im.tool]} · {t.im.framework} · {t.im.arch} ·{' '}
                        {devices[t.im.device]}
                      </small>
                      {t.description}
                    </button>
                  ))}
                </div>
              )}
              {Object.keys(images).length > 0 && (
                <label>
                  已有开发工具
                  <select
                    value={chosen ? '' : draft.tool}
                    onChange={e =>
                      set({
                        ...draft,
                        tool: e.target.value,
                        profile: undefined,
                      })
                    }
                  >
                    <option disabled value="">
                      使用模板
                    </option>
                    {Object.keys(images).map(k => (
                      <option key={k} value={k}>
                        {tools[k]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <h3 className={styles.wide}>2　选择算力规格</h3>
              <div className={styles.actions}>
                {[
                  ['基础', 2, 4, 1],
                  ['标准', 8, 32, 2],
                  ['高性能', 16, 64, 4],
                ].map(([title, cpu, memory, count]) => (
                  <button
                    key={title}
                    type="button"
                    onClick={() =>
                      set({
                        ...draft,
                        cpu,
                        memory,
                        cards:
                          chosen?.im.device === 'cpu' || !draft.cards
                            ? 0
                            : count,
                      })
                    }
                  >
                    {title} · {cpu} 核 {memory} GiB
                    {draft.cards ? ` · ${count} 卡` : ''}
                  </button>
                ))}
              </div>
              {field('cpu', 'CPU 核数', null, 256)}
              {field('memory', '内存（GiB）', null, 4096)}
              {field('hours', '自动关机（小时，0 为不限）', null, 720)}
              {chosen?.im.device !== 'cpu' &&
                field(
                  'cards',
                  chosen ? '整卡数量' : '整卡数量（0 为 CPU）',
                  null,
                  16
                )}
              {draft.cards > 0 && (
                <>
                  {chosen?.pool ? (
                    <p>资源池 · {chosen.pool}</p>
                  ) : (
                    field(
                      'pool',
                      '资源池',
                      (pools.data?.items || [])
                        .filter(o => o.enabled)
                        .map(o => [o.name, o.title || o.name])
                    )
                  )}
                  {chosen ? (
                    <>
                      <label>
                        设备型号
                        <select
                          disabled={!!chosen.model}
                          value={draft.gpu || ''}
                          onChange={e => set({ ...draft, gpu: e.target.value })}
                        >
                          {!chosen.model && <option value="">自动匹配</option>}
                          {options.map(x => (
                            <option key={x.id} value={x.model}>
                              {x.model} · {x.arch} · 单节点余量 {x.max} 卡
                            </option>
                          ))}
                        </select>
                      </label>
                      <p role="status">
                        {best
                          ? `单节点可用 ${best.max} 卡`
                          : '请选择匹配的资源池或检查可用容量'}
                        {insufficient && ' · 暂不可创建'}
                      </p>
                    </>
                  ) : (
                    <DeviceSelect
                      nodes={nodes}
                      spec={draft}
                      allowAny
                      onChange={device => set({ ...draft, ...device })}
                    />
                  )}
                </>
              )}
              <small className={styles.wide}>
                镜像 {chosen?.im.image || images[draft.tool]} · GPU 开发需要
                CUDA，昇腾 NPU 开发需要匹配的 CANN 镜像。
              </small>
              {!draft.original && (
                <>
                  <h3 className={styles.wide}>3　工作空间</h3>
                  <label>
                    文件存储
                    <select
                      value={draft.claim}
                      onChange={e => set({ ...draft, claim: e.target.value })}
                    >
                      <option value="">自动创建（推荐）</option>
                      {available.map(v => (
                        <option key={name(v)} value={name(v)}>
                          {name(v)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!draft.claim && field('size', '容量（GiB）', null, 65536)}
                  <small>
                    仅 /workspace
                    持久保存。若实例创建失败，已创建的工作空间仍会保留，可再次选择。
                  </small>
                </>
              )}
            </>
          )}
          {!volumes && (
            <div role="status" className={styles.wide}>
              <b>确认配置 · {ns}</b>　{tools[draft.tool]} · {draft.cpu} 核 /{' '}
              {draft.memory} GiB ·{' '}
              {draft.cards
                ? `${draft.cards} 卡 · ${draft.pool || '请选择资源池'}`
                : '仅 CPU'}{' '}
              · {draft.claim || `新建工作空间 ${draft.size} GiB`}
              {draft.hours > 0
                ? ` · ${draft.hours} 小时后关机`
                : ' · 需手动关机'}
            </div>
          )}
          <div className={styles.actions}>
            <button
              disabled={busy || !!insufficient}
              className={styles.primary}
            >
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
              <tr
                key={o.metadata.uid}
                className={
                  focus === o.metadata.uid ? styles.focusRow : undefined
                }
              >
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
                        {stages[state] || '同步中'}
                      </b>
                      <small>{o.status?.message}</small>
                      {state === 'Error' && (
                        <small>
                          先检查工作空间是否已绑定，再核对镜像和算力余量。关机后可调整规格重新启动。
                        </small>
                      )}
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
                    <Connect
                      cluster={cluster}
                      instance={o}
                      ns={ns}
                      path={path}
                    />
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
            : '可在创建实例时自动创建工作空间。'}
        </div>
      )}
    </section>
  )
}
