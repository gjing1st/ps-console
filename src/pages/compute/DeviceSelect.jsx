import React from 'react'
import { choices } from './schedule'

export default function DeviceSelect({ nodes, spec, onChange, allowAny }) {
  const options = choices(nodes, spec.pool).filter(
    o => o.resource === 'nvidia.com/gpu' || o.resource === 'huawei.com/npu'
  )
  const resource = spec.resource || 'nvidia.com/gpu'
  const selected = options.find(
    o => o.resource === resource && o.model === spec.gpu
  )
  const types = new Map(options.map(o => [o.resource, o.kind]))
  const any = allowAny && !spec.gpu && types.has(resource)
  return (
    <label>
      设备型号
      <select
        required
        value={selected?.id || (any ? resource : '')}
        onChange={e => {
          const id = e.target.value
          const option = options.find(o => o.id === id)
          onChange({
            resource: option?.resource || id,
            gpu: option?.model || '',
          })
        }}
      >
        <option value="" disabled>
          请选择
        </option>
        {allowAny &&
          Array.from(types, ([key, kind]) => (
            <option key={key} value={key}>
              {kind} · 不限型号
            </option>
          ))}
        {options.map(o => (
          <option key={o.id} value={o.id}>
            {o.kind} · {o.model} · 单节点余量 {o.max} 卡
          </option>
        ))}
      </select>
    </label>
  )
}
