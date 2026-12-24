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
import { isEmpty, isArray } from 'lodash'
import classNames from 'classnames'

import { Text } from 'components/Base'

import { safeParseJSON } from 'utils'

import ClusterStore from 'stores/cluster'
import { visibleHistory } from 'utils/clusterContext'
import Card from './Card'

import styles from './index.scss'

export default class History extends Component {
  state = {}

  componentDidMount() {
    this.load()
  }

  componentWillUnmount() {
    this.closed = true
  }

  load = async () => {
    this.setState({ error: false })
    try {
      const store = new ClusterStore()
      await store.fetchGrantedList({ limit: -1 })
      if (!this.closed)
        this.setState({ names: store.list.data.map(item => item.name) })
    } catch (e) {
      if (!this.closed) this.setState({ error: true })
    }
  }

  get histories() {
    const caches = safeParseJSON(localStorage.getItem('history-cache'), {})
    return caches?.[globals.user.username] || []
  }

  render() {
    const { className } = this.props
    const { names, error } = this.state
    if (error)
      return <button onClick={this.load}>无法核对可访问集群，点击重试</button>
    if (!names) return <span>正在核对访问记录…</span>
    const histories = visibleHistory(
      Array.isArray(this.histories) ? this.histories : [],
      names
    )

    if (isEmpty(histories) || !isArray(histories)) {
      return (
        <div className={styles.empty}>
          <Text
            title={t('NO_HISTORY_TITLE')}
            description={t('NO_HISTORY_DESC')}
          />
        </div>
      )
    }

    return (
      <div className={classNames(styles.historiesNew, className)}>
        {histories.map(item => (
          <Card key={item.url} data={item} />
        ))}
      </div>
    )
  }
}
