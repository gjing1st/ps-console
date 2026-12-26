import React, { useState, useEffect } from 'react'
import { Button } from '@kube-design/components'
import { saveAs } from 'file-saver'
import { nativeCall } from './nativeApi'
import { accessTemplate } from './accessTemplates'
import styles from './workload.scss'

const labels = {
  deployments: '部署',
  statefulsets: '有状态副本集',
  daemonsets: '守护进程集',
  pods: '容器组',
  configmaps: '配置字典',
  services: '服务',
}
const verbs = {
  create: '创建',
  get: '读取清单',
  update: '更新',
  delete: '删除',
  scale: '扩缩容',
  history: '回滚',
  logs: '日志',
  terminal: '终端',
}
export default function NativePermissions({ url, ns, resource }) {
  const [namespace, change] = useState(ns === '*' ? 'default' : ns)
  const [kind, select] = useState(
    Object.keys(labels).includes(resource) ? resource : 'deployments'
  )
  const [tick, recheck] = useState(0)
  const [report, set] = useState(null)
  const [draft, edit] = useState(namespace)
  useEffect(() => {
    let active = true
    set(null)
    nativeCall('get', `${url}/resources`, {
      namespace,
      resource: kind,
      permissions: true,
    })
      .then(value => {
        if (active) set(value)
      })
      .catch(e => {
        if (active) set({ error: e.message })
      })
    return () => {
      active = false
    }
  }, [namespace, kind, tick, url])
  const locked = namespace === 'panshu-system' || namespace.startsWith('kube-')
  return (
    <div className={styles.settings}>
      <section className={styles.fields}>
        <h3>权限检测</h3>
        <label>
          项目
          <input
            aria-label="检测项目"
            value={draft}
            onChange={e => edit(e.target.value)}
          />
        </label>
        <label>
          工作负载或资源
          <select value={kind} onChange={e => select(e.target.value)}>
            {Object.keys(labels).map(k => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="control"
          disabled={!/^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(draft)}
          onClick={() => {
            change(draft)
            recheck(t => t + 1)
          }}
        >
          重新检测
        </Button>
        <h4>
          {namespace} / {labels[kind]}
        </h4>
        {!report ? (
          '正在检查…'
        ) : report.error ? (
          <p role="alert">{report.error}</p>
        ) : !report.platformGrants ? (
          '管理端暂不支持分项检测'
        ) : (
          <>
            <p>列表读取已通过。以下为项目级权限，指定对象的权限可能不同。</p>
            {locked && <p>系统项目受保护，禁止写入和终端操作。</p>}
            <table>
              <thead>
                <tr>
                  <th>操作</th>
                  <th>平台权限</th>
                  <th>接入凭据</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(report.platformGrants).map(([v, ok]) => (
                  <tr key={v}>
                    <td>{verbs[v]}</td>
                    <td>{ok ? '允许' : '未授权'}</td>
                    <td>
                      {!ok
                        ? '未检查'
                        : report.grants[v]
                        ? '允许'
                        : report.reviewComplete
                        ? '未授权'
                        : '未确认'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <small>
              平台未授权时请联系平台管理员调整原生集群角色。接入凭据权限不足时，请在目标集群核对
              RBAC。操作仍受准入策略和配额限制。
            </small>
          </>
        )}
      </section>
      <AccessTemplates />
    </div>
  )
}

export function AccessTemplates() {
  const [level, choose] = useState('reader')
  const [account, rename] = useState('panshu-native-reader')
  const [space, setSpace] = useState('default')
  let yaml
  let issue
  try {
    yaml = accessTemplate(level, account, space)
  } catch (e) {
    issue = e.message
  }
  return (
    <section className={styles.fields}>
      <h3>接入授权模板</h3>
      <label>
        权限级别
        <select
          aria-label="权限级别"
          value={level}
          onChange={e => choose(e.target.value)}
        >
          <option value="reader">只读</option>
          <option value="ops">运维管理员</option>
          <option value="admin">集群管理员</option>
        </select>
      </label>
      <label>
        已有服务账号
        <input value={account} onChange={e => rename(e.target.value)} />
      </label>
      <label>
        账号所在命名空间
        <input value={space} onChange={e => setSpace(e.target.value)} />
      </label>
      <p>
        {level === 'admin'
          ? '高权限：授予整个集群的 cluster-admin 权限，仅限可信账号。'
          : level === 'ops'
          ? '可在所有项目管理工作负载、配置、网络、日志和容器终端。具备高权限，请谨慎授予。'
          : '允许查看资源列表和指标，不授予写入或终端权限。'}
      </p>
      <small>
        请核对实际接入账号。下载后在目标集群审阅
        YAML，再由管理员应用。授权会叠加，降权需另行撤销原绑定。页面不会自动变更权限。
      </small>
      {issue ? (
        <p role="alert">{issue}</p>
      ) : (
        <>
          <details>
            <summary>查看 YAML</summary>
            <pre>{yaml}</pre>
          </details>
          <Button
            onClick={() =>
              saveAs(
                new Blob([yaml], { type: 'text/yaml' }),
                `panshu-${level}.yaml`
              )
            }
          >
            下载授权模板
          </Button>
        </>
      )}
    </section>
  )
}
