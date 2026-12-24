import { nativePath } from './nativeApi'

// Source is selected by the registry, never inferred from a display name.
export function platformMember(row) {
  const mode = row.isHost ? 'local' : 'enhanced'
  return {
    ...row,
    mode,
    role: row.isHost ? 'host' : 'member',
    memberKey: `platform:${row.name}`,
    entry: `/clusters/${row.name}/overview`,
    connectionType: row.connectionType || 'direct',
  }
}
export function nativeMember(row) {
  return {
    ...row,
    mode: 'native',
    role: 'member',
    isHost: false,
    isReady: row.ready,
    nodeCount: row.ready ? row.nodeCount : '-',
    connectionType: 'direct',
    memberKey: `native:${row.uid}`,
    entry: nativePath(row.uid),
    description: row.issue || row.endpoint,
  }
}
export function memberPage(platform, native, requested, limit = 10) {
  const rows = [...platform.map(platformMember), ...native.map(nativeMember)]
  const page = Math.max(1, Math.min(requested, Math.ceil(rows.length / limit)))
  return {
    page,
    total: rows.length,
    limit,
    items: rows.slice((page - 1) * limit, page * limit),
  }
}
