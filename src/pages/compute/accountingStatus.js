export default function accountingStatus(status) {
  return (
    {
      ready: '计量规则已加载。若无数据，请核对时段内的整卡申请与采集覆盖情况。',
      missing:
        '监控中未找到算力计量规则。请管理员加载离线安装包中的 panshu.accounting 规则组，启用后开始累计。',
      partial:
        '算力计量规则不完整，请管理员核对 panshu.accounting 的五条规则。',
      interval: '计量规则应每分钟运行一次，请管理员核对采样间隔。',
      unhealthy: '计量规则执行失败，请管理员检查 Prometheus 规则页。',
      unconfigured: '未连接监控服务，请管理员配置 Prometheus。',
      unknown: '暂时无法核验计量规则，请管理员检查监控接口是否可读。',
    }[status] || '该时段暂无计量样本。'
  )
}
