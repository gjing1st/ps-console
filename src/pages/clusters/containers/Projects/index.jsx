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

import { Avatar, Status } from 'components/Base'
import Banner from 'components/Cards/Banner'
import withList, { ListPage } from 'components/HOCs/withList'
import Table from 'components/Tables/List'
import { federationNamespace } from 'utils/clusterContext'
import { projectSample, requestFailure } from 'utils/metricStatus'
import { omit } from 'lodash'
import React from 'react'
import { Link } from 'react-router-dom'
import ProjectMonitorStore from 'stores/monitoring/project'

import ProjectStore from 'stores/project'

import { getDisplayNameNew, showNameAndAlias } from 'utils'
import { getSuitableValue } from 'utils/monitoring'

const MetricTypes = {
  cpu: 'namespace_cpu_usage',
  memory: 'namespace_memory_usage_wo_cache',
  pod: 'namespace_pod_count',
}

@withList({
  store: new ProjectStore(),
  name: 'PROJECT',
  module: 'projects',
})
export default class Projects extends React.Component {
  state = { metrics: {} }

  generation = 0

  monitorRequest = 0

  componentWillUnmount() {
    this.generation++
    this.monitorRequest++
  }

  showAction = record =>
    !record.isFedManaged && record.name !== federationNamespace

  get itemActions() {
    const { trigger, routing, name } = this.props
    return [
      {
        key: 'edit',
        icon: 'pen',
        text: t('EDIT_INFORMATION'),
        action: 'edit',
        show: this.showAction,
        onClick: item =>
          trigger('resource.baseinfo.edit', {
            detail: omit(item, 'workspace'),
            success: routing.query,
          }),
      },
      {
        key: 'modify',
        icon: 'restart',
        text: t('ASSIGN_WORKSPACE'),
        action: 'manage',
        show: record => !record.workspace && this.showAction(record),
        onClick: item =>
          trigger('project.assignworkspace', {
            detail: item,
            success: routing.query,
          }),
      },
      {
        key: 'delete',
        icon: 'trash',
        text: t('DELETE'),
        action: 'delete',
        show: record =>
          record.workspace !== globals.config.systemWorkspace &&
          this.showAction(record),
        onClick: item =>
          trigger('resource.delete', {
            type: name,
            resource: item.name,
            detail: omit(item, 'workspace'),
            success: routing.query,
          }),
      },
    ]
  }

  get tabs() {
    return {
      value: this.type || 'user',
      onChange: this.handleTabChange,
      options: [
        {
          value: 'user',
          label: t('USER_PROJECTS'),
        },
        {
          value: 'system',
          label: t('SYSTEM_PROJECTS'),
        },
      ],
    }
  }

  get tableActions() {
    const { tableProps } = this.props
    return {
      ...tableProps.tableActions,
      onFetch: this.handleFetch,
    }
  }

  get cluster() {
    return this.props.match.params.cluster
  }

