import { available, wholeResource } from './schedule'

const GiB = 2 ** 30

// Kubernetes may choose any device on the node. Do not recommend a pool
// when an unaccounted process could share the selected device.
export function plans(nodes, pools, model, engine) {
  const groups = new Map()
  const local = model?.status?.localNode
  const weights = model?.status?.weightBytes || model?.status?.bytes
  for (const n of nodes) {
    const r = !local || n.name === local ? wholeResource(n) : null
    const pool = pools.find(p => p.enabled && p.name === n.pool)
    if (
      r &&
      pool &&
      n.model &&
      ['nvidia.com/gpu', 'huawei.com/npu'].includes(r.resource)
    ) {
      const key = [n.pool, n.model, r.resource].join('/')
      const plan = groups.get(key) || {
        pool: n.pool,
        gpu: n.model,
        resource: r.resource,
        title: pool.title || n.pool,
        free: 0,
        issues: [],
        nodes: [],
        cards: 1,
      }
      const cards = n.cards.filter(c => c.kind === r.kind)
      const count = available(n)
      const active = cards.filter(
        c => c.memory_used_bytes >= GiB || c.utilization > 0
      ).length
      const limit = Math.min(
        count || 0,
        pool.maxCards || 16,
        r.capacityInfo?.singlePodMax ?? 16
      )
      const minMem = Math.min(...cards.map(c => c.memory_total_bytes))
      const need = [1, 2, 4, 8, 16].find(
        x => weights && weights <= minMem * x * 0.7
      )
      const error =
        engine && engine.arch !== 'multi' && engine.arch !== n.arch
          ? '镜像架构不匹配'
          : engine && engine.device !== (r.kind === 'GPU' ? 'gpu' : 'npu')
          ? '引擎硬件不匹配'
          : count == null
          ? '未取得资源余量'
          : !limit
          ? '没有可调度整卡'
          : cards.length !== r.allocatable ||
            cards.some(
              c => !(c.memory_total_bytes > 0) || c.memory_used_bytes == null
            )
          ? '显存采集不完整'
          : active > r.allocated
          ? '有未登记的设备占用'
          : !weights
          ? '缺少模型大小'
          : !need || need > limit
          ? '单节点可用显存或卡数不足'
          : ''
      if (error) plan.issues.push(`${n.name} · ${error}`)
      else {
        plan.nodes.push(n.name)
        plan.free += count
        plan.cards = Math.max(plan.cards, need)
      }
      groups.set(key, plan)
    }
  }
  return [...groups.values()]
    .filter(p => p.nodes.length || p.issues.length)
    .sort(
      (a, b) =>
        a.cards - b.cards || b.free - a.free || a.pool.localeCompare(b.pool)
    )
}
export function quickSpec(plan, model) {
  return {
    model,
    pool: plan.pool,
    resource: plan.resource,
    gpu: plan.gpu,
    cards: plan.cards,
    parallel: plan.cards,
    replicas: 1,
    context: 4096,
    memory: 90,
    dtype: 'auto',
    access: 'ClusterIP',
  }
}
