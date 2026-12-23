import React from 'react'
import styles from './index.scss'

export const tools = {
  jupyterlab: 'JupyterLab',
  'code-server': 'VS Code Web',
  vllm: 'vLLM',
}
export const devices = { cpu: 'CPU', gpu: 'NVIDIA GPU', npu: 'Ascend NPU' }
function imageFramework(tool, device, image) {
  const tag = (image || '')
    .split('/')
    .pop()
    .split(':')[1]
  if (tag && !image.includes('@')) return `${tools[tool]} · 镜像 ${tag}`
  const bundled = tool === 'vllm' ? device === 'gpu' : device === 'cpu'
  const version = tool === 'vllm' ? 'v0.11.0' : 'v1.5.0'
  return bundled
    ? `${tools[tool]} · 扩展包 ${version}`
    : `${tools[tool]} · ${devices[device]}（自备镜像）`
}
const developmentTools = {
  jupyterlab: tools.jupyterlab,
  'code-server': tools['code-server'],
}
export function imagePreset(tool, arch, device, items) {
  const name = `${tool}-${device}-${arch}`
  const ids = new Set(items.map(x => x.id))
  let id = name
  for (let n = 2; ids.has(id); n += 1) id = `${name}-${n}`
  return {
    tool,
    arch,
    device,
    id,
    image: '',
    framework: imageFramework(tool, device),
  }
}
export function profilesFor(s, ns) {
  const permits = x => !x.projects?.length || x.projects.includes(ns)
  return (s.profiles || [])
    .filter(t => t.enabled && permits(t))
    .map(t => ({
      ...t,
      im: s.runtimes?.find(i => i.id === t.runtime && permits(i)),
    }))
    .filter(t => t.im)
}
export function EditorList({
  s,
  change,
  templates,
  serving = false,
  check,
  arch,
  result,
  busy,
  canCheck,
}) {
  const key = templates ? 'profiles' : 'runtimes'
  const items = s[key] || []
  const options = (s.runtimes || []).filter(i => i.tool !== 'vllm')
  const modify = (n, patch) =>
    change({ [key]: items.map((x, j) => (j === n ? { ...x, ...patch } : x)) })
  const add = (tool, device) =>
    change({
      [key]: items.concat(
        templates
          ? {
              id: '',
              title: '',
              runtime: options[0].id,
              enabled: true,
              cpu: 2,
              memory: 4,
              cards: options[0].device === 'cpu' ? 0 : 1,
              hours: 8,
              size: s.size || 20,
            }
          : imagePreset(tool, arch, device, items)
      ),
    })
  return (
    <>
      <p>
        {templates
          ? '选择已登记的开发镜像。用户可调整默认规格，模型和资源池限制在调度时生效。'
          : serving
          ? '登记 vLLM 推理镜像后，选择默认引擎并保存。仅登记不会启用推理。'
          : '开发实例使用 JupyterLab 或 VS Code Web。登记后请配置开发环境模板。'}
      </p>
      {!templates && (
        <>
          <div className={styles.actions}>
            <b>内置模板</b>
            {Object.entries(
              serving ? { vllm: tools.vllm } : developmentTools
            ).map(([tool, title]) => (
              <button
                key={tool}
                disabled={busy}
                onClick={() => add(tool, serving ? 'gpu' : 'cpu')}
              >
                ＋ {title}
              </button>
            ))}
          </div>
          <small>
            模板使用所选架构。请填写已导入的内网镜像地址，版本随镜像标签填写，可手动修改。检测会创建临时容器，不申请加速卡。
          </small>
        </>
      )}
      {items.map((x, n) => {
        if (!templates && (x.tool === 'vllm') !== serving) return null
        const set = changes => {
          const patch = { ...changes }
          if (
            !templates &&
            x.framework === imageFramework(x.tool, x.device, x.image)
          ) {
            patch.framework = imageFramework(
              patch.tool || x.tool,
              patch.device || x.device,
              patch.image ?? x.image
            )
          }
          if (!templates && (patch.tool || patch.arch || patch.device)) {
            const others = items.filter((_, j) => j !== n)
            const before = imagePreset(x.tool, x.arch, x.device, others)
            const after = imagePreset(
              patch.tool || x.tool,
              patch.arch || x.arch,
              patch.device || x.device,
              others
            )
            if (x.id === before.id) patch.id = after.id
          }
          if (
            serving &&
            x.image &&
            s.image === x.image &&
            patch.image != null
          ) {
            change({
              image: patch.image,
              [key]: items.map((row, j) =>
                j === n ? { ...row, ...patch } : row
              ),
            })
          } else modify(n, patch)
        }
        const input = (label, k, opts, max) => (
          <label>
            {label}
            {opts ? (
              <select
                value={x[k] || ''}
                onChange={e => {
                  const value = e.target.value
                  if (k === 'runtime') {
                    const next = options.find(o => o.id === value)
                    set({
                      runtime: value,
                      projects: [],
                      pool: '',
                      model: '',
                      cards: next.device === 'cpu' ? 0 : 1,
                    })
                  } else set({ [k]: value })
                }}
              >
                {Object.entries(opts).map(([id, v]) => (
                  <option key={id} value={id}>
                    {v}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={max ? 'number' : 'text'}
                placeholder={
                  k === 'image'
                    ? `仓库地址/项目/${
                        serving ? 'vllm-openai:v0.11.0' : `${x.tool}:v1.5.0`
                      }`
                    : undefined
                }
                min={['cards', 'hours'].includes(k) ? 0 : 1}
                max={max}
                value={x[k] ?? ''}
                onChange={e =>
                  set({
                    [k]: max
                      ? Number(e.target.value)
                      : e.target.value.trimStart(),
                  })
                }
              />
            )}
          </label>
        )
        const im = options.find(o => o.id === x.runtime)
        return (
          <fieldset
            key={`${key + items.length}-${n}`}
            disabled={busy}
            className={styles.editorCard}
          >
            <legend>{x.title || x.id || '新增配置'}</legend>
            <div className={styles.fields}>
              {input('唯一标识（英文小写、数字、连字符）', 'id')}
              {templates ? (
                <>
                  {input('展示名称', 'title')}
                  {input(
                    '开发镜像',
                    'runtime',
                    Object.fromEntries(
                      options.map(i => [
                        i.id,
                        `${i.id} · ${tools[i.tool]} · ${i.arch} · ${
                          devices[i.device]
                        }`,
                      ])
                    )
                  )}
                  {input('说明', 'description')}
                  {input('CPU 核数', 'cpu', null, 256)}
                  {input('内存 GiB', 'memory', null, 4096)}
                  {im?.device !== 'cpu' && input('整卡数量', 'cards', null, 16)}
                  {input('工作空间 GiB', 'size', null, 65536)}
                  {input('自动关机小时数（0 不限）', 'hours', null, 720)}
                  {im?.device !== 'cpu' && (
                    <>
                      {input('限定资源池标识（可选）', 'pool')}
                      {input('限定设备型号标签（可选）', 'model')}
                    </>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      checked={x.enabled}
                      onChange={e => set({ enabled: e.target.checked })}
                    />{' '}
                    开放使用
                  </label>
                  <label>
                    环境变量（每行 KEY=value，勿填密钥）
                    <textarea
                      defaultValue={Object.entries(x.env || {})
                        .map(([k, v]) => `${k}=${v}`)
                        .join('\n')}
                      onChange={e =>
                        set({
                          env: Object.fromEntries(
                            e.target.value
                              .split('\n')
                              .filter(Boolean)
                              .map(line => {
                                const [k, ...v] = line.split('=')
                                return [k, v.join('=')]
                              })
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    启动参数（每行一个）
                    <textarea
                      defaultValue={(x.args || []).join('\n')}
                      onChange={e =>
                        set({
                          args: e.target.value.split('\n').filter(Boolean),
                        })
                      }
                    />
                  </label>
                </>
              ) : (
                <>
                  {input(
                    '工具',
                    'tool',
                    serving ? { vllm: tools.vllm } : developmentTools
                  )}
                  {input('架构', 'arch', {
                    amd64: 'AMD64',
                    arm64: 'ARM64',
                    multi: '多架构',
                  })}
                  {input('硬件', 'device', devices)}
                  {input('框架与版本', 'framework')}
                  {input('内网镜像地址（含版本）', 'image')}
                </>
              )}
              {x.tool !== 'vllm' && (
                <div>
                  开放项目（不勾选则沿用上级范围）
                  {(s.projects || [])
                    .filter(
                      ns =>
                        !templates ||
                        !im?.projects?.length ||
                        im.projects.includes(ns)
                    )
                    .map(ns => (
                      <label key={ns}>
                        <input
                          type="checkbox"
                          checked={!!x.projects?.includes(ns)}
                          onChange={e =>
                            set({
                              projects: e.target.checked
                                ? [...(x.projects || []), ns]
                                : (x.projects || []).filter(v => v !== ns),
                            })
                          }
                        />
                        {ns}
                      </label>
                    ))}
                </div>
              )}
            </div>
            <div className={styles.actions}>
              {!templates && (
                <>
                  <button
                    disabled={
                      !canCheck ||
                      !x.image ||
                      (x.arch !== 'multi' && x.arch !== arch)
                    }
                    onClick={() => check(x.image, x.tool)}
                  >
                    检测镜像
                  </button>
                  <span role="status">
                    {result[`${arch}:${x.image}:${x.tool}`]}
                  </span>
                </>
              )}
              <button
                className={styles.danger}
                disabled={serving && !!s.image && x.image === s.image}
                title={
                  serving && s.image && x.image === s.image
                    ? '请先切换默认引擎'
                    : undefined
                }
                onClick={() =>
                  change({ [key]: items.filter((_, j) => j !== n) })
                }
              >
                移除
              </button>
            </div>
          </fieldset>
        )
      })}
      {templates && (
        <button disabled={busy || !options.length} onClick={add}>
          ＋ 添加模板
        </button>
      )}
      {templates && !options.length && <p>请先登记开发镜像。</p>}
    </>
  )
}
