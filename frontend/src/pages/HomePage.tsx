import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Camera,
  LayoutDashboard,
  Lock,
  MapPin,
  QrCode,
  TrendingUp,
  Wallet as WalletIcon,
} from 'lucide-react'
import { api, ApiError } from '../api'
import { formatEst, greeting, relativeTime } from '../format'
import { useSession } from '../session'
import type { Balance, Material, Scan, WalletSummary } from '../types'
import { MATERIAL_ICONS, MATERIAL_LABELS } from '../types'
import {
  Banner,
  Button,
  Card,
  ErrorNote,
  Provenance,
  SectionHeader,
  Skeleton,
  StatusChip,
} from '../ui'

export default function HomePage() {
  const { user } = useSession()
  const [balance, setBalance] = useState<Balance | null>(null)
  const [wallet, setWallet] = useState<WalletSummary | null>(null)
  const [scans, setScans] = useState<Scan[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [balanceResult, walletResult, scansResult] = await Promise.all([
        api.balance(),
        api.wallet(),
        api.listScans(50),
      ])
      setBalance(balanceResult.balance)
      setWallet(walletResult)
      setScans(scansResult.scans)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your dashboard.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const isVerifier = user?.role === 'collector' || user?.role === 'recycler'
  const firstName = (user?.name ?? 'there').split(' ')[0]

  const pendingSoon = [...(wallet?.pending ?? [])]
    .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt))
    .slice(0, 3)

  const weekStart = new Date()
  weekStart.setDate(weekStart.getDate() - 6)
  weekStart.setHours(0, 0, 0, 0)
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(weekStart)
    day.setDate(weekStart.getDate() + index)
    return {
      label: day.toLocaleDateString('en-GB', { weekday: 'short' }),
      key: day.toDateString(),
      count: 0,
    }
  })
  for (const scan of scans) {
    const bucket = week.find((entry) => entry.key === new Date(scan.scannedAt).toDateString())
    if (bucket) bucket.count += 1
  }
  const weekTotal = week.reduce((sum, entry) => sum + entry.count, 0)
  const weekMax = Math.max(1, ...week.map((entry) => entry.count))
  const weekConfirmed = scans.filter(
    (scan) => scan.status === 'verified' && new Date(scan.scannedAt) >= weekStart,
  ).length

  return (
    <>
      <div className="page-header">
        <div>
          <p className="small muted">{greeting()}</p>
          <h1 className="page-title">{firstName}</h1>
        </div>
        {isVerifier ? (
          <div className="header-actions">
            <Link to="/verify">
              <Button variant="secondary" icon={<QrCode size={16} />}>
                Verify an item
              </Button>
            </Link>
          </div>
        ) : null}
      </div>

      {error ? <ErrorNote message={error} onRetry={() => void load()} /> : null}

      {loading && !balance ? (
        <div className="stack-sm">
          <div className="skeleton-card" style={{ padding: 26 }}>
            <Skeleton width={96} height={11} />
            <Skeleton width={190} height={46} className="mt-sm" />
            <Skeleton width="64%" height={12} className="mt-md" />
            <Skeleton width="80%" height={36} className="mt-md" />
          </div>
          <div className="skeleton-card">
            <Skeleton width="42%" height={14} />
            <Skeleton width="66%" height={11} className="mt-sm" />
          </div>
        </div>
      ) : (
        <Card tone="brand" className="balance-card">
          <div className="row-between">
            <span className="balance-label">Available balance</span>
            <TrendingUp size={16} color="var(--accent)" />
          </div>
          <div className="balance-value">
            <span className="number">{formatEst(balance?.available ?? '0')}</span>
            <span className="unit">EST</span>
          </div>
          <p className="balance-sub">
            Confirmed tokens you can still spend or cash out.
            {Number(balance?.paidOut ?? 0) > 0
              ? ` ${formatEst(balance?.settled ?? '0')} issued, ${formatEst(balance?.paidOut ?? '0')} EST already cashed out.`
              : ''}
          </p>
          {(balance?.counts.pending ?? 0) > 0 ? (
            <div className="pending-panel">
              <Lock size={15} />
              <span>
                <strong>{formatEst(balance?.pending ?? '0')} EST</strong> pending ·{' '}
                {balance?.counts.pending} reward{balance?.counts.pending === 1 ? '' : 's'} waiting
                on collection. Not spendable yet.
              </span>
            </div>
          ) : (
            <div className="pending-panel">
              <Lock size={15} />
              <span>Nothing pending. Every reward you earned has been confirmed.</span>
            </div>
          )}
        </Card>
      )}

      {balance ? (
        <div className="stat-grid mt-md">
          <Card>
            <div className="stat">
              <span className="stat-label">Pending</span>
              <span className="stat-value">
                {formatEst(balance.pending)} <span className="tiny muted">EST</span>
              </span>
              <span className="stat-hint">
                {balance.counts.pending} reward{balance.counts.pending === 1 ? '' : 's'} awaiting
                collection
              </span>
            </div>
          </Card>
          <Card>
            <div className="stat">
              <span className="stat-label">Confirmed</span>
              <span className="stat-value">
                {balance.counts.minted} <span className="tiny muted">items</span>
              </span>
              <span className="stat-hint">{formatEst(balance.settled)} EST issued in total</span>
            </div>
          </Card>
          <Card>
            <div className="stat">
              <span className="stat-label">Cashed out</span>
              <span className="stat-value">
                {formatEst(balance.paidOut)} <span className="tiny muted">EST</span>
              </span>
              <span className="stat-hint">Paid out or reserved for M-Pesa</span>
            </div>
          </Card>
          <Card>
            <div className="stat">
              <span className="stat-label">Expired</span>
              <span className="stat-value">{balance.counts.expired}</span>
              <span className="stat-hint">rewards that lapsed unclaimed</span>
            </div>
          </Card>
        </div>
      ) : null}

      <div className="mt-md">
        <Link to="/scan">
          <Button block icon={<Camera size={17} />}>
            Scan an item
          </Button>
        </Link>
        <p className="tiny muted mt-sm">
          Scanning identifies the material and opens a pending reward. Tokens are released only
          after a collector confirms the item at a registered collection point.
        </p>
        <div className="grid grid-3 mt-md">
          <Link to="/points">
            <Button variant="secondary" block icon={<MapPin size={15} />}>
              Collection points
            </Button>
          </Link>
          <Link to="/wallet">
            <Button variant="secondary" block icon={<WalletIcon size={15} />}>
              Wallet &amp; M-Pesa
            </Button>
          </Link>
          <Link to="/activity">
            <Button variant="secondary" block icon={<TrendingUp size={15} />}>
              My activity
            </Button>
          </Link>
        </div>
      </div>

      {wallet ? (
        <div className="grid grid-2 mt-md">
          <Card>
            <strong>Expiring soon</strong>
            {pendingSoon.length === 0 ? (
              <p className="small muted mt-sm">
                Nothing is waiting on collection right now. When you scan an item it will appear
                here until a collector confirms it.
              </p>
            ) : (
              pendingSoon.map((item) => (
                <Link
                  key={item.rewardId}
                  to={`/scan/${item.scanId}`}
                  className="list-row"
                  style={{ color: 'inherit', textDecoration: 'none' }}
                >
                  <span className="material-badge">
                    {MATERIAL_ICONS[item.material as Material] ?? '♻️'}
                  </span>
                  <span className="list-row-main">
                    <span className="list-row-title">
                      {MATERIAL_LABELS[item.material as Material] ?? item.material}
                    </span>
                    <span className="list-row-sub">
                      {formatEst(item.amount)} EST · expires {relativeTime(item.expiresAt)}
                    </span>
                  </span>
                  <StatusChip status="pending" />
                </Link>
              ))
            )}
          </Card>

          <Card>
            <strong>Your last 7 days</strong>
            {weekTotal === 0 ? (
              <p className="small muted mt-sm">
                No scans in the last 7 days. Your scanning week will show up here.
              </p>
            ) : (
              <>
                <div className="trend" style={{ height: 92 }}>
                  {week.map((entry) => (
                    <div key={entry.key} className="trend-col">
                      <div
                        className="trend-fill"
                        style={{ height: `${Math.max(4, (entry.count / weekMax) * 100)}%` }}
                        title={`${entry.label}: ${entry.count} scan${entry.count === 1 ? '' : 's'}`}
                      />
                    </div>
                  ))}
                </div>
                <div className="row-between tiny muted mt-sm">
                  {week.map((entry) => (
                    <span key={entry.key} style={{ flex: 1, textAlign: 'center' }}>
                      {entry.label}
                    </span>
                  ))}
                </div>
                <p className="small muted mt-sm">
                  {weekTotal} scan{weekTotal === 1 ? '' : 's'} this week · {weekConfirmed}{' '}
                  confirmed by a collector
                </p>
              </>
            )}
          </Card>
        </div>
      ) : null}

      {isVerifier ? (
        <>
          <SectionHeader title="Your tools" />
          <div className="grid grid-2">
            <Card>
              <div className="material-badge mb-sm">
                <QrCode size={19} />
              </div>
              <strong>Confirm items</strong>
              <p className="small muted mt-sm">
                Enter the site and the user&apos;s reward code to release their reward.
              </p>
              <Link to="/verify">
                <Button variant="secondary" size="sm" className="mt-md">
                  Open
                </Button>
              </Link>
            </Card>
            <Card>
              <div className="material-badge mb-sm">
                <LayoutDashboard size={19} />
              </div>
              <strong>Recovery data</strong>
              <p className="small muted mt-sm">
                Verified volumes by material, with weight coverage stated.
              </p>
              <Link to="/dashboard">
                <Button variant="secondary" size="sm" className="mt-md">
                  Open
                </Button>
              </Link>
            </Card>
          </div>
        </>
      ) : null}

      <SectionHeader
        title="Recent scans"
        action={
          scans.length > 0 ? (
            <Link to="/activity" className="link-button">
              See all
            </Link>
          ) : undefined
        }
      />

      {scans.length === 0 ? (
        <Card>
          <p className="small muted">
            Nothing scanned yet. Point the scanner at an item to find out what it is and how to
            dispose of it.
          </p>
        </Card>
      ) : (
        <Card>
          {scans.slice(0, 5).map((scan) => (
            <Link
              key={scan.id}
              to={`/scan/${scan.id}`}
              className="list-row"
              style={{ color: 'inherit', textDecoration: 'none' }}
            >
              <span className="material-badge">
                {MATERIAL_ICONS[scan.material as Material] ?? '♻️'}
              </span>
              <span className="list-row-main">
                <span className="list-row-title">
                  {scan.materialLabel ?? MATERIAL_LABELS[scan.material]}
                </span>
                <span className="list-row-sub">
                  {relativeTime(scan.scannedAt)}
                  {scan.status === 'pending' ? ` · expires ${relativeTime(scan.expiresAt)}` : ''}
                  {scan.isDemo ? ' · demo' : ''}
                </span>
              </span>
              <StatusChip status={scan.status === 'verified' ? 'minted' : scan.status} />
            </Link>
          ))}
        </Card>
      )}

      {wallet && !wallet.walletVerified ? (
        <div className="mt-md">
          <Banner tone="warning" title="Link a wallet to get paid">
            You can scan and collect, but a collector cannot release a reward to you until you
            link a wallet. <Link to="/wallet/link">Link one now</Link>.
          </Banner>
        </div>
      ) : null}

      <Provenance>
        Every number above is computed from records where a collector physically confirmed an
        item. EcoSort does not display an accuracy rate, a diversion rate, or a carbon figure,
        because those have not been measured for this system.
      </Provenance>
    </>
  )
}
