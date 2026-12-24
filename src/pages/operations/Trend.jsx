import React, { useState } from 'react'
import { formatAmount, rateLabel, historyPoints } from './capacity'
import styles from './index.scss'

function timeText(t) {
  return new Date(t * 1000).toLocaleTimeString('zh-CN', { hour12: false })
}

export default function Trend({ resource, data, hours, embedded, error }) {
  const [key, label, used, total] = resource
  const points = historyPoints(data, used, total)
  const last = points[points.length - 1]
  const [hover, setHover] = useState(null)
  const point = points[hover]
  const id = `trend-${embedded ? 'cluster' : 'ops'}-${key}`
  const x = p => 300 - (last.time - p.time) / (hours * 12)
  const y = p => 62 - Math.min(100, p.rate) * 0.6
  const groups = []
  points.forEach((p, i) => {
    if (!i || p.time - points[i - 1].time > hours * 90) groups.push([])
    groups[groups.length - 1].push(p)
  })
  const status = last?.rate >= 90 ? 'high' : last?.rate >= 80 ? 'warn' : ''
  const amount = (v, p = last) => formatAmount(key, v, p?.size)
  function onMove(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    const pos = (300 * (e.clientX - rect.left)) / rect.width
    const index = points.findIndex(p => Math.abs(x(p) - pos) <= 2.51)
    setHover(index < 0 ? null : index)
  }
  return (
    <div className={styles.trend} data-metric={key} data-status={status}>
      <div className={styles.trendHeading}>
        {label}
        <b>{rateLabel(last?.rate)}</b>
      </div>
      {last ? (
        <>
          <div className={styles.amount}>
            <span>
              已用 <strong>{amount(last.value)}</strong> / {amount(last.size)}
            </span>
            <span>剩余 {amount(Math.max(0, last.size - last.value))}</span>
          </div>
          <div
            className={styles.plot}
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
          >
            <svg
              role="img"
              aria-label={`${label} 使用率趋势`}
              viewBox="0 0 300 64"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor="currentColor"
                    stopOpacity=".22"
                  />
                  <stop
                    offset="100%"
                    stopColor="currentColor"
                    stopOpacity=".02"
                  />
                </linearGradient>
              </defs>
              {groups.map(g => {
                const d = `M${g.map(p => `${x(p)},${y(p)}`).join(' L')}`
                return (
                  <g key={g[0].time}>
                    <path
                      fill={`url(#${id})`}
                      d={`${d} L${x(g[g.length - 1])},64 L${x(g[0])},64 Z`}
                    />
                    <path
                      stroke="currentColor"
                      vectorEffect="non-scaling-stroke"
                      strokeWidth="2"
                      fill="none"
                      d={d}
                    />
                    {g.length === 1 && (
                      <circle
                        cx={x(g[0])}
                        cy={y(g[0])}
                        r="2"
                        fill="currentColor"
                      />
                    )}
                  </g>
                )
              })}
              {point && (
                <g>
                  <line
                    x1={x(point)}
                    x2={x(point)}
                    y1="0"
                    y2="64"
                    stroke="currentColor"
                    strokeDasharray="3 2"
                  />
                  <circle
                    cx={x(point)}
                    cy={y(point)}
                    r="3"
                    fill="currentColor"
                  />
                </g>
              )}
            </svg>
            {point && (
              <div
                role="tooltip"
                className={styles.tip}
                style={x(point) > 150 ? { left: 0 } : { right: 0 }}
              >
                {timeText(point.time)} · {rateLabel(point.rate)}
                <br />
                已用 {amount(point.value, point)} / 总量{' '}
                {amount(point.size, point)}
              </div>
            )}
          </div>
          <div className={styles.axis}>
            <span>
              {hours === 24 ? '昨日 ' : ''}
              {timeText(last.time - hours * 3600)}
            </span>
            <span>{timeText(last.time)}</span>
          </div>
        </>
      ) : (
        <small>
          {error || (data ? '未采集完整用量和容量数据' : '正在读取监控数据…')}
        </small>
      )}
    </div>
  )
}
