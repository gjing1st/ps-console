import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@kube-design/components'
import styles from './CenterPicker.scss'

export default function CenterPicker({ clusters, center = 'operations' }) {
  const [term, search] = useState('')
  const native = c => center === 'operations' && c.nativeURL
  const title = center === 'operations' ? '运维' : '算力'
  const rows = clusters
    .filter(c =>
      [c.name, c.aliasName].some(v =>
        v?.toLowerCase().includes(term.trim().toLowerCase())
      )
    )
    .sort(
      (a, b) =>
        Number(!!b.isHost) - Number(!!a.isHost) || a.name.localeCompare(b.name)
    )
  return (
    <main className={styles.picker}>
      <header>
        <div className={styles.mark}>
          <Icon
            name={center === 'operations' ? 'monitor' : 'cluster'}
            type="light"
            size={28}
          />
        </div>
        <div>
          <h1>选择{title}集群</h1>
          <p>
            共 {clusters.length} 个可访问集群，进入后可在{title}中心切换。
          </p>
        </div>
        {clusters.length > 4 && (
          <input
            aria-label="搜索集群"
            placeholder="搜索集群名称或别名"
            value={term}
            onChange={e => search(e.target.value)}
          />
        )}
      </header>
      <div className={styles.cards}>
        {rows.map(c => (
          <Link
            key={native(c) || c.name}
            to={native(c) || `/${center}/${c.name}/overview`}
            className={styles.card}
          >
            <div className={styles.title}>
              <Icon name="cluster" size={32} />
              <h2>{c.aliasName || c.name}</h2>
              <span>
                {native(c) ? '原生 K8s' : c.isHost ? '主集群' : '成员集群'}
              </span>
            </div>
            {c.aliasName && <small>{c.name}</small>}
            <dl>
              <div>
                <dt>集群节点</dt>
                <dd>{c.nodeCount ?? '—'}</dd>
              </div>
              <div>
                <dt>Kubernetes</dt>
                <dd>{c.kubernetesVersion || '—'}</dd>
              </div>
              <div>
                <dt>连接状态</dt>
                <dd data-ready={!!c.isReady}>
                  {c.isReady ? '正常' : '未就绪'}
                </dd>
              </div>
            </dl>
            <footer>
              <span>{native(c) ? '查看原生事件' : `进入${title}中心`}</span>
              <span aria-hidden="true">→</span>
            </footer>
          </Link>
        ))}
      </div>
      {!rows.length && <p>没有匹配的集群，请更换搜索词。</p>}
    </main>
  )
}
