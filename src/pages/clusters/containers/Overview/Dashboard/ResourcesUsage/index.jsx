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

import React, { Component } from 'react'
import { observer } from 'mobx-react'
import { get } from 'lodash'
import { Loading } from '@kube-design/components'
import { Panel } from 'components/Base'

import { getLastMonitoringData } from 'utils/monitoring'

import ClusterMonitorStore from 'stores/monitoring/cluster'

import { formatAmount, rateLabel } from '../../../../../operations/capacity'

import { sample } from '../sample'
import styles from './index.scss'

const MetricTypes = {
  cpu_usage: 'cluster_cpu_usage',
  cpu_total: 'cluster_cpu_total',
  memory_usage: 'cluster_memory_usage_wo_cache',
  memory_total: 'cluster_memory_total',
  disk_usage: 'cluster_disk_size_usage',
  disk_total: 'cluster_disk_size_capacity',
  pod_count: 'cluster_pod_running_count',
  pod_capacity: 'cluster_pod_quota',
}

@observer
export default class ResourcesUsage extends Component {
  monitorStore = new ClusterMonitorStore({ cluster: this.props.cluster })

  componentDidMount() {
    this.fetchData()
  }

  get metrics() {
    return this.monitorStore.data
  }

  getValue = data => sample(get(data, 'value[1]'))

  fetchData = () => {
    this.monitorStore.fetchMetrics({
      metrics: Object.values(MetricTypes),
      last: true,
    })
  }

  render() {
    const data = getLastMonitoringData(this.metrics)
    const value = name => this.getValue(data[MetricTypes[name]])
    return (
      <Panel title="资源使用情况">
        <Loading spinning={this.monitorStore.isLoading}>
          <div className={styles.wrapper}>
            <table>
              <thead>
                <tr>
                  <th>资源</th>
                  <th>实际使用</th>
                  <th>剩余</th>
                  <th>总容量</th>
                  <th>使用率</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['cpu', 'CPU'],
                  ['memory', '内存'],
                  ['disk', '磁盘'],
                  ['pod', 'Pod'],
                ].map(([key, label]) => {
                  const total = value(
                    key === 'pod' ? 'pod_capacity' : `${key}_total`
                  )
                  const usage = value(
                    key === 'pod' ? 'pod_count' : `${key}_usage`
                  )
                  const valid = total > 0 && usage !== null
                  const rate = valid ? (usage * 100) / total : null
                  const amount = n => formatAmount(key, n, total || n)
                  return (
                    <tr key={key}>
                      <th>{label}</th>
                      <td>{amount(usage)}</td>
                      <td>
                        {valid ? amount(Math.max(0, total - usage)) : '—'}
                      </td>
                      <td>{amount(total)}</td>
                      <td>
                        <div
                          className={styles.rate}
                          data-status={
                            rate >= 90 ? 'high' : rate >= 80 ? 'warn' : ''
                          }
                        >
                          {valid && (
                            <span>
                              <i style={{ width: `${Math.min(rate, 100)}%` }} />
                            </span>
                          )}
                          {rateLabel(rate)}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Loading>
      </Panel>
    )
  }
}
