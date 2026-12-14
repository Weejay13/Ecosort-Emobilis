import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { ArrowRight, Info, QrCode, Recycle } from 'lucide-react'
import { api, ApiError } from '../api'
import { formatEst, relativeTime } from '../format'
import type { RatesResponse, Reward, Scan } from '../types'
import { MATERIAL_ICONS, MATERIAL_LABELS } from '../types'
import {
  Button,
  Card,
  ErrorNote,
  Modal,
  Provenance,
  Spinner,
} from '../ui'

export default function ScanResultPage() {
  const { scanId } = useParams<{ scanId: string }>()
  const navigate = useNavigate()
  const [data, setData] = useState<{ scan: Scan; reward: Reward } | null>(null)
  const [rates, setRates] = useState<RatesResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showCode, setShowCode] = useState(false)

  const load = useCallback(async () => {
    if (!scanId) return
    setError(null)
    try {
      const [detail, ratesResult] = await Promise.all([
        api.getScan(scanId),
        api.rates().catch(() => null),
      ])
      setData(detail)
      setRates(ratesResult)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That scan could not be loaded.')
    }
  }, [scanId])

  useEffect(() => {
    void load()
  }, [load])

  if (error) {
    return (
      <>
        <ErrorNote message={error} onRetry={() => void load()} />
        <Button variant="secondary" onClick={() => navigate(-1)}>
          Back
        </Button>
      </>
    )
  }

  if (!data) return <Spinner label="Loading the result…" />

  const { scan, reward } = data
  const isPending = scan.status === 'pending'
  const isVerified = scan.status === 'verified'
  const amount = Number(reward.amount)
  const withheld = amount === 0
  const isMinted = reward.status === 'minted'
  const materialRate = rates?.rates[scan.material]
  const journey = [
    { label: 'Scanned', state: 'done' as const },
    {
      label: 'Collector confirms',
      state: isVerified || isMinted ? ('done' as const) : ('active' as const),
    },
    { label: 'Tokens released', state: isMinted ? ('done' as const) : ('todo' as const) },
  ]

  return (
    <>
      <Card className="mb-md">
        <div className="row">
          <div className="material-badge" style={{ width: 56, height: 56, fontSize: 26 }}>
            {MATERIAL_ICONS[scan.material]}
          </div>
          <div className="grow">
            <span className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              Identified as
            </span>
            <h1 style={{ fontSize: 26, fontWeight: 800, marginTop: 2 }}>
              {scan.materialLabel ?? MATERIAL_LABELS[scan.material]}
            </h1>
            <p className="small muted">{MATERIAL_LABELS[scan.material]}</p>
          </div>
        </div>

        <div className="confidence-row">
          <div className="confidence-track">
            <div
              className="confidence-fill"
              style={{ width: `${Math.round(scan.confidenceScore * 100)}%` }}
            />
          </div>
          <span className="tiny muted nowrap">
            {Math.round(scan.confidenceScore * 100)}% confidence
          </span>
        </div>

      </Card>

      <Card className="mb-md">
        <div className="row">
          <Recycle size={17} color="var(--green-700)" />
          <h2 style={{ fontSize: 17 }}>How to dispose of it</h2>
        </div>
        <p className="mt-sm" style={{ lineHeight: 1.65, color: 'var(--slate-700)' }}>
          {scan.disposalGuidance}
        </p>
      </Card>

      {withheld ? (
        <Card tone="pending" className="mb-md">
          <h2 style={{ fontSize: 18 }}>No reward for this one</h2>
          <p className="small mt-sm">
            {scan.confidenceScore < 0.55
              ? 'The identifier was not confident enough about this item to attach a reward. You still get the disposal guidance above -- follow it and the item still gets recycled.'
              : 'This does not look like a material EcoSort can reward. Putting it in the wrong bin can spoil a whole load of good recycling, so please follow the guidance above instead.'}
          </p>
        </Card>
      ) : (
        <Card tone="pending" className="mb-md">
          <div className="row-between">
            <span className="tiny" style={{ textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>
              Pending reward
            </span>
            <strong style={{ fontSize: 22 }}>{formatEst(reward.amount)} EST</strong>
          </div>

          <div className="mt-md" style={{ background: 'var(--white)', borderRadius: 12, padding: 14 }}>
            <div className="row">
              <Info size={15} />
              <span className="small">
                {isVerified
                  ? 'A collector has confirmed this. Tokens are being issued.'
                  : isPending
                    ? 'Not yours yet. A collector must confirm this item at a collection point.'
                    : 'This reward is no longer claimable.'}
              </span>
            </div>
          </div>

          {isPending ? (
            <>
              <p className="small mt-md">
                Expires {relativeTime(scan.expiresAt)} if it is not collected.
              </p>
              <Button icon={<QrCode size={16} />} className="mt-md" onClick={() => setShowCode(true)}>
                Show my code to a collector
              </Button>
              <Link to="/points">
                <Button variant="secondary" icon={<ArrowRight size={16} />} className="mt-sm">
                  Find a collection point
                </Button>
              </Link>
            </>
          ) : null}
        </Card>
      )}

      {!withheld && (isPending || isVerified || isMinted) ? (
        <Card className="mb-md">
          <strong>How your reward unlocks</strong>
          <div className="stepper mt-md">
            {journey.map((step, index) => (
              <div
                key={step.label}
                className={`step${step.state === 'active' ? ' active' : ''}${
                  step.state === 'done' ? ' done' : ''
                }`}
              >
                <span className="step-dot">{index + 1}</span>
                {step.label}
                {index < journey.length - 1 ? <span className="step-line" /> : null}
              </div>
            ))}
          </div>
          {materialRate ? (
            <p className="small muted mt-md">
              At the current rate card, {MATERIAL_LABELS[scan.material].toLowerCase()} starts at{' '}
              {formatEst(materialRate.baseAmount)} EST
              {materialRate.perKgRate > 0
                ? `, plus up to ${formatEst(materialRate.perKgRate)} EST per kg when the collector weighs it`
                : ''}
              . {materialRate.basis}
            </p>
          ) : null}
        </Card>
      ) : null}

      <Card className="mb-md">
        <strong>Why is it locked?</strong>
        <p className="small muted mt-sm" style={{ lineHeight: 1.65 }}>
          Most recycling-reward apps pay on a photo alone, which means the photo is worthless --
          you could photograph anything and walk away. EcoSort only issues tokens once an
          independent collector has physically received the item. If you scan it and then bin it,
          nothing is issued and nothing was ever owed.
        </p>
      </Card>

      <div className="row mb-lg">
        <Link to="/scan" className="grow">
          <Button variant="secondary" block>
            Scan another
          </Button>
        </Link>
        <Link to="/" className="grow">
          <Button block>Done</Button>
        </Link>
      </div>

      <Provenance>
        Classified {relativeTime(scan.scannedAt)}. Reward amounts come from EcoSort&apos;s
        published rate card, not from an environmental measurement.
      </Provenance>

      <Modal open={showCode} onClose={() => setShowCode(false)} title="Show this to the collector">
        <div className="center">
          <div className="qr-frame">
            <QRCodeSVG value={`ECOSORT:1:${scan.verificationCode}`} size={220} />
          </div>
          <p className="tiny muted mt-md" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Or read out
          </p>
          <p className="code-text">{scan.verificationCode}</p>
        </div>
        <p className="small muted mt-md">
          Empty and rinse the item first. A collector can refuse anything contaminated or wrong
          for their site -- and a refusal voids the reward.
        </p>
      </Modal>
    </>
  )
}
