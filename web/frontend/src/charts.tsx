import type { Material, RecyclerTrendPoint } from './types'

export const MATERIAL_COLORS: Record<Material, string> = {
  plastic: '#17a673',
  paper: '#3b82f6',
  glass: '#8b5cf6',
  metal: '#f59e0b',
  organic: '#84cc16',
  ewaste: '#ec4899',
  residual: '#94a3b8',
}

/**
 * Daily volume as an SVG area chart. Hand-rolled rather than pulling in a
 * charting library: this is one path and a gradient, and a dependency would
 * cost more than it saves.
 */
export function TrendChart({ points }: { points: RecyclerTrendPoint[] }) {
  const tail = points.slice(-14)
  if (tail.length === 0) return null

  const max = Math.max(...tail.map((point) => point.items), 1)
  const width = 640
  const height = 170
  const padX = 10
  const padY = 14
  const step = tail.length > 1 ? (width - padX * 2) / (tail.length - 1) : 0

  const coords = tail.map((point, index) => ({
    x: padX + index * step,
    y: height - padY - (point.items / max) * (height - padY * 2),
    point,
  }))
  const line = coords
    .map((coord, index) => `${index === 0 ? 'M' : 'L'}${coord.x.toFixed(1)},${coord.y.toFixed(1)}`)
    .join(' ')
  const area = `${line} L${(padX + (tail.length - 1) * step).toFixed(1)},${height - padY} L${padX},${height - padY} Z`

  return (
    <>
      <svg
        className="area-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Daily confirmed items"
      >
        <defs>
          <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#17a673" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#17a673" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((fraction) => {
          const y = padY + (height - padY * 2) * fraction
          return (
            <line key={fraction} className="grid-line" x1={padX} x2={width - padX} y1={y} y2={y} />
          )
        })}
        <path className="area" d={area} />
        <path className="line" d={line} />
        {coords.map((coord) => (
          <circle key={coord.point.date} className="dot" cx={coord.x} cy={coord.y} r={3.5}>
            <title>{`${coord.point.date}: ${coord.point.items} items`}</title>
          </circle>
        ))}
      </svg>
      <div className="chart-axis">
        <span>{tail[0].date.slice(5)}</span>
        <span>peak {max}/day</span>
        <span>{tail[tail.length - 1].date.slice(5)}</span>
      </div>
    </>
  )
}

export interface DonutSlice {
  label: string
  value: number
  color: string
}

/** Share-of-total ring. Slices are drawn as dashed circle strokes. */
export function DonutChart({
  slices,
  centerValue,
  centerLabel,
}: {
  slices: DonutSlice[]
  centerValue: string
  centerLabel: string
}) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  const radius = 54
  const circumference = 2 * Math.PI * radius
  let offset = 0

  return (
    <svg className="donut" viewBox="0 0 140 140" role="img" aria-label={centerLabel}>
      <circle cx="70" cy="70" r={radius} fill="none" stroke="var(--slate-100)" strokeWidth="16" />
      {total > 0 &&
        slices.map((slice) => {
          const length = (slice.value / total) * circumference
          const visible = Math.max(length - (slices.length > 1 ? 2 : 0), 0)
          const circle = (
            <circle
              key={slice.label}
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke={slice.color}
              strokeWidth="16"
              strokeDasharray={`${visible} ${circumference - visible}`}
              strokeDashoffset={-offset}
              strokeLinecap="round"
              transform="rotate(-90 70 70)"
            >
              <title>{`${slice.label}: ${slice.value}`}</title>
            </circle>
          )
          offset += length
          return circle
        })}
      <text x="70" y="68" textAnchor="middle" className="donut-center-value">
        {centerValue}
      </text>
      <text x="70" y="84" textAnchor="middle" className="donut-center-label">
        {centerLabel}
      </text>
    </svg>
  )
}
