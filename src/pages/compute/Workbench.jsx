import React from 'react'
import { Link } from 'react-router-dom'
import { useData } from './aiData'
import { stages } from './Studio'
import { profilesFor, tools, devices } from './Catalog'
import styles from './index.scss'

export default function Workbench({
  settings,
  base,
  section,
  project,
  setProject,
  cluster,
  time,
}) {
  const s = settings.data || {}
  const projects = s.projects || []
  const ns = projects.includes(project) ? project : projects[0]
  const prefix = globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
  const api = `apis${prefix}/compute.panshu.io/v1alpha1/namespaces/${ns}`
  const home = section === 'home'
  const models = useData(ns && home && s.image && `${api}/aimodels`, time)
  const engines = useData(
    ns && home && s.image && `${api}/inferenceservices`,
    time
  )
  const ready = o =>
    o.status?.phase === 'Ready' &&
    o.metadata.generation === o.status.observedGeneration
  const model = models.data?.items.find(ready)
  const engine = engines.data?.items.find(ready)
  const jobs = useData(ns && home && `${api}/developmentinstances`, time)
  const usage = useData(
    ns &&
      section !== 'catalog' &&
      `kapis${prefix}/ai.panshu.io/v1alpha1/settings?view=usage&project=${encodeURIComponent(
        ns
      )}`,
    time
  )
  const tasks = usage.data?.tasks
  const quotas = usage.data?.quotas
  const queue = tasks?.filter(t => t.queued)
  const rows = section === 'myQueue' ? queue : tasks
  const linked = key => ({ pathname: `${base}/${key}`, state: { project: ns } })
  const unavailable = usage.error || (usage.data ? '没有查看权限' : '读取中…')
  const totals = {}
  tasks?.forEach(t =>
    Object.entries(t.resources).forEach(([k, v]) => {
      totals[k] = (totals[k] || 0) + v
    })
  )
  const label = k =>
    k === 'nvidia.com/gpu'
      ? 'GPU'
      : k === 'huawei.com/npu'
      ? 'NPU'
      : k.replace('huawei.com/', '')
  const cards = obj =>
    Object.entries(obj)
      .map(([k, v]) => `${label(k)} × ${v}`)
      .join(' · ') || '0 卡'
  const limits = Object.entries(quotas || {}).flatMap(([name, q]) =>
    Object.entries(q.hard || {}).map(([key, v]) => ({
      name,
      key,
      value: v,
      used: q.used?.[key] ?? '—',
    }))
  )
  const accelerators = limits.filter(x =>
    /^requests[.](nvidia[.]com\/gpu|huawei[.]com\/(npu|Ascend[^.-]*))$/.test(
      x.key
    )
  )
  if (!settings.data)
    return <section>{settings.error || '正在读取项目…'}</section>
  if (!ns)
    return (
      <section>
        暂无可访问的项目。
        {s.admin ? (
          <Link to={`${base}/basicConfig`}>开始环境初始化 →</Link>
        ) : (
          '请联系管理员开通项目。'
        )}
      </section>
    )
  const templates = profilesFor(s, ns)
  const legacy = Object.values(s.studioImages || {}).some(Boolean)
  const registered = (s.runtimes || []).some(r => r.tool !== 'vllm')
  return (
    <section className={styles.schedule}>
      <h2>
        项目{' '}
        <select value={ns} onChange={e => setProject(e.target.value)}>
          {projects.map(n => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </h2>
      {home && (
        <>
          <h2>部署模型并在线对话</h2>
          {s.image ? (
            <div className={styles.steps}>
              <Link to={linked('models')}>
                <b>1. 导入模型 →</b>
                <small>
                  {models.data
                    ? `已登记 ${models.data.items.length} 个版本`
                    : '从项目存储导入'}{' '}
                  · 校验权重
                </small>
              </Link>
              <Link
                to={{
                  ...linked('serving'),
                  search: model ? `?model=${model.metadata.name}` : '',
                }}
              >
                <b>2. 部署推理服务 →</b>
                <small>{model ? '选择整卡与资源池' : '先完成模型校验'}</small>
              </Link>
              <Link to={linked('playground')}>
                <b>3. 对话与 API →</b>
                <small>
                  {engine
                    ? `服务可用 · ${engine.metadata.name}`
                    : '等待服务就绪'}
                </small>
              </Link>
            </div>
          ) : s.admin ? (
            <Link to={linked('basicConfig')}>开始配置推理环境 →</Link>
          ) : (
            <small>请联系管理员启用推理服务</small>
          )}
          {(models.error || engines.error) && (
            <small>{models.error || engines.error}</small>
          )}
          <p>
            仅统计项目 {ns} 的团队用量，包含待调度申请。
            {s.admin && <Link to={`${base}/overview`}>查看集群总量 →</Link>}
          </p>
          <div className={styles.steps}>
            <Link to={linked('instances')}>
              <b>运行中实例</b>
              <small>
                {jobs.data
                  ? jobs.data.items.filter(o => o.status?.phase === 'Ready')
                      .length
                  : '—'}
              </small>
            </Link>
            <Link to={linked('myUsage')}>
              <b>已申请整卡</b>
              <small>{tasks ? cards(totals) : '—'}</small>
            </Link>
            <Link to={linked('myQueue')}>
              <b>等待调度</b>
              <small>{queue?.length ?? '—'}</small>
            </Link>
            <Link to={linked('myQuota')}>
              <b>整卡配额 · 已用 / 上限</b>
              <small>
                {!quotas
                  ? '—'
                  : accelerators
                      .map(
                        x => `${label(x.key.slice(9))} ${x.used} / ${x.value}`
                      )
                      .join(' · ') || '未设置整卡配额'}
              </small>
            </Link>
          </div>
          {usage.error && <p role="alert">{usage.error}</p>}
          {usage.data && (!tasks || !quotas) && (
            <p>部分资源无查看权限，请联系项目管理员。</p>
          )}
          <div className={styles.actions}>
            {!!templates.length && (
              <Link to={linked('catalog')}>选择环境开始开发 →</Link>
            )}
            <Link
              to={{
                pathname: `${base}/tasks`,
                state: { draft: { namespace: ns } },
              }}
            >
              提交算力任务 →
            </Link>
            <Link to={linked('serving')}>模型推理 →</Link>
          </div>
          <h3>最近的开发实例</h3>
          {jobs.error ||
            jobs.data?.items
              ?.slice()
              .sort((a, b) =>
                (b.metadata.creationTimestamp || '').localeCompare(
                  a.metadata.creationTimestamp || ''
                )
              )
              .slice(0, 5)
              .map(o => (
                <p key={o.metadata.uid}>
                  <Link
                    to={{
                      pathname: `${base}/instances`,
                      state: { project: ns, instance: o.metadata.uid },
                    }}
                  >
                    {o.metadata.name} · {tools[o.spec.tool]} ·{' '}
                    {stages[o.status?.phase] || '同步中'} →
                  </Link>
                </p>
              ))}
          {jobs.data?.items?.length === 0 && templates.length > 0 && (
            <p>还没有开发实例，请从下方选择环境。</p>
          )}
          <h3>可用环境 · {templates.length}</h3>
        </>
      )}
      {(home || section === 'catalog') && (
        <div className={styles.steps}>
          {templates.map(t => (
            <Link
              key={t.id}
              to={{
                pathname: `${base}/instances`,
                state: { profile: t.id, project: ns },
              }}
            >
              <b>{t.title} →</b>
              <small>
                {tools[t.im.tool]} · {t.im.framework} · {t.im.arch}
              </small>
              <small>
                {devices[t.im.device]} · {t.cpu} 核 / {t.memory} GiB · {t.cards}{' '}
                卡
              </small>
              {t.description}
            </Link>
          ))}
          {!templates.length &&
            (legacy ? (
              <Link to={linked('instances')}>使用已有开发工具 →</Link>
            ) : s.admin ? (
              <Link to={base + (registered ? '/studioConfig' : '/runtimes')}>
                {registered
                  ? '为本项目发布开发环境'
                  : '先登记适配节点架构的开发镜像'}{' '}
                →
              </Link>
            ) : (
              <p>本项目尚未开放开发环境，请联系项目管理员。</p>
            ))}
        </div>
      )}
      {section === 'myQuota' && (
        <>
          <p>项目共享配额 · 余量仍受资源池和节点限制</p>
          {!quotas ? (
            unavailable
          ) : !limits.length ? (
            Object.keys(quotas).length ? (
              '配额正在同步'
            ) : (
              '未设置项目配额'
            )
          ) : (
            <table>
              <thead>
                <tr>
                  {['配额', '资源', '已用', '上限'].map(k => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {limits.map(x => (
                  <tr key={`${x.name}/${x.key}`}>
                    <td>{x.name}</td>
                    <td>{label(x.key.replace(/^requests[.]/, ''))}</td>
                    <td>{x.used}</td>
                    <td>{x.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {['myQueue', 'myUsage'].includes(section) && (
        <>
          <p>
            {section === 'myQueue'
              ? '仅显示尚未绑定节点的等待任务'
              : tasks
              ? `项目已申请整卡 · ${cards(totals)}`
              : '项目整卡申请'}
          </p>
          {!rows ? (
            unavailable
          ) : !rows.length ? (
            '暂无相关记录'
          ) : (
            <table>
              <thead>
                <tr>
                  {['任务 Pod', '节点', '申请规格', '状态'].map(k => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(t => (
                  <tr key={t.name}>
                    <td>{t.name}</td>
                    <td>{t.node || '—'}</td>
                    <td>{cards(t.resources)}</td>
                    <td>
                      {t.queued
                        ? '等待调度'
                        : {
                            Pending: '启动中',
                            Running: '运行中',
                            Terminating: '结束中',
                          }[t.phase] || t.phase}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Link to={linked('tasks')}>查看算力任务 →</Link>
        </>
      )}
    </section>
  )
}
