import { useCallback, useEffect, useState } from 'react'
import { MapPin, Navigation } from 'lucide-react'
import { api, ApiError } from '../api'
import { formatDistance } from '../format'
import type { CollectionPoint } from '../types'
import { MATERIAL_LABELS } from '../types'
import { Button, Card, DemoTag, ErrorNote, Provenance, SectionHeader, Spinner } from '../ui'

export default function PointsPage() {
  const [points, setPoints] = useState<CollectionPoint[]>([])
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationNote, setLocationNote] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await api.collectionPoints(coords)
      setPoints(result.collectionPoints)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load collection points.')
    } finally {
      setLoading(false)
    }
  }, [coords])

  useEffect(() => {
    void load()
  }, [load])

  function locate() {
    if (!navigator.geolocation) {
      setLocationNote('This browser has no location support, so distances are not shown.')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({ lat: position.coords.latitude, lng: position.coords.longitude })
        setLocating(false)
      },
      () => {
        setLocationNote('Location permission denied, so sites are listed without distances.')
        setLocating(false)
      },
      { enableHighAccuracy: false, timeout: 10_000 },
    )
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Collection points</h1>
          <p className="page-subtitle">
            Where to take an item so a collector can confirm it and release your reward
          </p>
        </div>
        <div className="header-actions">
          <Button variant="secondary" icon={<Navigation size={15} />} loading={locating} onClick={locate}>
            Use my location
          </Button>
        </div>
      </div>

      {error ? <ErrorNote message={error} onRetry={() => void load()} /> : null}
      {locationNote ? <p className="small muted mb-md">{locationNote}</p> : null}

      {loading ? (
        <Spinner label="Loading collection points…" />
      ) : points.length === 0 ? (
        <Card>
          <p className="small muted">No active collection points are registered yet.</p>
        </Card>
      ) : (
        <div className="grid grid-2">
          {points.map((point) => (
            <Card key={point.id}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <span className="material-badge">
                  <MapPin size={18} />
                </span>
                <div className="grow">
                  <div className="row-between">
                    <strong>{point.name}</strong>
                    {point.distanceMeters !== null && point.distanceMeters !== undefined ? (
                      <span className="tiny muted nowrap">
                        {formatDistance(point.distanceMeters)}
                      </span>
                    ) : null}
                  </div>
                  <p className="small muted mt-sm">{point.address}</p>
                  <div className="row wrap mt-sm">
                    {point.acceptedMaterials.map((material) => (
                      <span key={material} className="chip chip-neutral">
                        {MATERIAL_LABELS[material]}
                      </span>
                    ))}
                    {point.isDemo ? <DemoTag /> : null}
                  </div>
                  <a
                    className="link-button mt-md"
                    href={`https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=17/${point.lat}/${point.lng}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open in maps
                  </a>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <SectionHeader title="How collection works" />
      <Card>
        <ol className="small muted" style={{ paddingLeft: 18, lineHeight: 1.9 }}>
          <li>Scan the item in the app and keep the pending reward open.</li>
          <li>Take the item to a site that accepts its material.</li>
          <li>Show your code; the collector checks the item and confirms it.</li>
          <li>The reward is released to your linked wallet. Nothing is issued before that.</li>
        </ol>
      </Card>

      <Provenance>
        Distances are straight-line from your coordinates to the site, not routed. Some sites may
        be seeded demo records.
      </Provenance>
    </>
  )
}
