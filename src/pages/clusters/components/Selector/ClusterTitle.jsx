import React from 'react'
import { Icon } from '@kube-design/components'
import styles from './index.scss'

export default function ClusterTitle({ value, subtitle, onClick }) {
  return (
    <div className={styles.titleWrapper} onClick={onClick}>
      <div className={styles.icon}>
        <Icon name="cluster" size={40} type="light" />
      </div>
      <div className={styles.text}>
        <div className="h6" title={value}>
          {value}
        </div>
        <p>{subtitle}</p>
      </div>
    </div>
  )
}
