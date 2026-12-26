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

import { release } from 'utils/release'
import React from 'react'
import { inject, observer } from 'mobx-react'
import ClusterStore from 'stores/cluster'
import { Loading } from '@kube-design/components'
import { Panel, Text } from 'components/Base'

import PlatformMonitorStore from 'stores/monitoring/platform'
import { memberPage } from '../../../../clusters/containers/Clusters/members'
import {
  nativeCall,
  api,
} from '../../../../clusters/containers/Clusters/nativeApi'

import PlatformStatus from './PlatformStatus'
import History from './History'

import styles from './index.scss'

const MetricTypes = {
  workspace_count: 'kubesphere_workspace_count',
  account_count: 'kubesphere_user_count',
  app_template_count: 'kubesphere_app_template_count',
}

@inject('rootStore')
@observer
export default class AdminDashboard extends React.Component {
  monitorStore = new PlatformMonitorStore()

  state = {}

  load = async () => {
    this.setState({ members: null, partial: false })
    const store = new ClusterStore()
    const [platform, native] = await Promise.all([
      store
        .fetchGrantedList({ limit: -1 })
        .then(() => store.list.data.slice())
        .catch(() => null),
      nativeCall('get', api)
        .then(r => r.items || [])
        .catch(e => (e.status === 403 ? [] : null)),
    ])
    if (!this.closed)
      this.setState({
        members: memberPage(
          platform || [],
          native || [],
          1,
          Number.MAX_SAFE_INTEGER
        ).items,
        partial: !platform || !native,
      })
  }

  componentWillUnmount() {
    this.closed = true
  }

  componentDidMount() {
    this.load()
    this.monitorStore.fetchMetrics({
      metrics: Object.values(MetricTypes),
    })
  }

  handleClusterClick = () => {
    this.props.rootStore.routing.push('/clusters')
  }

  render() {
    const { isLoading } = this.monitorStore
    const { members, partial } = this.state
    const native = members?.filter(m => m.mode === 'native') || []
    const version = release(globals.ksConfig?.productVersion)
    return (
      <Loading spinning={isLoading}>
        <>
          <Panel className={styles.info} title={t('PLATFORM_INFORMATION')}>
            <Text title={version} description={t('PLATFORM_VERSION')} />
            <Text
              title={members ? members.length : '…'}
              description={partial ? '已加载集群' : t('CLUSTER_PL')}
              onClick={this.handleClusterClick}
            />
            {native.length > 0 && (
              <Text
                title={native.length}
                description="其中原生成员"
                onClick={this.handleClusterClick}
              />
            )}
          </Panel>
          {partial && (
            <button onClick={this.load}>部分集群信息加载失败，点击重试</button>
          )}
          {members?.length > 0 && (
            <Panel title="集群概览">
              <div className={styles.members}>
                {members.map(m => (
                  <button
                    key={m.memberKey}
                    onClick={() => this.props.rootStore.routing.push(m.entry)}
                  >
                    <strong>{m.name}</strong>
                    <span>
                      {m.isHost
                        ? '主集群'
                        : m.mode === 'native'
                        ? '原生成员'
                        : '增强成员'}
                    </span>
                    <small>
                      {m.kubernetesVersion || m.k8sVersion || 'Kubernetes'}
                      {m.nodeCount != null && m.nodeCount !== '-'
                        ? ` · ${m.nodeCount} 个节点`
                        : ''}
                    </small>
                    <span className={m.isReady ? styles.ready : styles.pending}>
                      {m.isReady ? '就绪' : '未就绪'}
                    </span>
                  </button>
                ))}
              </div>
            </Panel>
          )}
          <Panel className={styles.status} title={t('PLATFORM_RESOURCES')}>
            <PlatformStatus metrics={this.monitorStore.data} />
          </Panel>
          <Panel title={t('RECENT_ACCESS')}>
            {members && <History members={members} />}
          </Panel>
        </>
      </Loading>
    )
  }
}
