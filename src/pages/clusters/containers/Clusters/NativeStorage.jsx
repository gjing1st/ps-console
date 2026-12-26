import React, { useState } from 'react'
import { Button } from '@kube-design/components'
import MountInput from 'components/Inputs/MountInput'
import {
  allContainers,
  updateMounts,
  sourceType,
  sourceKeys,
  volumeTypes,
} from './nativePod'
import styles from './pod.scss'

export default function NativeStorage({ pod, claims = [], save }) {
  const [type, select] = useState('emptyDir')
  const [name, rename] = useState('')
  const [error, fail] = useState('')
  const volumes = pod.volumes || []
  const containers = allContainers(pod)
  const templates = claims.map(t => ({ name: t.metadata.name }))
  const change = (items, updates) => {
    const count = pod.initContainers?.length || 0
    save({
      ...pod,
      volumes: items,
      ...(count ? { initContainers: updates.slice(0, count) } : {}),
      containers: updates.slice(count),
    })
  }
  function add() {
    if (
      !/^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(name) ||
      volumes.concat(templates).some(v => v.name === name)
    )
      return fail('请填写有效且不重复的卷名')
    save({ ...pod, volumes: [...volumes, { name, [type]: {} }] })
    fail('')
    rename('')
  }
  return (
    <div className={styles.editor}>
      <h5>添加存储卷</h5>
      <div className={styles.row}>
        <select
          aria-label="卷类型"
          value={type}
          onChange={e => select(e.target.value)}
        >
          {Object.keys(volumeTypes).map(k => (
            <option key={k} value={k}>
              {volumeTypes[k]}
            </option>
          ))}
        </select>
        <input
          aria-label="卷名"
          placeholder="卷名，例如 data"
          value={name}
          onChange={e => rename(e.target.value)}
        />
        <Button type="control" onClick={add}>
          添加卷
        </Button>
      </div>
      <small>
        临时卷随容器组删除。其他来源需在当前项目中预先创建。为每个容器选择挂载方式并填写绝对路径。
      </small>
      {error && <p role="alert">{error}</p>}
      {volumes.concat(templates).map((v, i) => {
        const kind = sourceType(v)
        const key = sourceKeys[kind]
        const template = i >= volumes.length
        const complex = containers.some(c =>
          c.volumeDevices?.some(d => d.name === v.name)
        )
        return (
          <section key={v.name}>
            <div className={styles.check}>
              <strong>{v.name}</strong>
              <small>
                {template ? '卷声明模板' : volumeTypes[kind] || '其他卷'}
              </small>
              {!template && kind && !complex && (
                <Button
                  onClick={() =>
                    change(
                      volumes.filter(x => x !== v),
                      containers.map(c =>
                        c.volumeMounts
                          ? {
                              ...c,
                              volumeMounts: c.volumeMounts.filter(
                                m => m.name !== v.name
                              ),
                            }
                          : c
                      )
                    )
                  }
                >
                  移除卷及挂载
                </Button>
              )}
            </div>
            {key && (
              <div className={styles.row}>
                <label>
                  {volumeTypes[kind]}名称
                  <input
                    aria-label="来源名称"
                    value={v[kind][key] || ''}
                    onChange={e =>
                      save({
                        ...pod,
                        volumes: volumes.map(x =>
                          x === v
                            ? {
                                ...v,
                                [kind]: { ...v[kind], [key]: e.target.value },
                              }
                            : x
                        ),
                      })
                    }
                  />
                </label>
              </div>
            )}
            {complex || (!template && !kind) ? (
              <small>此卷包含高级设置，保留原配置，请通过 YAML 编辑。</small>
            ) : (
              containers.map(c => {
                const rows = (c.volumeMounts || []).filter(
                  m => m.name === v.name
                )
                const update = (items, position) =>
                  change(volumes, updateMounts(pod, v.name, items, position))
                return (
                  <div key={c.name} className={styles.mounts}>
                    {(rows.length ? rows : [null]).map((m, j) => (
                      <div key={`${rows.length}-${j}`}>
                        <MountInput
                          containers={[c]}
                          value={m ? [{ ...m, containerName: c.name }] : []}
                          onChange={items => update(items, j)}
                        />
                      </div>
                    ))}
                    {rows.length > 0 && (
                      <Button
                        icon="add"
                        aria-label={`${c.name} 添加挂载路径`}
                        onClick={() =>
                          update(
                            [
                              {
                                containerName: c.name,
                                mountPath: '',
                                readOnly: rows[0].readOnly || false,
                              },
                            ],
                            rows.length
                          )
                        }
                      >
                        添加挂载路径
                      </Button>
                    )}
                  </div>
                )
              })
            )}
          </section>
        )
      })}
    </div>
  )
}
