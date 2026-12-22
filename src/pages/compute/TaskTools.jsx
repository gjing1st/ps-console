import React, { useEffect, useState } from 'react'
import PodMonitor from 'stores/monitoring/pod'
import { safeDump, safeLoad } from 'js-yaml'
import { Link } from 'react-router-dom'
import { assignmentID } from './data'
import { status } from './insights'
import { call, core, endpoint, managedKey, workload } from './schedule'
import confirmAction from './confirmAction'
import styles from './index.scss'

export function Options({ form, set, option, nodes }) {
  const [yaml, setYaml] = useState('')
  const [error, setError] = useState('')
  function input(label, key, hint = '', type = 'text') {
    return (
      <label>
        {label}
        <input
          type={type}
          placeholder={hint}
          value={form[key] || ''}
          onChange={e => set({ [key]: e.target.value })}
        />
      </label>
    )
  }
  function flag(key, label) {
    return (
      <label>
        <span>
          <input
            type="checkbox"
            checked={!!form[key]}
            onChange={e => set({ [key]: e.target.checked })}
          />{' '}
          {label}
        </span>
      </label>
    )
  }
  const candidates = nodes.filter(
    n =>
      !n.isolated &&
      n.pool === form.pool &&
      n.model === option?.model &&
      n.hostname
  )
  function preview() {
    try {
      setYaml(safeDump(workload(form, option), { noRefs: true }))
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }
  function apply() {
    try {
      const config = safeLoad(yaml)
      const pod = config.spec.template.spec
      const c = pod.containers[0]
      const generated = workload(form, option)
      const expected = generated.spec.template.spec.containers[0]
      if (
        !c?.image ||
        typeof c.image !== 'string' ||
        pod.containers.length !== 1
      )
        throw new Error('请保留单个任务容器')
      const fields = [
        'image',
        'args',
        'workingDir',
        'env',
        'imagePullPolicy',
        'command',
        'resources',
      ]
      for (const field of fields) {
        if (c[field] === undefined) delete expected[field]
        else expected[field] = c[field]
      }
      if (JSON.stringify(config) !== JSON.stringify(generated))
        throw new Error(
          '仅支持编辑容器镜像、拉取策略、命令、参数、工作目录、环境变量和 CPU / 内存。其他项请使用表单。'
        )
      if (
        c.command &&
        (c.command.length !== 3 ||
          c.command[0] !== '/bin/sh' ||
          c.command[1] !== '-c')
      )
        throw new Error('命令格式应为 /bin/sh -c')
      if (
        c.env?.some(
          v => typeof v.value !== 'string' || !v.name || v.value.includes('\n')
        )
      )
        throw new Error('环境变量需使用单行字符串')
      const patch = {
        image: c.image,
        args: c.args?.join('\n') || '',
        directory: c.workingDir || '',
        command: c.command?.[2] || '',
        env: c.env?.map(v => `${v.name}=${v.value}`).join('\n') || '',
        cpu: String(c.resources.limits.cpu || ''),
        memory: String(c.resources.limits.memory || ''),
        pullPolicy: c.imagePullPolicy,
      }
      if (
        JSON.stringify(workload({ ...form, ...patch }, option)) !==
        JSON.stringify(config)
      )
        throw new Error(
          '请保留整卡配置并保持 requests 和 limits 一致，CPU、内存使用字符串'
        )
      set(patch)
      setYaml('')
      setError('')
    } catch (e) {
      setError(`配置未应用。${e.message}`)
    }
  }
  return (
    <>
      {input('CPU 核数', 'cpu', '例如 4 或 500m')}
      {input('内存', 'memory', '例如 16Gi')}
      {input('共享内存 /dev/shm', 'shm', '例如 4Gi，计入内存')}
      <label>
        指定节点
        <select
          value={form.node || ''}
          onChange={e => set({ node: e.target.value })}
        >
          <option value="">自动调度</option>
          {candidates.map(n => (
            <option key={n.name} value={n.hostname}>
              {n.name} · {n.state}
            </option>
          ))}
        </select>
      </label>
      {flag('queue', '允许资源不足时等待调度')}
      {form.kind === 'Job' &&
        input('最长运行秒数', 'deadline', '留空不限制', 'number')}
      <details className={styles.wide}>
        <summary>运行环境、存储与网络</summary>
        <div className={styles.fields}>
          {input('任务描述', 'description')}
          {input('工作目录', 'directory', '例如 /workspace')}
          {input('镜像拉取凭证', 'secret', '已有 Secret 名称')}
          <label>
            拉取策略
            <select
              value={form.pullPolicy || 'IfNotPresent'}
              onChange={e => set({ pullPolicy: e.target.value })}
            >
              {['IfNotPresent', 'Always', 'Never'].map(p => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            环境变量
            <textarea
              placeholder="每行 NAME=value"
              value={form.env || ''}
              onChange={e => set({ env: e.target.value })}
            />
          </label>
          <label>
            启动参数
            <textarea
              placeholder="每行一个参数"
              value={form.args || ''}
              onChange={e => set({ args: e.target.value })}
            />
          </label>
          {input('已有 PVC', 'claim')}
          {input('挂载路径', 'mount', '例如 /models')}
          {flag('readOnly', '只读挂载')}
          {input('容器端口', 'port', '例如 8080', 'number')}
          {form.kind === 'Deployment' &&
            flag('expose', '创建同名 ClusterIP Service')}
          {form.kind === 'Deployment' &&
            form.expose &&
            input('Ingress 域名', 'host', '留空仅集群内访问')}
        </div>
      </details>
      <div className={styles.wide}>
        <button type="button" onClick={preview}>
          生成 YAML 预览
        </button>
        {yaml && (
          <>
            <small>
              可编辑镜像、启动命令、环境变量和 CPU /
              内存等容器参数。应用到表单后再提交。
            </small>
            <textarea
              className={styles.code}
              aria-label="任务 YAML"
              value={yaml}
              onChange={e => setYaml(e.target.value)}
            />
            <div className={styles.actions}>
              <button type="button" onClick={apply}>
                应用修改
              </button>
              <button type="button" onClick={() => setYaml('')}>
                关闭预览
              </button>
            </div>
          </>
        )}
        {error && <div role="alert">{error}</div>}
      </div>
    </>
  )
}

function Usage({ cluster, task, nodes, time }) {
  const [values, setValues] = useState(null)
  const { namespace, name, node } = task
  useEffect(() => {
    let active = true
    const url = new PodMonitor({ cluster }).getApi({ namespace, pod: name })
    Promise.all([
      call('get', url, {
        metrics_filter: '^(pod_cpu_usage|pod_memory_usage_wo_cache)$',
      }).catch(() => null),
      node
        ? call(
            'get',
            `${endpoint(cluster)}/assignments/${encodeURIComponent(node)}`
          ).catch(() => null)
        : null,
    ]).then(([result, report]) => {
      if (!active) return
      const sample = (metric, scale, suffix) => {
        const value = result?.results?.find(m => m.metric_name === metric)?.data
          ?.result?.[0]?.value?.[1]
        return value != null && Number.isFinite(+value)
          ? Number((value / scale).toFixed(2)) + suffix
          : '—'
      }
      const ids = (report?.allocations || [])
        .filter(a => a.namespace === namespace && a.pod === name)
        .map(a => a.deviceID || a.uuid)
        .filter(Boolean)
      setValues({
        cpu: sample('pod_cpu_usage', 1, ' 核'),
        memory: sample('pod_memory_usage_wo_cache', 1048576, ' MiB'),
        ids,
      })
    })
    return () => {
      active = false
    }
  }, [time, node, name, namespace, cluster])
  if (!values) return null
  const cards =
    nodes
      .find(n => n.name === node)
      ?.cards.filter(c => values.ids.includes(assignmentID(c))) || []
  return (
    <div className={styles.summary}>
      <span>CPU {values.cpu}</span>
      <span>内存 {values.memory}</span>
      {cards.length ? (
        cards.map(c => (
          <span key={c.id}>
            {c.name} · 利用率{' '}
            {c.utilization == null ? '—' : `${c.utilization}%`} · 显存{' '}
            {c.memory_used_bytes == null
              ? '—'
              : `${Math.round(c.memory_used_bytes / 1048576)} MiB`}
          </span>
        ))
      ) : (
        <small>暂无可核对的单卡映射</small>
      )}
    </div>
  )
}

export function TaskDetail({
  initialTab,
  task,
  base,
  cluster,
  time,
  close,
  nodes,
}) {
  const [tab, setTab] = useState(initialTab || '概况')
  const [container, setContainer] = useState(
    task.timing?.initContainer || task.containers?.[0] || ''
  )
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const { name, namespace, uid } = task
  const api = core(cluster, namespace)
  const path = `${api}/pods/${name}`
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const pod = await call('get', path)
        if (!active) return
        if (pod.metadata.uid !== uid) throw new Error('Pod 已更换，请重新选择')
        let value = pod
        if (tab === '日志' || tab === '上次日志')
          value = await call('get', `${path}/log`, {
            container,
            previous: tab === '上次日志',
            tailLines: 200,
            timestamps: true,
          })
        if (tab === '事件')
          value = (
            await call('get', `${api}/events`, {
              fieldSelector: `involvedObject.uid=${uid}`,
            })
          ).items
        if (active) {
          setResult({ tab, container, value })
          setError('')
        }
      } catch (e) {
        if (active)
          setError(e?.message || '读取失败，请检查项目权限和 Pod 状态')
      }
    }
    load()
    return () => {
      active = false
    }
  }, [tab, time, container, api, path, uid])
  const data =
    result?.tab === tab && result.container === container ? result.value : null
  const terminal = `/terminal/cluster/${cluster}/projects/${namespace}/pods/${name}/containers/${container}`
  return (
    <section>
      <h2>
        {namespace} / {name}
        <button onClick={close}>关闭详情</button>
      </h2>
      <div className={styles.actions}>
        {['概况', '日志', '上次日志', '事件', 'YAML'].map(t => (
          <button
            key={t}
            className={t === tab ? styles.primary : ''}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
        <select
          aria-label="任务容器"
          value={container}
          onChange={e => setContainer(e.target.value)}
        >
          {task.timing?.initContainer && (
            <option value={task.timing.initContainer}>
              初始化 · {task.timing.initContainer}
            </option>
          )}
          {task.containers?.map(c => (
            <option key={c}>{c}</option>
          ))}
        </select>
        {container && (
          <a href={terminal} target="_blank" rel="noopener noreferrer">
            打开终端 ↗
          </a>
        )}
        {task.node && (
          <Link to={`${base}/devices?node=${encodeURIComponent(task.node)}`}>
            节点单卡监控 →
          </Link>
        )}
      </div>
      {error ? (
        <p>{error}</p>
      ) : data == null ? (
        <p>正在读取…</p>
      ) : tab === '概况' ? (
        <>
          <h3>
            创建于 {new Date(data.metadata.creationTimestamp).toLocaleString()}{' '}
            ·{' '}
            {status[task.status] ||
              status[data.status.phase] ||
              data.status.phase}
          </h3>
          <Usage {...{ cluster, task, nodes, time }} />
          <small>
            {task.diagnosis} {task.message}
          </small>
          {data.spec.containers.map(c => (
            <div key={c.name} className={styles.member}>
              <b>{c.name}</b>
              {c.image}
              <span>
                重启{' '}
                {data.status.containerStatuses?.find(v => v.name === c.name)
                  ?.restartCount || 0}{' '}
                次
              </span>
              <span>
                {Object.entries(c.resources?.requests || {})
                  .map(([k, v]) => `${k} × ${v}`)
                  .join(' · ')}
              </span>
            </div>
          ))}
        </>
      ) : tab === '事件' ? (
        data.length ? (
          data.map(e => (
            <div key={e.metadata.uid} className={styles.member}>
              <b>{e.reason}</b>
              {e.message}
            </div>
          ))
        ) : (
          <p>暂无事件</p>
        )
      ) : (
        <pre className={styles.code}>
          {tab === '日志' || tab === '上次日志'
            ? (typeof data === 'string' ? data : JSON.stringify(data)) ||
              '暂无日志'
            : safeDump(data)}
        </pre>
      )}
    </section>
  )
}

export function Controls({ item, cluster, busy, run }) {
  const { kind, name, url, namespace, object } = item
  const job = kind === 'Job'
  const stopped = job ? object.spec.suspend : object.spec.replicas === 0
  const finished = job && (object.status?.succeeded || object.status?.failed)
  async function toggle() {
    if (
      !stopped &&
      !(await confirmAction(`停止 ${name} 将终止正在运行的容器，继续？`))
    )
      return
    run(
      async () => {
        const spec = job ? { suspend: !stopped } : { replicas: stopped ? 1 : 0 }
        if (stopped)
          await ensurePool(
            cluster,
            namespace,
            object.spec.template.spec.nodeSelector?.['compute.panshu.io/pool']
          )
        await call('patch', `${url}/${name}`, {
          metadata: { resourceVersion: object.metadata.resourceVersion },
          spec,
        })
      },
      stopped ? '已恢复任务' : '已请求停止任务'
    )
  }
  async function rerun() {
    if (!(await confirmAction('使用原模板创建新的 Job？'))) return
    run(async () => {
      const copy = JSON.parse(JSON.stringify(object.spec.template))
      await ensurePool(
        cluster,
        namespace,
        copy.spec.nodeSelector?.['compute.panshu.io/pool']
      )
      const next = `${name.slice(0, 40)}-${Date.now().toString(36)}`
      const labels = copy.metadata.labels
      for (const k of [
        'job-name',
        'controller-uid',
        'batch.kubernetes.io/job-name',
        'batch.kubernetes.io/controller-uid',
      ])
        delete labels[k]
      labels[managedKey] = next
      await call('post', url, {
        apiVersion: 'batch/v1',
        kind: 'Job',
        metadata: {
          name: next,
          namespace,
          labels: { ...object.metadata.labels, [managedKey]: next },
        },
        spec: { template: copy, backoffLimit: 0 },
      })
    }, '已重新创建任务')
  }
  return (
    <button
      disabled={busy || item.deleting}
      onClick={finished ? rerun : toggle}
    >
      {finished ? '重新运行' : stopped ? '恢复' : '停止'}
    </button>
  )
}

export async function ensurePool(cluster, project, name) {
  const latest = await call('get', `${endpoint(cluster)}/pools`, { project })
  const target = latest.items.find(p => p.name === name && p.enabled)
  if (!target) throw new Error('资源池已暂停、删除或项目未获授权')
  return target
}

// Read the actual controller chain. A matching label by itself does not prove ownership.
export function WorkloadHistory({ item, cluster, time, open }) {
  const [expanded, setExpanded] = useState(false)
  const [data, setData] = useState(null)
  const { uid, namespace, name, kind } = item
  useEffect(() => {
    if (!expanded) return undefined
    let active = true
    const root = core(cluster, namespace)
    const params = { labelSelector: `${managedKey}=${name}` }
    const owns = (object, ids) =>
      object.metadata.ownerReferences?.some(
        ref => ref.controller && ids.includes(ref.uid)
      )
    async function load() {
      const ids = [uid]
      if (kind === 'Deployment') {
        const prefix = globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
        const rs = await call(
          'get',
          `apis${prefix}/apps/v1/namespaces/${namespace}/replicasets`,
          params
        )
        ids.push(
          ...rs.items.filter(o => owns(o, [uid])).map(o => o.metadata.uid)
        )
      }
      const pods = await call('get', `${root}/pods`, params)
      const owned = pods.items.filter(p => owns(p, ids))
      const events = await call('get', `${root}/events`, {
        fieldSelector: 'type=Warning',
      }).catch(() => null)
      const warnings = events?.items.filter(e =>
        ids.includes(e.involvedObject?.uid)
      )
      if (active) setData({ owned, warnings })
    }
    load().catch(() => {
      if (active) setData({ error: true })
    })
    return () => {
      active = false
    }
  }, [expanded, uid, namespace, kind, name, time, cluster])
  return (
    <div>
      <button disabled={item.deleting} onClick={() => setExpanded(!expanded)}>
        {expanded ? '收起记录' : '运行记录'}
      </button>
      {expanded &&
        (!data ? (
          <small>正在查询…</small>
        ) : data.error ? (
          <small>请检查 Pod 与 ReplicaSet 读取权限</small>
        ) : (
          <>
            {data.owned.map(p => (
              <button
                key={p.metadata.uid}
                onClick={() =>
                  open({
                    uid: p.metadata.uid,
                    namespace,
                    name: p.metadata.name,
                    node: p.spec.nodeName,
                    containers: p.spec.containers.map(c => c.name),
                  })
                }
              >
                {p.metadata.name} · {status[p.status.phase] || p.status.phase}
              </button>
            ))}
            {!data.owned.length && <small>没有保留的 Pod</small>}
            {data.warnings?.map(e => (
              <small key={e.metadata.uid}>
                {e.reason} · {e.message}
              </small>
            ))}
          </>
        ))}
    </div>
  )
}
