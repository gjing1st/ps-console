import React from 'react'
import { Link } from 'react-router-dom'
import { historyPoints, resources } from './capacity'
import { path } from './model'
import styles from './index.scss'

export function axesFor(health, monitor) {
  const axes = [
    ['nodes', '节点就绪', 'diagnostics?scope=all'],
    ['pods', 'Pod 就绪', 'pods?scope=active'],
    ['components', '系统组件就绪', 'components'],
  ].map(([key, label, page]) => {
    const pair = health?.[key]
    const rate = pair?.total > 0 ? pair.ready / pair.total : null
    return {
      label,
      page,
      rate,
      alert: rate !== null && rate < 1,
      detail: rate === null ? '暂无数据' : `${pair.ready} / ${pair.total}`,
    }
  })
  resources.forEach(([, name, used, total]) => {
    const points = historyPoints(monitor?.cluster, used, total)
    const last = points[points.length - 1]
    axes.push({
      label: `${name} 余量`,
      page: 'resources',
      rate: last ? Math.max(0, 1 - last.rate / 100) : null,
      alert: last?.rate >= 80,
      detail: last
        ? `截至 ${new Date(last.time * 1000).toLocaleTimeString('zh-CN', {
            hour12: false,
          })}`
        : '暂无数据',
    })
  })
  return axes
}

const point = (i, r) => [
  204 + Math.sin((i * Math.PI) / 3) * r,
  142 - Math.cos((i * Math.PI) / 3) * r,
]
const percent = r => (r === null ? '—' : `${Number((100 * r).toFixed(1))}%`)

export default function HealthRadar({ health, monitor, cluster }) {
  const axes = axesFor(health, monitor)
  const complete = axes.every(a => a.rate !== null)
  const shape = radius =>
    axes
      .map((a, i) =>
        point(i, radius === undefined ? 100 * a.rate : radius).join(',')
      )
      .join(' ')
  return (
    <section className={styles.health}>
      <header>
        <h3>集群健康</h3>
        <small>越靠近外圈，就绪率或资源余量越高</small>
      </header>
      <div className={styles.radarLayout}>
        <svg
          className={styles.radar}
          role="img"
          aria-label="集群健康雷达图"
          viewBox="0 0 408 284"
        >
          {[100, 75, 50, 25].map(r => (
            <polygon
              key={r}
              points={shape(r)}
              fill={r === 100 ? '#f5fafc' : 'none'}
              stroke="#dbe6ef"
            />
          ))}
          {axes.map(({ label }, i) => (
            <line
              key={label}
              x1="204"
              y1="142"
              x2={point(i, 100)[0]}
              y2={point(i, 100)[1]}
              stroke="#dbe6ef"
            />
          ))}
          {complete && (
            <polygon
              points={shape()}
              fill="#00a878"
              fillOpacity=".18"
              stroke="#009974"
              strokeWidth="2"
            />
          )}
          {axes.map(({ label, rate, alert }, i) => {
            const [x, y] = point(i, 123)
            const [cx, cy] = point(i, rate * 100)
            return (
              <g key={label}>
                {rate !== null && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r="4"
                    fill={alert ? '#cf6c00' : '#008966'}
                    stroke="white"
                    strokeWidth="1.5"
                  />
                )}
                <text
                  x={x}
                  y={y + 4}
                  textAnchor={i % 3 === 0 ? 'middle' : i < 3 ? 'start' : 'end'}
                  fontSize="13"
                  fill="#344861"
                >
                  {label}
                </text>
              </g>
            )
          })}
        </svg>
        <div>
          {axes.map(a => (
            <Link
              className={styles.axisLink}
              key={a.label}
              to={path(cluster, a.page)}
            >
              <span>{a.label}</span>
              <small>{a.detail}</small>
              <b
                className={
                  a.rate === null
                    ? undefined
                    : a.alert
                    ? styles.warn
                    : styles.good
                }
              >
                {percent(a.rate)}
              </b>
              →
            </Link>
          ))}
        </div>
      </div>
      <small>
        Pod 就绪率不含已结束或正在删除的 Pod。系统组件按组统计，组内全部 Pod
        就绪才算就绪。{!complete && '部分指标缺失，仅显示已采集的点。'}
      </small>
    </section>
  )
}
