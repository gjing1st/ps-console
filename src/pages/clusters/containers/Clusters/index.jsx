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

import { isEmpty, sortBy } from 'lodash'
import React from 'react'
import { observer, inject } from 'mobx-react'
import { Button, Loading, Pagination } from '@kube-design/components'
import FilterInput from 'components/Tables/Base/FilterInput'
import Banner from 'components/Cards/Banner'
import EmptyList from 'components/Cards/EmptyList'
import ClusterCard from 'clusters/components/Cards/Cluster'
import ClusterStore from 'stores/cluster'
import { trigger } from 'utils/action'

import EditBasicInfoModal from 'clusters/components/Modals/EditBasicInfo'
import { memberPage } from './members'
import { NativeDialog, NativeList } from './Native'
import styles from './index.scss'

@inject('rootStore')
@observer
@trigger
class Clusters extends React.Component {
  constructor(props) {
    super(props)

    this.store = new ClusterStore()
    this.hostStore = new ClusterStore()
    this.state = {
      filters: {},
      page: 1,
      nativeVersion: 0,
      dialog: null,
    }
  }

  componentDidMount() {
    this.initData()
  }

  get authKey() {
    return 'clusters'
  }

  get enabledActions() {
    return globals.app.getActions({
      module: this.authKey,
    })
  }

  get isOperation() {
    return this.enabledActions.includes('create')
  }

  get routing() {
    return this.props.rootStore.routing
  }

  initData = () => {
    this.fetchHostData()
    this.fetchData()
  }

  fetchData = (params = {}) => {
    this.store.fetchListByUser({
      ...params,
      limit: -1,
      labelSelector: '!cluster-role.kubesphere.io/host',
    })
  }

  componentWillUnmount() {
    this.pendingSync = null
  }

  fetchHostData = (params = {}) => {
    if (this.isOperation) {
      const current = {}
      this.pendingSync = current
      request
        .get(
          'apis/types.kubefed.io/v1beta2/federatednotificationmanagers/notification-manager',
          {},
          {},
          () => null
        )
        .then(value => {
          if (this.pendingSync === current)
            this.setState({
              sync: value?.status
                ? { generation: value.metadata.generation, ...value.status }
                : null,
            })
        })
    }
    this.hostStore.fetchListByUser({
      ...params,
      labelSelector: 'cluster-role.kubesphere.io/host=',
      limit: -1,
    })
  }

  openNative = (mode, cluster) => this.setState({ dialog: { mode, cluster } })

  closeNative = () => this.setState({ dialog: null })

  nativeDone = result => {
    if (result?.created) this.handleSearch(this.state.filters)
    this.setState(s => ({
      dialog: null,
      nativeVersion: s.nativeVersion + 1,
      notice: result?.finished
        ? '切换完成，已移除原生连接。'
        : result?.created
        ? '已提交增强接入。待同名增强成员就绪后，在原生连接菜单中选择“完成增强切换”。'
        : '',
    }))
  }

  showAddCluster = () => {
    this.closeNative()
    this.trigger('cluster.add', {
      module: 'clusters',
      success: this.routing.push,
    })
  }

  handlePagination = page => {
    this.setState({ page })
  }

  handleRefresh = () => {
    this.setState(s => ({ nativeVersion: s.nativeVersion + 1 }))
    this.handleSearch({ ...this.state.filters, page: 1 })
  }

  handleSearch = params => {
    this.setState({ page: 1 })
    this.fetchData(params)
    this.fetchHostData(params)
  }

  enterCluster = async cluster => {
    this.routing.push(`/clusters/${cluster}/overview`)
  }

  getItemActions = item => {
    const actions = [
      {
        key: 'pen',
        icon: 'pen',
        text: t('EDIT_INFORMATION'),
        show: true,
        onClick: record => {
          this.trigger('resource.baseinfo.edit', {
            detail: record,
            modal: EditBasicInfoModal,
            success: this.initData,
          })
        },
      },
      {
        key: 'data',
        icon: 'data',
        text: t('UPDATE_KUBECONFIG'),
        show: !item.isHost && item.connectionType !== 'proxy',
        onClick: record => {
          this.trigger('cluster.updateKubeConfig', {
            detail: record,
            success: this.initData,
          })
        },
      },
      {
        key: 'trash',
        icon: 'trash',
        text: t('REMOVE_CLUSTER'),
        show: !item.isHost,
        onClick: record => {
          this.trigger('cluster.unbind', {
            detail: record,
            success: this.initData,
          })
        },
      },
    ]

    return actions.filter(action => action.show)
  }

