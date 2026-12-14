import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, LayoutDashboard, Scale, TrendingUp } from 'lucide-react'
import { api, ApiError } from '../api'
import { downloadCsv } from '../csv'
import { DonutChart, MATERIAL_COLORS, TrendChart } from '../charts'
import { formatEst, formatWeight, relativeTime } from '../format'
import { useSession } from '../session'
import type { RecentVerification, RecyclerDashboard } from '../types'
import { MATERIAL_ICONS, MATERIAL_LABELS } from '../types'
import {
  Button,
  Card,
  Caveat,
  EmptyState,
  ErrorNote,
  Provenance,
  SectionHeader,
  Spinner,
  useToast,
} from '../ui'

const WINDOWS = [7, 30, 90]

export default function DashboardPage() {
  const { user } = useSession()
  const toast = useToast()
  const [windowDays, setWindowDays] = useState(30)
  const [dashboard, setDashboard] = useState<RecyclerDashboard | null>(null)
  const [recent, setRecent] = useState<RecentVerification[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const isVerifier = user?.role === 'collector' || user?.role === 'recycler'

  const load = useCallback(async () => {
    if (!isVerifier) return
    setLoading(true)
    setError(null)
    try {
      const [dashboardResult, recentResult] = await Promise.all([
        api.dashboard(windowDays),
        api.recentVerifications(10),
      ])
      setDashboard(dashboardResult)
      setRecent(recentResult.verifications)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the recovery dashboard.')
    } finally {
      setLoading(false)
    }
  }, [windowDays, isVerifier])

  useEffect(() => {
    void load()
  }, [load])

  function exportCsv() {
    downloadCsv('ecosort-confirmations.csv', [
      ['Confirmed at', 'Material', 'Observed material', 'Outcome', 'Weight (g)', 'Reward status'],
      ...recent.map((row) => [
        new Date(row.createdAt).toISOString(),
        MATERIAL_LABELS[row.material],
        row.observedMaterial ? MATERIAL_LABELS[row.observedMaterial] : MATERIAL_LABELS[row.material],
        row.outcome,
        row.weightGrams ?? '',
        row.rewardStatus,
      ]),
    ])
    toast.push(`Exported ${recent.length} confirmation${recent.length === 1 ? '' : 's'} to CSV.`)
  }

  if (!isVerifier) {
    return (
      <Card tone="danger">
        <h1 style={{ fontSize: 20 }}>Operations access only</h1>
        <p className="small mt-sm">
          The recovery dashboard is for collectors and recyclers. Sign in with one of those
          accounts to see it.
        </p>
        <Link to="/">
          <Button variant="secondary" className="mt-md">
            Back home
          </Button>
        </Link>
      </Card>
    )
  }

  if (error) return <ErrorNote message={error} onRetry={() => void load()} />
  if (loading && !dashboard) return <Spinner label="Loading recovery data…" />
  if (!dashboard) return null

  const coverage = Math.round(dashboard.weightDataCompleteness * 100)
  const decisions = dashboard.totalVerifiedItems + dashboard.rejectedItems
  const acceptanceRate = decisions > 0 ? Math.round((dashboard.totalVerifiedItems / decisions) * 100) : null

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Verified recovery</h1>
          <p className="page-subtitle">
            {dashboard.collectionPointName} · last {dashboard.windowDays} days
          </p>
        </div>
        <div className="header-actions">
          <Button
            variant="secondary"
            icon={<Download size={15} />}
            disabled={recent.length === 0}
            onClick={exportCsv}
          >
            Export CSV
          </Button>
          <Link to="/verify">
            <Button variant="secondary">Confirm an item</Button>
          </Link>
        </div>
      </div>

      {dashboard.isDemoData ? (
        <div className="mb-md">
          <Caveat tone="demo">
            Every record in this window was created by the seeder. These are not real collection
            volumes.
          </Caveat>
        </div>
      ) : null}

      <div className="row mb-md">
        {WINDOWS.map((days) => (
          <Button
            key={days}
            size="sm"
            variant={windowDays === days ? 'primary' : 'secondary'}
            onClick={() => setWindowDays(days)}
          >
            {days}d
          </Button>
        ))}
      </div>

      <div className="grid grid-2 mb-md">
        <Card>
          <span className="stat-label">Items confirmed</span>
          <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.03em' }}>
            {dashboard.totalVerifiedItems}
          </div>
          <p className="tiny muted">accepted at a collection point</p>
        </Card>
        <Card>
          <span className="stat-label">Weighed</span>
          <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.03em' }}>
            {formatWeight(dashboard.totalWeightGrams)}
          </div>
          <p className="tiny muted">only items a scale was used for</p>
        </Card>
        <Card>
          <span className="stat-label">Acceptance rate</span>
          <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.03em' }}>
            {acceptanceRate === null ? '—' : `${acceptanceRate}%`}
          </div>
          <p className="tiny muted">of items brought to a site in this window</p>
        </Card>
        <Card>
          <span className="stat-label">Rejected</span>
          <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.03em' }}>
            {dashboard.rejectedItems}
          </div>
          <p className="tiny muted">refused by a collector, reward voided</p>
        </Card>
      </div>

      <Card tone="info" className="mb-md">
        <div className="row">
          <Scale size={16} color="var(--info-700)" />
          <strong>Weight measured for {coverage}% of items</strong>
        </div>
        <p className="small mt-sm" style={{ lineHeight: 1.6 }}>
          {coverage === 100
            ? 'Every confirmed item in this window was weighed.'
            : `The tonnage above counts only the ${coverage}% of items a scale was used for. Items without a weight are counted in the item total but contribute no mass -- they are not assumed to be average.`}
        </p>
      </Card>

      <SectionHeader title="By material" />
      {dashboard.byMaterial.length === 0 ? (
        <Card>
          <EmptyState icon={<TrendingUp size={22} />} title="Nothing confirmed in this window">
            Volumes appear here once a collector confirms items at a registered site.
          </EmptyState>
        </Card>
      ) : (
        <Card>
          <div className="donut-wrap">
            <DonutChart
              centerValue={String(dashboard.totalVerifiedItems)}
              centerLabel="confirmed items"
              slices={dashboard.byMaterial.map((row) => ({
                label: MATERIAL_LABELS[row.material],
                value: row.items,
                color: MATERIAL_COLORS[row.material],
              }))}
            />
            <div className="donut-legend">
              {dashboard.byMaterial.map((row) => (
                <div key={row.material} className="legend-row">
                  <span
                    className="legend-dot"
                    style={{ background: MATERIAL_COLORS[row.material] }}
                  />
                  <span className="legend-label">
                    {MATERIAL_ICONS[row.material]} {MATERIAL_LABELS[row.material]}
                  </span>
                  <span className="legend-value">
                    {row.items} item{row.items === 1 ? '' : 's'}
                    {row.itemsWithWeight > 0 ? ` · ${formatWeight(row.weightGrams)}` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      {dashboard.byMaterial.length > 0 ? (
        <>
          <SectionHeader title="Material breakdown" />
          <Card>
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Material</th>
                    <th>Items</th>
                    <th>Share</th>
                    <th>Weighed</th>
                    <th>Weighed coverage</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.byMaterial.map((row) => (
                    <tr key={row.material}>
                      <td>
                        {MATERIAL_ICONS[row.material]} {MATERIAL_LABELS[row.material]}
                      </td>
                      <td>{row.items}</td>
                      <td>
                        {dashboard.totalVerifiedItems > 0
                          ? `${Math.round((row.items / dashboard.totalVerifiedItems) * 100)}%`
                          : '—'}
                      </td>
                      <td>{row.itemsWithWeight > 0 ? formatWeight(row.weightGrams) : '—'}</td>
                      <td>{row.items > 0 ? `${Math.round((row.itemsWithWeight / row.items) * 100)}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}

      {dashboard.byCollectionPoint.length > 1 ? (
        <>
          <SectionHeader title="By collection point" />
          <Card>
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Site</th>
                    <th>Items confirmed</th>
                    <th>Share</th>
                    <th>Weighed</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.byCollectionPoint.map((site) => (
                    <tr key={site.collectionPointId ?? site.collectionPointName}>
                      <td>{site.collectionPointName}</td>
                      <td>{site.items}</td>
                      <td>
                        {dashboard.totalVerifiedItems > 0
                          ? `${Math.round((site.items / dashboard.totalVerifiedItems) * 100)}%`
                          : '—'}
                      </td>
                      <td>{site.itemsWithWeight > 0 ? formatWeight(site.weightGrams) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}

      {dashboard.trend.length > 1 ? (
        <>
          <SectionHeader title="Daily volume" />
          <Card>
            <TrendChart points={dashboard.trend} />
          </Card>
        </>
      ) : null}

      <SectionHeader title="Issued to users" />
      <Card>
        <div className="row-between">
          <span className="small">Total EcoTokens released for these items</span>
          <strong style={{ fontSize: 22, color: 'var(--green-700)' }}>
            {formatEst(dashboard.totalMintedRewards)} EST
          </strong>
        </div>
      </Card>

      <SectionHeader title="Recent confirmations" />
      {recent.length === 0 ? (
        <Card>
          <EmptyState icon={<LayoutDashboard size={22} />} title="No confirmations yet">
            Confirmations you make appear here with their transaction hash.
          </EmptyState>
        </Card>
      ) : (
        <Card>
          {recent.map((row) => (
            <div key={row.verificationId} className="list-row">
              <span className="material-badge">
                {MATERIAL_ICONS[row.material] ?? '♻️'}
              </span>
              <div className="list-row-main">
                <div className="list-row-title">
                  {MATERIAL_LABELS[row.material] ?? row.material}
                  {row.observedMaterial ? ` → ${row.observedMaterial}` : ''}
                </div>
                <div className="list-row-sub">
                  {relativeTime(row.createdAt)} ·{' '}
                  {row.weightGrams ? formatWeight(row.weightGrams) : 'not weighed'} ·{' '}
                  {row.rewardStatus}
                </div>
                {row.tokenTxHash ? <div className="tx-hash">{row.tokenTxHash}</div> : null}
              </div>
              <span className={`chip ${row.outcome === 'accepted' ? 'chip-success' : 'chip-danger'}`}>
                {row.outcome}
              </span>
            </div>
          ))}
        </Card>
      )}

      <Provenance>
        Every figure here is derived from items an operator physically confirmed, excluding
        anything still pending or rejected. EcoSort does not publish a diversion rate or an
        emissions saving, because it has not measured one.
      </Provenance>
    </>
  )
}
