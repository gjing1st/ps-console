import { observer } from 'mobx-react'
import React, { useState, useEffect } from 'react'
import { Button } from '@kube-design/components'
import { Modal } from 'components/Base'
import { AccessTemplates } from './NativePermissions'
import styles from './native.scss'

import { api, nativeCall } from './nativeApi'

export { nativeCall } from './nativeApi'
function Summary({ data: c }) {
  const caps = c.capabilities || {}
  return (
    <div className={styles.summary}>
      {[
        ['API 地址', c.endpoint],
        ['Kubernetes', c.kubernetesVersion],
        ['集群 UID', c.uid],
        [
          '节点',
          c.ready
            ? `${c.nodeCount} 个 · ${(c.nodes || []).join('、')}`
            : '未知',
        ],
        [
          '客户端证书',
          c.expires ? new Date(c.expires).toLocaleString() : '令牌认证',
        ],
        ['最近检测', new Date(c.checkedAt).toLocaleString()],
        ...[
          ['workloads', '工作负载'],
          ['storage', '存储'],
          ['metrics', '资源指标'],
        ].map(([k, v]) => [
          v,
          caps[k] === 'discovered' ? '已发现 API' : '未确认',
        ]),
      ].map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          {v}
        </div>
      ))}
    </div>
  )
}

