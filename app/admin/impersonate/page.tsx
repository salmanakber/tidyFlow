"use client"

import { Suspense, useEffect } from "react"
import { useSearchParams } from "next/navigation"

/**
 * Legacy URL — /admin/* auth layout would redirect to /login before token exchange.
 * Forward to public /impersonate with the same token.
 */
function Forward() {
  const searchParams = useSearchParams()

  useEffect(() => {
    const t = searchParams.get("t") || ""
    const q = t ? `?t=${encodeURIComponent(t)}` : ""
    window.location.replace(`/impersonate${q}`)
  }, [searchParams])

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0B1E36] text-sm text-white">
      Redirecting to secure login…
    </main>
  )
}

export default function LegacyAdminImpersonatePage() {
  return (
    <Suspense fallback={null}>
      <Forward />
    </Suspense>
  )
}
