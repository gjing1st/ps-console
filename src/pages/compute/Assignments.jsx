import React, { useState, useEffect } from 'react'
import { call, endpoint } from './schedule'

export default function Assignments({ cluster, card, time }) {
  const [report, setReport] = useState(null)
  const { node, uuid, kind } = card
  const enabled = kind === 'GPU' && !!uuid && !card.partition
  useEffect(() => {
    if (!enabled) return undefined
    let active = true
    call('get', `${endpoint(cluster)}/assignments/${encodeURIComponent(node)}`)
      .then(data => {
        if (active) setReport({ ...data, node })
      })
      .catch(e => {
        if (active)
          setReport({
            node,
            message:
              e?.status === 403 ? '无权查看设备归属' : '采集器接口不可用',
          })
      })
    return () => {
      active = false
    }
  }, [cluster, node, enabled, time])
  if (!enabled)
    return <section>当前设备缺少可核对的整卡 GPU UUID，归属待确认。</section>
  const owners = (report?.allocations || []).filter(a => a.uuid === uuid)
  const processes = (report?.processes || []).filter(p => p.uuid === uuid)
  const owner = a =>
    a ? [a.namespace, a.pod, a.container].join(' / ') : '来源待确认'
  return (
    <section>
      <h2>
        设备归属 · {node} / {card.name}
      </h2>
      {report?.node !== node
        ? '正在读取设备映射…'
        : report.message || (
            <>
              <small>
                {new Date(report.at).toLocaleString()} 采集 · 以 Kubelet
                分配和进程容器 ID 分别核对
              </small>
              <h3>分配的项目 / Pod / 容器</h3>
              {!report.kubelet
                ? 'Kubelet 映射不可用'
                : owners.length
                ? owners.map(a => <div key={owner(a)}>{owner(a)}</div>)
                : '没有匹配的 UUID 分配记录'}
              <h3>GPU 计算进程</h3>
              {!report.nvidia ? (
                '驱动未提供可用进程数据'
              ) : !processes.length ? (
                '未发现计算进程'
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>PID</th>
                      <th>进程</th>
                      <th>显存</th>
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
                        <td>{owner(p.owner)}</td>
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
