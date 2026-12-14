import { useEffect, useRef, useState, type DragEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Image as ImageIcon, RefreshCw, ScanLine } from 'lucide-react'
import { api, ApiError } from '../api'
import { compressImage, describeSize } from '../compress'
import { useSession } from '../session'
import { Button, Card, Caveat, ErrorNote, Modal } from '../ui'

export default function ScanPage() {
  const navigate = useNavigate()
  const { user } = useSession()
  const inputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [hint, setHint] = useState('')
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState<string | null>(null)
  const [lastSize, setLastSize] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [cameraAttempt, setCameraAttempt] = useState(0)

  const isVerifier = user?.role === 'collector' || user?.role === 'recycler'

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  useEffect(() => {
    if (!cameraOpen) return
    let cancelled = false
    let stream: MediaStream | null = null
    setCameraError(null)
    setCameraReady(false)

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera access needs HTTPS or localhost. Open the app at localhost or over HTTPS and try again.',
      )
      return
    }

    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
      })
      .then((next) => {
        if (cancelled) {
          next.getTracks().forEach((track) => track.stop())
          return
        }
        stream = next
        streamRef.current = next
        if (videoRef.current) {
          videoRef.current.srcObject = next
          void videoRef.current.play().catch(() => undefined)
        }
        setCameraReady(true)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        const name = err instanceof DOMException ? err.name : ''
        setCameraError(
          name === 'NotAllowedError'
            ? 'Camera access was blocked. Allow it in your browser, then try again.'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? 'No camera was found on this device.'
              : 'The camera could not be started. Check that no other app is using it.',
        )
      })

    return () => {
      cancelled = true
      if (stream) stream.getTracks().forEach((track) => track.stop())
      if (streamRef.current === stream) streamRef.current = null
      if (videoRef.current && videoRef.current.srcObject === stream) {
        videoRef.current.srcObject = null
      }
    }
  }, [cameraOpen, cameraAttempt])

  function openCamera() {
    setCameraError(null)
    setCameraReady(false)
    setCameraAttempt((attempt) => attempt + 1)
    setCameraOpen(true)
  }

  function closeCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setCameraReady(false)
    setCameraOpen(false)
  }

  function capturePhoto() {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return

    const scale = Math.min(1, 1280 / video.videoWidth)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const context = canvas.getContext('2d')
    if (!context) {
      setCameraError('This browser could not capture the camera frame.')
      return
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError('This browser could not capture the camera frame.')
          return
        }
        const photo = new File([blob], `ecosort-${Date.now()}.jpg`, { type: 'image/jpeg' })
        closeCamera()
        acceptFile(photo)
      },
      'image/jpeg',
      0.92,
    )
  }

  function acceptFile(next: File | null | undefined) {
    if (!next) return
    if (!next.type.startsWith('image/')) {
      setError('That file is not an image. Choose a photo of the item.')
      return
    }
    setError(null)
    setFile(next)
    setPreviewUrl((old) => {
      if (old) URL.revokeObjectURL(old)
      return URL.createObjectURL(next)
    })
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    acceptFile(event.dataTransfer.files[0])
  }

  async function submit() {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      setStage('Compressing photo…')
      const image = await compressImage(file)
      setLastSize(image.byteLength)

      setStage('Identifying material…')
      const result = await api.createScan({
        imageBase64: image.base64,
        mimeType: image.mimeType,
        ...(hint.trim() ? { hint: hint.trim() } : {}),
      })
      navigate(`/scan/${result.scan.id}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not analyse that photo.')
    } finally {
      setBusy(false)
      setStage(null)
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Scan an item</h1>
          <p className="page-subtitle">Identify a material and get disposal guidance</p>
        </div>
      </div>

      {error ? <ErrorNote message={error} /> : null}

      {isVerifier ? (
        <Card tone="info" className="mb-md">
          <strong>You are signed in as a {user?.role}</strong>
          <p className="small mt-sm">
            {user?.role === 'collector'
              ? 'You confirm items that others scanned. Open the Verify tool to release their rewards.'
              : 'You receive verified material. Open the Dashboard to see recovery data.'}
          </p>
        </Card>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(event) => acceptFile(event.target.files?.[0])}
      />

      {previewUrl ? (
        <Card>
          <div className="preview-wrap">
            <img src={previewUrl} alt="Selected item" className="preview-img" />
            <div className="row">
              <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
                Choose another
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={<Camera size={14} />}
                onClick={openCamera}
              >
                Retake with camera
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void submit()} loading={busy}>
                Identify this item
              </Button>
            </div>
            {lastSize !== null ? (
              <span className="tiny muted">Compressed to {describeSize(lastSize)} before upload</span>
            ) : null}
          </div>
        </Card>
      ) : (
        <div
          className={`dropzone${dragging ? ' dragging' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click()
          }}
        >
          <div className="dropzone-icon">
            <ScanLine size={28} />
          </div>
          <strong style={{ fontSize: 17 }}>Drop a photo here, or click to choose one</strong>
          <span className="small muted">
            The photo is shrunk in your browser to roughly 60–100 KB before upload.
          </span>
          <div className="row mt-sm">
            <span className="tiny muted">
              <Camera size={13} /> On a phone this opens the camera
            </span>
            <span className="tiny muted">
              <ImageIcon size={13} /> JPG, PNG or WebP
            </span>
          </div>
        </div>
      )}

      {!previewUrl ? (
        <div className="scan-camera-row mt-sm">
          <Button
            type="button"
            variant="secondary"
            icon={<Camera size={15} />}
            onClick={openCamera}
          >
            Take a photo with your camera
          </Button>
          <span className="tiny muted">
            Uses your laptop webcam, or the camera on a phone.
          </span>
        </div>
      ) : null}

      <Card className="mt-md">
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Hint (optional, development only)</span>
          <input
            className="input"
            value={hint}
            onChange={(event) => setHint(event.target.value)}
            placeholder="e.g. bottle, cardboard, battery"
          />
          <span className="field-hint">
            The classifier is a deterministic stub; a hint lets you exercise every branch on
            purpose. It never affects the payout.
          </span>
        </label>
      </Card>

      {busy ? (
        <p className="progress-label mt-md">
          <span className="spinner" /> {stage ?? 'Working…'}
        </p>
      ) : null}

      <div className="mt-md">
        <Caveat tone="estimate">
          The classifier is currently a deterministic stub, not a trained model. It hashes the
          image to pick a label so the flow can be exercised end to end. Confidence is an
          estimate, never an accuracy figure.
        </Caveat>
      </div>

      <Card tone="pending" className="mt-md">
        <strong>Scanning pays nothing on its own</strong>
        <p className="small mt-sm">
          A scan opens a <strong>pending</strong> reward. It stays locked until you hand the item
          to a registered collection point and a collector confirms it. That is what stops people
          photographing rubbish and claiming tokens.
        </p>
      </Card>

      <Modal open={cameraOpen} onClose={closeCamera} title="Take a photo">
        <div className="stack-sm">
          {cameraError ? (
            <>
              <ErrorNote message={cameraError} />
              <Button
                type="button"
                block
                variant="secondary"
                icon={<RefreshCw size={15} />}
                onClick={() => setCameraAttempt((attempt) => attempt + 1)}
              >
                Try again
              </Button>
            </>
          ) : (
            <>
              <div className="camera-frame">
                <video
                  ref={videoRef}
                  className="camera-video"
                  autoPlay
                  muted
                  playsInline
                />
                {!cameraReady ? (
                  <div className="camera-loading">
                    <span className="spinner spinner-sm" /> Starting camera…
                  </div>
                ) : null}
              </div>
              <p className="tiny muted">
                Hold the item inside the frame, then capture. Only the still photo is uploaded.
              </p>
              <Button
                type="button"
                block
                icon={<Camera size={15} />}
                disabled={!cameraReady}
                onClick={capturePhoto}
              >
                Capture photo
              </Button>
            </>
          )}
        </div>
      </Modal>
    </>
  )
}
