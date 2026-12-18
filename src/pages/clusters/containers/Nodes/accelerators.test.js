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
import { renderToStaticMarkup } from 'react-dom/server'

import {
  AcceleratorAllocation,
  AcceleratorLabels,
  AcceleratorMemory,
} from './AcceleratorCells'
import { getAccelerators, getAcceleratorMemory } from './accelerators'

const series = (node, value) => ({
  data: { result: [{ metric: { node }, value: [1, value] }] },
})

test('preserves idle GPUs and distinguishes absent or unmatched memory samples', () => {
  const metrics = {
    node_gpu_memory_used_bytes: series('node1', '0'),
    node_gpu_memory_total_bytes: series('node1', '103079215104'),
  }

  expect(getAcceleratorMemory('node1', 'GPU', metrics)).toEqual({
    used: 0,
    total: 103079215104,
  })
  expect(getAcceleratorMemory('node2', 'GPU', metrics)).toBeNull()
  expect(getAcceleratorMemory('node1', 'NPU', metrics)).toBeNull()
})

test('reads partitioned instances and ignores malformed annotations', () => {
  const resource = {
    resource: 'nvidia.com/mig-1g.5gb',
    kind: 'GPU',
    allocated: 1,
    allocatable: 7,
    partitioned: true,
  }
  const key = 'node.kubesphere.io/accelerators'
  expect(
    getAccelerators({ annotations: { [key]: JSON.stringify([resource]) } })
  ).toEqual([resource])
  expect(getAccelerators({ annotations: { [key]: '{}broken' } })).toEqual([])
})

test('renders allocated cards and missing telemetry independently', () => {
  const node = {
    name: 'node1',
    annotations: {
      'node.kubesphere.io/accelerators': JSON.stringify([
        {
          resource: 'nvidia.com/gpu',
          kind: 'GPU',
          allocated: 2,
          allocatable: 4,
        },
      ]),
    },
  }
  const allocation = renderToStaticMarkup(<AcceleratorAllocation node={node} />)
  expect(allocation).toContain('50%')
  expect(allocation).toContain('2/4')
  const memory = renderToStaticMarkup(
    <AcceleratorMemory node={node} metrics={{}} />
  )
  expect(memory).toContain('NODE_ACCELERATOR_UNCOLLECTED')
  expect(memory).not.toContain('0%')
})

test('shows GPU and NPU model labels once and omits unrelated labels', () => {
  const node = {
    labels: {
      gpu_type: 'RTX_4090',
      GPU: 'RTX_4090',
      'nvidia.com/gpu.product': 'RTX_4090',
      NPU: 'Ascend_910C',
      'nvidia.com/gpu.present': 'true',
      zone: 'test-zone',
    },
  }
  const markup = renderToStaticMarkup(<AcceleratorLabels node={node} />)
  expect(markup).toContain('>GPU=RTX_4090<')
  expect(markup).toContain('>NPU=Ascend_910C<')
  expect(markup).toContain('nvidia.com/gpu.product=RTX_4090')
  expect(markup).toContain('gpu_type=RTX_4090')
  expect(markup).not.toContain('test-zone')
  expect(markup).not.toContain('gpu.present')
  expect(markup.match(/>GPU=RTX_4090</g)).toHaveLength(1)
})
