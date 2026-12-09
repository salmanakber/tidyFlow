"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import axios from "axios"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"
import GoogleSignInButton from "@/components/GoogleSignInButton"
import { getCustomerToken, storeCustomerSession, clearAdminSession } from "@/lib/customer-account"
import {
  BrandDivider,
  BrandError,
  BrandFullscreen,
  BrandLink,
  brandInput,
  brandLabel,
  brandPrimaryBtn,
} from "@/components/auth/BrandFullscreen"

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
    <BrandFullscreen
      eyebrow="Create account"
      title={
        <>
          One account for
          <br />
          billing &amp; the field
        </>
      }
      body="Same login for web and the TidyFlow mobile app. Prefer a plan first? Start with Startup."
      sideExtra={
        <>
          <Link
            href="/subscribe/startup"
            style={{
              display: "inline-block",
              padding: "12px 16px",
              background: T.amber,
              color: T.navyDeep,
              fontWeight: 800,
              fontSize: 14,
              textDecoration: "none",
              borderRadius: 0,
            }}
          >
            Start Startup free trial →
          </Link>
          <ul className="tf-fs-checks" style={{ marginTop: 22 }}>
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
      topRight={
        <>
          <BrandLink href="/subscribe">Compare plans</BrandLink>
          <span>
            Already have an account? <BrandLink href="/login">Sign in</BrandLink>
          </span>
        </>
      }
    >
      <BrandError>{error}</BrandError>

      {referralCode ? (
        <div
          style={{
            padding: "10px 12px",
            border: `1px solid ${T.border}`,
            background: T.amberSoft,
            fontSize: 12,
            color: T.inkMid,
          }}
        >
          Partner referral applied: <strong style={{ color: T.ink }}>{referralCode}</strong>
        </div>
      ) : null}

      <GoogleSignInButton portal="customer" next="/account/billing" label="Sign up with Google" />
      <BrandDivider label="or email" />

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
        <div className="tf-fs-grid-2">
          <div>
            <label style={brandLabel}>First name</label>
            <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} style={brandInput} autoComplete="given-name" />
          </div>
          <div>
            <label style={brandLabel}>Last name</label>
            <input required value={lastName} onChange={(e) => setLastName(e.target.value)} style={brandInput} autoComplete="family-name" />
          </div>
        </div>
        <div>
          <label style={brandLabel}>Company (optional)</label>
          <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} style={brandInput} autoComplete="organization" />
        </div>
        <div>
          <label style={brandLabel}>Work email</label>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} style={brandInput} autoComplete="email" />
        </div>
        <div>
          <label style={brandLabel}>Password</label>
          <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} style={brandInput} autoComplete="new-password" />
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.inkMid }}>
          <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
          Keep me signed in
        </label>
        <button type="submit" disabled={loading} style={{ ...brandPrimaryBtn, opacity: loading ? 0.7 : 1 }}>
          {loading ? "Creating account…" : "Create account"}
        </button>
      </form>
    </BrandFullscreen>
  )
}