  renderList(native, actions) {
    const { data: platform, filters, isLoading } = this.store.list
    const { items: data, page, total, limit } = memberPage(
      sortBy(platform, item => item.expiredDay),
      native,
      this.state.page
    )
    const {
      data: hostClusters,
      isLoading: isHostLoading,
      filters: hostFilters,
    } = this.hostStore.list

    if (
      isEmpty(data) &&
      !isLoading &&
      isEmpty(filters) &&
      !isHostLoading &&
      isEmpty(hostFilters) &&
      isEmpty(hostClusters)
    ) {
      return (
        <EmptyList
          icon="cluster"
          title={t('NO_CLUSTER_TIP')}
          desc={t('NO_CLUSTER_TIP_DESC')}
          actions={
            this.isOperation ? (
              <Button type="control" onClick={() => this.openNative('add')}>
                {t('ADD_CLUSTER')}
              </Button>
            ) : null
          }
        />
      )
    }

    if (isLoading || isHostLoading) {
      return <Loading className={styles.loading} />
    }

    if (
      !isLoading &&
      isEmpty(data) &&
      !isHostLoading &&
      isEmpty(hostClusters)
    ) {
      return (
        <>
          <div className="h6 margin-b12">
            {t('CLUSTER_PL')} <span className={styles.total}>{total}</span>
          </div>
          <div className={styles.noData}>
            <img src="/assets/empty-card.svg" alt="" />
            <p>{t('NO_RESOURCE_FOUND')}</p>
          </div>
        </>
      )
    }

    const _data = data

    return (
      <ul className={styles.cards}>
        {!isEmpty(hostClusters) && (
          <div className="margin-b12">
            <div className="h6">
              {hostClusters.length === 1
                ? t('HOST_CLUSTER_TCAP')
                : t('HOST_CLUSTER_PL_TCAP')}
            </div>
            {hostClusters.map(item => (
              <ClusterCard
                key={item.name}
                data={item}
                sync={this.isOperation ? this.state.sync : undefined}
                onEnter={this.enterCluster}
                isOperation={this.isOperation}
                itemActions={this.getItemActions(item)}
              />
            ))}
          </div>
        )}
        {!isEmpty(_data) && (
          <div>
            <div className="h6">
              {t('MEMBER_CLUSTER_TCAP_PL')}{' '}
              <span className={styles.total}>{total}</span>
            </div>
            {_data.map(item => (
              <ClusterCard
                key={item.memberKey}
                data={item}
                sync={this.isOperation ? this.state.sync : undefined}
                onEnter={() => this.routing.push(item.entry)}
                isOperation={item.mode === 'native' || this.isOperation}
                itemActions={
                  item.mode === 'native'
                    ? actions(
                        item,
                        platform.some(row => row.name === item.name)
                      )
                    : this.getItemActions(item)
                }
              />
            ))}
            <div className="text-right margin-t12">
              <Pagination
                page={page}
                total={total}
                limit={limit}
                onChange={this.handlePagination}
              />
            </div>
          </div>
        )}
      </ul>
    )
  }

  get columns() {
    return [
      {
        dataIndex: 'name',
        title: t('NAME'),
        search: true,
      },
      {
        dataIndex: 'alias',
        title: t('ALIAS'),
        search: true,
      },
    ]
  }

  handleFilterChange = filters => {
    this.setState({
      filters,
    })
    this.handleSearch(filters)
  }

  renderSearch() {
    return (
      <div className={styles.searchPanel}>
        <FilterInput
          placeholder={t('SEARCH_BY_NAME')}
          columns={this.columns}
          onChange={this.handleFilterChange}
          filters={this.state.filters}
        />
        <Button
          type="flat"
          icon="refresh"
          onClick={this.handleRefresh}
          data-test="cluster-refresh"
        />
        {this.enabledActions.includes('create') && (
          <Button
            type="control"
            onClick={() => this.openNative('add')}
            data-test="cluster-create"
          >
            {t('ADD_CLUSTER')}
          </Button>
        )}
      </div>
    )
  }

  render() {
    return (
      <div className={styles.wrapper}>
        <Banner
          className={styles.banner}
          icon="cluster"
          title={t('CLUSTER_MANAGEMENT')}
          description={t('CLUSTER_DESC')}
          extra={this.renderSearch()}
        />
        {this.state.notice && <p role="status">{this.state.notice}</p>}
        <NativeList
          version={this.state.nativeVersion}
          manage={this.isOperation}
          open={this.openNative}
          filters={this.state.filters}
        >
          {(rows, actions) => this.renderList(rows, actions)}
        </NativeList>
        {this.state.dialog && (
          <NativeDialog
            {...this.state.dialog}
            close={this.closeNative}
            legacy={this.showAddCluster}
            done={this.nativeDone}
          />
        )}
      </div>
    )
  }
}

export default Clusters
