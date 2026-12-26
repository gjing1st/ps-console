import React, { useState } from 'react'
import { Button } from '@kube-design/components'
import ProbeForm from 'components/Forms/Workload/ContainerSettings/ContainerForm/ProbeForm'
import ImagePullPolicy from 'components/Forms/Workload/ContainerSettings/ContainerForm/ImagePullPolicy'
import StringInput from 'components/Inputs/StringInput'
import styles from './pod.scss'

const refs = {
  literal: '直接输入',
  configMapKeyRef: '配置字典',
  secretKeyRef: '保密字典',
  fieldRef: '容器组字段',
}
const probes = {
  livenessProbe: '存活检查',
  readinessProbe: '就绪检查',
  startupProbe: '启动检查',
}
function Variables({ items = [], save }) {
  return (
    <section>
      <h5>环境变量</h5>
      {items.map((e, i) => {
        const kind = e.valueFrom ? Object.keys(e.valueFrom)[0] : 'literal'
        const ref = e.valueFrom?.[kind]
        const set = v => save(items.map((x, j) => (i === j ? v : x)))
        const update = patch =>
          set({ ...e, valueFrom: { [kind]: { ...ref, ...patch } } })
        return (
          <div className={styles.row} key={i}>
            <input
              aria-label="变量名"
              placeholder="变量名"
              value={e.name}
              onChange={ev => set({ ...e, name: ev.target.value })}
            />
            {refs[kind] ? (
              <>
                <select
                  aria-label="变量来源"
                  value={kind}
                  onChange={({ target: { value: k } }) =>
                    set(
                      k === 'literal'
                        ? { name: e.name, value: '' }
                        : {
                            name: e.name,
                            valueFrom: {
                              [k]:
                                k === 'fieldRef'
                                  ? { fieldPath: 'metadata.name' }
                                  : { name: '', key: '' },
                            },
                          }
                    )
                  }
                >
                  {Object.keys(refs).map(k => (
                    <option value={k} key={k}>
                      {refs[k]}
                    </option>
                  ))}
                </select>
                {kind === 'literal' ? (
                  <input
                    aria-label="变量值"
                    placeholder="变量值"
                    value={e.value || ''}
                    onChange={ev => set({ ...e, value: ev.target.value })}
                  />
                ) : kind === 'fieldRef' ? (
                  <input
                    aria-label="字段路径"
                    value={ref.fieldPath}
                    onChange={ev => update({ fieldPath: ev.target.value })}
                  />
                ) : (
                  <>
                    <input
                      aria-label="引用名称"
                      placeholder="同项目资源名称"
                      value={ref.name || ''}
                      onChange={ev => update({ name: ev.target.value })}
                    />
                    <input
                      aria-label="引用键"
                      placeholder="键"
                      value={ref.key}
                      onChange={ev => update({ key: ev.target.value })}
                    />
                  </>
                )}
              </>
            ) : (
              <small>通过 YAML 编辑此引用</small>
            )}
            <Button
              icon="trash"
              aria-label="删除变量"
              onClick={() => save(items.filter((_, j) => j !== i))}
            />
          </div>
        )
      })}
      <Button onClick={() => save([...items, { name: '', value: '' }])}>
        添加环境变量
      </Button>
    </section>
  )
}
function Checks({ c, set, active, choose }) {
  return (
    <section>
      <h5>健康检查</h5>
      {Object.keys(probes).map(k => {
        const value = c[k]
        const summary = value?.httpGet
          ? `${value.httpGet.scheme} ${value.httpGet.path} · ${value.httpGet.port}`
          : value?.tcpSocket
          ? `TCP · ${value.tcpSocket.port}`
          : value?.grpc
          ? `gRPC · ${value.grpc.port} ${value.grpc.service || ''}`
          : '执行命令'
        return (
          <div key={k}>
            <div className={styles.check}>
              <strong>{probes[k]}</strong>
              <small>{value ? summary : '未配置'}</small>
              <Button disabled={!!active} onClick={() => choose(k)}>
                {(value ? '编辑' : '添加') + probes[k]}
              </Button>
              {value && (
                <Button
                  disabled={!!active}
                  icon="trash"
                  aria-label={`删除${probes[k]}`}
                  onClick={() => set(k, undefined)}
                />
              )}
            </div>
            {active === k && (
              <ProbeForm
                allowGrpc
                probType={k}
                data={value}
                onCancel={() => choose('')}
                onSave={v => {
                  set(k, v)
                  choose('')
                }}
              />
            )}
          </div>
        )
      })}
    </section>
  )
}
export default function NativeContainers({ pod, save, active, choose }) {
  const [idx, select] = useState(0)
  const [group, switchGroup] = useState('containers')
  const init = group === 'initContainers'
  const list = pod[group] || []
  const current = Math.min(idx, list.length - 1)
  const c = list[current]
  const replace = items => save({ ...pod, [group]: items })
  const set = (k, v) =>
    replace(list.map((x, i) => (i === current ? { ...x, [k]: v } : x)))
  const ports = c.ports || []
  function move(offset) {
    const reordered = list.slice()
    reordered.splice(current, 1)
    reordered.splice(current + offset, 0, c)
    replace(reordered)
    select(current + offset)
  }
  return (
    <div className={styles.editor}>
      {['containers', 'initContainers'].map(key => {
        const items = pod[key] || []
        const isInit = key === 'initContainers'
        return (
          <div key={key} className={styles.tabs}>
            <strong>{isInit ? '初始化容器' : '普通容器'}</strong>
            {items.map((x, i) => (
              <Button
                key={i}
                disabled={!!active}
                type={group === key && current === i ? 'control' : 'default'}
                onClick={() => {
                  switchGroup(key)
                  select(i)
                }}
              >
                {isInit ? `${i + 1}. ` : ''}
                {x.name || '未命名容器'}
              </Button>
            ))}
            <Button
              disabled={!!active}
              icon="add"
              onClick={() => {
                save({
                  ...pod,
                  [key]: [
                    ...items,
                    { name: '', image: '', imagePullPolicy: 'IfNotPresent' },
                  ],
                })
                switchGroup(key)
                select(items.length)
              }}
            >
              {isInit ? '添加初始化容器' : '添加容器'}
            </Button>
          </div>
        )
      })}
      <div className={styles.row}>
        {init && (
          <>
            <small>
              {c.restartPolicy === 'Always'
                ? '常驻初始化容器（Always）'
                : '按编号依次执行，成功结束后启动后续容器。'}
            </small>
            <Button
              disabled={!!active || current === 0}
              onClick={() => move(-1)}
            >
              前移
            </Button>
            <Button
              disabled={!!active || current === list.length - 1}
              onClick={() => move(1)}
            >
              后移
            </Button>
          </>
        )}
        {(init || list.length > 1) && (
          <Button
            disabled={!!active}
            onClick={() => {
              replace(list.filter((_, i) => i !== current))
              if (list.length === 1) switchGroup('containers')
              select(0)
            }}
          >
            移除当前容器
          </Button>
        )}
      </div>
      <div key={group + current}>
        <div className={styles.row}>
          <label>
            容器名称
            <input
              aria-label="容器名称"
              value={c.name}
              onChange={e => set('name', e.target.value)}
            />
          </label>
          <label>
            容器镜像
            <input
              aria-label="容器镜像"
              placeholder="例如 nginx:1.27"
              value={c.image}
              onChange={e => set('image', e.target.value)}
            />
          </label>
        </div>
        <h5>镜像拉取策略</h5>
        <ImagePullPolicy
          value={c.imagePullPolicy || 'IfNotPresent'}
          onChange={v => set('imagePullPolicy', v)}
        />
        <section>
          <h5>容器端口</h5>
          {ports.map((port, i) => {
            const update = patch =>
              set(
                'ports',
                ports.map((v, j) => (i === j ? { ...v, ...patch } : v))
              )
            return (
              <div key={i} className={styles.row}>
                <input
                  aria-label="端口名称"
                  placeholder="端口名称（可选）"
                  value={port.name || ''}
                  onChange={e => update({ name: e.target.value })}
                />
                <input
                  aria-label="容器端口"
                  type="number"
                  min="1"
                  max="65535"
                  placeholder="1–65535"
                  value={port.containerPort || ''}
                  onChange={e =>
                    update({ containerPort: Number(e.target.value) })
                  }
                />
                <select
                  aria-label="协议"
                  value={port.protocol || 'TCP'}
                  onChange={e => update({ protocol: e.target.value })}
                >
                  {['TCP', 'UDP', 'SCTP'].map(x => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <Button
                  icon="trash"
                  aria-label="移除端口"
                  onClick={() =>
                    set(
                      'ports',
                      ports.filter((_, j) => j !== i)
                    )
                  }
                />
              </div>
            )
          })}
          <Button onClick={() => set('ports', [...ports, { protocol: 'TCP' }])}>
            添加端口
          </Button>
        </section>
        <Variables items={c.env} save={v => set('env', v)} />
        <section>
          <h5>启动命令与参数</h5>
          <small>每行一个参数，留空沿用镜像默认值。</small>
          {['command', 'args'].map(k => (
            <StringInput
              key={k}
              aria-label={k}
              placeholder={k === 'command' ? '启动命令' : '参数'}
              parser={s => s.split('\n')}
              stringify={v => (v || []).join('\n')}
              value={c[k] || []}
              onChange={v => set(k, v)}
            />
          ))}
        </section>
        {(!init || c.restartPolicy === 'Always') && (
          <Checks c={c} set={set} active={active} choose={choose} />
        )}
      </div>
    </div>
  )
}
