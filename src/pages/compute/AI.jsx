import React, { useState, useEffect } from 'react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts'
import { Link } from 'react-router-dom'
import Chat from './Chat'
import { plans, quickSpec } from './inferencePlan'
import { profilesFor } from './Catalog'
import Studio from './Studio'
import DeviceSelect from './DeviceSelect'
import { fail, useData } from './aiData'
import { call, core, choices } from './schedule'
import confirmAction from './confirmAction'
import { Usage } from './Accounting'
import styles from './index.scss'

export const pages = {
  instances: '开发实例',
  workspaces: '工作空间',
  models: '模型中心',
  serving: '推理服务',
  inference: '服务监控',
  playground: '模型体验',
  usage: '算力使用统计',
  ranking: '项目用量排行',
  efficiency: '资源利用率分析',
}
const phases = {
  Ready: '就绪',
  Starting: '启动中',
  Scanning: '扫描中',
  Stopped: '已停止',
  Stopping: '停止中',
  Error: '异常',
}
const initial = {
  replicas: 1,
  cards: 1,
  parallel: 1,
  context: 8192,
  memory: 90,
  dtype: 'auto',
  access: 'ClusterIP',
}
const phase = o =>
  o.status?.observedGeneration === o.metadata.generation
    ? o.status?.phase
    : null
