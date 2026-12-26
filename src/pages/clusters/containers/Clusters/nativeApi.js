export const api = 'kapis/native.panshu.io/v1alpha1/nativeclusters'
export async function nativeCall(method, url, body = {}) {
  return request[method](url, body, {}, (a, b) => {
    const status = [a?.status, b?.status, a?.code, b?.code]
      .map(Number)
      .find(code => code >= 400 && code < 600)
    if (status === 401) {
      return Promise.reject(
        Object.assign(new Error('平台登录已失效，请刷新页面并重新登录'), {
          status,
        })
      )
    }
    const msg =
      status === 403
        ? [
            a?.message,
            b?.message,
            a?.data?.message,
            b?.data?.message,
            a?.response?.data?.message,
          ].find(
            message =>
              typeof message === 'string' &&
              /^(目标集群凭据|平台未授权|未授予|无原生集群|系统资源受保护|目标凭据)/.test(
                message
              )
          ) || '没有此项原生集群权限，请核对平台授权及远端凭据'
        : status === 404
        ? '原生接口不可用或记录已移除'
        : a?.message || b?.message || '请求失败，请重试'
    return Promise.reject(Object.assign(new Error(msg), { status }))
  })
}

export const nativePath = (uid, section = 'overview', ns = 'default') =>
  `/clusters/native/${uid}/${section}?namespace=${encodeURIComponent(ns)}`
