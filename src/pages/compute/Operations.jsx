import React, { useState, useEffect } from 'react'
import { call, dns, endpoint } from './schedule'
import confirmAction from './confirmAction'
import styles from './index.scss'

function useReport(url, time) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    call('get', url)
      .then(d => {
        if (active) {
          setData(d)
          setError('')
        }
      })
      .catch(e => {
        if (active)
          setError(
            e?.status === 403
              ? '没有查看权限，请联系集群管理员'
              : '无法读取数据，请检查后端版本及连接'
          )
      })
    return () => {
      active = false
    }
  }, [url, time])
  return { data, error }
}

export function Inspection({ cluster, time, nodes }) {
  const { data, error } = useReport(`${endpoint(cluster)}/inspections`, time)
  const [focus, setFocus] = useState('')
  if (error || !data) return <section>{error || '正在检查集群…'}</section>
  const missing = nodes.filter(
    n =>
      n.resources.some(r => !r.partitioned && r.allocatable > 0) &&
      !n.cards.length
  )
  const all = data.items.concat(
    missing.map(n => ({
      target: n.name,
      level: 'warning',
      check: '缺少监控数据',
      detail: '已注册整卡但没有设备指标',
      advice: '检查采集器、Prometheus 抓取及监控权限',
    }))
  )
  const rows = all.filter(i => !focus || i.target === focus)
  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ ...data, cluster, items: all }, null, 2)], {
        type: 'application/json',
      })
    )
    const a = document.createElement('a')
    a.href = url
    a.download = `inspection-${cluster}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <div className={styles.schedule}>
      <section>
        <h2>
          巡检结果<button onClick={download}>导出完整报告</button>
        </h2>
        <div className={styles.summary}>
          <span>
            节点 <b>{data.nodes.length}</b>
          </span>
          <span>
            系统 Pod <b>{data.pods}</b>
          </span>
          <span>
            异常 <b>{all.filter(i => i.level === 'error').length}</b>
          </span>
          <span>
            提醒 <b>{all.filter(i => i.level === 'warning').length}</b>
          </span>
          <small>{new Date(data.time).toLocaleString()}</small>
        </div>
        <h3>诊断建议 · {focus || '全部节点'}</h3>
        {focus && <button onClick={() => setFocus('')}>清除筛选</button>}
        {rows.length ? (
          <table>
            <thead>
              <tr>
                {['级别', '节点', '检查项', '详情', '建议'].map(t => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((i, k) => (
                <tr key={k}>
                  <td
                    className={
                      i.level === 'error' ? styles.fault : styles.caution
                    }
                  >
                    {i.level === 'error' ? '异常' : '提醒'}
                  </td>
                  <td>{i.target || '未调度'}</td>
                  <td>{i.check}</td>
                  <td>{i.detail}</td>
                  <td>{i.advice}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>当前检查项未发现异常</p>
        )}
        <small>
          检查节点就绪状态、调度状态、内存、磁盘、PID 压力、网络、设备注册和系统
          Pod 就绪状态。点击顶部刷新可重新巡检。
        </small>
      </section>
      <section>
        <h2>节点诊断</h2>
        <table>
          <thead>
            <tr>
              {[
                '节点 / IP',
                '操作系统',
                '架构',
                '内核',
                '容器运行时',
                'Kubelet',
                '诊断项',
              ].map(h => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.nodes.map(n => (
              <tr key={n.name}>
                <td>
                  <button onClick={() => setFocus(n.name)}>{n.name}</button>
                  <small>{n.ip}</small>
                </td>
                <td>{n.os}</td>
                <td>{n.arch}</td>
                <td>{n.kernel}</td>
                <td>{n.runtime}</td>
                <td>{n.kubelet}</td>
                <td>
                  <button
                    className={styles.tableAction}
                    onClick={() => setFocus(n.name)}
                  >
                    {all.filter(i => i.target === n.name).length} 项 →
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

export function Quotas({ cluster, time, nodes, refresh }) {
  const url = `${endpoint(cluster)}/quotas`
  const { data, error } = useReport(url, time)
  const [edit, setEdit] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const keys = [
    ...new Set([
      ...nodes.flatMap(n =>
        n.resources.filter(r => !r.partitioned).map(r => r.resource)
      ),
      ...Object.keys(edit?.hard || {}),
    ]),
  ]
  if (!keys.length) keys.push('nvidia.com/gpu')
  async function save(q, remove) {
    setMessage('')
    if (!dns.test(q.project) || q.project.length > 63) {
      setMessage('项目名称无效')
      return
    }
    const hard = Object.fromEntries(
      Object.entries(q.hard)
        .filter(([, v]) => v !== '')
        .map(([k, v]) => [k, Number(v)])
    )
    if (!remove && !Object.keys(hard).length) {
      setMessage('至少填写一种卡的配额')
      return
    }
    setBusy(true)
    try {
      const path = `${url}/${q.project}`
      if (remove)
        await call('delete', `${path}?version=${encodeURIComponent(q.version)}`)
      else await call('put', path, { hard, version: q.version })
      setEdit(null)
      refresh()
    } catch (e) {
      setMessage(e?.message || '保存失败，请检查权限或刷新数据')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className={styles.schedule}>
      <h2>
        整卡配额
        <button
          className={styles.primary}
          onClick={() => {
            setMessage('')
            setEdit({ project: '', hard: {} })
          }}
        >
          ＋ 新增项目配额
        </button>
      </h2>
      {data && (
        <div
          className={
            data.admissionState === 'ready' ? styles.notice : styles.warning
          }
        >
          {data.admissionDetail || '无法确认资源池准入状态，请检查后端版本。'}{' '}
          项目配额由 Kubernetes ResourceQuota 执行，跨资源池合计。
        </div>
      )}
      {(message || error) && (
        <div role="alert" className={styles.warning}>
          {message || error}
        </div>
      )}
      {edit && (
        <form
          className={styles.fields}
          onSubmit={e => {
            e.preventDefault()
            save(edit, false)
          }}
        >
          <label>
            项目名称
            <input
              required
              disabled={!!edit.version}
              value={edit.project}
              onChange={e => setEdit({ ...edit, project: e.target.value })}
            />
          </label>
          {keys.map(k => (
            <label key={k}>
              {k}
              <input
                type="number"
                min="0"
                max="1000000"
                step="1"
                placeholder="不限制"
                value={edit.hard[k] ?? ''}
                onChange={e =>
                  setEdit({
                    ...edit,
                    hard: { ...edit.hard, [k]: e.target.value },
                  })
                }
              />
            </label>
          ))}
          <small className={styles.wide}>
            填 0 禁止新申请，留空移除此项上限。降低配额不会驱逐已有任务。
          </small>
          <div className={styles.actions}>
            <button className={styles.primary} disabled={busy}>
              保存
            </button>
            <button type="button" onClick={() => setEdit(null)}>
              取消
            </button>
          </div>
        </form>
      )}
      {data && (
        <table>
          <thead>
            <tr>
              {['项目', '资源类型', '已用 / 配额', '剩余', '操作'].map(t => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.items.map(q =>
              Object.entries(q.hard).map(([k, v], idx) => (
                <tr key={q.project + k}>
                  <td>{q.project}</td>
                  <td>{k}</td>
                  <td>
                    {q.used[k] ?? '同步中'} / {v}
                  </td>
                  <td>
                    {q.used[k] == null ? '—' : Math.max(0, v - q.used[k])}
                  </td>
                  <td>
                    {!idx && (
                      <div className={styles.actions}>
                        <button onClick={() => setEdit(q)}>编辑</button>
                        <button
                          className={styles.danger}
                          disabled={busy}
                          onClick={async () =>
                            (await confirmAction(
                              `移除 ${q.project} 的全部算力中心配额？`
                            )) && save(q, true)
                          }
                        >
                          移除
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      )}
      {data && !data.items.length && <p>尚未设置项目整卡配额</p>}
    </section>
  )
}
