"use client"

import { useEffect, useState } from "react"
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
  brandNavyBtn,
} from "@/components/auth/BrandFullscreen"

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
    <BrandFullscreen
      eyebrow="Billing access"
      title={
        <>
          Manage plan,
          <br />
          usage &amp; invoices
        </>
      }
      body="Sign in to change plans, open Stripe, and download invoices for your company."
      sideExtra={
        <ul className="tf-fs-checks">
          {["Plan upgrades & downgrades", "Usage limits", "Invoice history"].map((item) => (
            <li key={item}>
              <i>✓</i>
              {item}
            </li>
          ))}
        </ul>
      }
      formTitle="Sign in"
      formSubtitle={
        <>
          Prefer one sign-in for everything? <BrandLink href="/login">Go to Sign in</BrandLink>
        </>
      }
      topRight={
        <>
          New here? <BrandLink href="/subscribe/startup">Start free trial</BrandLink>
        </>
      }
    >
      <BrandError>{error}</BrandError>
      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
        <div>
          <label style={brandLabel}>Email</label>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} style={brandInput} autoComplete="email" />
        </div>
        <div>
          <label style={brandLabel}>Password</label>
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} style={brandInput} autoComplete="current-password" />
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.inkMid }}>
          <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
          Keep me signed in
        </label>
        <button type="submit" disabled={loading} style={{ ...brandNavyBtn, opacity: loading ? 0.7 : 1 }}>
          {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <BrandDivider />
      <GoogleSignInButton portal="customer" next="/account/billing" label="Sign in with Google" />
    </BrandFullscreen>
  )
}
