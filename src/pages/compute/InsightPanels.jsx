import React, { useEffect, useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import NodeMonitoring from 'stores/monitoring/node'
import { readDevices } from './data'
import { classify, estimate } from './insights'
import styles from './index.scss'

export function devicePath(base, card) {
  return `${base}/devices?${new URLSearchParams({
    node: card.node,
    device: card.id,
  }).toString()}`
}

export function Efficiency({ cards, cluster, kind, base, time }) {
  const [history, setHistory] = useState(null)
  const [all, showAll] = useState(false)
  useEffect(() => {
    let active = true
    const end = Math.floor(+time / 1000)
    request
      .get(
        new NodeMonitoring({ cluster }).getApi(),
        {
          view: 'devices',
          metrics_filter: `^device_${kind.toLowerCase()}_utilization$`,
          start: end - 1800,
          end,
          step: '60s',
        },
        {},
        () => null
      )
      .then(data => {
        if (active)
          setHistory({
            end,
            rows: new Map(readDevices(data || {}, true).map(c => [c.id, c])),
          })
      })
      .catch(() => {
        if (active) setHistory({ end, rows: new Map() })
      })
    return () => {
      active = false
    }
  }, [time, cluster, kind])
  const rows = cards.map(c => ({
    ...c,
    ...classify(c, history?.rows.get(c.id), history?.end),
  }))
  const attention = rows.filter(c => c.attention)
  const missing = rows.filter(c => c.avg == null).length
  const visible = all ? rows : attention
  return (
    <section>
      <h2>
        {kind} 空闲与低利用率 · 近 30 分钟
        <button aria-pressed={all} onClick={() => showAll(!all)}>
          {all ? '只看待核查' : '全部设备'}（
          {all ? attention.length : rows.length}）
        </button>
      </h2>
      <small>
        每分钟取样，至少覆盖 27
        分钟且最近一分钟有数据。全程采样为零、当前显存低于 1 GiB
        标记为疑似空闲，平均利用率低于 10%
        标记为低利用率。仅供核查，不自动释放资源。
      </small>
      {!history ? (
        <p>正在读取历史指标…</p>
      ) : (
        <>
          <div className={styles.summaryLine}>
            需核查 {attention.length} 卡 · 样本不足 {missing} 卡 · 已监测{' '}
            {rows.length} 卡
          </div>
          {visible.length > 0 ? (
            <div className={styles.scroll}>
              <table>
                <thead>
                  <tr>
                    {[
                      '节点 / 设备',
                      '平均利用率',
                      '当前显存占用',
                      '分析结果',
                      '操作',
                    ].map(x => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map(c => (
                    <tr key={c.id}>
                      <td>
                        {c.node} / {c.name}
                      </td>
                      <td>{c.avg == null ? '—' : `${c.avg.toFixed(1)}%`}</td>
                      <td>
                        {c.memory_used_bytes == null
                          ? '—'
                          : `${(c.memory_used_bytes / 2 ** 30).toFixed(2)} GiB`}
                      </td>
                      <td className={c.attention ? styles.note : ''}>
                        {c.label}
                      </td>
                      <td>
                        <Link to={devicePath(base, c)}>核对归属 →</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>
              {missing === rows.length
                ? '历史采样不足，暂无法判断。'
                : '已覆盖的设备中未发现低利用率。'}
            </p>
          )}
        </>
      )}
    </section>
  )
}

export function Drawer({ node: n, base, close }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  const info = n.system || {}
  const capacity = estimate(n)
  return (
    <dialog
      ref={ref}
      aria-label="算力节点详情"
      className={styles.drawer}
      onCancel={close}
      onClick={e => {
        if (
          e.target === ref.current &&
          e.clientX < ref.current.getBoundingClientRect().left
        )
          close()
      }}
    >
      <h2>
        {n.name} · {n.kind}
        <button onClick={close}>关闭</button>
      </h2>
      <small>
        {n.ip} · {n.state}
      </small>
      <dl>
        {Object.entries({
          资源池: n.poolLabel,
          设备型号: n.models,
          可调度估算: capacity.value == null ? '—' : `${capacity.value} 卡`,
          调度说明: capacity.reason || '未发现节点级阻塞',
          节点污点:
            n.taints?.map(t => `${t.key}:${t.effect}`).join('、') || '无',
          最高温度:
            n.usage.temperature == null ? '—' : `${n.usage.temperature} °C`,
          总功耗: n.usage.power == null ? '—' : `${n.usage.power.toFixed(1)} W`,
          驱动版本: n.driver,
          'CUDA 运行时': n.cuda,
          操作系统: info.osImage,
          架构: info.architecture,
          内核: info.kernelVersion,
          容器运行时: info.containerRuntimeVersion,
          Kubelet: info.kubeletVersion,
        }).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <h3>设备与进程</h3>
      {n.cards.map(c => (
        <div className={styles.deviceLine} key={c.id}>
          <Link to={devicePath(base, c)}>{c.name} · 查看归属 →</Link>
          <span>
            {c.utilization == null ? '—' : `${c.utilization}%`} ·{' '}
            {c.memory_used_bytes == null
              ? '—'
              : `${(c.memory_used_bytes / 2 ** 30).toFixed(2)} GiB`}
          </span>
          <small>{c.uuid || c.model}</small>
        </div>
      ))}
      {!n.cards.length && <small>暂无设备采集数据</small>}
    </dialog>
  )
}
