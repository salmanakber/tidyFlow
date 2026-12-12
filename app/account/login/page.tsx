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
  authPrimaryBtn,
} from "@/components/auth/AuthSplitShell"
import { getCustomerToken, storeCustomerSession, clearAdminSession } from "@/lib/customer-account"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"

const REF_KEY = "tidyflow_referral_code"

/**
 * Fallback signup when someone lands here without choosing a plan.
 * Preferred path: /subscribe → /subscribe/startup (or another plan).
 */
export default function CustomerAccountRegisterPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [rememberMe, setRememberMe] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [referralCode, setReferralCode] = useState("")

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      if (params.get("mode") === "login" || params.get("signin") === "1") {
        window.location.replace(`/login${window.location.search}`)
        return
      }

      const ref = (params.get("ref") || params.get("referral") || "").trim().toUpperCase()
      if (ref) {
        localStorage.setItem(REF_KEY, ref)
        setReferralCode(ref)
        // Funnel: count referral link clicks (fire-and-forget)
        void fetch("/api/public/partner-ref", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ref }),
        }).catch(() => null)
      } else {
        const stored = localStorage.getItem(REF_KEY) || ""
        if (stored) setReferralCode(stored)
      }
    } catch {
      // ignore
    }

    const params = new URLSearchParams(window.location.search)
    const oauthError = params.get("error")
    if (oauthError) {
      setError(
        oauthError === "google_not_configured"
          ? "Google sign-up is not configured yet. Please use email."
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
      const res = await axios.post("/api/auth/register", {
        email,
        password,
        firstName,
        lastName,
        companyName: companyName.trim() || undefined,
        portal: "customer",
        referralCode: referralCode || undefined,
      })
      if (!res.data.success) {
        setError(res.data.message || "Registration failed")
        return
      }
      await axios.post("/api/auth/clear-admin-session").catch(() => null)
      try {
        localStorage.removeItem(REF_KEY)
      } catch {
        // ignore
      }
      const token = res.data?.data?.token
      const user = res.data?.data?.user
      if (token && user) {
        finishAuth(token, user)
        return
      }
      setError("Account created, but sign-in failed. Please sign in.")
      window.location.href = "/login"
    } catch (err: any) {
      setError(err.response?.data?.message || "Something went wrong")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSplitShell
      kicker="TIDYFLOW ACCOUNT"
      title="Create your ops account"
      subtitle="Prefer a free trial with a plan included? Start with Startup in one step."
      highlights={[
        "Same login for web and mobile app",
        "Pick a plan anytime from billing",
        "Google sign-up supported",
      ]}
      panelExtra={
        <Link
          href="/subscribe/startup"
          className="auth-split__desktop-only"
          style={{
            display: "inline-flex",
            marginTop: 6,
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            padding: "11px 15px",
            borderRadius: 12,
            background: T.amber,
            color: T.navyDeep,
            fontWeight: 800,
            fontSize: 13,
            textDecoration: "none",
            boxShadow: "0 10px 24px rgba(217,119,6,0.28)",
            width: "fit-content",
          }}
        >
          Start Startup free trial →
        </Link>
      }
      topLeft={<AuthLink href="/subscribe">← Compare plans</AuthLink>}
      topRight={
        <span>
          Already have an account? <AuthLink href="/login">Sign in</AuthLink>
        </span>
      }
      formTitle="Sign up without a plan"
      formSubtitle="Then choose Startup, Standard, or Premium when you're ready."
    >
      {error ? <div style={authAlertError}>{error}</div> : null}

      {referralCode ? (
        <div
          style={{
            padding: "8px 10px",
            borderRadius: 10,
            background: T.amberSoft,
            border: `1px solid ${T.border}`,
            fontSize: 12,
            color: T.inkMid,
          }}
        >
          Partner referral applied: <strong>{referralCode}</strong>
        </div>
      ) : null}

      <div className="auth-split__mobile-only" style={{ marginBottom: 2 }}>
        <Link
          href="/subscribe/startup"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12,
            fontWeight: 800,
            color: T.navyDeep,
            background: T.amber,
            borderRadius: 999,
            padding: "8px 12px",
            textDecoration: "none",
          }}
        >
          Prefer free trial with plan →
        </Link>
      </div>

      <GoogleSignInButton portal="customer" next="/account/billing" label="Sign up with Google" />

      <div className="auth-split__divider">
        <span />
        or email
        <span />
      </div>

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 10 }}>
        <div className="auth-split__split">
          <div>
            <label style={authFieldLabel}>First name</label>
            <input
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className={authInputClass}
              placeholder="Alex"
              autoComplete="given-name"
            />
          </div>
          <div>
            <label style={authFieldLabel}>Last name</label>
            <input
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className={authInputClass}
              placeholder="Rivera"
              autoComplete="family-name"
            />
          </div>
        </div>

        <div>
          <label style={authFieldLabel}>
            Company <span style={{ fontWeight: 500, color: T.inkFaint }}>(optional)</span>
          </label>
          <input
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className={authInputClass}
            placeholder="Your cleaning company"
            autoComplete="organization"
          />
        </div>

        <div>
          <label style={authFieldLabel}>Work email</label>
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
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={authInputClass}
            placeholder="At least 8 characters"
            autoComplete="new-password"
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
          style={{
            ...authPrimaryBtn,
            opacity: loading ? 0.7 : 1,
            cursor: loading ? "not-allowed" : "pointer",
          }}
        >
          {loading ? "Creating account…" : "Create account"}
        </button>
      </form>
    </AuthSplitShell>
  )
}
