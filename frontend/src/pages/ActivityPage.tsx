import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Download, Recycle, ShieldCheck, Wallet as WalletIcon } from 'lucide-react'
import { api, ApiError } from '../api'
import { downloadCsv } from '../csv'
import { relativeTime } from '../format'
import { useSession } from '../session'
import type { Scan, ScanStatus } from '../types'
import { MATERIAL_ICONS, MATERIAL_LABELS } from '../types'
import {
  Button,
  Card,
  EmptyState,
  ErrorNote,
  SectionHeader,
  Spinner,
  StatusChip,
  useToast,
} from '../ui'

const FILTERS: Array<{ key: 'all' | ScanStatus; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'verified', label: 'Confirmed' },
  { key: 'expired', label: 'Expired' },
  { key: 'rejected', label: 'Rejected' },
]

export default function ActivityPage() {
  const { user } = useSession()
  const toast = useToast()
  const [scans, setScans] = useState<Scan[]>([])
  const [filter, setFilter] = useState<'all' | ScanStatus>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await api.listScans(100)
      setScans(result.scans)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your activity.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const visible = useMemo(
    () => (filter === 'all' ? scans : scans.filter((scan) => scan.status === filter)),
    [scans, filter],
  )

  const counts = useMemo(
    () => ({
      all: scans.length,
      pending: scans.filter((scan) => scan.status === 'pending').length,
      verified: scans.filter((scan) => scan.status === 'verified').length,
      expired: scans.filter((scan) => scan.status === 'expired').length,
      rejected: scans.filter((scan) => scan.status === 'rejected').length,
    }),
    [scans],
  )

  const isVerifier = user?.role === 'collector' || user?.role === 'recycler'

  function exportCsv() {
    downloadCsv('ecosort-scans.csv', [
      ['Scanned at', 'Material', 'Label', 'Status', 'Confidence', 'Verification code', 'Expires at'],
      ...visible.map((scan) => [
        new Date(scan.scannedAt).toISOString(),
        MATERIAL_LABELS[scan.material],
        scan.materialLabel ?? '',
        scan.status,
        `${Math.round(scan.confidenceScore * 100)}%`,
        scan.verificationCode,
        new Date(scan.expiresAt).toISOString(),
      ]),
    ])
    toast.push(
      `Exported ${visible.length} scan${visible.length === 1 ? '' : 's'} to CSV.`,
    )
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{isVerifier ? 'Operations' : 'Activity'}</h1>
          <p className="page-subtitle">
            {user?.name} · {user?.role}
          </p>
        </div>
        <div className="header-actions">
          <Button
            variant="secondary"
            icon={<Download size={15} />}
            disabled={visible.length === 0}
            onClick={exportCsv}
          >
            Export CSV
          </Button>
        </div>
      </div>

      {error ? <ErrorNote message={error} onRetry={() => void load()} /> : null}

      <Card className="mb-md">
        <div className="row-between">
          <div className="row">
            <span className="avatar">{user?.name.slice(0, 1)}</span>
            <div>
              <strong>{user?.name}</strong>
              <p className="tiny muted">
                {user?.email} · {user?.role}
                {user?.isDemo ? ' · demo account' : ''}
              </p>
            </div>
          </div>
          <Link to="/wallet/link" className="link-button">
            {user?.walletVerified ? <ShieldCheck size={14} /> : <WalletIcon size={14} />}
            {user?.walletVerified ? 'Wallet linked' : 'Link a wallet'}
          </Link>
        </div>
      </Card>

      {!loading && scans.length > 0 ? (
        <div className="stat-grid mb-md">
          <Card>
            <div className="stat">
              <span className="stat-label">Total scans</span>
              <span className="stat-value">{counts.all}</span>
            </div>
          </Card>
          <Card>
            <div className="stat">
              <span className="stat-label">Pending</span>
              <span className="stat-value">{counts.pending}</span>
              <span className="stat-hint">waiting on a collector</span>
            </div>
          </Card>
          <Card>
            <div className="stat">
              <span className="stat-label">Confirmed</span>
              <span className="stat-value">{counts.verified}</span>
              <span className="stat-hint">accepted at a site</span>
            </div>
          </Card>
          <Card>
            <div className="stat">
              <span className="stat-label">No reward</span>
              <span className="stat-value">{counts.expired + counts.rejected}</span>
              <span className="stat-hint">expired or rejected</span>
            </div>
          </Card>
        </div>
      ) : null}

      <SectionHeader title={isVerifier ? 'Items you scanned' : 'All your scans'} />

      <div className="row wrap mb-md">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            className={`material-chip${filter === item.key ? ' active' : ''}`}
            onClick={() => setFilter(item.key)}
          >
            {item.label} ({counts[item.key]})
          </button>
        ))}
      </div>

      {loading ? (
        <Spinner label="Loading your scans…" />
      ) : visible.length === 0 ? (
        <Card>
          <EmptyState icon={<Recycle size={22} />} title="No scans here">
            {scans.length === 0
              ? 'Scan an item to identify it and open a pending reward.'
              : 'Nothing matches that filter.'}
          </EmptyState>
        </Card>
      ) : (
        <Card>
          {visible.map((scan) => (
            <Link
              key={scan.id}
              to={`/scan/${scan.id}`}
              className="list-row"
              style={{ color: 'inherit', textDecoration: 'none' }}
            >
              <span className="material-badge">{MATERIAL_ICONS[scan.material]}</span>
              <span className="list-row-main">
                <span className="list-row-title">
                  {scan.materialLabel ?? MATERIAL_LABELS[scan.material]}
                </span>
                <span className="list-row-sub">
                  {relativeTime(scan.scannedAt)} · {scan.status}
                  {scan.isDemo ? ' · demo' : ''}
                </span>
              </span>
              <StatusChip status={scan.status === 'verified' ? 'minted' : scan.status} />
              <ChevronRight size={16} color="var(--slate-300)" />
            </Link>
          ))}
        </Card>
      )}

      <div className="mt-lg">
        <Button variant="secondary" onClick={() => void load()} loading={loading}>
          Refresh
        </Button>
      </div>
    </>
  )
}
