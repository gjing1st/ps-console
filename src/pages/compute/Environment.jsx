import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import accountingStatus from './accountingStatus'
import { EditorList, profilesFor } from './Catalog'
import { call } from './schedule'
import { useData, fail } from './aiData'
import styles from './index.scss'

export const sections = {
  basicConfig: '初始化向导',
  runtimes: '开发镜像',
  studioConfig: '开发环境模板',
  servingConfig: '推理镜像',
  storageConfig: '存储与访问',
  environment: '环境检查',
}
const tools = {
  jupyterlab: 'JupyterLab',
  'code-server': 'VS Code Web',
  vllm: 'vLLM',
}

export default function Environment({
  settings,
  ai,
  time,
  section,
  base,
  reload,
}) {
  const info = useData(settings.data?.admin && `${ai}/environment`, time)
  const meter = useData(
    settings.data?.admin &&
      ['environment', 'basicConfig'].includes(section) &&
      `${ai}/settings?view=accounting`,
    time
  )
  if (settings.error || info.error)
    return <section role="alert">{settings.error || info.error}</section>
  if (!settings.data) return <section>正在读取配置…</section>
  if (!settings.data.admin)
    return <section>请联系平台管理员管理运行环境。</section>
  if (!info.data) return <section>正在检查集群环境…</section>
  return (
    <Editor
      {...{ ai, section, base, reload }}
      current={settings.data}
      info={{
        ...info.data,
        accounting: meter.error ? 'unknown' : meter.data?.status,
      }}
    />
  )
}

