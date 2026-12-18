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
import { Icon } from '@kube-design/components'
import Text from 'components/Base/Text'

import {
  formatGiB,
  getAcceleratorLabels,
  getAcceleratorMemory,
  getAccelerators,
} from './accelerators'
import styles from './index.scss'

function Usage({ used, total, description }) {
  const ratio = total > 0 ? used / total : null
  return (
    <Text
      title={
        <div className={styles.resource}>
          <span>{ratio === null ? '—' : `${Math.round(ratio * 100)}%`}</span>
          {ratio >= 0.9 && <Icon name="exclamation" />}
        </div>
      }
      description={description}
    />
  )
}

export function AcceleratorLabels({ node, metrics }) {
  const labels = getAcceleratorLabels(node, metrics)
  if (!labels.length) return '—'

  return (
    <div className={styles.acceleratorList}>
      {labels.map(({ label, title }) => (
        <div key={label} className={styles.acceleratorLabel} title={title}>
          {label.replace(/^GPU=/, '')}
        </div>
      ))}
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
            <Usage
              used={allocated}
              total={allocatable}
              description={`${
                kind === 'NPU' || devices.length > 1 ? `${kind} ` : ''
              }${allocated}/${allocatable} ${t(
                partitioned
                  ? 'NODE_ACCELERATOR_INSTANCES'
                  : 'NODE_ACCELERATOR_CARDS'
              )}`}
            />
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
        const prefix = kind === 'NPU' || kinds.length > 1 ? `${kind} ` : ''
        return memory ? (
          <Usage
            key={kind}
            used={memory.used}
            total={memory.total}
            description={`${prefix}${formatGiB(memory.used)}/${formatGiB(
              memory.total
            )} GiB`}
          />
        ) : (
          <Text
            key={kind}
            title="—"
            description={`${prefix}${t('NODE_ACCELERATOR_UNCOLLECTED')}`}
          />
        )
      })}
    </div>
  )
}
