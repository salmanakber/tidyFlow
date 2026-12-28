"use client"

import { useEffect, useRef, useState } from "react"
import { Building2, MapPin, ShieldAlert, UserRound, ZoomIn, ZoomOut } from "lucide-react"
import { fleetBasemapTileLayer, mapsUrl } from "@/lib/ops-tracking"
import {
  fetchGoogleMapsJsKey,
  loadGoogleMapsJs,
  TF_GOOGLE_MAP_STYLES,
} from "@/lib/google-maps-js"
import { tx, useTx } from "@/i18n/useTx"

export type FleetMapGeofence = {
  id: string
  lat: number
  lng: number
  radiusM: number
  label?: string
  warn?: boolean
}

export type FleetMapTrail = {
  id: string
  points: Array<{ lat: number; lng: number; at?: string }>
  color?: string
  warn?: boolean
}

export type FleetMapMarker = {
  id: string
  lat: number
  lng: number
  label: string
  sub?: string
  kind: "cleaner" | "property" | "sos" | "playback"
  warn?: boolean
  signal?: "live" | "stale" | "offline" | "unknown"
  meta?: Record<string, unknown>
}

const PIN_COLORS = {
  live: "#D97706",
  stale: "#94A3B8",
  offline: "#64748B",
  property: "#1C3364",
  sos: "#E11D48",
  warn: "#D97706",
  playback: "#D97706",
  start: "#070E1E",
}

function markerColor(p: FleetMapMarker) {
  if (p.kind === "sos") return PIN_COLORS.sos
  if (p.warn) return PIN_COLORS.warn
  if (p.kind === "property") return PIN_COLORS.property
  if (p.kind === "playback") {
    return p.meta?.role === "start" ? PIN_COLORS.start : PIN_COLORS.playback
  }
  if (p.signal === "stale") return PIN_COLORS.stale
  if (p.signal === "offline") return PIN_COLORS.offline
  if (p.signal === "live") return PIN_COLORS.live
  return PIN_COLORS.stale
}

function pinGlyph(kind: FleetMapMarker["kind"], role?: unknown) {
  if (kind === "sos") {
    return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>`
  }
  if (kind === "property") {
    return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V8l7-5 7 5v13"/><path d="M9 21v-6h6v6"/></svg>`
  }
  if (kind === "playback" && role === "start") {
    return `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4v16l14-8z"/></svg>`
  }
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 19.2c1.4-3 3.6-4.5 6.5-4.5s5.1 1.5 6.5 4.5"/></svg>`
}

function pinHtml(p: FleetMapMarker) {
  const color = markerColor(p)
  const pulse = p.kind === "sos" || (p.kind === "cleaner" && p.signal === "live") || p.meta?.role === "now"
  const now = p.meta?.role === "now" ? " is-now" : ""
  return `<div class="tf-map-pin${now}" style="color:${color}">
    ${pulse ? `<span class="tf-map-pin-pulse" style="background:${color}"></span>` : ""}
    <span class="tf-map-pin-body" style="background:${color}">${pinGlyph(p.kind, p.meta?.role)}</span>
    <span class="tf-map-pin-stem"></span>
  </div>`
}

function popupHtml(p: FleetMapMarker) {
  return `<strong>${esc(p.label)}</strong>${
    p.sub ? `<br/><span style="color:#64748b;font-size:12px">${esc(p.sub)}</span>` : ""
  }<br/><a href="${mapsUrl(p.lat, p.lng)}" target="_blank" rel="noreferrer" style="font-size:11px;color:#D97706">${tx("Open in Maps")}</a>`
}

/**
 * Live fleet map. Google Maps is primary when Admin Settings has a key.
 * Carto / OSM Leaflet tiles are the fallback.
 */
