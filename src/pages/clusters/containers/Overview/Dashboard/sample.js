// Missing samples must stay distinct from an observed zero.
export function sample(value) {
  if (value == null || String(value).trim() === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function percentage(used, total = 1) {
  return sample(used) !== null && sample(total) > 0
    ? Math.round((used * 100) / total)
    : null
}
