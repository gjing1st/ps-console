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
import { Loading } from '@kube-design/components'
import { get, pick, set } from 'lodash'
import { inject, observer, Provider } from 'mobx-react'
import React, { Component } from 'react'

import { Link } from 'react-router-dom'
import { clusterIssue } from 'utils/clusterContext'
import ClusterStore from 'stores/cluster'

import { renderRoutes } from 'utils/router.config'

@inject('rootStore')
@observer
export default class App extends Component {
  constructor(props) {
    super(props)
    this.store = new ClusterStore()
  }

  state = {
    target: null,
    error: null,
  }

  componentDidMount() {
    this.init(this.props.match.params)
  }

  componentDidUpdate(prevProps) {
    if (prevProps.match.params.cluster !== this.cluster) {
      this.init(this.props.match.params)
    }
  }

  componentWillUnmount() {
    this.store = null
  }

  async init(params) {
    const store = new ClusterStore()
    this.store = store
    const name = params.cluster
    this.setState({ target: name, error: null })
    try {
      if (!name) return
      const detail = await store.fetchDetail({ name, strict: true })
      if (store !== this.store) return
      if (
        !detail.isReady &&
        detail.conditions?.Ready?.status &&
        !detail.kkName &&
        (detail.connectionType !== 'proxy' || detail._originData?.status?.uid)
      ) {
        this.setState({
          error: '集群连接异常，请检查 API 地址、网络和 kubeconfig 有效期',
        })
        return
      }
      await this.props.rootStore.getRules({ cluster: name })
      if (store !== this.store) return
      if (detail.isReady) await store.fetchProjects({ cluster: name })
      if (store !== this.store) return
      set(globals, `clusterConfig.${name}`, detail.configz)
      if (get(detail.configz, 'ksVersion') === '')
        set(globals, `need_rebuild_${name}_nav`, true)
      if (detail.isReady)
        globals.app.cacheHistory(this.props.match.url, {
          type: 'Cluster',
          ...pick(detail, ['name', 'aliasName', 'group', 'isHost']),
        })
    } catch (e) {
      if (this.store === store) this.setState({ error: clusterIssue(e) })
    } finally {
      if (this.store === store) store.initializing = false
    }
  }

  get cluster() {
    return this.props.match.params.cluster
  }

  render() {
    const { initializing } = this.store

    if (initializing || this.state.target !== this.cluster) {
      return <Loading className="ks-page-loading" />
    }

    if (this.state.error)
      return (
        <section
          role="alert"
          style={{
            padding: 32,
            background: '#fff',
            margin: 24,
            borderRadius: 8,
          }}
        >
          <h2>无法打开集群 {this.cluster}</h2>
          <p style={{ margin: '12px 0' }}>{this.state.error}</p>
          <Link to="/clusters">返回集群列表</Link>
          <button
            style={{ marginLeft: 20 }}
            onClick={() => this.init(this.props.match.params)}
          >
            重新检测
          </button>
        </section>
      )
    return (
      <Provider clusterStore={this.store}>
        {renderRoutes(this.props.route.routes)}
      </Provider>
    )
  }
}
