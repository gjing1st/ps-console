import React, { useEffect, useImperativeHandle, useState } from 'react'
import { get, set, cloneDeep, isEqual } from 'lodash'
import { Button, Notify } from '@kube-design/components'
import { Modal } from 'components/Base'
import CreateModal from 'components/Modals/Create'
import { nativeCall } from './nativeApi'
import styles from './workload.scss'

const kinds = {
  deployments: 'Deployment',
  statefulsets: 'StatefulSet',
  daemonsets: 'DaemonSet',
}
const valid = s => /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(s)
const pod = 'spec.template.spec'
const first = `${pod}.containers[0]`
function initial(kind, namespace) {
  return {
    apiVersion: 'apps/v1',
    kind: kinds[kind],
    metadata: { name: '', namespace },
    spec: {
      ...(kind === 'daemonsets' ? {} : { replicas: 1 }),
      selector: { matchLabels: { app: '' } },
      template: {
        metadata: { labels: { app: '' } },
        spec: {
          containers: [
            { name: 'main', image: '', imagePullPolicy: 'IfNotPresent' },
          ],
        },
      },
    },
  }
}

function stage(index) {
  return function Fields({ formRef, formTemplate, module, targets, editing }) {
    const data = formTemplate[kinds[module]]
    const [error, fail] = useState('')
    const [, draw] = useState(0)
    const change = (path, value) => {
      set(data, path, value)
      if (path === 'metadata.name') {
        set(data, 'spec.selector.matchLabels.app', value)
        set(data, 'spec.template.metadata.labels.app', value)
        if (module === 'statefulsets') set(data, 'spec.serviceName', value)
      }
      draw(n => n + 1)
    }
    useImperativeHandle(formRef, () => ({
      validate(next) {
        const m = data?.metadata
        if (
          !m ||
          !targets.includes(m.namespace) ||
          (!editing && !valid(m.name))
        )
          return fail(
            '请选择允许写入的项目，填写有效名称（小写字母、数字或连字符，最长 63 位）'
          )
        if (
          index === 1 &&
          (!valid(get(data, `${first}.name`)) ||
            typeof get(data, `${first}.image`) !== 'string' ||
            !get(data, `${first}.image`).trim() ||
            (module !== 'daemonsets' &&
              (!Number.isInteger(data.spec.replicas) ||
                data.spec.replicas < 0)))
        )
          return fail('请填写有效的容器名称、镜像和副本数')
        if (
          index === 2 &&
          managed &&
          !String(mount[0].mountPath || '').startsWith('/')
        )
          return fail('请填写绝对挂载路径')
        next()
      },
    }))
    if (!data?.metadata || !data?.spec?.template?.spec?.containers?.length)
      return <p role="alert">请在 YAML 中补全工作负载及容器配置。</p>
    const field = (
      label,
      path,
      placeholder = '',
      type = 'text',
      disabled = false
    ) => (
      <label>
        {label}
        <input
          aria-label={label}
          type={type}
          disabled={disabled}
          min="0"
          placeholder={placeholder}
          value={get(data, path, '')}
          onChange={e =>
            change(
              path,
              type === 'number' && e.target.value !== ''
                ? Number(e.target.value)
                : e.target.value
            )
          }
        />
      </label>
    )
    const volume = get(data, `${pod}.volumes`, [])
    const mount = get(data, `${first}.volumeMounts`, [])
    const custom = volume.length > 0 || mount.length > 0
    const managed =
      volume.length === 1 &&
      mount.length === 1 &&
      volume[0].name === 'scratch' &&
      volume[0].emptyDir &&
      mount[0].name === 'scratch'
    return (
      <div className={styles.fields}>
        {index === 0 && (
          <>
            <label>
              项目
              <select
                aria-label="目标项目"
                disabled={editing}
                value={data.metadata.namespace || ''}
                onChange={e => change('metadata.namespace', e.target.value)}
              >
                <option value="" disabled>
                  请选择目标项目
                </option>
                {targets.map(n => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            {field('名称', 'metadata.name', '例如 web-api', 'text', editing)}
            {module === 'statefulsets' &&
              field(
                '服务名称',
                'spec.serviceName',
                '填写已有的无头服务名称',
                'text',
                editing
              )}
            <small>
              项目对应目标集群的命名空间。
              {module === 'statefulsets' ? '需要预先创建无头服务。' : ''}
            </small>
          </>
        )}
        {index === 1 && (
          <>
            {module !== 'daemonsets' &&
              field('容器组副本数量', 'spec.replicas', '', 'number')}
            {field('容器名称', `${first}.name`)}
            {field('容器镜像', `${first}.image`, '例如 nginx:1.27')}
            <label>
              镜像拉取策略
              <select
                value={get(data, `${first}.imagePullPolicy`, 'IfNotPresent')}
                onChange={e =>
                  change(`${first}.imagePullPolicy`, e.target.value)
                }
              >
                {['IfNotPresent', 'Always', 'Never'].map(s => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <small>
              表单编辑第一个容器。多容器、环境变量、探针等可通过编辑 YAML 设置。
            </small>
          </>
        )}
        {index === 2 && (
          <>
            <h4>存储卷</h4>
            {custom && !managed ? (
              <p>已有挂载配置将保留，请在 YAML 中管理。</p>
            ) : (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={!!managed}
                    onChange={e => {
                      change(
                        `${pod}.volumes`,
                        e.target.checked
                          ? [{ name: 'scratch', emptyDir: {} }]
                          : []
                      )
                      change(
                        `${first}.volumeMounts`,
                        e.target.checked
                          ? [{ name: 'scratch', mountPath: '/data' }]
                          : []
                      )
                    }}
                  />{' '}
                  挂载临时卷（emptyDir）
                </label>
                {managed &&
                  field('挂载路径', `${first}.volumeMounts[0].mountPath`)}
                <small>
                  临时数据随容器组删除。持久卷声明可在 YAML 中设置。
                </small>
              </>
            )}
          </>
        )}
        {index === 3 && (
          <>
            {field(
              '描述',
              ['metadata', 'annotations', 'kubesphere.io/description'],
              '',
              'text'
            )}
            {field(
              '终止宽限期（秒）',
              `${pod}.terminationGracePeriodSeconds`,
              '30',
              'number'
            )}
            <small>
              提交前将调用目标 Kubernetes API 进行服务端预检，确认后才会写入。
            </small>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    )
  }
}
const steps = [
  ['BASIC_INFORMATION', 'cdn'],
  ['POD_SETTINGS', 'docker'],
  ['STORAGE_SETTINGS', 'storage'],
  ['ADVANCED_SETTINGS', 'slider'],
].map(([title, icon], i) => ({
  title,
  icon,
  component: stage(i),
  required: true,
}))

export default function NativeWorkload({
  kind,
  cluster,
  url,
  targets,
  panel,
  close,
  done,
}) {
  const { row, mode } = panel
  const editing = !!row.uid
  const [source, load] = useState(null)
  const [failure, fail] = useState('')
  const [pending, wait] = useState(false)
  const [revisions, history] = useState([])
  const [revision, choose] = useState('')
  const [preview, review] = useState(null)
  const [confirm, type] = useState('')
  const special = ['重新部署', '回滚'].includes(mode)
  useEffect(() => {
    let active = true
    async function start() {
      if (!editing) {
        load(initial(kind, targets.length === 1 ? targets[0] : ''))
        return
      }
      const params = {
        resource: kind,
        namespace: row.namespace,
        name: row.name,
      }
      const obj = await nativeCall('get', `${url}/manifest`, params)
      if (
        obj.metadata.uid !== row.uid ||
        obj.metadata.resourceVersion !== row.resourceVersion
      )
        throw new Error('对象已变化，请关闭窗口并刷新列表')
      if (mode === '回滚') {
        const result = await nativeCall('get', `${url}/manifest`, {
          ...params,
          history: true,
        })
        if (
          result.uid !== row.uid ||
          result.resourceVersion !== row.resourceVersion
        )
          throw new Error('版本已变化，请刷新')
        if (active)
          history(
            result.items.map(v => ({
              ...v,
              current: isEqual(v.template, obj.spec.template),
            }))
          )
      }
      if (active) load(obj)
    }
    start().catch(e => {
      if (active) fail(e.message)
    })
    return () => {
      active = false
    }
  }, [])
  async function submit(obj) {
    if (pending) return
    wait(true)
    try {
      if (preview) {
        const result = await nativeCall('post', preview.endpoint, {
          ...preview.payload,
          confirm,
        })
        if (!result.applied) throw new Error('未执行变更，请重新检查')
        done()
        return
      }
      const manifest = cloneDeep(obj)
      const { name, namespace } = manifest?.metadata || {}
      if (
        !name ||
        !targets.includes(namespace) ||
        manifest.kind !== kinds[kind] ||
        (editing && (row.name !== name || row.namespace !== namespace))
      )
        throw new Error('请核对目标项目、名称及工作负载类型')
      if (mode === '重新部署')
        set(manifest, 'spec.template.metadata.annotations', {
          ...manifest.spec.template.metadata?.annotations,
          'kubectl.kubernetes.io/restartedAt': new Date().toISOString(),
        })
      if (mode === '回滚')
        manifest.spec.template = revisions.find(
          v => String(v.revision) === revision
        ).template
      const endpoint = `${url}/changes?${new URLSearchParams({
        resource: kind,
        namespace,
        name,
      })}`
      const payload = {
        verb: editing ? 'update' : 'create',
        uid: row.uid,
        resourceVersion: row.resourceVersion,
        manifest,
      }
      const result = await nativeCall('post', endpoint, payload)
      if (result.applied !== false) throw new Error('预检响应异常')
      review({ payload, endpoint, name, namespace })
    } catch (e) {
      Notify.error({ content: e.message })
    } finally {
      wait(false)
    }
  }
  const title = row.name
    ? `${mode} · ${cluster} / ${row.namespace} / ${row.name}`
    : `${mode} · ${cluster}`
  if (source && !special && !preview)
    return (
      <CreateModal
        visible
        title={title}
        module={kind}
        onlyCode={mode === '编辑 YAML'}
        editing={editing}
        targets={targets}
        steps={steps}
        formTemplate={{ [kinds[kind]]: source }}
        onCancel={close}
        isSubmitting={pending}
        codeOkBtnText="服务端预检"
        okBtnText="服务端预检"
        onOk={value => submit(value?.[kinds[kind]])}
      />
    )
  return (
    <Modal visible title={title} width={620} hideFooter onCancel={close}>
      <div className={styles.fields}>
        {failure ? (
          <p role="alert">{failure}</p>
        ) : !source ? (
          '正在读取工作负载…'
        ) : preview ? (
          <>
            <p>
              预检通过 · {cluster} / {preview.namespace} / {preview.name}
            </p>
            <p>
              {preview.payload.manifest.spec.template.spec.containers
                .map(x => x.image)
                .join('、')}
            </p>
            <label>
              输入 {preview.name} 确认
              <input
                aria-label="确认对象名称"
                value={confirm}
                onChange={e => type(e.target.value)}
              />
            </label>
            <Button
              type="control"
              disabled={pending || confirm !== preview.name}
              onClick={() => submit()}
            >
              确认执行
            </Button>
          </>
        ) : (
          <>
            <p>项目 · {row.namespace}</p>
            {mode === '回滚' ? (
              <label>
                历史版本
                <select
                  aria-label="历史版本"
                  value={revision}
                  onChange={e => choose(e.target.value)}
                >
                  <option value="" disabled>
                    {revisions.length
                      ? '选择要恢复的 Pod 模板'
                      : '暂无可用版本'}
                  </option>
                  {revisions.map(r => (
                    <option
                      key={r.revision}
                      value={r.revision}
                      disabled={r.current}
                    >
                      {r.current ? '当前 · ' : ''}
                      版本 {r.revision} ·{' '}
                      {r.template.spec.containers.map(x => x.image).join('、')}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>
                将更新 Pod 模板的重启时间。使用 OnDelete
                策略时需要手动重建容器组。
              </p>
            )}
            <Button
              type="control"
              disabled={pending || (mode === '回滚' && !revision)}
              onClick={() => submit(source)}
            >
              服务端预检
            </Button>
          </>
        )}
        <Button disabled={pending} onClick={close}>
          取消
        </Button>
      </div>
    </Modal>
  )
}
