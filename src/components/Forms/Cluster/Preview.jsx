import React, { useState } from 'react'
import { Modal } from 'components/Base'
import { Button } from '@kube-design/components'

export default function Preview({ visible, report, onCancel, onOk }) {
  const [accepted, setAccepted] = useState(false)
  const fields = [
    ['目标集群', report.name],
    ['成员角色', report.role],
    ['API 地址', report.endpoint],
    ['管理端解析', report.resolved],
    ['Kubernetes', report.kubernetes],
    ['磐枢 / 平台版本', report.platform],
    ['目标节点', report.nodes],
    [
      '客户端证书到期',
      report.expires
        ? new Date(report.expires).toLocaleString()
        : '未获取或使用令牌',
    ],
    ['集群 UID（kube-system）', report.uid],
    [
      '认证签名',
      report.auth == null ? '未验证' : report.auth ? '一致' : '不一致',
    ],
  ]
  return (
    <Modal
      visible={visible}
      width={720}
      title="直连接入预检"
      hideFooter
      onCancel={onCancel}
    >
      <div style={{ padding: '4px 22px 22px', lineHeight: '24px' }}>
        <p>请核对管理端实际访问的集群。预检不会创建资源或修改成员配置。</p>
        <dl
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 12,
            background: '#f5f8fa',
            padding: 16,
            margin: '14px 0',
          }}
        >
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt style={{ color: '#64748b' }}>{label}</dt>
              <dd style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                {value || '未获取'}
              </dd>
            </div>
          ))}
        </dl>
        {report.issues.length ? (
          <div role="alert" style={{ color: '#a44417' }}>
            {report.issues.map(msg => (
              <p key={msg}>{msg}</p>
            ))}
          </div>
        ) : (
          <label>
            <input
              type="checkbox"
              checked={accepted}
              onChange={e => setAccepted(e.target.checked)}
            />{' '}
            已确认目标集群。纳管后将共享认证签名配置，平台用户和全局角色可能被联邦同步覆盖。
          </label>
        )}
        <div style={{ textAlign: 'right', marginTop: 18 }}>
          <Button onClick={onCancel}>返回修改</Button>
          {!report.issues.length && (
            <Button type="control" disabled={!accepted} onClick={onOk}>
              确认纳管
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
