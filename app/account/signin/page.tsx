"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import axios from "axios"
import GoogleSignInButton from "@/components/GoogleSignInButton"
import AuthSplitShell, {
  AuthLink,
  authAlertError,
  authFieldLabel,
  authInputClass,
  authNavyBtn,
} from "@/components/auth/AuthSplitShell"
import { getCustomerToken, storeCustomerSession, clearAdminSession } from "@/lib/customer-account"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"

/** Existing customer billing sign-in (plan, invoices, payment). */
export default function CustomerAccountSignInPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [rememberMe, setRememberMe] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const oauthError = params.get("error")
    if (oauthError) {
      setError(
        oauthError === "google_not_configured"
          ? "Google sign-in is not configured yet. Please use email."
          : decodeURIComponent(oauthError.replace(/\+/g, " "))
      )
    }

    const token = getCustomerToken()
    if (token) {
      clearAdminSession()
      void axios.post("/api/auth/clear-admin-session").catch(() => null)
      window.location.href = "/account/billing"
    }
  }, [])

  const finishAuth = (token: string, user: any) => {
    storeCustomerSession(token, user, rememberMe)
    window.location.href = "/account/billing"
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setLoading(true)
    try {
      const res = await axios.post("/api/auth/login", {
        email,
        password,
        portal: "customer",
      })
      if (!res.data.success) {
        setError(res.data.message || "Login failed")
        return
      }
      await axios.post("/api/auth/clear-admin-session").catch(() => null)
      const { token, user } = res.data.data
      finishAuth(token, user)
    } catch (err: any) {
      setError(err.response?.data?.message || "Something went wrong")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSplitShell
      kicker="TIDYFLOW BILLING"
      title="Welcome back"
      subtitle="Sign in to manage your plan, invoices, and payment method — same login as the mobile app."
      highlights={[
        "Plans, invoices & Stripe portal",
        "Upgrade or cancel anytime",
        "Works across web and mobile",
      ]}
      topLeft={<AuthLink href="/subscribe">← Compare plans</AuthLink>}
      topRight={
        <span>
          New here? <AuthLink href="/subscribe/startup">Start free trial</AuthLink>
        </span>
      }
      formTitle="Sign in"
      formSubtitle="Access billing for your TidyFlow account."
    >
      {error ? <div style={authAlertError}>{error}</div> : null}

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
        <div>
          <label style={authFieldLabel}>Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInputClass}
            placeholder="you@company.com"
            autoComplete="email"
          />
        </div>

        <div>
          <label style={authFieldLabel}>Password</label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={authInputClass}
            placeholder="Enter password"
            autoComplete="current-password"
          />
        </div>

        <label
          style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.inkMid }}
        >
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
          />
          Keep me signed in
        </label>

        <button
          type="submit"
          disabled={loading}
          style={{ ...authNavyBtn, opacity: loading ? 0.7 : 1, cursor: loading ? "not-allowed" : "pointer" }}
        >
          {loading ? "Signing in…" : "Sign in to billing"}
        </button>
      </form>

      <div className="auth-split__divider">
        <span />
        or
        <span />
      </div>

      <GoogleSignInButton portal="customer" next="/account/billing" label="Sign in with Google" />

      <p style={{ margin: 0, textAlign: "center", fontSize: 13, color: T.inkMid }}>
        Prefer one sign-in for everything?{" "}
        <Link href="/login" style={{ color: T.amberDeep, fontWeight: 800, textDecoration: "none" }}>
          Go to workspace sign-in
        </Link>
      </p>
    </AuthSplitShell>
  )
}
