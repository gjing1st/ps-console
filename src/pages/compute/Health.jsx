import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { processCount } from './data'
import { useList } from './Dispatch'
import { call, endpoint } from './schedule'
import confirmAction from './confirmAction'
import { devicePath } from './InsightPanels'
import styles from './index.scss'

export function signals(nodes) {
  const rows = []
  for (const node of nodes) {
    for (const kind of ['GPU', 'NPU']) {
      const cards = node.cards.filter(c => c.kind === kind && !c.partition)
      const rs = node.resources.filter(r => r.kind === kind && !r.partitioned)
      const total = rs.reduce((n, r) => n + r.allocatable, 0)
      const capacity = rs.reduce(
        (n, r) => n + Number(node.capacity?.[r.resource] || 0),
        0
      )
      const problems = []
      if (capacity > total)
        problems.push('可分配数量低于节点容量，请检查设备插件')
      if (total > cards.length)
        problems.push(
          `整卡采集不足 ${cards.length}/${total}，请核对采集器和驱动`
        )
      if (cards.length > total)
        problems.push('采集卡数高于可分配量，请检查设备注册或分区')
      if ((total || cards.length) && !node.ready) problems.push('节点未就绪')
      if (problems.length)
        rows.push({ node, device: `${kind} · 节点`, issues: problems })
      for (const card of cards) {
        const issues = []
        if (card.temperature >= 85)
          issues.push(`温度过高 ${card.temperature} °C`)
        if (kind === 'GPU' && card.xid > 0)
          issues.push(
            card.xid === 31
              ? '最近 XID 31 · GPU 内存访问异常'
              : `最近 XID ${card.xid}`
          )
        if (kind === 'GPU' && card.ecc > 0)
          issues.push(`不可纠正 ECC ${card.ecc}`)
        if (card.temperature == null) issues.push('缺少温度数据')
        rows.push({ node, card, device: card.name, issues })
      }
    }
  }
  return rows
}
const states = { open: '待处理', handling: '处理中', resolved: '已处理' }
export default function Health({
  nodes,
  cluster,
  time,
  base,
  section,
  refresh,
}) {
  const api = `${endpoint(cluster)}/faults`
  const { items, error } = useList(api, time)
  const [message, notify] = useState('')
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [edit, set] = useState(null)
  const [filter, search] = useState('')
  const records = section === 'faults'
  const alerts = section === 'alerts'
  const samples = signals(nodes)
  const partial = samples.filter(
    ({ card }) => card?.kind === 'GPU' && (card.xid == null || card.ecc == null)
  ).length
  const matches = (i, r) =>
    i.node === r.node.name &&
    i.device === (r.card?.uuid ? `${r.device} · ${r.card.uuid}` : r.device)
  const rows = samples.filter(
    r =>
      (!alerts || r.issues.length) &&
      [r.node.name, r.device, r.card?.uuid].join(' ').includes(filter.trim())
  )
  async function act(fn, msg) {
    setBusy(true)
    try {
      await fn()
      setFailed(false)
      notify(msg)
      set(null)
      refresh()
    } catch (e) {
      setFailed(true)
      notify(e?.message || '操作失败，请核对权限后刷新')
    } finally {
      setBusy(false)
    }
  }
  async function toggle(n) {
    const label = n.isolated ? '恢复' : '隔离'
    if (
      !(await confirmAction(
        `${label}节点 ${n.name} 的算力调度？当前有 ${
          samples.filter(r => r.node.name === n.name && r.issues.length).length
        } 项异常，${
          items ? active.filter(i => i.node === n.name).length : '未知'
        } 条未关闭故障。仅对新版算力中心生成的工作负载生效，不驱逐运行中的 Pod。`
      ))
    )
      return
    const path = `api${
      globals.app.isMultiCluster ? `/clusters/${cluster}` : ''
    }/v1/nodes/${n.name}`
    act(
      () =>
        call('patch', path, {
          metadata: {
            resourceVersion: n.version,
            uid: n.uid,
            labels: {
              'compute.panshu.io/isolated': n.isolated ? null : 'true',
            },
          },
        }),
      `已${label}节点 ${n.name}`
    )
  }
  const active = (items || []).filter(i => i.state !== 'resolved')
  const affected = nodes.filter(
    n =>
      section === 'health' ||
      n.isolated ||
      active.some(i => i.node === n.name) ||
      samples.some(r => r.node.name === n.name && r.issues.length)
  )
  return (
    <div className={styles.schedule}>
      {affected.length > 0 && (
        <section>
          <h2>节点隔离与恢复 · {affected.length}</h2>
          <small>
            隔离影响整台节点上后续调度的算力中心任务。现有容器继续运行，恢复前请核对故障和当前采样。
          </small>
          <table>
            <thead>
              <tr>
                {['节点', '当前异常', '未关闭故障', '调度状态', '操作'].map(
                  k => (
                    <th key={k}>{k}</th>
                  )
                )}
              </tr>
            </thead>
            <tbody>
              {affected.map(n => {
                const issues = samples.filter(
                  r => r.node.name === n.name && r.issues.length
                ).length
                const count = active.filter(i => i.node === n.name).length
                return (
                  <tr key={n.name}>
                    <td>{n.name}</td>
                    <td>{issues} 项</td>
                    <td>{items ? count : '—'}</td>
                    <td>{n.isolated ? '已隔离' : n.state}</td>
                    <td>
                      <button
                        className={
                          n.isolated ? styles.tableAction : styles.danger
                        }
                        disabled={busy}
                        onClick={() => toggle(n)}
                      >
                        {n.isolated ? '恢复调度' : '隔离节点'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}
      {message && (
        <div className={failed ? styles.warning : styles.notice} role="status">
          {message}
        </div>
      )}
      {error && (
        <div className={styles.warning}>故障记录读取失败 · {error}</div>
      )}
      {records ? (
        <section>
          <h2>
            故障记录 · {active.length} 条未关闭
            <Link to={`${base}/alerts`}>查看实时告警 →</Link>
          </h2>
          <small>
            按设备对应当前采样，未匹配时请核对采集状态。关闭记录不会解除节点隔离。
          </small>
          {edit && (
            <form
              className={styles.fields}
              onSubmit={e => {
                e.preventDefault()
                act(
                  () => call('put', `${api}/${edit.name}`, edit),
                  '记录已更新'
                )
              }}
            >
              <label>
                {edit.node} / {edit.device}
                <select
                  value={edit.state}
                  onChange={e => set({ ...edit, state: e.target.value })}
                >
                  <option value="handling">处理中</option>
                  <option value="resolved">已处理</option>
                </select>
              </label>
              <label>
                处理说明
                <input
                  required
                  maxLength={500}
                  value={edit.note}
                  onChange={e => set({ ...edit, note: e.target.value })}
                />
              </label>
              <div>
                <button disabled={busy} className={styles.primary}>
                  保存
                </button>
                <button type="button" onClick={() => set(null)}>
                  取消
                </button>
              </div>
            </form>
          )}
          <table>
            <thead>
              <tr>
                {[
                  '节点 / 设备',
                  '故障',
                  '状态',
                  '处理说明',
                  '更新时间',
                  '操作',
                ].map(k => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items?.map(i => (
                <tr key={i.name}>
                  <td>
                    {i.node}
                    <small>{i.device}</small>
                  </td>
                  <td>
                    {i.issue}
                    <small>
                      {samples.find(r => matches(i, r))?.issues.join('、') ||
                        (samples.some(r => matches(i, r))
                          ? '当前采样未见异常'
                          : '暂无对应采样')}
                    </small>
                  </td>
                  <td>{states[i.state]}</td>
                  <td>
                    {i.history ? (
                      <details>
                        <summary>{i.note}</summary>
                        {i.history
                          .trim()
                          .split('\n')
                          .map((line, index) => (
                            <small key={index}>{line}</small>
                          ))}
                      </details>
                    ) : (
                      i.note || '—'
                    )}
                  </td>
                  <td>{new Date(i.updated).toLocaleString()}</td>
                  <td>
                    {i.state !== 'resolved' && (
                      <button
                        onClick={() =>
                          set({ ...i, state: 'handling', note: '' })
                        }
                      >
                        处理
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {items?.length === 0 && <p>暂无登记记录</p>}
        </section>
      ) : (
        <section>
          <h2>
            {alerts ? '实时异常' : '设备检查'} · {rows.length}
            <input
              type="search"
              placeholder="节点、设备或 UUID"
              value={filter}
              onChange={e => search(e.target.value)}
            />
            <Link to={`${base}/faults`}>故障记录 →</Link>
          </h2>
          <small>
            {partial > 0 && (
              <b className={styles.note}>{partial} 张 GPU 错误指标不完整。 </b>
            )}
            按当前采样检查。温度 ≥ 85 °C 即提示，Prometheus 温度告警持续 5
            分钟才触发。GPU 显示 XID / ECC，NPU
            检查温度及设备注册，进程数仅供参考。缺失的指标显示 —。未上报 XID
            时无法判断是否有历史错误。
          </small>
          <small>
            <Link to={`/operations/${cluster}/inspection`}>
              运维中心 · 集群巡检 →
            </Link>{' '}
            隔离作用于整个节点，仅限制新版算力中心任务后续调度，不影响已运行的容器。
          </small>
          <table>
            <thead>
              <tr>
                {[
                  '节点 / 设备',
                  '温度',
                  'GPU 错误 / NPU 进程',
                  '检查结果',
                  '操作',
                ].map(k => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ node: n, card: c, device, issues }) => {
                const id = c?.uuid ? `${device} · ${c.uuid}` : device
                const issue = issues.join('、')
                const npu = c?.kind === 'NPU'
                const incomplete = !npu && (c?.xid == null || c?.ecc == null)
                const open = active.some(
                  i => i.node === n.name && i.device === id
                )
                return (
                  <tr key={n.name + device}>
                    <td>
                      {n.name} / {device}
                      <small>
                        {c?.model} {n.isolated ? '已隔离' : ''}
                      </small>
                    </td>
                    <td>
                      {c?.temperature == null ? '—' : `${c.temperature} °C`}
                    </td>
                    <td>
                      {npu
                        ? `进程 ${processCount(c) ?? '—'}`
                        : `${c?.xid ?? '—'} / ${c?.ecc ?? '—'}`}
                    </td>
                    <td
                      className={
                        issue ? styles.note : incomplete ? '' : styles.ready
                      }
                    >
                      {issue ||
                        (incomplete
                          ? '部分指标缺失'
                          : npu
                          ? '温度正常'
                          : '已采集项无异常')}
                    </td>
                    <td>
                      <div className={styles.actions}>
                        {c && <Link to={devicePath(base, c)}>单卡详情</Link>}
                        {issue && (
                          <button
                            disabled={busy || open || !items}
                            onClick={() =>
                              act(
                                () =>
                                  call('post', api, {
                                    node: n.name,
                                    device: id,
                                    issue,
                                  }),
                                '故障已登记'
                              )
                            }
                          >
                            {open ? '已登记' : '登记故障'}
                          </button>
                        )}
                        {open && <Link to={`${base}/faults`}>处理故障 →</Link>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!rows.length && (
            <p>
              {!samples.length
                ? '未检测到设备或节点数据'
                : filter.trim()
                ? '当前筛选下无匹配项'
                : partial
                ? '已采集项未发现异常，部分 GPU 指标缺失'
                : '当前采样未发现异常'}
            </p>
          )}
        </section>
      )}
    </div>
  )
}