  get columnSearch() {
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
      {
        dataIndex: 'workspace',
        title: t('WORKSPACE'),
        search: true,
      },
    ]
  }

  handleFetch = (params, refresh) => {
    const { routing } = this.props
    routing.query({ ...params, type: this.type }, refresh)
  }

  handleTabChange = type => {
    const { cluster } = this.props.match.params
    this.props.routing.push(`/clusters/${cluster}/projects?type=${type}`)
  }

  getData = async ({ silent, ...params } = {}) => {
    this.query = params
    params.type = params.type || 'user'
    this.type = params.type

    const { store } = this.props
    const generation = ++this.generation
    const isCurrent = () => generation === this.generation
    this.monitorRequest++
    store.list.silent = Boolean(silent)
    this.setState({
      listError: null,
      monitoring: true,
      monitorError: null,
      ...(silent ? {} : { metrics: {}, sampled: false }),
    })
    let listError
    try {
      const rows = await store.fetchList({
        ...this.props.match.params,
        ...params,
        isCurrent,
        onListError: err => {
          listError = requestFailure(err)
        },
      })
      if (!isCurrent()) return
      if (listError || !rows.length) {
        this.setState({ listError, monitoring: false, metrics: {} })
        return
      }
      this.loadMonitor()
    } finally {
      if (isCurrent()) store.list.silent = false
    }
  }

  loadMonitor = async () => {
    const id = ++this.monitorRequest
    const names = this.props.store.list.data.map(row => row.name)
    if (!names.length) return
    const store = new ProjectMonitorStore({ cluster: this.cluster })
    const params = store.getParams({
      resources: names,
      metrics: Object.values(MetricTypes),
      last: true,
    })
    this.setState({ monitoring: true, monitorError: null })
    try {
      // Read raw samples so missing data never passes through fillEmptyMetrics.
      const response = await request.get(
        store.getApi({}),
        params,
        {},
        (err, detail) => Promise.reject(detail || err)
      )
      if (id !== this.monitorRequest) return
      if (!response || response.error || response.status === 'error')
        throw response
      this.setState({
        metrics: store.getResult(response),
        monitoring: false,
        sampled: true,
      })
    } catch (err) {
      if (id !== this.monitorRequest) return
      const monitorError = requestFailure(err)
      this.setState({
        monitorError,
        monitoring: false,
        ...(monitorError === '无权查看' ? { metrics: {} } : {}),
      })
    }
  }

  renderSample = (record, key, unit) => {
    const { metrics, monitoring, monitorError, sampled } = this.state
    const sample = projectSample(metrics, key, record.name)
    if (sample.message)
      return (
        <span>
          {monitoring && !sampled
            ? '加载中…'
            : `— ${monitorError || sample.message}`}
        </span>
      )
    const value = unit ? getSuitableValue(sample.value, unit) : sample.value
    const time = sample.time
      ? new Date(sample.time * 1000).toLocaleString()
      : ''
    return monitorError ? (
      <span style={{ color: '#788695' }}>
        {value} · 更新失败 {time}
      </span>
    ) : (
      <span title={time}>{value}</span>
    )
  }

  renderEmpty = () => {
    const { listError } = this.state
    if (listError)
      return listError === '无权查看' ? (
        '无权查看项目，请联系集群管理员申请项目查看权限。'
      ) : (
        <button onClick={() => this.getData(this.query)}>
          项目读取失败，点击重试
        </button>
      )
    if (
      this.props.tableProps.keyword ||
      Object.keys(this.props.tableProps.filters || {}).some(
        key => !['type', 'cluster'].includes(key)
      )
    )
      return (
        <button onClick={() => this.handleTabChange(this.type)}>
          无匹配的项目，清除筛选
        </button>
      )
    if (this.type === 'system') return '暂无系统项目'
    const workspace = globals.app.workspaces?.find(name =>
      globals.app
        .getActions({ workspace: name, module: 'projects' })
        .includes('create')
    )
    return workspace ? (
      <Link to={`/workspaces/${workspace}/projects`}>
        暂无可见项目，前往企业空间 {workspace} 创建项目 →
      </Link>
    ) : (
      '暂无可见项目，请联系企业空间管理员创建项目或申请加入。'
    )
  }

  getColumns = () => {
    const { getSortOrder, prefix } = this.props
    return [
      {
        title: t('NAME'),
        dataIndex: 'name',
        sorter: true,
        sortOrder: getSortOrder('name'),
        search: true,
        render: (name, record) => (
          <Avatar
            to={record.status === 'Terminating' ? null : `${prefix}/${name}`}
            icon="project"
            iconSize={40}
            isMultiCluster={record.isFedHostNamespace}
            desc={record.description || '-'}
            title={getDisplayNameNew(record)}
          />
        ),
      },

      {
        title: t('STATUS'),
        dataIndex: 'status',
        isHideable: true,
        search: true,
        render: status => (
          <Status type={status} name={t(status.toUpperCase())} flicker />
        ),
      },
      {
        title: t('WORKSPACE'),
        dataIndex: 'workspace',
        isHideable: true,
        search: true,
        render: record => showNameAndAlias(record, 'workspace'),
      },
      {
        title: t('CPU_USAGE'),
        key: 'namespace_cpu_usage',
        isHideable: true,
        render: record => this.renderSample(record, MetricTypes.cpu, 'cpu'),
      },
      {
        title: t('MEMORY_USAGE'),
        key: 'namespace_memory_usage_wo_cache',
        isHideable: true,
        render: record =>
          this.renderSample(record, MetricTypes.memory, 'memory'),
      },
      {
        title: t('POD_PL'),
        key: 'namespace_pod_count',
        isHideable: true,
        render: record => this.renderSample(record, MetricTypes.pod),
      },
    ]
  }

  showCreate = () =>
    this.props.trigger('project.create', {
      ...this.props.match.params,
      success: () => this.getData(),
    })

  render() {
    const { bannerProps, tableProps } = this.props
    const { metrics, monitorError, monitoring } = this.state
    const partial = Object.values(metrics).some(
      row => row?.error || row?.status === 'error'
    )
    return (
      <ListPage {...this.props} getData={this.getData} module="namespaces">
        <Banner {...bannerProps} tabs={this.tabs} />
        {!monitoring && (monitorError || partial) && (
          <div className="margin-b12" role="status">
            {monitorError === '无权查看' ? (
              '无权查看监控指标，请联系管理员申请监控查看权限。'
            ) : (
              <>
                部分监控查询失败，项目列表仍可使用。{' '}
                <button onClick={this.loadMonitor}>重试监控</button>
              </>
            )}
          </div>
        )}
        <Table
          {...tableProps}
          alwaysUpdate
          className={'table-2-6 table-4-3'}
          itemActions={this.itemActions}
          tableActions={this.tableActions}
          columns={this.getColumns()}
          columnSearch={this.columnSearch}
          showEmpty={false}
          emptyText={this.renderEmpty()}
        />
      </ListPage>
    )
  }
}
