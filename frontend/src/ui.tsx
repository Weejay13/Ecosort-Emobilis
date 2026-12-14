import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, Info, RotateCcw, X } from 'lucide-react'
import type { RewardStatus } from './types'

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export function Button({
  variant = 'primary',
  size,
  block,
  loading,
  icon,
  children,
  className = '',
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: 'sm'
  block?: boolean
  loading?: boolean
  icon?: ReactNode
}) {
  const classes = [
    'btn',
    `btn-${variant}`,
    size === 'sm' ? 'btn-sm' : '',
    block ? 'btn-block' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <button className={classes} disabled={disabled || loading} {...rest}>
      {loading ? <span className="spinner spinner-sm" /> : icon}
      {children}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

type CardTone = 'default' | 'brand' | 'pending' | 'info' | 'danger'

export function Card({
  tone = 'default',
  className = '',
  children,
}: {
  tone?: CardTone
  className?: string
  children: ReactNode
}) {
  return <div className={`card card-${tone} ${className}`.trim()}>{children}</div>
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="section-header">
      <h2>{title}</h2>
      {action}
    </div>
  )
}

export function Banner({
  tone = 'info',
  title,
  children,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success'
  title?: string
  children: ReactNode
}) {
  return (
    <div className={`banner banner-${tone}`}>
      {tone === 'warning' || tone === 'danger' ? <AlertTriangle size={16} /> : <Info size={16} />}
      <div>
        {title ? <strong>{title}</strong> : null}
        <div>{children}</div>
      </div>
    </div>
  )
}

export function Caveat({
  tone = 'estimate',
  children,
}: {
  tone?: 'estimate' | 'simulated' | 'demo'
  children: ReactNode
}) {
  return <p className={`caveat caveat-${tone}`}>{children}</p>
}

export function Provenance({ children }: { children: ReactNode }) {
  return <p className="provenance">{children}</p>
}

export function Divider() {
  return <hr className="divider" />
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

const REWARD_LABELS: Record<string, string> = {
  pending: 'Pending',
  verified: 'Verified',
  minted: 'Minted',
  failed: 'Failed',
  expired: 'Expired',
  void: 'Void',
  revoked: 'Revoked',
  initiated: 'Initiated',
  success: 'Paid',
}

export function StatusChip({ status }: { status: RewardStatus | string }) {
  const key: string = status
  const tone =
    key === 'minted' || key === 'verified' || key === 'success'
      ? 'success'
      : key === 'pending'
        ? 'pending'
        : key === 'failed'
          ? 'danger'
          : 'neutral'
  return <span className={`chip chip-${tone}`}>{REWARD_LABELS[key] ?? status}</span>
}

export function DemoTag() {
  return <span className="chip chip-demo">Demo data</span>
}

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="loading-row">
      <span className="spinner" />
      {label ? <span>{label}</span> : null}
    </div>
  )
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-note">
      <AlertTriangle size={16} />
      <span>{message}</span>
      {onRetry ? (
        <button className="link-button" onClick={onRetry}>
          <RotateCcw size={13} /> Retry
        </button>
      ) : null}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode
  title: string
  children?: ReactNode
}) {
  return (
    <div className="empty-state">
      {icon ? <div className="empty-icon">{icon}</div> : null}
      <strong>{title}</strong>
      {children ? <p>{children}</p> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  )
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
}) {
  if (!open) return null
  // The page container animates with a transform, which would make a fixed
  // backdrop position itself against the whole document instead of the
  // viewport. Portalling to <body> keeps every modal centered on screen.
  return createPortal(
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="presentation"
    >
      <div className="modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------------------
// Data display
// ---------------------------------------------------------------------------

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint ? <span className="stat-hint">{hint}</span> : null}
    </div>
  )
}

export function Bar({ value, max, tone = 'green' }: { value: number; max: number; tone?: 'green' | 'amber' }) {
  const width = Math.max((value / Math.max(max, 1)) * 100, 2)
  return (
    <div className="bar-track">
      <div className={`bar-fill bar-${tone}`} style={{ width: `${width}%` }} />
    </div>
  )
}

export function Mono({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <code className="mono" title={title}>
      {children}
    </code>
  )
}

// ---------------------------------------------------------------------------
// Skeletons
// ---------------------------------------------------------------------------

export function Skeleton({
  height = 12,
  width = '100%',
  className = '',
}: {
  height?: number | string
  width?: number | string
  className?: string
}) {
  return (
    <div
      className={`skeleton ${className}`.trim()}
      style={{ height, width }}
      aria-hidden="true"
    />
  )
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton-card">
      <div className="skeleton skeleton-title" />
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} className="skeleton skeleton-line" />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

type ToastTone = 'success' | 'error'

interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

interface ToastApi {
  push(message: string, tone?: ToastTone): void
}

const ToastContext = createContext<ToastApi | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id))
  }, [])

  const push = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      const id = Date.now() + Math.random()
      setItems((current) => [...current, { id, message, tone }])
      window.setTimeout(() => dismiss(id), 4200)
    },
    [dismiss],
  )

  const value = useMemo(() => ({ push }), [push])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast toast-${item.tone}`}>
            <span className="toast-icon">
              {item.tone === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
            </span>
            <span>{item.message}</span>
            <button
              className="toast-close"
              onClick={() => dismiss(item.id)}
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastApi {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast must be used inside ToastProvider')
  return value
}