const resources = {
  nodes: '节点',
  namespaces: '命名空间',
  pods: 'Pod',
  services: '服务',
  deployments: 'Deployment',
}
function Explorer({ cluster }) {
  const [kind, pick] = useState('nodes')
  const [namespace, change] = useState('default')
  const [page, set] = useState({})
  const [query, load] = useState(null)
  const scoped = !['nodes', 'namespaces'].includes(kind)
  useEffect(() => {
    if (!query) return
    let active = true
    set({ loading: true })
    nativeCall('get', `${api}/${cluster.uid}/resources`, query)
      .then(result => {
        if (active) set(result)
      })
      .catch(e => {
        if (active) set({ error: e.message })
      })
    return () => {
      active = false
    }
  }, [cluster.uid, query])
  function reset() {
    load(null)
    set({})
  }
  function run(token) {
    load({
      resource: kind,
      namespace: scoped ? namespace : '',
      continue: token || '',
    })
  }
  return (
    <section>
      <h4>资源访问验证</h4>
      <div className={styles.controls}>
        <select
          aria-label="资源类型"
          value={kind}
          onChange={e => {
            pick(e.target.value)
            reset()
          }}
        >
          {Object.entries(resources).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {scoped && (
          <input
            aria-label="命名空间"
            placeholder="命名空间"
            value={namespace}
            onChange={e => {
              change(e.target.value)
              reset()
            }}
          />
        )}
        <Button
          disabled={page.loading || (scoped && !namespace)}
          onClick={() => run()}
        >
          读取资源
        </Button>
        {page.continue && (
          <Button onClick={() => run(page.continue)}>下一页</Button>
        )}
      </div>
      {page.error && <p role="alert">{page.error}</p>}
      {page.items && (
        <div className={styles.list}>
          {!page.items.length
            ? '未找到资源'
            : page.items.map(i => (
                <div key={i.uid}>
                  {i.name} · {kind === 'nodes' ? `Ready ${i.status}` : i.status}
                </div>
              ))}
        </div>
      )}
    </section>
  )
}

export function NativeDialog({ mode, cluster, close, done, legacy }) {
  const [name, setName] = useState('')
  const [config, update] = useState('')
  const [preview, review] = useState(null)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [confirmed, confirm] = useState(false)
  const creating = mode === 'add'
  const upgrading = mode === 'upgrade'
  const finishing = mode === 'finish'
  const removing = mode === 'remove' || finishing
  const detail = mode === 'detail'
  const url = cluster && `${api}/${cluster.uid}`
  const title = {
    add: '添加集群',
    upgrade: '转为增强成员',
    finish: '完成增强切换',
    rotate: '更新原生集群凭据',
    remove: '解除原生纳管',
    detail: '原生集群详情',
  }[mode]
  async function submit() {
    if (busy) return
    wait(true)
    fail('')
    try {
      if (finishing) {
        const result = await nativeCall('post', `${url}/upgrade`, {
          uid: cluster.uid,
          revision: cluster.revision,
          confirm: name,
          finish: true,
        })
        if (!result?.finished) throw new Error('请刷新后核对切换状态')
        done(result)
        return
      }
      if (upgrading) {
        const res = await nativeCall('post', `${url}/upgrade`, {
          uid: cluster.uid,
          revision: cluster.revision,
          kubeconfig: config,
          ...(preview ? { confirm: name } : {}),
        })
        if (preview) {
          if (!res?.created)
            throw new Error('增强接入未确认，请刷新列表核对状态')
          done(res)
          return
        }
        if (
          !res?.version ||
          res.uid !== cluster.uid ||
          res.name !== cluster.name ||
          res.revision !== cluster.revision ||
          res.endpoint !== cluster.endpoint
        )
          throw new Error('预检信息不匹配，请刷新重试')
        review(res)
      } else if (creating && !preview) {
        const result = await nativeCall(
          'post',
          'kapis/native.panshu.io/v1alpha1/nativepreviews',
          { name, kubeconfig: config }
        )
        if (!result?.uid || !result.ready || result.name !== name)
          throw new Error('未得到有效的集群身份，请重新检测')
        review(result)
      } else {
        if (creating)
          await nativeCall('post', api, {
            name,
            uid: preview.uid,
            kubeconfig: config,
          })
        else if (removing)
          await nativeCall(
            'delete',
            `${url}?revision=${encodeURIComponent(cluster.revision)}`
          )
        else
          await nativeCall('put', `${url}/credential`, {
            revision: cluster.revision,
            kubeconfig: config,
          })
        done()
        return
      }
    } catch (e) {
      fail(e.message)
    }
    wait(false)
  }
  return (
    <Modal
      title={title}
      width={740}
      visible
      hideFooter
      onCancel={() => {
        if (!busy) close()
      }}
    >
      <div className={styles.dialog}>
        {cluster && <h3>{cluster.name}</h3>}
        {creating && !preview && (
          <div className={styles.modes}>
            <div>
              <b>原生 Kubernetes</b>
              <p>直连 API，无需在目标集群安装磐枢。</p>
            </div>
            <button onClick={legacy} disabled={busy}>
              <b>已有磐枢平台 →</b>
              <p>使用原有直连或代理接入流程。</p>
            </button>
          </div>
        )}
        {detail ? (
          <>
            <Summary data={cluster} />
            <p>API 发现仅表示接口存在。实际访问还需平台授权和远端 RBAC。</p>
            <Explorer cluster={cluster} />
          </>
        ) : removing ? (
          <>
            <p>
              {finishing
                ? '将核对增强成员的 UID 和就绪状态。通过后移除原生连接和凭据，保留增强成员。请输入集群名称确认。'
                : '仅删除管理端保存的连接和凭据，不删除远端集群或工作负载。请输入集群名称确认。'}
            </p>
            <input
              aria-label="确认集群名称"
              value={name}
              disabled={busy}
              onChange={e => setName(e.target.value)}
            />
          </>
        ) : upgrading && preview ? (
          <>
            <p>
              平台版本 {preview.version} · {preview.endpoint}
            </p>
            <p>集群 UID　{preview.uid}</p>
            <p>
              提交后将创建增强成员并启用联邦同步。原生连接将保留到增强成员就绪，请在原生卡片中选择“完成增强切换”。
            </p>
            <label>
              输入 {cluster.name} 确认切换
              <input
                disabled={busy}
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </label>
          </>
        ) : preview ? (
          <>
            <h3>确认纳管 · {name}</h3>
            <Summary data={preview} />
            <p>指标和存储接口为可选能力，未确认不会阻止纳管。</p>
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={e => confirm(e.target.checked)}
              />{' '}
              我已核对 UID 和 API 地址，允许管理端保存此凭据。
            </label>
          </>
        ) : (
          <>
            {creating && (
              <label>
                集群名称
                <input
                  value={name}
                  disabled={busy}
                  placeholder="例如 production-east"
                  onChange={e => setName(e.target.value)}
                />
              </label>
            )}
            <label>
              kubeconfig
              <textarea
                autoComplete="off"
                spellCheck={false}
                value={config}
                disabled={busy}
                onChange={e => update(e.target.value)}
                placeholder="粘贴单集群 kubeconfig，使用 HTTPS、内嵌 CA 和令牌或客户端证书"
              />
            </label>
            {creating && (
              <details>
                <summary style={{ cursor: 'pointer', color: '#08765b' }}>
                  准备接入权限 · 查看只读、运维管理员、集群管理员模板
                </summary>
                <AccessTemplates />
              </details>
            )}
            {upgrading ? (
              <p>
                适用于目标已安装磐枢 member 服务的集群。提供同一 API
                地址的增强直连凭据，预检会核对
                UID、成员角色与平台认证配置。提交后凭据将保存在增强集群连接配置中。请通过
                HTTPS 操作。
              </p>
            ) : (
              <p>
                请使用最小权限凭据，至少允许读取
                kube-system、列出节点和查询版本。凭据仅保存在管理端
                Secret。请通过 HTTPS 访问控制台。
              </p>
            )}
            {!creating && !upgrading && (
              <p>更新前将核对原集群 UID，目标不一致时保留旧凭据。</p>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <Button disabled={busy} onClick={close}>
            {detail ? '关闭' : '取消'}
          </Button>
          {preview && (
            <Button
              disabled={busy}
              onClick={() => {
                if (upgrading) setName('')
                review(null)
                confirm(false)
                fail('')
              }}
            >
              返回修改
            </Button>
          )}
          {!detail && (
            <Button
              type={removing ? 'danger' : 'control'}
              loading={busy}
              disabled={
                busy ||
                (removing || (upgrading && preview)
                  ? name !== cluster.name
                  : preview
                  ? !confirmed
                  : !config.trim() || (creating && !name))
              }
              onClick={submit}
            >
              {upgrading
                ? preview
                  ? '确认转为增强成员'
                  : '只读预检'
                : finishing
                ? '完成增强切换'
                : removing
                ? '解除纳管'
                : preview
                ? '确认纳管'
                : creating
                ? '只读预检'
                : '验证并更新'}
            </Button>
          )}
        </footer>
      </div>
    </Modal>
  )
}

export const NativeList = observer(function NativeList({
  version,
  manage,
  open,
  filters,
  children,
}) {
  const [rows, set] = useState()
  const [error, fail] = useState('')
  const [retry, refresh] = useState(0)
  const [pending, wait] = useState('')
  useEffect(() => {
    let active = true
    fail('')
    nativeCall('get', api)
      .then(r => {
        if (active) set(r.items || [])
      })
      .catch(e => {
        if (active) {
          set([])
          if (e.status !== 403 || manage) fail(e.message)
        }
      })
    return () => {
      active = false
    }
  }, [version, retry, manage])
  async function probe(c) {
    wait(c.uid)
    fail('')
    try {
      await nativeCall('post', `${api}/${c.uid}/refresh`)
      refresh(v => v + 1)
    } catch (e) {
      fail(e.message)
    }
    wait('')
  }
  const items = (rows || []).filter(
    c => !filters?.alias && c.name.includes(filters?.name || '')
  )
  return (
    <>
      {error && (
        <p role="alert">
          {error} <button onClick={() => refresh(v => v + 1)}>重试</button>
        </p>
      )}
      {children(items, (c, pendingUpgrade) => {
        const can = action => (c.actions ? c.actions.includes(action) : manage)
        const action = (key, icon, text, onClick = () => open(key, c)) => ({
          key,
          icon,
          text,
          onClick,
        })
        return [
          action('detail', 'information', '连接详情'),
          ...(can('update')
            ? [
                action(
                  'probe',
                  'refresh',
                  pending === c.uid ? '检测中…' : '重新检测',
                  () => !pending && probe(c)
                ),
                action('rotate', 'data', '更新凭据'),
              ]
            : []),
          ...(manage && c.actions?.includes('upgrade')
            ? [
                pendingUpgrade
                  ? action('finish', 'cluster', '完成增强切换')
                  : action('upgrade', 'cluster', '转为增强成员'),
              ]
            : []),
          ...(!pendingUpgrade && can('delete')
            ? [action('remove', 'trash', '解除纳管')]
            : []),
        ]
      })}
    </>
  )
})
