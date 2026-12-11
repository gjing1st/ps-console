/*
 * This file is part of KubeSphere Console.
 * Copyright (C) 2019 The KubeSphere Console Authors.
 *
 * KubeSphere Console is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * KubeSphere Console is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with KubeSphere Console.  If not, see <https://www.gnu.org/licenses/>.
 */

import React from 'react'

import {
  formatGiB,
  getAcceleratorMemory,
  getAccelerators,
} from './accelerators'
import styles from './index.scss'

function Usage({ used, total, children }) {
  const percent = total > 0 ? Math.round((used / total) * 100) : null
  return (
    <div className={styles.acceleratorUsage}>
      {percent !== null && (
        <span
          className={styles.acceleratorRing}
          style={{ '--used': `${Math.min(percent, 100)}%` }}
          data-full={percent >= 100}
        >
          <span>{percent}%</span>
        </span>
      )}
      {children}
    </div>
  )
}

export function AcceleratorAllocation({ node }) {
  const devices = getAccelerators(node)
  if (!devices.length) return '—'

  return (
    <div className={styles.acceleratorList}>
      {devices.map(
        ({ resource, kind, allocated, allocatable, partitioned }) => (
          <div key={resource} title={resource}>
            <Usage used={allocated} total={allocatable}>
              <span>
                <strong>{kind}</strong> {allocated}/{allocatable}{' '}
                {t(
                  partitioned
                    ? 'NODE_ACCELERATOR_INSTANCES'
                    : 'NODE_ACCELERATOR_CARDS'
                )}
              </span>
            </Usage>
          </div>
        )
      )}
    </div>
  )
}

export function AcceleratorMemory({ node, metrics }) {
  const kinds = [...new Set(getAccelerators(node).map(device => device.kind))]
  if (!kinds.length) return '—'

  return (
    <div className={styles.acceleratorList}>
      {kinds.map(kind => {
        const memory = getAcceleratorMemory(node.name, kind, metrics)
        return memory ? (
          <Usage key={kind} used={memory.used} total={memory.total}>
            <span>
              <strong>{kind}</strong> {formatGiB(memory.used)}/
              {formatGiB(memory.total)} GiB
            </span>
          </Usage>
        ) : (
          <div className={styles.acceleratorUnavailable} key={kind}>
            {kind} · {t('NODE_ACCELERATOR_UNCOLLECTED')}
          </div>
        )
      })}
    </div>
  )
}
