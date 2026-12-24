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
// Modified for Panshu branding on 2026-12-07.

import React, { Component } from 'react'
import { CopyToClipboard } from 'react-copy-to-clipboard'
import { buildInfo } from 'utils/release'
import PropTypes from 'prop-types'

import { Modal } from 'components/Base'

import styles from './index.scss'

export default class AboutModal extends Component {
  static propTypes = {
    visible: PropTypes.bool,
    onCancel: PropTypes.func,
  }

  static defaultProps = {
    visible: false,
    onCancel() {},
  }

  state = { copied: false }

  render() {
    const { reposUrl, sourceUrl } = globals.config
    const rows = buildInfo(globals.ksConfig || {})
    return (
      <Modal
        bodyClassName={styles.body}
        width={600}
        hideHeader
        hideFooter
        maskClosable
        {...this.props}
      >
        <div className={styles.describtion}>
          <div>
            <img src="/assets/panshu-logo.svg" alt="磐枢 Panshu" />
          </div>
          <p>{t('KS_DESCRIPTION')}</p>
          <dl className={styles.versions}>
            {rows.map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <CopyToClipboard
            text={rows.map(row => row.join('  ')).join('\n')}
            onCopy={(_, copied) => this.setState({ copied })}
          >
            <button type="button">
              {this.state.copied ? '已复制版本信息' : '复制版本信息'}
            </button>
          </CopyToClipboard>
        </div>

        <div className={styles.links}>
          <p>{t('PANSHU_ATTRIBUTION')}</p>
          <a href={reposUrl} target="_blank" rel="noreferrer noopener">
            <strong>{t('PANSHU_UPSTREAM')}</strong>
          </a>
          {sourceUrl && (
            <a href={sourceUrl} target="_blank" rel="noreferrer noopener">
              <strong>{t('PANSHU_SOURCE')}</strong>
            </a>
          )}
        </div>
      </Modal>
    )
  }
}
