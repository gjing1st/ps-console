import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { call } from './schedule'
import { useData, fail } from './aiData'
import styles from './index.scss'

export const sections = {
  basicConfig: '基础配置',
  runtimes: 'AI 运行环境',
  studioConfig: '开发环境配置',
  servingConfig: '推理服务配置',
  environment: '环境健康检查',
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
      info={info.data}
    />
  )
}

function Editor({ ai, current, info, section, base, reload }) {
  const [draft, set] = useState(null)
  const [busy, wait] = useState(false)
  const [message, notify] = useState('')
  const [error, warn] = useState('')
  const [arch, pick] = useState(info.architectures[0] || 'amd64')
  const [result, report] = useState({})
  const s = draft || current
  const projects = s.projects || []
  const images = s.studioImages || {}
  const studio = section === 'studioConfig'
  const health = section === 'environment'
  const runtime = section === 'runtimes'
  const basic = section === 'basicConfig'
  const serving = section === 'servingConfig'
  const change = patch => {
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
      notify('配置已保存，控制器将在下一轮同步时读取。')
      reload()
    } catch (e) {
      warn(fail(e))
    } finally {
      wait(false)
    }
  }
  async function check(image) {
    if (busy) return
    wait(true)
    warn('')
    try {
      const data = await call('post', `${ai}/imagechecks`, { image, arch })
      report(prev => ({ ...prev, [`${arch}:${image}`]: data.result }))
    } catch (e) {
      warn(fail(e))
    } finally {
      wait(false)
    }
  }
  const rows = [
    [
      '当前账号',
      info.canCheck ? '可管理配置并检测镜像' : '可管理配置，未授予镜像检测权限',
    ],
    ['控制器', info.controller ? '可用' : '未就绪，请检查控制器容器'],
    ['项目', projects.length ? projects.join('、') : '尚未开放项目'],
    [
      '项目状态',
      projects.filter(p => !info.namespaces.includes(p)).join('、') ||
        '未发现已删除的项目',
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
      Object.keys(images)
        .map(k => tools[k])
        .join('、') || '未启用',
    ],
    ['推理服务', s.image ? '已配置镜像' : '未启用'],
  ]
  return (
    <div className={styles.schedule}>
      <section data-editing={!!draft || busy}>
        <h2>
          {sections[section]}
          {health && <Link to={`${base}/runtimes`}>检测镜像 →</Link>}
        </h2>
        {message && (
          <p role="status" className={styles.notice}>
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className={styles.warning}>
            {error}
          </p>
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
              这里只检查配置与控制器就绪状态。请在 AI
              运行环境中按节点架构检测镜像。项目成员仍需对应资源的访问权限。
            </p>
          </>
        ) : (
          <>
            {(basic || studio || serving) && (
              <>
                <h3>开放项目 · {projects.length}</h3>
                <p>
                  开发与推理共用此名单。勾选项目不会给成员授予额外权限。移除项目前请先迁移关联资源。
                </p>
                <div className={styles.projectChoices}>
                  {[...new Set([...info.namespaces, ...projects])].map(ns => (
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
                    </label>
                  ))}
                </div>
              </>
            )}
            {basic && (
              <p>
                选择项目后，前往{' '}
                <Link to={`${base}/studioConfig`}>配置开发环境</Link> 或{' '}
                <Link to={`${base}/servingConfig`}>配置推理服务</Link>。
              </p>
            )}
            {!basic && (
              <>
                <h3>运行镜像</h3>
                <p>
                  勾选工具并填写内网镜像地址即可启用。离线集群需先导入对应架构的扩展制品。取消勾选并保存将停用该工具。
                </p>
                <p>
                  检测会在所选架构的一个 Linux 节点上临时拉取镜像并运行
                  /bin/true，结束后删除检测容器。仅检测可信镜像。
                </p>
                <label>
                  检测架构{' '}
                  <select
                    value={arch}
                    disabled={busy}
                    onChange={e => pick(e.target.value)}
                  >
                    {info.architectures.map(a => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
                {Object.keys(tools)
                  .filter(
                    k => runtime || (studio ? k !== 'vllm' : k === 'vllm')
                  )
                  .map(k => {
                    const value = k === 'vllm' ? s.image : images[k]
                    const enabled =
                      k === 'vllm'
                        ? draft?.enableEngine ?? !!value
                        : value != null
                    return (
                      <div className={styles.runtimeRow} key={k}>
                        <label>
                          <input
                            type="checkbox"
                            disabled={busy}
                            checked={enabled}
                            onChange={e => {
                              if (k === 'vllm')
                                change({
                                  image: e.target.checked ? current.image : '',
                                  enableEngine: e.target.checked,
                                })
                              else if (e.target.checked) update(k, '')
                              else {
                                const next = { ...images }
                                delete next[k]
                                change({ studioImages: next })
                              }
                            }}
                          />
                          {tools[k]}
                        </label>
                        {enabled && (
                          <>
                            <input
                              disabled={busy}
                              aria-label={`${tools[k]} 镜像`}
                              value={value || ''}
                              onChange={e => update(k, e.target.value)}
                              placeholder={`registry.example.com/ai/${k}:版本`}
                            />
                            <button
                              disabled={
                                busy ||
                                !value?.trim() ||
                                !info.canCheck ||
                                !info.architectures.includes(arch)
                              }
                              onClick={() => check(value.trim())}
                            >
                              检测镜像
                            </button>
                            <small role="status">
                              {result[`${arch}:${value?.trim()}`]}
                            </small>
                          </>
                        )}
                      </div>
                    )
                  })}
              </>
            )}
            {studio && (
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
                  域名访问需提前配置通配 DNS 与
                  TLS。存储默认值仅用于新建工作空间。
                </p>
              </>
            )}
            <div className={styles.configActions}>
              <button
                disabled={
                  busy ||
                  !draft ||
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
              {draft && <span>有未保存的修改</span>}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
