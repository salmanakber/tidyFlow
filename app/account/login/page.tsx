"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import axios from "axios"
import GoogleSignInButton from "@/components/GoogleSignInButton"
import { getCustomerToken, storeCustomerSession, clearAdminSession } from "@/lib/customer-account"
import {
  AuthDivider,
  AuthError,
  AuthLink,
  AuthScreen,
  AUTH,
  authAccentBtn,
  authInputStyle,
  authLabelStyle,
  authPrimaryBtn,
} from "@/components/auth/AuthScreen"

const REF_KEY = "tidyflow_referral_code"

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
    <AuthScreen
      brandEyebrow="Create account"
      brandTitle={
        <>
          One account for
          <br />
          billing &amp; the field.
        </>
      }
      brandBody="Set up your company, then run jobs from the same login on web and mobile. Prefer a plan first? Start the Startup trial."
      brandFooter={
        <>
          <Link href="/subscribe/startup" style={{ ...authAccentBtn, display: "inline-block", width: "auto", paddingInline: 18 }}>
            Start Startup free trial
          </Link>
          <ul className="auth-checklist" style={{ marginTop: 24 }}>
            {["Web dashboard + mobile app", "Choose a plan anytime", "Google sign-up supported"].map((item) => (
              <li key={item}>
                <i>✓</i>
                {item}
              </li>
            ))}
          </ul>
        </>
      }
      formTitle="Sign up"
      formSubtitle="Create an account without picking a plan yet."
      topLeft={<AuthLink href="/subscribe">Compare plans</AuthLink>}
      topRight={
        <>
          Already have an account? <AuthLink href="/login">Sign in</AuthLink>
        </>
      }
    >
      <AuthError>{error}</AuthError>

      {referralCode ? (
        <div
          style={{
            padding: "10px 12px",
            border: `1px solid ${AUTH.line}`,
            background: AUTH.accentSoft,
            fontSize: 12,
            color: AUTH.inkMid,
          }}
        >
          Partner referral applied: <strong style={{ color: AUTH.ink }}>{referralCode}</strong>
        </div>
      ) : null}

      <GoogleSignInButton portal="customer" next="/account/billing" label="Sign up with Google" />
      <AuthDivider label="or email" />

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
        <div className="auth-field-grid">
          <div>
            <label style={authLabelStyle}>First name</label>
            <input
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              style={authInputStyle}
              autoComplete="given-name"
            />
          </div>
          <div>
            <label style={authLabelStyle}>Last name</label>
            <input
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              style={authInputStyle}
              autoComplete="family-name"
            />
          </div>
        </div>

        <div>
          <label style={authLabelStyle}>Company (optional)</label>
          <input
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            style={authInputStyle}
            autoComplete="organization"
          />
        </div>

        <div>
          <label style={authLabelStyle}>Work email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={authInputStyle}
            autoComplete="email"
          />
        </div>

        <div>
          <label style={authLabelStyle}>Password</label>
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={authInputStyle}
            autoComplete="new-password"
          />
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: AUTH.inkMid }}>
          <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
          Keep me signed in
        </label>

        <button type="submit" disabled={loading} style={{ ...authPrimaryBtn, opacity: loading ? 0.7 : 1 }}>
          {loading ? "Creating account…" : "Create account"}
        </button>
      </form>
    </AuthScreen>
  )
}