const name = o => o.metadata.name
const modelTitle = o => `${name(o)} · ${o.spec.version}`
export default function AI({
  provided,
  launch,
  requestCapacity,
  cluster,
  section,
  base,
  project,
  setProject,
  nodes,
  time,
  reload,
}) {
  const prefix = globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
  const api = `kapis${prefix}/ai.panshu.io/v1alpha1`
  const stats = ['usage', 'ranking', 'efficiency'].includes(section)
  const fallback = useData(!provided && !stats && `${api}/settings`, time)
  const settings = provided || fallback
  if (stats) return <Usage {...{ section, time, api }} />
  const projects = settings.data?.projects || []
  const ns = projects.includes(project) ? project : projects[0]
  const studio = ['instances', 'workspaces'].includes(section)
  const images = settings.data?.studioImages || {}
  if (!settings.data)
    return (
      <section>
        <h2>{pages[section]}</h2>
        <p>
          {settings.denied
            ? '您没有查看此环境的权限，请联系平台管理员。'
            : settings.error || '正在读取环境配置…'}
        </p>
      </section>
    )
  const ready = studio
    ? Object.keys(images).length > 0 ||
      profilesFor(settings.data, ns).length > 0 ||
      section === 'workspaces'
    : !!settings.data.image
  if (!ns || !ready) {
    const restricted = !ns && settings.data.configured && !settings.data.admin
    const title = studio ? 'AI 开发环境' : '模型推理环境'
    return (
      <section className={styles.welcome}>
        {studio && projects.length > 1 && (
          <select
            aria-label="开发项目"
            value={ns}
            onChange={e => setProject(e.target.value)}
          >
            {projects.map(x => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
        <h2>{restricted ? '暂无可访问的项目' : `${title}尚未启用`}</h2>
        <p>
          {restricted
            ? '请联系项目管理员为您开通对应的项目权限。'
            : studio
            ? '通过浏览器使用 JupyterLab 或 VS Code Web，在工作空间中保存代码和数据。'
            : '启用后即可管理模型、部署推理服务并在线体验模型。'}
        </p>
        {!restricted &&
          (settings.data.admin ? (
            <>
              <p>
                {!ns && '尚未选择开放项目。'}
                {!ready &&
                  (studio
                    ? '请至少配置一种开发工具。'
                    : '请配置推理运行环境。')}
              </p>
              <Link
                to={
                  base +
                  (!ns
                    ? '/basicConfig'
                    : !studio
                    ? '/servingConfig'
                    : settings.data.runtimes?.some(r => r.tool !== 'vllm')
                    ? '/studioConfig'
                    : '/runtimes')
                }
              >
                前往配置 →
              </Link>
            </>
          ) : (
            <p>请联系平台管理员启用此功能。</p>
          ))}
      </section>
    )
  }
  const root = `apis${prefix}/compute.panshu.io/v1alpha1/namespaces/${ns}`
  return (
    <div className={styles.schedule}>
      <section>
        <h2>
          <span>
            项目{' '}
            <select
              aria-label={studio ? '开发项目' : '推理项目'}
              value={ns}
              onChange={e => setProject(e.target.value)}
            >
              {projects.map(x => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </span>
          <small>
            {studio ? '开发环境 · 项目共享' : `vLLM · ${settings.data.image}`}
          </small>
        </h2>
      </section>
      {studio ? (
        <Studio
          defaults={settings.data}
          launch={launch}
          requestCapacity={requestCapacity}
          key={ns}
          {...{ cluster, root, section, base, nodes, time, reload, ns, images }}
        />
      ) : (
        <Catalog
          engine={settings.data.runtimes?.find(
            x => x.tool === 'vllm' && x.image === settings.data.image
          )}
          requestCapacity={requestCapacity}
          key={ns}
          {...{ cluster, root, section, base, nodes, time, reload, ns }}
          api={`${api}/namespaces/${ns}`}
        />
      )}
    </div>
  )
}

function Catalog({
  engine,
  requestCapacity,
  root,
  section,
  api,
  cluster,
  ns,
  base,
  nodes,
  time,
  reload,
}) {
  const needsModels = ['models', 'serving'].includes(section)
  const models = useData(needsModels && `${root}/aimodels`, time)
  const services = useData(`${root}/inferenceservices`, time)
  const pvc = useData(
    section === 'models' && `${core(cluster, ns)}/persistentvolumeclaims`,
    time
  )
  const pools = useData(
    section === 'serving' &&
      `kapis${
        globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
      }/compute.panshu.io/v1alpha1/pools?project=${ns}`,
    time
  )
  const [edit, set] = useState(null)
  const [target, pick] = useState(
    () => new URLSearchParams(window.location.search).get('model') || ''
  )
  const [submitted, mark] = useState('')
  const readyModels = (models.data?.items || []).filter(
    o => phase(o) === 'Ready'
  )
  const selectedModel = target
    ? readyModels.find(m => name(m) === target)
    : readyModels[0]
  useEffect(() => {
    if (section === 'serving' && requestCapacity)
      requestCapacity(edit || selectedModel ? section : '')
  }, [!!edit, !!selectedModel, section, requestCapacity])
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [selected, choose] = useState(
    () => new URLSearchParams(window.location.search).get('service') || ''
  )
  const isModel = section === 'models'
  const ready = (services.data?.items || []).filter(o => phase(o) === 'Ready')
  const service = selected ? ready.find(o => name(o) === selected) : ready[0]
  const list = (isModel ? models : services).data?.items || []
  const url = root + (isModel ? '/aimodels' : '/inferenceservices')
  const issue =
    error || models.error || services.error || pvc.error || pools.error
  async function act(o, spec, remove = false, newID = edit?.id) {
    if (busy) return
    warn('')
    if (
      remove &&
      !(await confirmAction(
        `删除项目 ${ns} 中的${
          isModel ? '模型登记（保留 PVC）' : '推理服务和关联工作负载'
        } ${name(o)}？`
      ))
    )
      return
    wait(true)
    try {
      const path = url + (o ? `/${name(o)}` : '')
      if (remove)
        await call('delete', path, {
          kind: 'DeleteOptions',
          apiVersion: 'v1',
          preconditions: {
            uid: o.metadata.uid,
            resourceVersion: o.metadata.resourceVersion,
          },
        })
      else if (o)
        await call('patch', path, {
          metadata: { resourceVersion: o.metadata.resourceVersion },
          spec,
        })
      else
        await call('post', path, {
          apiVersion: 'compute.panshu.io/v1alpha1',
          kind: isModel ? 'AIModel' : 'InferenceService',
          metadata: {
            name: newID,
            namespace: ns,
            annotations: { 'kubesphere.io/creator': globals.user?.username },
          },
          spec,
        })
      if (!o) mark(newID)
      else if (remove && name(o) === submitted) mark('')
      set(null)
      reload()
    } catch (e) {
      warn(fail(e))
    } finally {
      wait(false)
    }
  }
  if (!services.data || (needsModels && !models.data))
    return <section>{issue || '正在读取模型和服务…'}</section>
  if (['inference', 'playground'].includes(section))
    return (
      <section>
        <h2>
          {pages[section]}
          {ready.length > 0 && (
            <select
              aria-label="选择服务"
              value={service ? name(service) : ''}
              onChange={e => choose(e.target.value)}
            >
              {!service && <option value="">所选服务未就绪，请重新选择</option>}
              {ready.map(o => (
                <option key={name(o)}>{name(o)}</option>
              ))}
            </select>
          )}
        </h2>
        {!service ? (
          <p>
            当前服务未就绪，<Link to={`${base}/serving`}>查看推理服务 →</Link>
          </p>
        ) : section === 'inference' ? (
          <Metrics url={`${api}/metrics/${name(service)}`} time={time} />
        ) : (
          <Chat
            key={service.metadata.uid}
            service={service}
            url={`${api}/chat/${name(service)}`}
          />
        )}
      </section>
    )
  const spec = edit?.spec || {}
  const candidates =
    selectedModel && section === 'serving'
      ? plans(nodes || [], pools.data?.items || [], selectedModel, engine)
      : []
  const choice = candidates.find(p => p.nodes.length && !p.issues.length)
  const serviceID = selectedModel
    ? `${name(selectedModel).slice(0, 36)}-api`
    : ''
  const existing = list.find(o => name(o) === serviceID)
  const claims = (pvc.data?.items || []).filter(
    v => v.status?.phase === 'Bound' || v.status?.phase === 'Pending'
  )
  const last = list.find(o => name(o) === submitted)
  const progress = last && phase(last)
  function field(k, label, options, type = 'text', min, max) {
    return (
      <label>
        {label}
        {options ? (
          <select
            required
            value={spec[k] ?? ''}
            onChange={e =>
              set({
                ...edit,
                spec: {
                  ...spec,
                  [k]: e.target.value,
                  ...(k === 'pool' ? { gpu: '', resource: undefined } : {}),
                },
              })
            }
          >
            <option value="">请选择</option>
            {options.map(v => (
              <option key={v.id || v} value={v.id || v}>
                {v.label || v}
              </option>
            ))}
          </select>
        ) : (
          <input
            required={
              !['directory', 'sha256', 'precision', 'parameters'].includes(k)
            }
            type={type}
            min={min}
            max={max}
            value={spec[k] ?? ''}
            onChange={e =>
              set({
                ...edit,
                spec: {
                  ...spec,
                  [k]:
                    type === 'number' ? Number(e.target.value) : e.target.value,
                  ...(k === 'cards'
                    ? { parallel: Number(e.target.value) }
                    : {}),
                },
              })
            }
          />
        )}
      </label>
    )
  }
  const options = choices(nodes, spec.pool).filter(
    o => o.resource === (spec.resource || 'nvidia.com/gpu')
  )
  return (
    <section>
      <h2>
        {pages[section]} · {list.length}
        <button
          className={styles.primary}
          onClick={() =>
            set({
              id: '',
              spec: isModel
                ? {
                    version: 'v1',
                    claim: claims.length === 1 ? name(claims[0]) : '',
                  }
                : {
                    ...initial,
                    model: selectedModel ? name(selectedModel) : '',
                  },
            })
          }
        >
          {isModel ? '＋ 导入模型' : '自定义部署'}
        </button>
      </h2>
      {submitted && (
        <div role="status" className={styles.guide}>
          <b>
            {submitted} · {phases[progress] || '提交成功，正在同步'}
          </b>
          {last?.status?.message ||
            (progress === 'Ready'
              ? '已就绪'
              : isModel
              ? '正在检查目录及权重文件'
              : '正在创建副本、调度和加载模型')}
          <button onClick={reload}>刷新进度</button>
        </div>
      )}
      {isModel && (
        <p>
          从项目存储导入已有模型，不上传或复制权重。校验完成后可一键部署。
          {pvc.data &&
            !claims.length &&
            '当前项目没有可用存储卷，请先将模型目录绑定为本项目的 PVC。'}
        </p>
      )}
      {!isModel && !edit && (
        <div className={styles.guide}>
          <b>快速部署</b>
          {selectedModel?.status.localNode && (
            <small>
              本地模型卷仅限 {selectedModel.status.localNode}
              ，跨节点部署请导入共享存储。
            </small>
          )}
          {!readyModels.length ? (
            <Link to={`${base}/models`}>请先导入并校验模型 →</Link>
          ) : (
            <>
              <select
                aria-label="快速部署模型"
                value={selectedModel ? name(selectedModel) : ''}
                onChange={e => pick(e.target.value)}
              >
                {!selectedModel && (
                  <option value="" disabled>
                    请选择就绪模型
                  </option>
                )}
                {readyModels.map(m => (
                  <option key={name(m)} value={name(m)}>
                    {modelTitle(m)}
                  </option>
                ))}
              </select>
              {selectedModel &&
                (existing ? (
                  <span>
                    同名服务 {serviceID} 已存在，请查看下方列表或自定义部署。
                  </span>
                ) : (
                  <>
                    {choice ? (
                      <span>
                        推荐 {choice.title} · {choice.gpu} × {choice.cards} ·
                        候选节点 {choice.nodes.join('、')} · 服务 {serviceID}
                      </span>
                    ) : (
                      <span className={styles.note}>
                        {!pools.data
                          ? '正在核对资源池'
                          : !nodes?.length
                          ? '未取得节点容量，请刷新或核对权限'
                          : candidates
                              .map(c => c.issues.join('；'))
                              .join('；') ||
                            '没有可用的授权资源池，请检查项目与节点归属'}
                      </span>
                    )}
                    <button
                      className={styles.primary}
                      disabled={busy || !choice || submitted === serviceID}
                      onClick={() =>
                        act(
                          null,
                          quickSpec(choice, name(selectedModel)),
                          false,
                          serviceID
                        )
                      }
                    >
                      一键部署
                    </button>
                    <small>
                      单副本 · 4096 上下文 · 仅集群内访问。按权重不超过显存的
                      70% 估算卡数，实际依赖模型并行支持、配额和调度结果。
                    </small>
                    {selectedModel.status.chatTemplate === false && (
                      <small>未发现常见对话模板，请先核对分词器配置。</small>
                    )}
                  </>
                ))}
            </>
          )}
        </div>
      )}
      {issue && (
        <div role="alert" className={styles.warning}>
          {issue}
        </div>
      )}
      {edit && (
        <form
          className={styles.fields}
          onSubmit={e => {
            e.preventDefault()
            act(
              edit.original,
              isModel
                ? {
                    ...spec,
                    parameters: spec.parameters || null,
                    precision: spec.precision || null,
                  }
                : edit.original?.spec.replicas === 0
                ? { ...spec, replicas: 0, resumeReplicas: spec.replicas }
                : spec
            )
          }}
        >
          <label>
            名称
            <input
              disabled={!!edit.original}
              required
              maxLength={40}
              pattern={'[a-z0-9]([a-z0-9\\-]*[a-z0-9])?'}
              value={edit.id}
              onChange={e => set({ ...edit, id: e.target.value })}
            />
          </label>
          {isModel ? (
            <>
              {field('version', '模型版本')}
              {field(
                'claim',
                '模型所在存储卷',
                claims.map(v => ({
                  id: name(v),
                  label: `${name(v)} · ${v.spec.storageClassName ||
                    '静态卷'} · ${v.status.phase}`,
                }))
              )}
              {field('directory', '相对目录（留空扫描卷根目录）')}
              {field('parameters', '参数量（如 32B）')}
              {field('precision', '权重精度（如 FP16）')}
              {field('sha256', '预期目录 SHA-256（选填）')}
              <small className={styles.wide}>
                例如权重位于卷内 models/qwen/config.json，填写
                models/qwen。每个版本单独登记，扫描
                config.json、权重分片并计算目录摘要。模型使用期间请勿修改文件。
              </small>
            </>
          ) : (
            <>
              {field(
                'model',
                '就绪模型',
                models.data.items
                  .filter(o => phase(o) === 'Ready')
                  .map(o => ({ id: name(o), label: modelTitle(o) }))
              )}
              {field(
                'pool',
                '资源池',
                (pools.data?.items || [])
                  .filter(o => o.enabled)
                  .map(o => ({ id: o.name, label: o.title || o.name }))
              )}
              <DeviceSelect
                nodes={nodes}
                spec={spec}
                onChange={device =>
                  set({ ...edit, spec: { ...spec, ...device } })
                }
              />
              {field('cards', '每副本卡数 / 张量并行度', null, 'number', 1, 16)}
              <div className={styles.wide}>
                <b>共申请 {spec.cards * spec.replicas} 张加速卡</b>
                {spec.resource === 'huawei.com/npu' && (
                  <small>请确认推理镜像支持 950DT 和 vLLM Ascend。</small>
                )}
                {spec.gpu &&
                  options
                    .filter(x => x.model === spec.gpu)
                    .map(x => (
                      <small key={x.model} className={styles.note}>
                        {x.max < spec.cards
                          ? '单节点余量不足，无法放下单个副本'
                          : x.free != null &&
                            x.free < spec.cards * spec.replicas
                          ? '当前总余量不足，部分副本可能等待调度'
                          : `单节点最大余量 ${x.max} 卡，实际调度还受配额与节点限制影响`}
                      </small>
                    ))}
              </div>
              {field(
                'replicas',
                edit.original?.spec.replicas === 0 ? '启动后副本数' : '副本数',
                null,
                'number',
                1,
                64
              )}
              {field('context', '最大上下文', null, 'number', 128, 1048576)}
              {field('memory', '显存利用上限（%）', null, 'number', 10, 99)}
              {field('dtype', '数据类型', [
                'auto',
                'float16',
                'bfloat16',
                'float32',
              ])}
              {field('access', '访问方式', [
                'ClusterIP',
                'NodePort',
                'Ingress',
              ])}
              {spec.access === 'Ingress' && field('host', '访问域名')}
              <small className={styles.wide}>
                资源不足时副本将等待调度。滚动更新可能短暂中断单副本服务。
                {spec.access !== 'ClusterIP' &&
                  '外部访问不自带鉴权，需配置访问控制。'}
              </small>
            </>
          )}
          <div className={styles.actions}>
            <button disabled={busy} className={styles.primary}>
              {isModel && !edit.original ? '导入并校验' : '保存'}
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
            {(isModel
              ? [
                  '模型 / 版本',
                  '存储位置',
                  '精度 / 参数量',
                  '扫描结果',
                  '状态',
                  '操作',
                ]
              : [
                  '服务 / 模型',
                  '资源池 / 型号',
                  '就绪副本',
                  '访问地址',
                  '状态',
                  '操作',
                ]
            ).map(x => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map(o => {
            const d = o.spec
            const s = o.status || {}
            const id = name(o)
            const used =
              isModel && services.data.items.some(v => v.spec.model === id)
            return (
              <tr key={o.metadata.uid}>
                <td>
                  <b>{id}</b>
                  <small>
                    {isModel
                      ? [d.version, s.architecture].filter(Boolean).join(' · ')
                      : d.model}
                  </small>
                </td>
                {isModel ? (
                  <>
                    <td>
                      {d.claim}/{d.directory}
                      {s.localNode && <small>本地卷 · {s.localNode}</small>}
                    </td>
                    <td>
                      {d.precision || '—'} / {d.parameters || '—'}
                    </td>
                    <td>
                      {s.files
                        ? `${(s.bytes / 2 ** 30).toFixed(2)} GiB · ${
                            s.files
                          } 个文件`
                        : '—'}
                      {s.weightBytes > 0 && (
                        <small>
                          权重 {(s.weightBytes / 2 ** 30).toFixed(2)} GiB ·{' '}
                          {s.chatTemplate
                            ? '检测到对话模板'
                            : '未发现常见对话模板'}
                        </small>
                      )}
                      {s.digest && (
                        <details>
                          <summary>SHA-256</summary>
                          <code style={{ overflowWrap: 'anywhere' }}>
                            {s.digest}
                          </code>
                        </details>
                      )}
                    </td>
                  </>
                ) : (
                  <>
                    <td>
                      {d.pool} · {d.gpu}
                      <small>{d.cards} 卡 / 副本</small>
                    </td>
                    <td>
                      {s.ready || 0} / {d.replicas}
                      <small>
                        已更新 {s.updated ?? '—'} · 可用 {s.available ?? '—'}
                      </small>
                    </td>
                    <td>
                      {phase(o) === 'Ready' ? (
                        <details>
                          <summary>调用示例</summary>
                          <small>集群内 OpenAI 兼容接口</small>
                          <code
                            style={{ overflowWrap: 'anywhere' }}
                          >{`curl http://ai-${id}.${ns}.svc:8000/v1/chat/completions -H 'Content-Type: application/json' -d '${JSON.stringify(
                            {
                              model: id,
                              messages: [{ role: 'user', content: '你好' }],
                            }
                          )}'`}</code>
                        </details>
                      ) : null}
                      {s.endpoint || '—'}
                      <small>
                        {s.nodePort ? `节点端口 ${s.nodePort}` : d.access}
                      </small>
                    </td>
                  </>
                )}
                <td>
                  <b
                    className={
                      phase(o) === 'Ready' ? styles.ready : styles.note
                    }
                  >
                    {phases[phase(o)] || '同步中'}
                  </b>
                  <small>
                    {['ImagePullBackOff', 'ErrImagePull'].includes(s.message)
                      ? '无法拉取扫描镜像，请检查项目拉取凭据或在目标节点预载镜像。'
                      : s.message}
                  </small>
                  {isModel && phase(o) === 'Ready' && (
                    <Link
                      to={{
                        pathname: `${base}/serving`,
                        search: `?model=${id}`,
                        state: { project: ns },
                      }}
                    >
                      部署此模型 →
                    </Link>
                  )}
                  {!isModel && phase(o) === 'Ready' && (
                    <div className={styles.actions}>
                      <Link to={`${base}/playground?service=${id}`}>体验</Link>
                      <Link to={`${base}/inference?service=${id}`}>监控</Link>
                    </div>
                  )}
                </td>
                <td>
                  <div className={styles.actions}>
                    <button
                      disabled={busy || used}
                      onClick={() =>
                        set({
                          id,
                          original: o,
                          spec: {
                            ...d,
                            ...(!isModel && !d.replicas
                              ? { replicas: d.resumeReplicas || 1 }
                              : {}),
                          },
                        })
                      }
                    >
                      编辑
                    </button>
                    {isModel ? (
                      <button
                        disabled={busy}
                        onClick={() => act(o, { rescan: String(Date.now()) })}
                      >
                        重新扫描
                      </button>
                    ) : (
                      <>
                        <button
                          disabled={busy}
                          onClick={() =>
                            act(
                              o,
                              d.replicas
                                ? { replicas: 0, resumeReplicas: d.replicas }
                                : { replicas: d.resumeReplicas || 1 }
                            )
                          }
                        >
                          {d.replicas ? '停止' : '启动'}
                        </button>
                        <button
                          disabled={busy || !d.replicas}
                          onClick={() =>
                            act(o, { restart: String(Date.now()) })
                          }
                        >
                          重启
                        </button>
                      </>
                    )}
                    <button
                      className={styles.danger}
                      title={used ? '请先移除引用此模型的服务' : ''}
                      disabled={busy || used}
                      onClick={() => act(o, null, true)}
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
      {!list.length && (
        <p>
          {isModel
            ? '暂无模型，请点击「导入模型」选择项目存储卷。'
            : '暂无服务。模型校验通过后，选择快速部署或自定义部署。'}
        </p>
      )}
    </section>
  )
}

function Metrics({ url, time }) {
  const { data, error } = useData(url, time)
  const [period, range] = useState('1h')
  const [key, pick] = useState('output')
  const trend = useData(
    data?.metrics &&
      Object.keys(data.metrics).length &&
      `${url}?period=${period}`,
    time
  )
  const points = (trend.data?.series?.[key] || []).map(
    ([timestamp, value]) => ({
      timestamp: timestamp * 1000,
      value: value == null ? null : Number(value.toFixed(2)),
    })
  )
  const labels = {
    running: ['并发请求', ''],
    waiting: ['等待请求', ''],
    rps: ['成功请求', ' 次/s'],
    input: ['输入', ' Token/s'],
    output: ['输出', ' Token/s'],
    ttft: ['平均首 Token 延迟', ' ms'],
    tpot: ['平均输出间隔', ' ms'],
    cache: ['KV Cache', '%'],
    errors: ['请求失败率', '%'],
  }
  return (
    <>
      <small>请求速率、吞吐与延迟按最近 5 分钟计算，其余为当前采样。</small>
      {error ||
        (!data
          ? '加载中…'
          : !Object.keys(data.metrics).length
          ? '暂无指标，请检查 ServiceMonitor 和采集目标。'
          : null)}
      <div className={styles.aiStats}>
        {Object.entries(labels).map(([k, [text, unit]]) => (
          <div key={k}>
            {text}
            <strong>
              {data?.metrics?.[k] == null
                ? '—'
                : Number(data.metrics[k].toFixed(2)) + unit}
            </strong>
          </div>
        ))}
      </div>
      <h2>
        服务趋势
        <div className={styles.actions}>
          <select
            aria-label="服务指标"
            value={key}
            onChange={e => pick(e.target.value)}
          >
            {Object.entries(labels).map(([id, v]) => (
              <option key={id} value={id}>
                {v[0]}
                {v[1]}
              </option>
            ))}
          </select>
          <select
            aria-label="监控周期"
            value={period}
            onChange={e => range(e.target.value)}
          >
            {['1h', '6h', '24h'].map(x => (
              <option key={x} value={x}>
                最近 {parseInt(x, 10)} 小时
              </option>
            ))}
          </select>
        </div>
      </h2>
      {points.some(t => t.value != null) ? (
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={points} margin={{ right: 32, top: 12 }}>
            <CartesianGrid vertical={false} stroke="#e8eef5" />
            <XAxis
              dataKey="timestamp"
              type="number"
              domain={['dataMin', 'dataMax']}
              tickFormatter={x => new Date(x).toTimeString().slice(0, 5)}
            />
            <YAxis />
            <Tooltip labelFormatter={x => new Date(x).toLocaleString()} />
            <Line
              type="linear"
              name={labels[key][0]}
              unit={labels[key][1]}
              dataKey="value"
              stroke="#008563"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <p>{trend.error || '当前时段暂无可用趋势样本'}</p>
      )}
    </>
  )
}
