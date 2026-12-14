import { useCallback, useEffect, useMemo, useState } from 'react'
import { MapPin, Navigation } from 'lucide-react'
import { api, ApiError } from '../api'
import { formatDistance } from '../format'
import type { CollectionPoint, Material } from '../types'
import { MATERIALS, MATERIAL_LABELS } from '../types'
import { Button, Card, DemoTag, ErrorNote, Field, Provenance, SectionHeader, Spinner } from '../ui'

export default function PointsPage() {
  const [points, setPoints] = useState<CollectionPoint[]>([])
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationNote, setLocationNote] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [materialFilter, setMaterialFilter] = useState<Material | 'all'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)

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

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return points.filter((point) => {
      const matchesMaterial =
        materialFilter === 'all' || point.acceptedMaterials.includes(materialFilter)
      const matchesQuery =
        !needle ||
        point.name.toLowerCase().includes(needle) ||
        point.address.toLowerCase().includes(needle)
      return matchesMaterial && matchesQuery
    })
  }, [points, query, materialFilter])

  const materialCounts = useMemo(
    () =>
      MATERIALS.map((material) => ({
        material,
        count: points.filter((point) => point.acceptedMaterials.includes(material)).length,
      })),
    [points],
  )

  const filtersActive = query.trim() !== '' || materialFilter !== 'all'

  const selectedPoint =
    visible.find((point) => point.id === selectedId) ?? visible[0] ?? null

  useEffect(() => {
    if (visible.length > 0 && !visible.some((point) => point.id === selectedId)) {
      setSelectedId(visible[0].id)
    }
  }, [visible, selectedId])

  const mapUrl = useMemo(() => {
    if (!selectedPoint) return null
    const lats = visible.map((point) => point.lat)
    const lngs = visible.map((point) => point.lng)
    if (coords) {
      lats.push(coords.lat)
      lngs.push(coords.lng)
    }
    const minLat = Math.min(...lats)
    const maxLat = Math.max(...lats)
    const minLng = Math.min(...lngs)
    const maxLng = Math.max(...lngs)
    const padLat = Math.max((maxLat - minLat) * 0.08, 0.004)
    const padLng = Math.max((maxLng - minLng) * 0.08, 0.004)
    const bbox = `${minLng - padLng},${minLat - padLat},${maxLng + padLng},${maxLat + padLat}`
    return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${selectedPoint.lat}%2C${selectedPoint.lng}`
  }, [selectedPoint, visible, coords])

  function clearFilters() {
    setQuery('')
    setMaterialFilter('all')
  }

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

      {!loading && points.length > 0 ? (
        <Card className="mb-md">
          <Field label="Search sites" hint="Filter by site name or address.">
            <input
              className="input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="e.g. Marina, Market Street…"
            />
          </Field>
          <div className="row wrap mt-sm">
            <button
              className={`material-chip${materialFilter === 'all' ? ' active' : ''}`}
              onClick={() => setMaterialFilter('all')}
            >
              All materials · {points.length}
            </button>
            {materialCounts.map(({ material, count }) => (
              <button
                key={material}
                className={`material-chip${materialFilter === material ? ' active' : ''}`}
                onClick={() => setMaterialFilter(material)}
              >
                {MATERIAL_LABELS[material]} · {count}
              </button>
            ))}
          </div>
          <p className="tiny muted mt-md">
            Showing {visible.length} of {points.length} site{points.length === 1 ? '' : 's'}
            {materialFilter !== 'all'
              ? ` that accept ${MATERIAL_LABELS[materialFilter].toLowerCase()}`
              : ''}
            .{' '}
            {filtersActive ? (
              <button className="link-button" onClick={clearFilters}>
                Clear filters
              </button>
            ) : null}
          </p>
        </Card>
      ) : null}

      {!loading && selectedPoint && mapUrl ? (
        <Card className="mb-md">
          <div className="row-between mb-sm">
            <strong>Site map</strong>
            <span className="small muted">
              {selectedPoint.name} · {selectedPoint.address}
            </span>
          </div>
          <iframe
            title={`Map showing ${selectedPoint.name}`}
            src={mapUrl}
            style={{ width: '100%', height: 320, border: 0, borderRadius: 12, display: 'block' }}
            loading="lazy"
          />
        </Card>
      ) : null}

      {loading ? (
        <Spinner label="Loading collection points…" />
      ) : points.length === 0 ? (
        <Card>
          <p className="small muted">No active collection points are registered yet.</p>
        </Card>
      ) : visible.length === 0 ? (
        <Card>
          <p className="small muted">
            No site matches that search. Try a different name, or clear the material filter to see
            every site.
          </p>
          <Button variant="secondary" size="sm" className="mt-md" onClick={clearFilters}>
            Clear filters
          </Button>
        </Card>
      ) : (
        <div className="grid grid-2">
          {visible.map((point) => (
            <Card
              key={point.id}
              className={point.id === selectedPoint?.id ? 'point-card-selected' : ''}
            >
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
                      <span
                        key={material}
                        className={`chip ${
                          materialFilter === material ? 'chip-success' : 'chip-neutral'
                        }`}
                      >
                        {MATERIAL_LABELS[material]}
                      </span>
                    ))}
                    {point.isDemo ? <DemoTag /> : null}
                  </div>
                  <div className="row wrap mt-md" style={{ gap: 16 }}>
                    <a
                      className="link-button"
                      href={`https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=17/${point.lat}/${point.lng}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open in maps
                    </a>
                    <button
                      className="link-button"
                      onClick={() => setSelectedId(point.id)}
                      disabled={point.id === selectedPoint?.id}
                    >
                      {point.id === selectedPoint?.id ? 'On map' : 'Show on map'}
                    </button>
                  </div>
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
