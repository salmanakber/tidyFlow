import { adminGet } from "@/lib/admin-session"

declare global {
  interface Window {
    google?: any
    __tfGoogleMapsPromise?: Promise<any>
    __tfGoogleMapsAuthFailed?: boolean
    gm_authFailure?: () => void
  }
}

export const TF_GOOGLE_MAP_STYLES = [
  { elementType: "geometry", stylers: [{ color: "#f4f5f7" }] },
  { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#5f6b7a" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#f4f5f7" }] },
  { featureType: "administrative", elementType: "geometry.stroke", stylers: [{ color: "#d5dbe3" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#ffffff" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#e4e7ec" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#eceff3" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#e3e8ee" }] },
]

export async function fetchGoogleMapsJsKey(): Promise<string | null> {
  try {
    const res = await adminGet("/api/maps/js-key")
    const key = String(res.data?.data?.apiKey || "").trim()
    return key || null
  } catch {
    return null
  }
}

export function loadGoogleMapsJs(apiKey: string): Promise<any> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google Maps needs a browser"))
  }
  if (window.__tfGoogleMapsAuthFailed) {
    return Promise.reject(new Error("Google Maps authentication failed"))
  }
  if (window.google?.maps) return Promise.resolve(window.google.maps)
  if (window.__tfGoogleMapsPromise) return window.__tfGoogleMapsPromise

  window.__tfGoogleMapsPromise = new Promise((resolve, reject) => {
    const fail = (message: string) => {
      window.__tfGoogleMapsAuthFailed = true
      reject(new Error(message))
    }
    window.gm_authFailure = () => fail("Google Maps authentication failed")

    const existing = document.querySelector<HTMLScriptElement>("script[data-tf-google-maps]")
    if (existing) {
      existing.addEventListener("load", () => {
        if (window.__tfGoogleMapsAuthFailed) fail("Google Maps authentication failed")
        else if (window.google?.maps) resolve(window.google.maps)
        else reject(new Error("Google Maps failed to load"))
      })
      existing.addEventListener("error", () => reject(new Error("Google Maps failed to load")))
      return
    }

    const script = document.createElement("script")
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`
    script.async = true
    script.defer = true
    script.dataset.tfGoogleMaps = "1"
    script.onload = () => {
      if (window.__tfGoogleMapsAuthFailed) fail("Google Maps authentication failed")
      else if (window.google?.maps) resolve(window.google.maps)
      else reject(new Error("Google Maps failed to load"))
    }
    script.onerror = () => reject(new Error("Google Maps failed to load"))
    document.head.appendChild(script)
  }).catch((err) => {
    window.__tfGoogleMapsPromise = undefined
    throw err
  })

  return window.__tfGoogleMapsPromise
}
