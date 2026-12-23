import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { diagnosticPath } from '../operations/model'
import {
  assignmentID,
  processAvailable,
  processLabel,
  processCount,
} from './data'
import styles from './index.scss'
import { call, endpoint } from './schedule'

export default function Assignments({ cluster, card, time, pool }) {
  const [report, setReport] = useState(null)
  const { node, kind } = card
  const id = assignmentID(card)
  const enabled = !!id
  useEffect(() => {
    if (!enabled) return undefined
    let active = true
    call('get', `${endpoint(cluster)}/assignments/${encodeURIComponent(node)}`)
      .then(data => {
        if (active) setReport({ ...data, node, cluster, time })
      })
      .catch(e => {
        if (active)
          setReport({
            node,
            cluster,
            time,
            message:
              e?.status === 403 ? '无权查看设备归属' : '采集器接口不可用',
          })
      })
    return () => {
      active = false
    }
  }, [cluster, node, enabled, time])
  if (!enabled)
    return <section>当前设备缺少可核对的整卡设备标识，归属待确认。</section>
  const current =
    report?.node === node && report.cluster === cluster && report.time === time
  const info = current && report.npu?.[id]
  const owners = (report?.allocations || []).filter(
    a => (a.deviceID || a.uuid) === id
  )
  const processes = (report?.processes || []).filter(
    p => (p.deviceID || p.uuid) === id
  )
  const owner = a =>
    a ? [a.namespace, a.pod, a.container].join(' / ') : '来源待确认'
  const ownerLink = a =>
    a?.namespace && a.pod ? (
      <Link
        title="查看 Pod 诊断"
        to={diagnosticPath(cluster, a.namespace, a.pod)}
      >
        {owner(a)} →
      </Link>
    ) : (
      owner(a)
    )
  const available = processAvailable(report, card)
  const conflict =
    info?.conflict ||
    (kind === 'NPU' && report?.ascendConflict && !owners.length)
  const unknown = processes.filter(p => !p.owner?.pod).length
  const summary = conflict
    ? '设备归属冲突，待确认'
    : owners.some(a => a.waiting)
    ? '已分配，等待启动'
    : info?.verified ||
      (kind === 'NPU' &&
        owners.length &&
        !available &&
        processCount(card) != null)
    ? `已分配 · ${processLabel(card)}`
    : !available || !report?.kubelet
    ? '归属采集不完整'
    : unknown
    ? `${unknown} 个进程来源待确认`
    : owners.length
    ? processes.length
      ? '已分配，有计算进程'
      : '已分配，未发现计算进程'
    : processes.length
    ? '有进程但无分配记录'
    : '未发现分配和计算进程'
  return (
    <section>
      <h2>
        设备归属 · {node} / {card.name}
      </h2>
      <div className={styles.summaryLine}>
        {pool} · {info?.serial ? `SN ${info.serial} · ` : ''}
        {id} · 利用率 {card.utilization == null ? '—' : `${card.utilization}%`}{' '}
        · 显存占用{' '}
        {card.memory_used_bytes == null
          ? '—'
          : `${(card.memory_used_bytes / 2 ** 30).toFixed(2)} GiB`}
      </div>
      {kind === 'NPU' && !available && (
        <small>Exporter 仅提供进程计数，容器分配记录不代表进程归属。</small>
      )}
      {!current
        ? '正在读取设备映射…'
        : report.message || (
            <>
              <b className={unknown ? styles.note : ''}>{summary}</b>
              <small>
                {new Date(report.at).toLocaleString()} 查询 ·{' '}
                {info?.verified
                  ? 'NPU Exporter 与运行容器 ID 已核对'
                  : report.kubelet
                  ? 'Kubelet 分配记录'
                  : '未确认分配来源'}
              </small>
              <h3>分配的项目 / Pod / 容器</h3>
              {!report.kubelet && !info?.verified
                ? conflict
                  ? '设备信息冲突，归属待确认'
                  : '缺少可核对的分配记录'
                : owners.length
                ? owners.map(a => <div key={owner(a)}>{ownerLink(a)}</div>)
                : conflict
                ? '节点设备分配记录存在冲突，归属待确认'
                : '没有匹配的设备分配记录'}
              <h3>{kind} 计算进程</h3>
              {!available ? (
                kind === 'NPU' ? (
                  processLabel(card)
                ) : (
                  '驱动未提供可用进程数据'
                )
              ) : !processes.length ? (
                '未发现计算进程'
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>PID</th>
                      <th>进程</th>
                      <th>{kind === 'NPU' ? 'HBM' : '显存'}</th>
                      <th>项目 / Pod / 容器</th>
                    </tr>
                  </thead>
                  <tbody>
                    {processes.map(p => (
                      <tr key={p.pid}>
                        <td>{p.pid}</td>
                        <td>{p.name}</td>
                        <td>
                          {p.memoryMiB == null ? '—' : `${p.memoryMiB} MiB`}
                        </td>
                        <td>{ownerLink(p.owner)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
    </section>
  )
}
