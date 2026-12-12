"use client"

import { useEffect, useState } from "react"
import axios from "axios"
import AuthSplitShell, {
  authAlertError,
  authFieldLabel,
  authInputClass,
  authPrimaryBtn,
} from "@/components/auth/AuthSplitShell"

const TOKEN_KEY = "partnerAuthToken"
const USER_KEY = "partnerUserData"

export default function PartnerLoginPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY)
    if (token) window.location.href = "/partner/dashboard"
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError("")
    try {
      const res = await axios.post("/api/partner/login", { email, password })
      if (!res.data.success) throw new Error(res.data.message)
      const { token, partner } = res.data.data
      localStorage.setItem(TOKEN_KEY, token)
      localStorage.setItem(USER_KEY, JSON.stringify(partner))
      localStorage.removeItem("authToken")
      sessionStorage.removeItem("authToken")
      window.location.href = "/partner/dashboard"
    } catch (err: any) {
      setError(err?.response?.data?.message || err.message || "Login failed")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSplitShell
      kicker="TIDYFLOW PARTNERS"
      title="Partner portal"
      subtitle="Sign in to track referrals, commissions, and investor updates — separate from company admin."
      highlights={[
        { label: "Marketers", value: "Referral links & payouts" },
        { label: "Investors", value: "Metrics & founder updates" },
        { label: "Secure access", value: "Partner-only accounts" },
      ]}
      formTitle="Sign in"
      formSubtitle="Use the email and password from your welcome email."
      panelAlign="center"
    >
      {error ? <div style={authAlertError}>{error}</div> : null}

      <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
        <label>
          <span style={authFieldLabel}>Email</span>
          <input
            required
            type="email"
            autoComplete="email"
            className={authInputClass}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          <span style={authFieldLabel}>Password</span>
          <input
            required
            type="password"
            autoComplete="current-password"
            className={authInputClass}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button type="submit" disabled={loading} style={{ ...authPrimaryBtn, opacity: loading ? 0.75 : 1 }}>
          {loading ? "Signing in…" : "Sign in to portal"}
        </button>
      </form>
    </AuthSplitShell>
  )
}
