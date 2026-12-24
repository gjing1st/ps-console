import React, { useState, useEffect } from 'react'
import { capabilityError, syncText } from 'pages/operations/compatibility'

import styles from './index.scss'

function condition(item, ok, bad) {
  if (item?.status === 'True') return <strong>{ok}</strong>
  return <span>{item?.status === 'False' ? bad : '未知'}</span>
}
function stamp(t) {
  return t && Number.isFinite(new Date(t).getTime())
    ? new Date(t).toLocaleString('zh-CN', { hour12: false })
    : '时间未知'
}
export default function Status({ data, sync }) {
  const { name, conditions, isReady, connectionType } = data
  const [live, set] = useState({})
  const [tick, retry] = useState(0)
  const last = conditions?.Ready?.lastUpdateTime
  useEffect(() => {
    let active = true
    set({})
    if (!isReady) return
    const read = (key, path, params, format) =>
      request
        .get(`kapis/clusters/${name}/${path}`, params, {}, (err, detail) =>
          Promise.reject(err?.status ? err : detail)
        )
        .then(value => {
          const text = format(value)
          if (active) set(old => ({ ...old, [key]: text }))
        })
        .catch(e => {
          if (active)
            set(old => ({
              ...old,
              [key]: capabilityError(e) || '查询失败',
              failed: true,
            }))
        })
    read(
      'version',
      'version',
      {},
      v => v.productVersion || v.gitVersion || '未上报'
    )
    read(
      'sample',
      'monitoring.kubesphere.io/v1alpha3/cluster',
      { metrics_filter: '^cluster_cpu_usage$' },
      r => {
        const sample = r?.results?.[0]?.data?.result?.[0]?.value
        if (r?.results?.[0]?.error || r?.results?.[0]?.status === 'error')
          throw new Error()
        return sample?.[0] > 0 &&
          sample[1] != null &&
          Number.isFinite(Number(sample[1]))
          ? `CPU 样本 · ${stamp(sample[0] * 1000)}`
          : '未采集'
      }
    )
    return () => {
      active = false
    }
  }, [name, isReady, tick, last])
  const pending = isReady ? '读取中…' : '未连接'
  return (
    <div className={styles.facts}>
      <div>
        <small>
          {data.isHost ? '主集群' : '成员集群'} ·{' '}
          {connectionType === 'proxy' ? '代理' : '直连'} API
        </small>
        {data._originData?.spec?.connection?.kubernetesAPIEndpoint ||
          '地址未上报'}
      </div>
      <div>
        <small>磐枢 / 平台版本</small>
        {live.version || pending}
      </div>
      <div>
        <small>API 连接 · 最近检查</small>
        {condition(conditions?.Ready, '正常', '异常')} {stamp(last)}
      </div>
      <div>
        <small>联邦接入</small>
        {condition(conditions?.Federated, '已加入', '未加入')}
        {sync !== undefined && <div>通知 · {syncText(sync, data)}</div>}
      </div>
      <div>
        <small>监控采集</small>
        {live.sample || pending}{' '}
        {live.failed && <button onClick={() => retry(tick + 1)}>重试</button>}
      </div>
    </div>
  )
}
