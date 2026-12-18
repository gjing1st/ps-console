import React from 'react'
import { render, unmountComponentAtNode } from 'react-dom'
import { act } from 'react-dom/test-utils'
import { MemoryRouter, Route } from 'react-router-dom'
import Compute from './index'
import { readDevices, trend } from './data'

jest.mock('utils/events', () => ({ eventKeys: {} }))

const gpu = { node: 'node1', gpu: '0', UUID: 'abc', modelName: 'A100' }
const sample = (name, metric, value) => ({
  metric_name: name,
  data: { result: [{ metric, value: [100, value] }] },
})

test('keeps zero utilization, distinct node, MIG and NPU samples and missing values', () => {
  const devices = readDevices({
    results: [
      sample('device_gpu_utilization', gpu, '0'),
      sample('device_gpu_utilization', { ...gpu, node: 'node2' }, '33'),
      sample('device_gpu_utilization', { ...gpu, GPU_I_ID: '0' }, '44'),
      sample('device_npu_temperature', { node: 'node1', id: '0' }, '60'),
    ],
  })
  expect(devices).toHaveLength(4)
  expect(devices[0].utilization).toBe(0)
  expect(devices.find(d => d.partition).utilization).toBe(44)
  expect(devices.find(d => d.kind === 'NPU').utilization).toBeUndefined()
  expect(
    trend({
      memory_used_bytes: [
        [1, '2'],
        [2, '3'],
      ],
      memory_total_bytes: [[1, '10']],
    }).map(p => p.memory)
  ).toEqual([20, null])
})

test('opens compute overview, nodes and selected card history through the actual stores', async () => {
  globals.app = { isMultiCluster: false }
  const item = {
    metadata: {
      name: 'node1',
      labels: { gpu_type: 'old-model' },
      annotations: {
        'node.kubesphere.io/accelerators': JSON.stringify([
          {
            kind: 'GPU',
            resource: 'nvidia.com/gpu',
            allocated: 1,
            allocatable: 2,
          },
        ]),
      },
    },
    status: { conditions: [{ type: 'Ready', status: 'True' }] },
  }
  global.request = {
    get: jest.fn(async (url, params) => {
      if (url.includes('resources.kubesphere.io')) return { items: [item] }
      if (params.start) return { results: [] }
      return { results: [sample('device_gpu_utilization', gpu, '25')] }
    }),
  }
  const root = document.createElement('div')
  document.body.appendChild(root)
  const settle = () => new Promise(resolve => setTimeout(resolve, 20))
  try {
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/compute']}>
          <Route path="/compute/:cluster?/:section?" component={Compute} />
        </MemoryRouter>,
        root
      )
      await settle()
    })
    expect(root.textContent).toContain('A100')
    const follow = async label => {
      const link = Array.from(root.querySelectorAll('a')).find(
        a => a.textContent === label
      )
      await act(async () => {
        link.click()
        await settle()
      })
    }
    await follow('算力节点')
    expect(root.textContent).toContain('A100')
    expect(root.textContent).not.toContain('old-model')
    expect(root.textContent).toContain('GPU · 1 / 2')
    await follow('单卡监控 →')
    expect(root.textContent).toContain('GPU-0')
    expect(
      request.get.mock.calls.some(
        ([url, params]) =>
          url.endsWith('/nodes/node1') &&
          params.view === 'devices' &&
          params.end - params.start === 3600
      )
    ).toBe(true)
  } finally {
    unmountComponentAtNode(root)
    root.remove()
    delete global.request
  }
})