export default function LiveFleetMap({
  markers,
  geofences = [],
  trails = [],
  height = 480,
  focusId,
  focusLatLng,
  playbackIndex,
  emptyMessage = tx("No live coordinates yet"),
  onMarkerClick,
}: {
  markers: FleetMapMarker[]
  geofences?: FleetMapGeofence[]
  trails?: FleetMapTrail[]
  height?: number
  focusId?: string | null
  focusLatLng?: { lat: number; lng: number } | null
  playbackIndex?: number | null
  emptyMessage?: string
  onMarkerClick?: (m: FleetMapMarker) => void
}) {
  const tx = useTx()
  const mapRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<"google" | "leaflet" | null>(null)
  const googleMapRef = useRef<any>(null)
  const googleOverlaysRef = useRef<any[]>([])
  const leafletMapRef = useRef<any>(null)
  const leafletLayerRef = useRef<any>(null)
  const LRef = useRef<any>(null)
  const clickRef = useRef(onMarkerClick)
  clickRef.current = onMarkerClick
  const [mode, setMode] = useState<"loading" | "ready" | "empty" | "error">("loading")
  const [engine, setEngine] = useState<"google" | "leaflet" | null>(null)
  const fittedOnce = useRef(false)

  const validMarkers = markers.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90
  )
  const hasScene = validMarkers.length > 0 || geofences.length > 0 || trails.some((t) => t.points.length > 0)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const apiKey = await fetchGoogleMapsJsKey()
        if (cancelled || !mapRef.current) return
        if (apiKey) {
          try {
            const maps = await loadGoogleMapsJs(apiKey)
            if (cancelled || !mapRef.current) return
            const map = new maps.Map(mapRef.current, {
              center: { lat: 51.5, lng: -0.12 },
              zoom: 12,
              disableDefaultUI: true,
              gestureHandling: "greedy",
              styles: TF_GOOGLE_MAP_STYLES,
              backgroundColor: "#f4f5f7",
            })
            await new Promise((resolve) => setTimeout(resolve, 700))
            if (cancelled) return
            if (window.__tfGoogleMapsAuthFailed || mapRef.current?.querySelector(".gm-err-container")) {
              throw new Error("Google Maps authentication failed")
            }
            googleMapRef.current = map
            engineRef.current = "google"
            setEngine("google")
            setMode("ready")
            return
          } catch {
            googleMapRef.current = null
            if (mapRef.current) mapRef.current.innerHTML = ""
          }
        }

        const L = (await import("leaflet")).default
        await import("leaflet/dist/leaflet.css")
        if (cancelled || !mapRef.current) return
        LRef.current = L
        const map = L.map(mapRef.current, {
          scrollWheelZoom: true,
          zoomControl: false,
        }).setView([51.5, -0.12], 12)
        const basemap = fleetBasemapTileLayer()
        L.tileLayer(basemap.url, basemap.options).addTo(map)
        leafletLayerRef.current = L.layerGroup().addTo(map)
        leafletMapRef.current = map
        engineRef.current = "leaflet"
        setEngine("leaflet")
        setMode("ready")
        setTimeout(() => leafletMapRef.current?.invalidateSize(), 60)
      } catch {
        if (!cancelled) setMode("error")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (engine !== "leaflet") return
    const map = leafletMapRef.current
    if (!map) return
    const t = setTimeout(() => map.invalidateSize(), 80)
    return () => clearTimeout(t)
  }, [height, engine])

  useEffect(() => {
    if (engine === "google") {
      drawGoogleScene()
      return
    }
    if (engine === "leaflet") drawLeafletScene()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, validMarkers, geofences, trails, focusId, focusLatLng, playbackIndex, hasScene])

  useEffect(() => {
    return () => {
      clearGoogleOverlays()
      if (leafletMapRef.current) {
        leafletMapRef.current.remove()
        leafletMapRef.current = null
        leafletLayerRef.current = null
      }
      googleMapRef.current = null
    }
  }, [])

  function clearGoogleOverlays() {
    for (const item of googleOverlaysRef.current) {
      item.setMap?.(null)
    }
    googleOverlaysRef.current = []
  }

  function drawGoogleScene() {
    const maps = window.google?.maps
    const map = googleMapRef.current
    if (!maps || !map) return
    clearGoogleOverlays()

    if (!hasScene) {
      setMode((m) => (m === "ready" ? "empty" : m))
      return
    }
    setMode("ready")

    const bounds = new maps.LatLngBounds()

    for (const g of geofences) {
      if (!Number.isFinite(g.lat) || !Number.isFinite(g.lng)) continue
      const circle = new maps.Circle({
        map,
        center: { lat: g.lat, lng: g.lng },
        radius: Math.max(30, g.radiusM || 150),
        strokeColor: g.warn ? "#E11D48" : "#1C3364",
        fillColor: g.warn ? "#FECDD3" : "#DCE6F5",
        fillOpacity: g.warn ? 0.18 : 0.22,
        strokeWeight: 1.5,
      })
      googleOverlaysRef.current.push(circle)
      bounds.extend({ lat: g.lat, lng: g.lng })
    }

    for (const t of trails) {
      const pts = t.points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
      if (pts.length === 0) continue
      if (playbackIndex != null && pts.length >= 2) {
        googleOverlaysRef.current.push(
          new maps.Polyline({
            map,
            path: pts.map((p) => ({ lat: p.lat, lng: p.lng })),
            strokeColor: "#CBD5E1",
            strokeWeight: 5,
            strokeOpacity: 0.9,
          })
        )
      }
      const cut =
        playbackIndex != null && playbackIndex >= 0 ? pts.slice(0, Math.min(pts.length, playbackIndex + 1)) : pts
      if (cut.length >= 2) {
        googleOverlaysRef.current.push(
          new maps.Polyline({
            map,
            path: cut.map((p) => ({ lat: p.lat, lng: p.lng })),
            strokeColor: t.warn ? "#E11D48" : t.color || "#D97706",
            strokeWeight: 4,
            strokeOpacity: 0.92,
          })
        )
      }
      for (const p of pts) bounds.extend({ lat: p.lat, lng: p.lng })
    }

    const info = new maps.InfoWindow()
    for (const p of validMarkers) {
      const overlay = createHtmlOverlay(maps, map, p, () => {
        clickRef.current?.(p)
        info.setContent(popupHtml(p))
        info.setPosition({ lat: p.lat, lng: p.lng })
        info.open({ map })
      })
      googleOverlaysRef.current.push(overlay)
      bounds.extend({ lat: p.lat, lng: p.lng })
    }

    if (focusLatLng && Number.isFinite(focusLatLng.lat)) {
      map.panTo({ lat: focusLatLng.lat, lng: focusLatLng.lng })
      if ((map.getZoom() || 0) < 15) map.setZoom(15)
    } else if (!fittedOnce.current && !bounds.isEmpty()) {
      map.fitBounds(bounds, 48)
      fittedOnce.current = true
    }
  }

  function drawLeafletScene() {
    const L = LRef.current
    const map = leafletMapRef.current
    const layer = leafletLayerRef.current
    if (!L || !map || !layer) return

    if (!hasScene) {
      layer.clearLayers()
      setMode((m) => (m === "ready" ? "empty" : m))
      return
    }
    setMode("ready")
    layer.clearLayers()

    for (const g of geofences) {
      if (!Number.isFinite(g.lat) || !Number.isFinite(g.lng)) continue
      L.circle([g.lat, g.lng], {
        radius: Math.max(30, g.radiusM || 150),
        color: g.warn ? "#E11D48" : "#1C3364",
        fillColor: g.warn ? "#FECDD3" : "#DCE6F5",
        fillOpacity: g.warn ? 0.18 : 0.22,
        weight: 1.5,
        dashArray: g.warn ? "5 4" : undefined,
      })
        .bindTooltip(g.label || tx("Geofence"), { sticky: true })
        .addTo(layer)
    }

    for (const t of trails) {
      const pts = t.points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
      if (pts.length === 0) continue
      if (playbackIndex != null && pts.length >= 2) {
        L.polyline(
          pts.map((p) => [p.lat, p.lng]),
          { color: "#CBD5E1", weight: 5, opacity: 0.9, lineCap: "round" }
        ).addTo(layer)
      }
      const cut =
        playbackIndex != null && playbackIndex >= 0 ? pts.slice(0, Math.min(pts.length, playbackIndex + 1)) : pts
      if (cut.length >= 2) {
        L.polyline(
          cut.map((p) => [p.lat, p.lng]),
          {
            color: t.warn ? "#E11D48" : t.color || "#D97706",
            weight: 4,
            opacity: 0.92,
            lineCap: "round",
            lineJoin: "round",
          }
        ).addTo(layer)
      }
    }

    const bounds: [number, number][] = []
    for (const p of validMarkers) {
      const icon = L.divIcon({
        className: "tf-fleet-pin",
        html: pinHtml(p),
        iconSize: [38, 46],
        iconAnchor: [19, 44],
        popupAnchor: [0, -36],
      })
      const marker = L.marker([p.lat, p.lng], {
        icon,
        zIndexOffset: p.kind === "sos" || p.meta?.role === "now" ? 600 : p.kind === "cleaner" ? 400 : 200,
      }).addTo(layer)
      marker.bindPopup(popupHtml(p))
      marker.on("click", () => clickRef.current?.(p))
      bounds.push([p.lat, p.lng])
    }
    for (const g of geofences) {
      if (Number.isFinite(g.lat) && Number.isFinite(g.lng)) bounds.push([g.lat, g.lng])
    }
    for (const t of trails) {
      for (const p of t.points) {
        if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) bounds.push([p.lat, p.lng])
      }
    }

    if (focusLatLng && Number.isFinite(focusLatLng.lat)) {
      map.setView([focusLatLng.lat, focusLatLng.lng], Math.max(map.getZoom(), 15), { animate: true })
    } else if (!fittedOnce.current && bounds.length > 0) {
      if (bounds.length === 1) map.setView(bounds[0], 14)
      else map.fitBounds(bounds, { padding: [48, 48] })
      fittedOnce.current = true
    }
  }

  function zoomBy(delta: number) {
    if (engineRef.current === "google" && googleMapRef.current) {
      googleMapRef.current.setZoom((googleMapRef.current.getZoom() || 12) + delta)
      return
    }
    if (delta > 0) leafletMapRef.current?.zoomIn()
    else leafletMapRef.current?.zoomOut()
  }

  return (
    <div className="tf-fleet-map relative overflow-hidden rounded-2xl border border-control-border bg-[#F4F6F9] shadow-sm dark:border-navy-800 dark:bg-navy-950">
      {mode === "error" && (
        <div className="flex items-center justify-center text-sm text-slate-400" style={{ height }}>
          {tx("Map failed to load — check network")}
        </div>
      )}
      <div ref={mapRef} className="w-full" style={{ height, display: mode === "error" ? "none" : "block" }} />

      {(mode === "empty" || (!hasScene && mode === "ready")) && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-[400] flex justify-center px-4">
          <div className="flex max-w-sm items-start gap-3 rounded-2xl border border-white/80 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-sm">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <MapPin size={18} />
            </span>
            <p className="text-sm leading-relaxed text-slate-600">{emptyMessage}</p>
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute left-3 top-3 z-[400] rounded-2xl border border-white/80 bg-white/95 px-3 py-2.5 shadow-md backdrop-blur-sm">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{tx("Legend")}</p>
        <div className="mt-1.5 space-y-1.5">
          <LegendItem color={PIN_COLORS.live} icon="cleaner" label={tx("Live cleaner")} />
          <LegendItem color={PIN_COLORS.property} icon="property" label={tx("Active job")} />
          <LegendItem color={PIN_COLORS.stale} icon="cleaner" label={tx("Stale / offline")} />
          <LegendItem color={PIN_COLORS.sos} icon="sos" label={tx("SOS")} />
        </div>
      </div>

      <div className="absolute bottom-3 right-3 z-[400] flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => zoomBy(1)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-control-border bg-white text-navy-900 shadow-md hover:bg-amber-50"
          title={tx("Zoom in")}
        >
          <ZoomIn size={17} />
        </button>
        <button
          type="button"
          onClick={() => zoomBy(-1)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-control-border bg-white text-navy-900 shadow-md hover:bg-amber-50"
          title={tx("Zoom out")}
        >
          <ZoomOut size={17} />
        </button>
      </div>
    </div>
  )
}

function createHtmlOverlay(maps: any, map: any, marker: FleetMapMarker, onClick: () => void) {
  class HtmlOverlay extends maps.OverlayView {
    div: HTMLDivElement | null = null
    onAdd() {
      this.div = document.createElement("div")
      this.div.style.position = "absolute"
      this.div.style.cursor = "pointer"
      this.div.innerHTML = pinHtml(marker)
      this.div.addEventListener("click", (event) => {
        event.stopPropagation()
        onClick()
      })
      this.getPanes()?.overlayMouseTarget.appendChild(this.div)
    }
    draw() {
      if (!this.div) return
      const point = this.getProjection()?.fromLatLngToDivPixel(new maps.LatLng(marker.lat, marker.lng))
      if (!point) return
      this.div.style.left = `${point.x - 19}px`
      this.div.style.top = `${point.y - 44}px`
    }
    onRemove() {
      this.div?.remove()
      this.div = null
    }
  }
  const overlay = new HtmlOverlay()
  overlay.setMap(map)
  return overlay
}

function LegendItem({
  color,
  icon,
  label,
}: {
  color: string
  icon: "cleaner" | "property" | "sos"
  label: string
}) {
  const Icon = icon === "property" ? Building2 : icon === "sos" ? ShieldAlert : UserRound
  return (
    <p className="flex items-center gap-2 text-[11px] font-medium text-navy-900">
      <span
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white shadow-sm"
        style={{ background: color }}
      >
        <Icon size={11} />
      </span>
      {label}
    </p>
  )
}

function esc(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
