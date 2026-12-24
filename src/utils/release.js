export function release(value) {
  const id = typeof value === 'string' && value.trim().replace(/^v/, '')
  return id &&
    !/^0\.0\.0($|[-+])/.test(id) &&
    /^\d+\.\d+\.\d+([-+][\w.+-]+)?$/.test(id)
    ? `v${id}`
    : '版本未标识'
}

export function buildInfo(config) {
  return [
    ['磐枢版本', release(config.productVersion)],
    ['控制台版本', release(config.consoleVersion)],
    ['API 兼容版本', release(config.ksVersion)],
    [
      'API 构建提交',
      /^[a-f0-9]{7,64}$/i.test(config.apiCommit)
        ? config.apiCommit.slice(0, 12)
        : '未提供',
    ],
    [
      'API 构建时间',
      Number.isFinite(Date.parse(config.apiBuildDate))
        ? new Date(config.apiBuildDate).toLocaleString()
        : '未提供',
    ],
  ]
}
