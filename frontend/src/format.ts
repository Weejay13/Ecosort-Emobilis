export function formatEst(amount: string | number, decimals = 2): string {
  const n = typeof amount === 'string' ? Number(amount) : amount
  if (!Number.isFinite(n)) return '0'
  return n.toFixed(decimals).replace(/\.00+$/, '').replace(/(\.\d)0$/, '$1')
}

export function formatKes(amount: string | number, decimals = 2): string {
  const n = typeof amount === 'string' ? Number(amount) : amount
  if (!Number.isFinite(n)) return 'KES 0'
  return `KES ${n.toLocaleString('en-KE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`
}

export function formatWeight(grams: number | null | undefined): string {
  if (grams === null || grams === undefined) return 'not weighed'
  if (grams >= 1000) return `${(grams / 1000).toFixed(grams >= 10_000 ? 0 : 1)} kg`
  return `${Math.round(grams)} g`
}

export function formatDistance(meters: number | null | undefined): string {
  if (meters === null || meters === undefined) return ''
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`
  return `${Math.round(meters)} m`
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '--'
  const then = new Date(iso).getTime()
  const diff = Date.now() - then
  const future = diff < 0
  const seconds = Math.abs(diff) / 1000

  const units: Array<[number, string]> = [
    [60, 's'],
    [60, 'm'],
    [24, 'h'],
    [7, 'd'],
    [4.345, 'w'],
    [12, 'mo'],
    [Number.POSITIVE_INFINITY, 'y'],
  ]
  let value = seconds
  let label = 's'
  for (const [size, name] of units) {
    if (value < size) {
      label = name
      break
    }
    value /= size
    label = name
  }
  const rounded = Math.max(1, Math.round(value))
  return future ? `in ${rounded}${label}` : `${rounded}${label} ago`
}

export function greeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export function shortHash(hash: string, head = 10, tail = 6): string {
  if (hash.length <= head + tail + 1) return hash
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`
}
