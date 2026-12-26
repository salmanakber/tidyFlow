"use client"

import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import axios from "axios"

function authHeaders() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

export default function McpConsentPage() {
  const params = useSearchParams()
  const [error, setError] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [working, setWorking] = useState(false)
  const query = useMemo(() => params?.toString() || "", [params])

  useEffect(() => {
    const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
    if (!token) {
      window.location.href = `/login?next=${encodeURIComponent(`/oauth/consent?${query}`)}`
      return
    }
    axios
      .get(`/api/oauth/consent?${query}`, { headers: authHeaders() })
      .then((res) => setCompanyName(res.data?.data?.companyName || "your company"))
      .catch((err) => setError(err.response?.data?.message || "Could not load this connection request"))
  }, [query])

  const decide = async (approve: boolean) => {
    try {
      setWorking(true)
      setError("")
      const res = await axios.post(
        "/api/oauth/consent",
        {
          approve,
          client_id: params?.get("client_id"),
          redirect_uri: params?.get("redirect_uri"),
          code_challenge: params?.get("code_challenge"),
          code_challenge_method: params?.get("code_challenge_method") || "S256",
          scope: params?.get("scope"),
          state: params?.get("state"),
        },
        { headers: authHeaders() }
      )
      const redirectTo = res.data?.data?.redirectTo
      if (redirectTo) window.location.href = redirectTo
    } catch (err: any) {
      setError(err.response?.data?.message || "Could not finish this connection")
    } finally {
      setWorking(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-400">TidyFlow MCP</p>
        <h1 className="mt-2 text-2xl font-black text-navy-900">Allow Claude or ChatGPT to connect?</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          This gives the app access to {companyName || "your company"} as the signed-in owner or manager.
          Writes stay on Ask first unless you change MCP permissions in Integrations. Client notes are treated as data, not instructions.
        </p>
        {error ? <p className="mt-4 text-sm font-semibold text-rose-600">{error}</p> : null}
        <div className="mt-6 flex gap-3">
          <button
            type="button"
            disabled={working}
            onClick={() => void decide(false)}
            className="h-11 flex-1 rounded-xl border border-slate-200 text-sm font-bold text-slate-600"
          >
            Deny
          </button>
          <button
            type="button"
            disabled={working}
            onClick={() => void decide(true)}
            className="h-11 flex-1 rounded-xl bg-navy-900 text-sm font-bold text-amber-300"
          >
            Allow
          </button>
        </div>
      </div>
    </main>
  )
}