function Editor({ ai, current, info, section, base, reload }) {
  const [confirmed, confirmSwitch] = useState(false)
  const [draft, set] = useState(null)
  const [busy, wait] = useState(false)
  const [message, notify] = useState('')
  const [error, warn] = useState('')
  const [arch, pick] = useState(info.architectures[0] || 'amd64')
  const [search, findProject] = useState('')
  const [result, report] = useState({})
  const s = draft || current
  const projects = s.projects || []
  const images = s.studioImages || {}
  const studio = section === 'studioConfig'
  const health = section === 'environment'
  const runtime = section === 'runtimes'
  const basic = section === 'basicConfig'
  const serving = section === 'servingConfig'
  const modeKey = `compute-guide:${globals.user?.username ||
    globals.user?.name ||
    'local'}:${base}`
  const [skip, setSkip] = useState(() => {
    try {
      return localStorage.getItem(modeKey) === 'inference'
    } catch {
      return false
    }
  })
  const switchMode = () => {
    setSkip(!skip)
    try {
      localStorage.setItem(modeKey, skip ? 'development' : 'inference')
    } catch {
      /* session only */
    }
  }
  const change = patch => {
    confirmSwitch(false)
    set({ ...s, ...patch })
    notify('')
    warn('')
  }
  function update(key, value) {
    if (key === 'vllm') change({ image: value })
    else change({ studioImages: { ...images, [key]: value } })
  }
  async function save(event) {
    event.preventDefault()
    if (!draft || busy) return
    const clean = {
      version: draft.version,
      runtimes: s.runtimes || [],
      profiles: s.profiles || [],
      proxy: !!s.proxy,
      projects,
      size: Number(draft.size),
      domain: draft.domain,
      storageClass: draft.storageClass || '',
      image: draft.image,
      studioImages: {},
    }
    Object.keys(images).forEach(k => {
      if (images[k].trim()) clean.studioImages[k] = images[k].trim()
    })
    clean.image = (clean.image || '').trim()
    clean.domain = (clean.domain || '').trim()
    wait(true)
    warn('')
    notify('')
    try {
      await call('put', `${ai}/settings`, clean)
      set(null)
      notify('配置已保存。')
      reload()
    } catch (e) {
      warn(fail(e))
    } finally {
      wait(false)
    }
  }
  async function check(image, tool) {
    if (busy) return
    wait(true)
    warn('')
    try {
      const data = await call('post', `${ai}/imagechecks`, {
        image,
        arch,
        tool,
      })
      report(prev => ({
        ...prev,
        [`${arch}:${image}:${tool}`]: data.result,
      }))
    } catch (e) {
      warn(fail(e))
    } finally {
      wait(false)
    }
  }
  const arches = info.architectures || []
  const namespaces = [...new Set([...info.namespaces, ...projects])]
  const system = ns =>
    /^(kube-|kubesphere-|panshu-|openshift-|istio-system$)/.test(ns)
  const missingProjects = projects.filter(n => !info.namespaces.includes(n))
  const storage = s.storageClass
    ? info.classes.includes(s.storageClass)
    : !!info.defaultClass
  const archMatch = r =>
    arches.length && (r.arch === 'multi' || arches.includes(r.arch))
  const toolsReady = Object.values(images).some(Boolean)
  const devImages = (s.runtimes || []).filter(
    r => r.tool !== 'vllm' && archMatch(r)
  )
  const published = projects.filter(
    ns => toolsReady || profilesFor(s, ns).some(t => archMatch(t.im))
  )
  const hardware = Object.entries(info.devices || {})
    .map(([k, v]) => `${k} × ${v}`)
    .join(' · ')
  const engines = (s.runtimes || []).filter(r => r.tool === 'vllm')
  const active = engines.find(r => r.image && r.image === s.image)
  const enabled = !!s.image && (!active || archMatch(active))
  const steps = [
    [
      'environment',
      '基础环境',
      !!info.controller && arches.length > 0,
      info.controller ? arches.join(' / ') || '未发现节点架构' : '控制器未就绪',
    ],
    [
      'basicConfig',
      '开放项目',
      !!projects.length && !missingProjects.length,
      missingProjects.length
        ? `项目不存在 · ${missingProjects.join('、')}`
        : `${projects.length} 个项目`,
    ],
    [
      'storageConfig',
      '存储与访问',
      storage,
      storage ? s.storageClass || info.defaultClass : '请选择集群已有的存储类',
    ],
    [
      'runtimes',
      '开发镜像',
      toolsReady || devImages.length > 0,
      '按节点架构登记并检测镜像',
    ],
    [
      'studioConfig',
      '开发环境',
      projects.length > 0 && published.length === projects.length,
      `已覆盖 ${published.length} / ${projects.length} 个项目`,
    ],
    [
      'servingConfig',
      skip ? '推理镜像' : '推理镜像（可选）',
      enabled,
      enabled
        ? '已选择默认引擎'
        : s.image
        ? '默认引擎架构不匹配'
        : '登记 vLLM 并选择默认引擎',
    ],
  ]
  const rows = [
    ['可分配设备总量', hardware || '未发现整卡，仍可使用 CPU 环境'],
    [
      '缺少开发环境的项目',
      projects.filter(n => !published.includes(n)).join('、') || '—',
    ],
    [
      '一键访问',
      s.proxy ? '已配置，需验证 HTTPS 和 WebSocket' : '未启用，使用手动连接',
    ],
    ['镜像目录', `${(s.runtimes || []).length} 个镜像`],
    [
      '当前账号',
      info.canCheck ? '可管理配置并检测镜像' : '可管理配置，未授予镜像检测权限',
    ],
    ['控制器', info.controller ? '可用' : '未就绪，请检查控制器容器'],
    ['项目', projects.length ? projects.join('、') : '尚未开放项目'],
    [
      '项目状态',
      !projects.length
        ? '尚未选择'
        : projects.filter(p => !info.namespaces.includes(p)).join('、') ||
          '已选项目均存在',
    ],
    [
      '存储类',
      s.storageClass
        ? info.classes.includes(s.storageClass)
          ? s.storageClass
          : '指定的存储类不存在'
        : info.defaultClass || '未设置默认存储类',
    ],
    ['节点架构', info.architectures.join('、') || '未发现架构标签'],
    [
      '开发工具',
      [
        ...Object.keys(images).map(k => tools[k]),
        ...(s.profiles || []).filter(p => p.enabled).map(p => p.title),
      ].join('、') || '未启用',
    ],
    ['推理服务', s.image ? '已配置镜像' : '未启用'],
  ]
  const visibleSteps = skip
    ? steps.filter(([key]) =>
        ['environment', 'basicConfig', 'servingConfig'].includes(key)
      )
    : steps
  const required = skip ? visibleSteps : steps.slice(0, 5)
  const incomplete =
    (runtime || serving) &&
    (s.runtimes || []).some(
      r =>
        (r.tool === 'vllm') === serving && (!r.id?.trim() || !r.image?.trim())
    )
  const changingEngine =
    serving && draft && current.image && current.image !== s.image
  const duplicate =
    (runtime || serving) &&
    (s.runtimes || []).some(
      (r, n, all) => r.id && all.some((x, j) => j < n && x.id === r.id)
    )
  const repeated =
    serving &&
    engines.some(
      (r, n) =>
        r.image &&
        engines.slice(0, n).some(x => x.image.trim() === r.image.trim())
    )
  const imageError = repeated
    ? '该推理镜像已登记，请移除重复项并直接选择已有引擎。'
    : duplicate
    ? '唯一标识已使用，请更换标识。'
    : incomplete
    ? '请填写唯一标识和内网镜像地址'
    : ''
  const next = required.find(step => !step[2])
  return (
    <div className={styles.schedule}>
      <section data-editing={!!draft || busy}>
        <h2>
          {sections[section]}
          {health && (
            <Link to={`${base}/${skip ? 'servingConfig' : 'runtimes'}`}>
              检测镜像 →
            </Link>
          )}
        </h2>
        <div className={styles.guide} role="status">
          <b>
            {skip ? '推理准备' : '开发准备'} ·{' '}
            {required.filter(step => step[2]).length} / {required.length}
          </b>
          <button
            disabled={busy || !!draft}
            onClick={switchMode}
            title="仅影响当前浏览器中的向导，不更改集群配置"
          >
            {skip ? '恢复开发准备' : '跳过开发准备，仅配置推理'}
          </button>
          {draft || busy ? (
            '请保存配置后继续'
          ) : next ? (
            next[0] === section ? (
              `当前步骤 · ${next[1]} · ${next[3]}`
            ) : (
              <Link to={`${base}/${next[0]}`}>下一步 · {next[1]} →</Link>
            )
          ) : skip ? (
            <Link to={`${base}/models`}>导入模型并部署 →</Link>
          ) : (
            <Link to={`${base}/catalog`}>查看可用开发环境 →</Link>
          )}
          {skip && !next && !draft && (
            <Link to={`${base}/serving`}>查看推理服务 →</Link>
          )}
          {skip &&
            !!next &&
            !draft &&
            !serving &&
            next?.[0] !== 'servingConfig' && (
              <Link to={`${base}/servingConfig`}>配置推理镜像 →</Link>
            )}
          {!basic && !draft && <Link to={`${base}/basicConfig`}>全部步骤</Link>}
        </div>
        {message && (
          <p role="status" className={styles.notice}>
            {message}{' '}
          </p>
        )}
        {error && (
          <p role="alert" className={styles.warning}>
            {error}
          </p>
        )}
        {(basic || health) && (
          <>
            <p>
              {skip
                ? '仅检查基础环境、开放项目和推理镜像。跳过开发步骤不会停用现有开发实例。'
                : '先开放项目，再准备存储、开发镜像和模板。这里只核对配置，不会启动实例。'}
              {draft && ' 请先保存再切换步骤。'}
            </p>
            {enabled && !draft && steps[0][2] && steps[1][2] && (
              <div className={styles.guide}>
                <b>推理配置已完成</b>
                准备含模型权重的存储卷，导入校验后即可部署并在线对话。
                <Link to={`${base}/models`}>前往模型中心 →</Link>
              </div>
            )}
            <div className={styles.steps}>
              {visibleSteps.map(([key, title, ok, detail], idx) => (
                <Link
                  key={key}
                  to={`${base}/${key}`}
                  onClick={e => {
                    if (draft) e.preventDefault()
                  }}
                >
                  <b>
                    {idx + 1}. {title}
                  </b>
                  <small className={ok ? styles.ready : styles.note}>
                    {ok ? '已配置' : idx === 5 ? '未启用' : '待处理'} · {detail}
                  </small>
                </Link>
              ))}
            </div>
            <p>
              运营计量（可选） ·{' '}
              {info.accounting
                ? accountingStatus(info.accounting)
                : '正在核验规则…'}
            </p>
            {health && !draft && published.length > 0 && (
              <Link to={`${base}/catalog`}>查看已发布的开发环境 →</Link>
            )}
          </>
        )}
        {(runtime || serving || basic) && (
          <details>
            <summary>离线环境如何准备镜像？</summary>
            <p>
              本集群架构为 {arches.join(' / ') || '未知'}
              。开发工具和推理引擎是独立扩展包，仅导入需要的工具。请在内网导入机使用匹配架构的制品，再填写内网仓库地址。
            </p>
            <p>
              开发工具使用 studio 包内的 import-studio.sh，推理使用 vllm 包内的
              import.sh。跨架构导入时指定 ARCH=amd64 或
              ARCH=arm64。混合集群请使用多架构索引或分别登记开发镜像。
            </p>
            <p>
              镜像检测会创建临时检测容器，点击检测时执行。架构匹配不代表支持对应的加速卡。
            </p>
          </details>
        )}
        {health ? (
          <>
            <table>
              <thead>
                <tr>
                  <th>检查项</th>
                  <th>检查结果</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, value]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              这里只检查配置与控制器就绪状态。请在开发镜像或推理镜像中按节点架构检测镜像。项目成员仍需对应资源的访问权限。
            </p>
          </>
        ) : (
          <>
            {basic && (
              <>
                <h3>开放项目 · {projects.length}</h3>
                <p>
                  开发与推理共用此名单。勾选项目不会给成员授予额外权限。移除项目前请先迁移关联资源。
                </p>
                {namespaces.length > 8 && (
                  <input
                    type="search"
                    aria-label="搜索可开放项目"
                    placeholder="输入项目名称筛选"
                    value={search}
                    onChange={e => findProject(e.target.value)}
                  />
                )}
                <div className={styles.projectChoices}>
                  {namespaces
                    .filter(ns => ns.includes(search.trim()))
                    .sort((x, y) => Number(system(x)) - Number(system(y)))
                    .map(ns => (
                      <label key={ns}>
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={projects.includes(ns)}
                          onChange={e =>
                            change({
                              projects: e.target.checked
                                ? [...projects, ns]
                                : projects.filter(p => p !== ns),
                            })
                          }
                        />
                        {ns}
                        {system(ns) && (
                          <small>系统项目 · 建议使用业务项目</small>
                        )}
                      </label>
                    ))}
                </div>
              </>
            )}
            {basic && (
              <p>
                保存开放项目后，前往{' '}
                {!skip && (
                  <>
                    <Link to={`${base}/storageConfig`}>配置存储</Link>，再{' '}
                    <Link to={`${base}/runtimes`}>登记开发镜像</Link> 或{' '}
                  </>
                )}
                <Link to={`${base}/servingConfig`}>配置推理服务</Link>。
              </p>
            )}
            {(runtime || serving) && (
              <label>
                模板与检测架构
                <select value={arch} onChange={e => pick(e.target.value)}>
                  {info.architectures.map(v => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            )}
            {(runtime || studio || serving) && (
              <EditorList
                {...{ s, change, arch, result, busy, check }}
                templates={studio}
                serving={serving}
                canCheck={info.canCheck && info.architectures.includes(arch)}
              />
            )}
            {runtime && Object.keys(images).length > 0 && (
              <details>
                <summary>已有开发工具（兼容旧实例）</summary>
                {Object.entries(images).map(([k, v]) => (
                  <label key={k}>
                    {tools[k]}
                    <input
                      value={v}
                      onChange={e => update(k, e.target.value)}
                    />
                    <button
                      onClick={() =>
                        change({
                          studioImages: Object.fromEntries(
                            Object.entries(images).filter(([id]) => id !== k)
                          ),
                        })
                      }
                    >
                      停用
                    </button>
                  </label>
                ))}
              </details>
            )}
            {studio && (
              <p>
                <Link to={`${base}/runtimes`}>管理开发镜像 →</Link>　
                <Link to={`${base}/instances`}>前往开发实例 →</Link>
              </p>
            )}
            {serving && (
              <>
                <p>默认引擎对所有开放项目生效，变更可能使现有服务重启。</p>
                <label>
                  默认推理引擎
                  <select
                    value={s.image || ''}
                    onChange={e => update('vllm', e.target.value)}
                  >
                    <option value="">未启用</option>
                    {[
                      ...new Set(
                        [
                          ...engines.filter(archMatch).map(x => x.image),
                          s.image,
                        ].filter(Boolean)
                      ),
                    ].map(v => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                {!enabled && (
                  <small>
                    {s.image
                      ? '请选择适配当前节点架构的镜像。'
                      : '不选择默认引擎时只保存镜像，不启用推理。'}
                  </small>
                )}
              </>
            )}
            {section === 'storageConfig' && (
              <>
                <h3>工作空间与访问方式</h3>
                <div className={styles.fields}>
                  <label>
                    默认存储类
                    <select
                      value={s.storageClass || ''}
                      onChange={e => change({ storageClass: e.target.value })}
                    >
                      <option value="">集群默认</option>
                      {info.classes.map(v => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    默认容量（GiB）
                    <input
                      type="number"
                      min="1"
                      max="65536"
                      value={s.size}
                      onChange={e => change({ size: e.target.value })}
                    />
                  </label>
                  <label>
                    访问域名（留空使用端口转发）
                    <input
                      value={s.domain || ''}
                      placeholder="studio.example.com"
                      onChange={e => change({ domain: e.target.value })}
                    />
                  </label>
                </div>
                <p>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!s.proxy}
                      onChange={e => change({ proxy: e.target.checked })}
                    />{' '}
                    新模板启用浏览器一键访问
                  </label>
                  请使用与管理控制台隔离的专用开发域名。域名访问需提前配置通配
                  DNS、Ingress 与 TLS。存储默认值仅用于新建工作空间。
                </p>
              </>
            )}
            {changingEngine && (
              <label className={styles.warning}>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={e => confirmSwitch(e.target.checked)}
                />{' '}
                确认切换或停用默认引擎，现有推理服务可能重启
              </label>
            )}
            <div className={styles.configActions}>
              <button
                disabled={
                  busy ||
                  !draft ||
                  !!imageError ||
                  (changingEngine && !confirmed) ||
                  Object.values(images).some(v => !v.trim()) ||
                  (s.enableEngine && !s.image?.trim())
                }
                className={styles.primary}
                onClick={save}
              >
                {busy ? '处理中…' : '保存配置'}
              </button>
              <button
                disabled={busy || !draft}
                onClick={() => {
                  set(null)
                  warn('')
                }}
              >
                放弃修改
              </button>
              {draft && <span>{imageError || '有未保存的修改'}</span>}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
