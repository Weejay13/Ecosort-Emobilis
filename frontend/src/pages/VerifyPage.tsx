import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  QrCode,
  Scale,
  Upload,
  XCircle,
} from 'lucide-react'
import { api, ApiError } from '../api'
import { compressImage, describeSize } from '../compress'
import { formatEst, relativeTime } from '../format'
import { useSession } from '../session'
import type {
  CollectionPoint,
  Material,
  VerificationPreview,
  VerifyResponse,
} from '../types'
import { MATERIALS, MATERIAL_ICONS, MATERIAL_LABELS } from '../types'
import {
  Button,
  Card,
  ErrorNote,
  Field,
  Modal,
  Provenance,
  StatusChip,
  useToast,
} from '../ui'

type Stage = 'site' | 'user' | 'review' | 'done'

interface DetectedBarcodeLike {
  rawValue?: string
}
interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcodeLike[]>
}
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike

export default function VerifyPage() {
  const { user } = useSession()
  const toast = useToast()
  const isVerifier = user?.role === 'collector' || user?.role === 'recycler'

  const [points, setPoints] = useState<CollectionPoint[]>([])
  const [stage, setStage] = useState<Stage>('site')
  const [point, setPoint] = useState<CollectionPoint | null>(null)
  const [code, setCode] = useState('')
  const [preview, setPreview] = useState<VerificationPreview | null>(null)
  const [observed, setObserved] = useState<Material | null>(null)
  const [weight, setWeight] = useState('')
  const [photo, setPhoto] = useState<{ base64: string; mimeType: string; bytes: number } | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [rejectMode, setRejectMode] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [result, setResult] = useState<VerifyResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [qrOpen, setQrOpen] = useState(false)
  const [qrError, setQrError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    if (!isVerifier) return
    let active = true
    api
      .collectionPoints()
      .then(({ collectionPoints }) => {
        if (active) setPoints(collectionPoints)
      })
      .catch(() => {
        if (active) setError('Could not load collection points.')
      })
    return () => {
      active = false
    }
  }, [isVerifier])

  const operatedPoints = useMemo(
    () => points.filter((candidate) => candidate.operatorUserId === user?.id),
    [points, user?.id],
  )

  const lookup = useCallback(async (raw: string) => {
    const normalised = raw.trim().toUpperCase().replace(/^ECOSORT:\d+:/, '').replace(/[^A-Z0-9]/g, '')
    if (normalised.length < 4) {
      setError('Enter the 12-character code from the user\u2019s app.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const found = await api.previewVerification(normalised)
      setPreview(found)
      setObserved(found.scan.material)
      setStage('review')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not read that code.')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (!qrOpen) return
    let cancelled = false
    let stream: MediaStream | null = null
    let timer: number | undefined
    let detecting = false
    setQrError(null)

    const DetectorCtor = (
      window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
    ).BarcodeDetector
    if (!navigator.mediaDevices?.getUserMedia) {
      setQrError(
        'Camera access needs HTTPS or localhost. Open the app at localhost or over HTTPS, or type the code instead.',
      )
      return
    }
    // Native BarcodeDetector where available; jsQR (below) covers the rest.
    const detector = DetectorCtor ? new DetectorCtor({ formats: ['qr_code'] }) : null
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })

    navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } })
      .then(async (next) => {
        if (cancelled) {
          next.getTracks().forEach((track) => track.stop())
          return
        }
        stream = next
        const video = videoRef.current
        if (!video) return
        video.srcObject = next
        await video.play().catch(() => undefined)
        // Loaded on demand so the decoder stays out of the main bundle.
        const jsQR = detector ? null : (await import('jsqr')).default
        if (cancelled) return
        timer = window.setInterval(async () => {
          const video = videoRef.current
          if (cancelled || detecting || !video || video.readyState < 2) return
          detecting = true
          try {
            let raw: string | undefined
            if (detector) {
              const codes = await detector.detect(video)
              raw = codes[0]?.rawValue?.trim()
            } else if (jsQR && context && video.videoWidth > 0) {
              canvas.width = video.videoWidth
              canvas.height = video.videoHeight
              context.drawImage(video, 0, 0, canvas.width, canvas.height)
              const image = context.getImageData(0, 0, canvas.width, canvas.height)
              raw = jsQR(image.data, image.width, image.height)?.data.trim()
            }
            if (raw && !cancelled) {
              setQrOpen(false)
              toast.push('QR code captured.')
              void lookup(raw)
            }
          } catch {
            // Transient not-ready frames are expected; keep scanning.
          } finally {
            detecting = false
          }
        }, 350)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        const name = err instanceof DOMException ? err.name : ''
        setQrError(
          name === 'NotAllowedError'
            ? 'Camera access was blocked. Allow it in your browser, then try again.'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? 'No camera was found on this device.'
              : 'The camera could not be started. Check that no other app is using it.',
        )
      })

    return () => {
      cancelled = true
      if (timer !== undefined) window.clearInterval(timer)
      if (stream) stream.getTracks().forEach((track) => track.stop())
      if (videoRef.current && videoRef.current.srcObject === stream) {
        videoRef.current.srcObject = null
      }
    }
  }, [qrOpen, lookup, toast])

  async function attachPhoto(file: File | undefined) {
    if (!file) return
    setPhotoBusy(true)
    setError(null)
    try {
      const image = await compressImage(file)
      setPhoto({ base64: image.base64, mimeType: image.mimeType, bytes: image.byteLength })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not use that photo.')
    } finally {
      setPhotoBusy(false)
    }
  }

  async function decide(outcome: 'accepted' | 'rejected') {
    if (!point || !preview) return
    if (outcome === 'rejected' && !rejectReason.trim()) return
    setBusy(true)
    setError(null)
    try {
      const response = await api.verify({
        collectionPointQr: point.qrIdentifier,
        verificationCode: preview.scan.verificationCode,
        weightGrams: weight ? Number(weight) : null,
        photoBase64: photo?.base64 ?? null,
        photoMimeType: photo?.mimeType ?? null,
        observedMaterial: observed,
        outcome,
        rejectionReason: outcome === 'rejected' ? rejectReason.trim() : null,
      })
      setResult(response)
      setStage('done')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That confirmation was refused.')
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setStage('site')
    setPoint(null)
    setCode('')
    setPreview(null)
    setObserved(null)
    setWeight('')
    setPhoto(null)
    setRejectMode(false)
    setRejectReason('')
    setResult(null)
    setError(null)
  }

  if (!isVerifier) {
    return (
      <Card tone="danger">
        <h1 style={{ fontSize: 20 }}>Collector access only</h1>
        <p className="small mt-sm" style={{ lineHeight: 1.65 }}>
          Only a registered collector or recycler can confirm an item. Sign in with a collector
          account to confirm an item.
        </p>
        <Link to="/">
          <Button variant="secondary" className="mt-md">
            Back home
          </Button>
        </Link>
      </Card>
    )
  }

  const activeIndex = ['site', 'user', 'review'].indexOf(stage)

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Confirm an item</h1>
          <p className="page-subtitle">
            Two things are needed: the site you are standing at, and the user&apos;s reward code.
          </p>
        </div>
      </div>

      <div className="stepper">
        {['Site', 'User', 'Review'].map((label, index) => (
          <div
            key={label}
            className={`step${index === activeIndex ? ' active' : ''}${index < activeIndex || stage === 'done' ? ' done' : ''}`}
          >
            <span className="step-dot">{index + 1}</span>
            {label}
            {index < 2 ? <span className="step-line" /> : null}
          </div>
        ))}
      </div>

      {error ? <ErrorNote message={error} /> : null}

      {stage === 'site' ? (
        <Card>
          <strong>1 · This collection point</strong>
          <p className="small muted mt-sm">
            Proves where this confirmation came from. A reward cannot be released without it.
          </p>

          {operatedPoints.length === 0 ? (
            <p className="small mt-md">
              You are not the operator of any active collection point. Ask EcoSort to assign one
              before confirming items.
            </p>
          ) : (
            <>
              <Field label="Site">
                <select
                  className="input"
                  value={point?.id ?? ''}
                  onChange={(event) =>
                    setPoint(operatedPoints.find((candidate) => candidate.id === event.target.value) ?? null)
                  }
                >
                  <option value="">Choose the site you are at…</option>
                  {operatedPoints.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name} · {candidate.qrIdentifier}
                    </option>
                  ))}
                </select>
              </Field>
              {point ? (
                <p className="small muted">
                  Accepts: {point.acceptedMaterials.map((item) => MATERIAL_LABELS[item]).join(', ')}
                </p>
              ) : null}
              <Button className="mt-md" disabled={!point} onClick={() => setStage('user')}>
                Continue
              </Button>
            </>
          )}
        </Card>
      ) : null}

      {stage === 'user' ? (
        <>
          <Card className="mb-md">
            <div className="row-between">
              <strong>1 · Site</strong>
              <span className="small muted">{point?.name}</span>
            </div>
            <Button variant="ghost" size="sm" className="mt-sm" onClick={() => setStage('site')}>
              Change site
            </Button>
          </Card>

          <Card>
            <strong>2 · The user&apos;s reward code</strong>
            <p className="small muted mt-sm">
              Ask the user to show the QR from their app, or type the 12-character code.
            </p>
            <Field label="Reward code">
              <input
                className="input"
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder="e.g. K7M2P9QX4TAB"
                style={{ fontFamily: 'var(--mono)', letterSpacing: '0.08em' }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void lookup(code)
                }}
              />
            </Field>
            <div className="row wrap mt-md" style={{ gap: 10 }}>
              <Button loading={busy} onClick={() => void lookup(code)} icon={<QrCode size={16} />}>
                Look up
              </Button>
              <Button
                variant="secondary"
                icon={<Camera size={16} />}
                onClick={() => setQrOpen(true)}
              >
                Scan QR with camera
              </Button>
            </div>
          </Card>
        </>
      ) : null}

      {stage === 'review' && preview ? (
        <>
          <Card className="mb-md">
            <div className="row-between">
              <strong>1 · Site</strong>
              <span className="small muted">{point?.name}</span>
            </div>
            <p className="mono mt-sm">{point?.qrIdentifier}</p>
          </Card>

          {!preview.canVerify ? (
            <Card tone="danger">
              <div className="row">
                <XCircle size={18} />
                <strong>Cannot confirm this item</strong>
              </div>
              <p className="small mt-sm">
                {preview.blockedReason ?? 'This reward is not in a confirmable state.'}
              </p>
              <Button variant="secondary" className="mt-md" onClick={reset}>
                Start over
              </Button>
            </Card>
          ) : (
            <>
              <Card className="mb-md">
                <strong>3 · What the user scanned</strong>
                <div className="row mt-md">
                  <span className="material-badge" style={{ width: 46, height: 46, fontSize: 22 }}>
                    {MATERIAL_ICONS[preview.scan.material]}
                  </span>
                  <div className="grow">
                    <strong>
                      {preview.scan.materialLabel ?? MATERIAL_LABELS[preview.scan.material]}
                    </strong>
                    <p className="tiny muted">
                      {Math.round(preview.scan.confidenceScore * 100)}% confidence ·{' '}
                      {relativeTime(preview.scan.scannedAt)}
                    </p>
                  </div>
                </div>

                {preview.reward ? (
                  <div className="pending-panel" style={{ background: 'var(--amber-bg)', border: '1px solid var(--amber-border)', color: 'var(--amber-700)' }}>
                    <AlertTriangle size={15} />
                    <span>
                      <strong>{formatEst(preview.reward.amount)} EST</strong> released only if you
                      accept the item
                    </span>
                  </div>
                ) : null}

                <p className="tiny muted mt-md" style={{ lineHeight: 1.6 }}>
                  The classifier gets this wrong often enough that your correction matters. If the
                  item is not what it says, change it below.
                </p>
              </Card>

              <Card className="mb-md">
                <strong>4 · Correct the material if needed</strong>
                <div className="material-grid">
                  {MATERIALS.map((material) => (
                    <button
                      key={material}
                      className={`material-chip${observed === material ? ' active' : ''}`}
                      onClick={() => setObserved(material)}
                    >
                      {MATERIAL_ICONS[material]} {MATERIAL_LABELS[material]}
                    </button>
                  ))}
                </div>
              </Card>

              <Card className="mb-md">
                <strong>5 · Optional evidence</strong>
                <p className="small muted mt-sm">
                  A weight can raise the reward for bulk items. Both fields are optional.
                </p>

                <Field label="Weight (grams)">
                  <div className="row">
                    <Scale size={16} color="var(--slate-500)" />
                    <input
                      className="input"
                      type="number"
                      min={1}
                      value={weight}
                      onChange={(event) => setWeight(event.target.value)}
                      placeholder="0"
                    />
                  </div>
                </Field>

                <Field label="Photo">
                  {photo ? (
                    <div className="row">
                      <CheckCircle2 size={16} color="var(--green-700)" />
                      <span className="small grow">Attached · {describeSize(photo.bytes)}</span>
                      <Button variant="ghost" size="sm" onClick={() => setPhoto(null)}>
                        Remove
                      </Button>
                    </div>
                  ) : (
                    <label className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
                      <Upload size={14} />
                      {photoBusy ? 'Compressing…' : 'Attach a photo'}
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(event) => void attachPhoto(event.target.files?.[0])}
                      />
                    </label>
                  )}
                </Field>
              </Card>

              {rejectMode ? (
                <Card tone="danger">
                  <strong>Rejecting this item</strong>
                  <p className="small mt-sm">
                    The reward is voided and nothing is issued. Give the user a reason they can
                    act on.
                  </p>
                  <Field label="Reason">
                    <textarea
                      className="input"
                      value={rejectReason}
                      onChange={(event) => setRejectReason(event.target.value)}
                      placeholder="e.g. still had food residue inside"
                    />
                  </Field>
                  <div className="row mt-sm">
                    <Button
                      variant="danger"
                      disabled={!rejectReason.trim()}
                      loading={busy}
                      onClick={() => void decide('rejected')}
                    >
                      Reject item
                    </Button>
                    <Button variant="secondary" onClick={() => setRejectMode(false)}>
                      Cancel
                    </Button>
                  </div>
                </Card>
              ) : (
                <div className="row">
                  <Button variant="secondary" onClick={() => setRejectMode(true)}>
                    Reject
                  </Button>
                  <Button className="grow" loading={busy} onClick={() => void decide('accepted')}>
                    Accept and issue
                  </Button>
                </div>
              )}

              <Button variant="ghost" className="mt-sm" onClick={reset}>
                Start over
              </Button>
            </>
          )}
        </>
      ) : null}

      {stage === 'done' && result ? (
        <Card tone={result.minted ? 'info' : 'pending'}>
          <div className="row">
            {result.minted ? (
              <CheckCircle2 size={26} color="var(--green-700)" />
            ) : (
              <AlertTriangle size={26} color="var(--amber-700)" />
            )}
            <div>
              <h2 style={{ fontSize: 20 }}>
                {result.minted ? 'Confirmed and issued' : 'Recorded as rejected'}
              </h2>
              <p className="small mt-sm">
                {result.minted
                  ? `${formatEst(result.reward.amount)} EST released to the user.`
                  : 'The reward was voided. Nothing was issued.'}
              </p>
            </div>
            <StatusChip status={result.reward.status} />
          </div>

          {result.minted && result.chain.txHash ? (
            <div className="mt-md" style={{ background: 'var(--white)', borderRadius: 12, padding: 14 }}>
              <span className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Transaction
              </span>
              <p className="mono mt-sm" style={{ color: 'var(--ink)' }}>
                {result.chain.txHash}
              </p>
            </div>
          ) : null}

          <div className="row mt-md">
            <Button onClick={reset}>Confirm another item</Button>
            <Link to="/dashboard">
              <Button variant="secondary">Open dashboard</Button>
            </Link>
          </div>
        </Card>
      ) : null}

      <Provenance>
        Every confirmation is recorded and linked to the reward it settles.
      </Provenance>

      <Modal open={qrOpen} onClose={() => setQrOpen(false)} title="Scan the user's QR code">
        <div className="camera-frame">
          <video ref={videoRef} className="camera-video" playsInline muted />
        </div>
        {qrError ? (
          <div className="mt-md">
            <ErrorNote message={qrError} />
          </div>
        ) : (
          <p className="small muted mt-md">
            Point the camera at the QR code on the user&apos;s screen. It captures automatically —
            or close this and type the code instead.
          </p>
        )}
        <Button variant="secondary" block className="mt-md" onClick={() => setQrOpen(false)}>
          Close
        </Button>
      </Modal>
    </>
  )
}
