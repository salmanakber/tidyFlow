"use client"

import { Suspense, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import axios from "axios"
import { storeAdminSession } from "@/lib/customer-account"

function ImpersonateExchange() {
  const searchParams = useSearchParams()
  const [message, setMessage] = useState("Signing you into the company workspace…")
  const [error, setError] = useState("")

  useEffect(() => {
    const token = searchParams.get("t") || ""
    if (!token) {
      setError("Missing login token. Go back to Control Center and generate a new link.")
      return
    }

    let cancelled = false
    const run = async () => {
      try {
        const res = await axios.post("/api/admin/impersonate/consume", { token })
        if (!res.data?.success || !res.data?.data?.token) {
          throw new Error(res.data?.message || "Could not complete login")
        }
        if (cancelled) return

        const { token: sessionToken, user, company, path } = res.data.data
        storeAdminSession(sessionToken, user, true)
        if (company?.id) {
          localStorage.setItem("selectedCompanyId", String(company.id))
        }
        sessionStorage.setItem(
          "tidyflow_impersonation",
          JSON.stringify({
            companyId: company?.id,
            companyName: company?.name,
            asEmail: user?.email,
            startedAt: new Date().toISOString(),
          })
        )
        setMessage("Opening company workspace…")
        window.location.replace(path || "/login")
      } catch (e: any) {
        if (cancelled) return
        setError(
          e.response?.data?.message || e.message || "This login link is invalid or expired."
        )
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [searchParams])

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0B1E36] px-4">
      <div className="w-full max-w-md rounded-2xl border border-amber-900/40 bg-white p-8 shadow-xl">
        <p className="mb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
          Platform · Login as company
        </p>
        {error ? (
          <>
            <h1 className="text-xl font-extrabold text-navy-900">Could not sign in</h1>
            <p className="mt-2 text-sm text-red-700">{error}</p>
            <a
              href="/admin/control-center"
              className="mt-6 inline-flex h-10 items-center rounded-lg bg-amber-600 px-4 text-xs font-bold text-white hover:bg-amber-700"
            >
              Back to Control Center
            </a>
          </>
        ) : (
          <>
            <h1 className="text-xl font-extrabold text-navy-900">Secure handoff</h1>
            <p className="mt-2 text-sm text-slate-600">{message}</p>
            <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full w-1/2 animate-pulse rounded-full bg-amber-500" />
            </div>
          </>
        )}
      </div>
    </main>
  )
}

/** Public handoff page — must NOT live under /admin (auth layout would force /login). */
export default function ImpersonatePage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#0B1E36] text-white">
          Preparing secure login…
        </main>
      }
    >
      <ImpersonateExchange />
    </Suspense>
  )
}
