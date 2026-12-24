export function metricNumber(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim()))
    return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function requestFailure(err) {
  return [err?.code, err?.status, err?.response?.status].some(
    n => Number(n) === 403
  ) || err?.reason === 'Forbidden'
    ? '无权查看'
    : '查询失败'
}

export function projectSample(data, key, name) {
  const series = data?.[key]
  if (series?.error || series?.status === 'error')
    return { message: requestFailure(series.error || series) }
  const sample = series?.data?.result?.find(
    row => row.metric?.namespace === name
  )?.value
  const value = metricNumber(sample?.[1])
  return value === null
    ? { message: '未采集' }
    : { value, time: metricNumber(sample[0]) }
}
