import React, { useState, useEffect } from 'react'
import { safeLoad, safeDump } from 'js-yaml'
import { nativeCall } from './nativeApi'
import styles from './workspace.scss'

const resources = {
  namespaces: ['v1', 'Namespace'],
  services: ['v1', 'Service'],
  pods: ['v1', 'Pod'],
  configmaps: ['v1', 'ConfigMap'],
  persistentvolumeclaims: ['v1', 'PersistentVolumeClaim'],
  persistentvolumes: ['v1', 'PersistentVolume'],
  storageclasses: ['storage.k8s.io/v1', 'StorageClass'],
  deployments: ['apps/v1', 'Deployment'],
  daemonsets: ['apps/v1', 'DaemonSet'],
  statefulsets: ['apps/v1', 'StatefulSet'],
  jobs: ['batch/v1', 'Job'],
  cronjobs: ['batch/v1', 'CronJob'],
  ingresses: ['networking.k8s.io/v1', 'Ingress'],
  networkpolicies: ['networking.k8s.io/v1', 'NetworkPolicy'],
  customresourcedefinitions: [
    'apiextensions.k8s.io/v1',
    'CustomResourceDefinition',
  ],
}
export default function Change({ kind, url, namespace, row, verb, done }) {
  const node = kind === 'nodes'
  const edit = verb === 'update' && !node
  const text = edit || verb === 'create'
  const [yaml, set] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(edit)
  const [preview, review] = useState(null)
  const [name, type] = useState('')
  useEffect(() => {
    let active = true
    if (edit) {
      nativeCall('get', `${url}/manifest`, {
        resource: kind,
        namespace,
        name: row.name,
      })
        .then(obj => {
          if (active) {
            if (
              obj.metadata.uid !== row.uid ||
              obj.metadata.resourceVersion !== row.resourceVersion
            )
              fail('对象已变化，请刷新后再试')
            else set(safeDump(obj, { noRefs: true, lineWidth: -1 }))
            wait(false)
          }
        })
        .catch(e => {
          if (active) {
            fail(e.message)
            wait(false)
          }
        })
    } else if (verb === 'create') {
      const [apiVersion, typeName] = resources[kind]
      set(
        safeDump({
          apiVersion,
          kind: typeName,
          metadata: { name: '', ...(namespace ? { namespace } : {}) },
          ...(kind === 'configmaps'
            ? { data: {} }
            : kind === 'namespaces'
            ? {}
            : { spec: {} }),
        })
      )
    }
    return () => {
      active = false
    }
  }, [verb, row, kind, namespace, url, edit])
  async function submit() {
    fail('')
    wait(true)
    try {
      if (preview) {
        const result = await nativeCall('post', preview.endpoint, {
          ...preview.payload,
          confirm: name,
        })
        if (result.applied) done()
        else fail('未执行变更，请重新检查')
      } else {
        const manifest = text ? safeLoad(yaml) : undefined
        const target = row.name || manifest?.metadata?.name
        if (!target || typeof target !== 'string')
          throw new Error('请填写 metadata.name')
        const payload = {
          verb,
          uid: row.uid,
          resourceVersion: row.resourceVersion,
          manifest,
          ...(node ? { unschedulable: !row.unschedulable } : {}),
        }
        const endpoint = `${url}/changes?${new URLSearchParams({
          resource: kind,
          namespace,
          name: target,
        })}`
        const result = await nativeCall('post', endpoint, payload)
        if (result.applied === false) review({ target, payload, endpoint })
      }
    } catch (e) {
      fail(
        e.name === 'YAMLException'
          ? 'YAML 格式有误，请检查缩进和字段'
          : e.message
      )
    }
    wait(false)
  }
  return (
    <>
      {text && (
        <textarea
          spellCheck={false}
          aria-label="资源 YAML"
          value={yaml}
          disabled={busy || !!preview}
          onChange={e => set(e.target.value)}
        />
      )}
      {node && <p>只修改节点调度状态，不驱逐已运行的 Pod。</p>}
      {verb === 'delete' && (
        <p role="alert">
          删除可能连带移除下属资源或数据，请核对集群、对象和备份。
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={styles.bar}>
        {preview && (
          <>
            目标集群预检通过，请输入 <b>{preview.target}</b> 确认
            <input
              aria-label="确认对象名称"
              value={name}
              onChange={e => type(e.target.value)}
            />
            <button
              disabled={busy}
              onClick={() => {
                review(null)
                type('')
              }}
            >
              返回
            </button>
          </>
        )}
        <button
          className={styles.primary}
          disabled={
            busy ||
            (text && !yaml.trim()) ||
            (preview && name !== preview.target)
          }
          onClick={submit}
        >
          {busy ? '处理中…' : preview ? '确认执行' : '服务端预检'}
        </button>
      </div>
    </>
  )
}
