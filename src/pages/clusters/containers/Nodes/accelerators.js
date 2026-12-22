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

export const memoryMetrics = {
  GPU: ['node_gpu_memory_used_bytes', 'node_gpu_memory_total_bytes'],
  NPU: ['node_npu_memory_used_bytes', 'node_npu_memory_total_bytes'],
}

export const acceleratorMetrics = Object.values(memoryMetrics).reduce(
  (metrics, names) => metrics.concat(names),
  []
)

export const gpuModelMetric = 'node_gpu_model_info'

export const getAcceleratorLabels = (
  { name: nodeName, labels = {} },
  metrics = {}
) => {
  const models = new Map()
  const samples = metrics[gpuModelMetric]?.data?.result || []
  samples.forEach(({ metric }) => {
    if (metric?.node === nodeName && metric.modelName) {
      models.set(`GPU=${metric.modelName}`, ['DCGM'])
    }
  })
  const hasDetectedGPU = models.size > 0
  Object.entries(labels || {}).forEach(([key, value]) => {
    const name =
      key === 'node.kubernetes.io/npu.chip.name'
        ? 'npu'
        : key
            .split('/')
            .pop()
            .replace(/^gpu_type$/i, 'gpu')
    const match = /^(gpu|npu)(?:[.-](?:product|model))?$/i.exec(name)
    if (
      !match ||
      (hasDetectedGPU && match[1].toUpperCase() === 'GPU') ||
      !value ||
      /^(true|false|present|enabled|disabled)$/i.test(value)
    ) {
      return
    }

    const label = `${match[1].toUpperCase()}=${value}`
    const source = `${key}=${value}`
    models.set(label, [...(models.get(label) || []), source])
  })
  return [...models].map(([label, sources]) => ({
    label,
    title: sources.join('\n'),
  }))
}

export const getAccelerators = ({ annotations = {} }) => {
  const annotation =
    annotations && annotations['node.kubesphere.io/accelerators']
  if (!annotation) return []

  try {
    const resources = JSON.parse(annotation)
    return Array.isArray(resources)
      ? resources.filter(
          resource =>
            resource &&
            Object.prototype.hasOwnProperty.call(
              memoryMetrics,
              resource.kind
            ) &&
            typeof resource.resource === 'string' &&
            Number.isSafeInteger(resource.allocated) &&
            resource.allocated >= 0 &&
            Number.isSafeInteger(resource.allocatable) &&
            resource.allocatable >= 0
        )
      : []
  } catch (error) {
    return []
  }
}

const nodeSample = (metrics, name, node) => {
  const result =
    metrics[name] && metrics[name].data && metrics[name].data.result
  const sample =
    Array.isArray(result) &&
    result.find(entry => entry.metric && entry.metric.node === node)
  const value = sample && sample.value && sample.value[1]
  return typeof value === 'string' && value.trim() ? Number(value) : value
}

export const getAcceleratorMemory = (node, kind, metrics) => {
  const [usedMetric, totalMetric] = memoryMetrics[kind]
  const used = nodeSample(metrics, usedMetric, node)
  const total = nodeSample(metrics, totalMetric, node)
  if (
    !Number.isFinite(used) ||
    !Number.isFinite(total) ||
    used < 0 ||
    total <= 0 ||
    used > total
  ) {
    return null
  }
  return { used, total }
}

export const formatGiB = bytes => {
  const gib = bytes / 1073741824
  return Number(gib.toFixed(2)).toString()
}
