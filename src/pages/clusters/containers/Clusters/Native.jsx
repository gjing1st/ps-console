import React, { useState, useEffect } from 'react'
import { Button, Icon } from '@kube-design/components'
import { Modal } from 'components/Base'
import styles from './native.scss'

const api = 'kapis/native.panshu.io/v1alpha1/nativeclusters'
export async function nativeCall(method, url, body = {}) {
  return request[method](url, body, {}, (a, b) => {
    const status = [a?.status, b?.status, a?.code, b?.code]
      .map(Number)
      .find(code => code >= 400 && code < 600)
    if (status === 401) {
      return Promise.reject(
        Object.assign(new Error('平台登录已失效，请刷新页面并重新登录'), {
          status,
        })
      )
    }
    const msg =
      status === 403
        ? '没有此项原生集群权限，请核对平台授权及远端凭据'
        : status === 404
        ? '原生接口不可用或记录已移除'
        : a?.message || b?.message || '请求失败，请重试'
    return Promise.reject(Object.assign(new Error(msg), { status }))
  })
}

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
  const removing = mode === 'remove'
  const detail = mode === 'detail'
  const url = cluster && `${api}/${cluster.uid}`
  const title = {
    add: '添加集群',
    rotate: '更新原生集群凭据',
    remove: '解除原生纳管',
    detail: '原生集群详情',
  }[mode]
  async function submit() {
    if (busy) return
    wait(true)
    fail('')
    try {
      if (creating && !preview) {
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
              仅删除管理端保存的连接和凭据，不删除远端集群或工作负载。请输入集群名称确认。
            </p>
            <input
              aria-label="确认集群名称"
              value={name}
              disabled={busy}
              onChange={e => setName(e.target.value)}
            />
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
            <p>
              请使用最小权限凭据，至少允许读取
              kube-system、列出节点和查询版本。凭据仅保存在管理端 Secret。请通过
              HTTPS 访问控制台。
            </p>
            {!creating && (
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
                (removing
                  ? name !== cluster.name
                  : preview
                  ? !confirmed
                  : !config.trim() || (creating && !name))
              }
              onClick={submit}
            >
              {removing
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

export function NativeList({ version, manage, open, filters }) {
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
  if (!rows || (!rows.length && !error)) return null
  const items = rows.filter(
    c => !filters?.alias && c.name.includes(filters?.name || '')
  )
  return (
    <section className={styles.native}>
      <h3>原生 Kubernetes · {items.length}</h3>
      {error && (
        <p role="alert">
          {error} <button onClick={() => refresh(v => v + 1)}>重试</button>
        </p>
      )}
      {items.map(c => (
        <article key={c.uid}>
          <Icon name="cluster" size={32} />
          <div>
            <button onClick={() => open('detail', c)}>
              <b>{c.name}</b>
            </button>
            <small>{c.endpoint}</small>
          </div>
          <div>
            {c.kubernetesVersion}
            <small>{c.ready ? `${c.nodeCount} 个节点` : '节点状态未知'}</small>
          </div>
          <div>
            <strong data-ready={c.ready}>
              {c.ready ? '检测通过' : '检测失败'}
            </strong>
            <small>{new Date(c.checkedAt).toLocaleString()}</small>
          </div>
          <div className={styles.controls}>
            <button onClick={() => open('detail', c)}>详情</button>
            {manage && (
              <>
                <button disabled={!!pending} onClick={() => probe(c)}>
                  {pending === c.uid ? '检测中…' : '重新检测'}
                </button>
                <button onClick={() => open('rotate', c)}>更新凭据</button>
                <button onClick={() => open('remove', c)}>解除纳管</button>
              </>
            )}
          </div>
          {c.issue && <p role="alert">{c.issue}</p>}
        </article>
      ))}
    </section>
  )
}
