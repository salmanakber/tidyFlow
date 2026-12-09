"use client"

import { Suspense, useState, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import axios from "axios"
import Link from "next/link"
import GoogleSignInButton from "@/components/GoogleSignInButton"
import { configureAdminApiClient } from "@/lib/admin-api-client"
import {
  AuthDivider,
  AuthError,
  AuthLink,
  AuthScreen,
  AUTH,
  authAccentBtn,
  authGhostBtn,
  authInputStyle,
  authLabelStyle,
  authPrimaryBtn,
} from "@/components/auth/AuthScreen"
import { getAndroidPlayStoreUrl, getIosAppStoreUrl } from "@/lib/app-store-links"
import {
  CUSTOMER_TOKEN_KEY,
  CUSTOMER_USER_KEY,
  getAdminToken,
  storeAdminSession,
} from "@/lib/customer-account"
import { companyNeedsPlan, resolvePostLoginPath } from "@/lib/post-login-path"
import { buildCompanySlug } from "@/lib/company-slug"

function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null
  let decoded = raw
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    /* use raw */
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//")) return null
  if (decoded.startsWith("/login") || decoded.startsWith("/account/signin")) return null
  return decoded
}

/** Mirror admin session into customer keys so /account/billing APIs work. */
function unlockBillingSession(token: string, user: unknown, rememberMe: boolean) {
  if (rememberMe) {
    localStorage.setItem(CUSTOMER_TOKEN_KEY, token)
    localStorage.setItem(CUSTOMER_USER_KEY, JSON.stringify(user))
    sessionStorage.removeItem(CUSTOMER_TOKEN_KEY)
    sessionStorage.removeItem(CUSTOMER_USER_KEY)
  } else {
    sessionStorage.setItem(CUSTOMER_TOKEN_KEY, token)
    sessionStorage.setItem(CUSTOMER_USER_KEY, JSON.stringify(user))
    localStorage.removeItem(CUSTOMER_TOKEN_KEY)
    localStorage.removeItem(CUSTOMER_USER_KEY)
  }
}

function planFieldsFromCompany(company: any, meNeedsPlan?: boolean | null) {
  return {
    subscriptionStatus: company?.subscriptionStatus ?? null,
    planTier: company?.planTier ?? null,
    isTrialActive: company?.isTrialActive ?? null,
    trialEndsAt: company?.trialEndsAt ?? null,
    needsPlan: typeof meNeedsPlan === "boolean" ? meNeedsPlan : company?.needsPlan ?? null,
  }
}

/** Company owner / manager sign-in (platform admins also use this). New customers: /account/login · Billing: /account/signin */
function LoginPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [rememberMe, setRememberMe] = useState(false)
  const [mode, setMode] = useState<"login" | "otp" | "forgot" | "reset">("login")
  const [otp, setOtp] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [info, setInfo] = useState("")
  const [resendingOtp, setResendingOtp] = useState(false)

  useEffect(() => {
    const err = searchParams?.get("error")
    const message = searchParams?.get("message")
    if (err === "subscription") {
      setError(
        message ||
          "Your company plan is inactive. Ask the account owner to renew before managers can sign in."
      )
      try {
        localStorage.removeItem("authToken")
        sessionStorage.removeItem("authToken")
      } catch {
        /* ignore */
      }
    }
  }, [searchParams])

  useEffect(() => {
    configureAdminApiClient()
    const token = getAdminToken()
    if (!token || mode !== "login") return
    // Don't auto-bounce when we just kicked a manager for inactive plan
    if (searchParams?.get("error") === "subscription") return

    axios
      .get("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        if (!res.data?.success) return
        const user = res.data.data.user
        const company = res.data.data.company
        const needsPlan =
          typeof res.data.data?.needsPlan === "boolean"
            ? res.data.data.needsPlan
            : typeof company?.needsPlan === "boolean"
              ? company.needsPlan
              : companyNeedsPlan(planFieldsFromCompany(company))

        const nextPath = safeNextPath(searchParams?.get("next"))
        const path =
          nextPath && !needsPlan
            ? nextPath
            : resolvePostLoginPath({
                role: user?.role,
                companyId: user?.companyId || company?.id,
                companyName: company?.name,
                companySlug: company?.slug,
                ...planFieldsFromCompany(company, needsPlan),
              })

        if (String(path).startsWith("/account/billing")) {
          unlockBillingSession(token, user, true)
        }
        if (String(path).startsWith("/login?error=")) {
          localStorage.removeItem("authToken")
          sessionStorage.removeItem("authToken")
        }
        router.push(path)
      })
      .catch(() => {})
  }, [router, mode, searchParams])

  const finishLogin = async (token: string, user: any, company: any) => {
    storeAdminSession(token, user, rememberMe)

    const slug =
      company?.slug ||
      (user.companyId
        ? buildCompanySlug({ id: user.companyId, name: company?.name })
        : null)

    if (company?.id) {
      localStorage.setItem("selectedCompanyId", String(company.id))
    }

    let plan = planFieldsFromCompany(company)
    const hasPlanSignal =
      plan.subscriptionStatus != null ||
      plan.planTier != null ||
      plan.isTrialActive != null ||
      plan.trialEndsAt != null ||
      typeof plan.needsPlan === "boolean"

    if (!hasPlanSignal) {
      try {
        const me = await axios.get("/api/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (me.data?.success) {
          const meCompany = me.data.data?.company
          const meNeeds =
            typeof me.data.data?.needsPlan === "boolean"
              ? me.data.data.needsPlan
              : meCompany?.needsPlan
          plan = planFieldsFromCompany(meCompany || company, meNeeds)
        }
      } catch {
        /* proceed with login company fields */
      }
    }

    const resolved = resolvePostLoginPath({
      role: user.role,
      companyId: user.companyId || company?.id,
      companyName: company?.name,
      companySlug: slug,
      ...plan,
    })

    // Prefer the page they logged out from (same-origin path only)
    const nextPath = safeNextPath(searchParams?.get("next"))
    const path =
      nextPath &&
      !String(resolved).startsWith("/account/billing") &&
      !String(resolved).startsWith("/login?error=")
        ? nextPath
        : resolved

    if (String(path).startsWith("/account/billing")) {
      unlockBillingSession(token, user, rememberMe)
    }

    if (String(path).startsWith("/login?error=")) {
      localStorage.removeItem("authToken")
      sessionStorage.removeItem("authToken")
    }

    window.location.href = path
  }

  const handleRequiresOtp = (payload?: { message?: string; email?: string }) => {
    if (payload?.email) setEmail(payload.email)
    setOtp("")
    setMode("otp")
    setInfo(
      payload?.message ||
        "We emailed a one-time code to verify this sign-in. Enter it below."
    )
    setError("")
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setInfo("")
    setLoading(true)

    try {
      const response = await axios.post("/api/auth/login", {
        email,
        password,
      })

      if (response.data?.requiresOTP) {
        handleRequiresOtp({
          message: response.data.message,
          email: response.data?.data?.email || email,
        })
        return
      }

      if (response.data.success) {
        const { token, user, company } = response.data.data
        await finishLogin(token, user, company)
      } else {
        setError(response.data.message || "Login failed")
      }
    } catch (err: any) {
      if (err.response?.data?.requiresOTP) {
        handleRequiresOtp({
          message: err.response.data.message,
          email: err.response.data?.data?.email || email,
        })
      } else {
        setError(err.response?.data?.message || "An error occurred during login")
      }
    } finally {
      setLoading(false)
    }
  }

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setInfo("")
    setLoading(true)
    try {
      const response = await axios.post("/api/auth/login", {
        email,
        password,
        otp: otp.trim(),
      })

      if (response.data?.requiresOTP && !response.data?.success) {
        setError(response.data.message || "Invalid or expired code")
        setInfo("Check your email for the latest code, or resend below.")
        return
      }

      if (response.data.success) {
        const { token, user, company } = response.data.data
        await finishLogin(token, user, company)
      } else {
        setError(response.data.message || "Could not verify code")
      }
    } catch (err: any) {
      if (err.response?.data?.requiresOTP) {
        setError(err.response.data.message || "Invalid or expired code")
        setInfo("Request a new code if this one expired.")
      } else {
        setError(err.response?.data?.message || "Could not verify code")
      }
    } finally {
      setLoading(false)
    }
  }

  const resendLoginOtp = async () => {
    setResendingOtp(true)
    setError("")
    try {
      // Same login without otp re-triggers email send (existing API contract)
      const response = await axios.post("/api/auth/login", { email, password })
      if (response.data?.requiresOTP || response.data?.success === false) {
        setInfo("A new code was sent to your email.")
        setOtp("")
      } else if (response.data?.success) {
        const { token, user, company } = response.data.data
        await finishLogin(token, user, company)
      }
    } catch (err: any) {
      if (err.response?.data?.requiresOTP) {
        setInfo("A new code was sent to your email.")
        setOtp("")
      } else {
        setError(err.response?.data?.message || "Could not resend code")
      }
    } finally {
      setResendingOtp(false)
    }
  }

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setInfo("")
    setLoading(true)
    try {
      const res = await axios.post("/api/auth/forgot-password", { email })
      if (res.data?.success) {
        setInfo(res.data.message || "Check your email for a reset code.")
        setMode("reset")
      } else {
        setError(res.data?.message || "Could not send reset code")
      }
    } catch (err: any) {
      setError(err.response?.data?.message || "Could not send reset code")
    } finally {
      setLoading(false)
    }
  }

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setInfo("")
    setLoading(true)
    try {
      const res = await axios.post("/api/auth/reset-password", {
        email,
        otp,
        password: newPassword,
      })
      if (res.data?.success) {
        setInfo("Password updated. Sign in with your new password.")
        setPassword("")
        setNewPassword("")
        setOtp("")
        setMode("login")
      } else {
        setError(res.data?.message || "Could not reset password")
      }
    } catch (err: any) {
      setError(err.response?.data?.message || "Could not reset password")
    } finally {
      setLoading(false)
    }
  }

  const formTitle =
    mode === "login"
      ? "Sign in"
      : mode === "otp"
        ? "Enter code"
        : mode === "forgot"
          ? "Reset password"
          : "Set new password"

  const ios = getIosAppStoreUrl()
  const android = getAndroidPlayStoreUrl()

  return (
    <AuthScreen
      brandEyebrow="Operations workspace"
      brandTitle={
        <>
          Run jobs, team
          <br />
          &amp; live GPS.
        </>
      }
      brandBody="Dispatch cleaners, approve hours, and manage your company — the same ops stack your mobile team already uses."
      brandFooter={
        <>
          <ul className="auth-checklist">
            {["Smart assign", "Live tracking", "Payroll & invoices"].map((item) => (
              <li key={item}>
                <i>✓</i>
                {item}
              </li>
            ))}
          </ul>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1, marginTop: 24, border: `1px solid ${AUTH.line}`, background: AUTH.line }}>
            <a href={ios} target="_blank" rel="noreferrer" style={{ ...authGhostBtn, background: AUTH.panel, border: "none", borderRadius: 0 }}>
              App Store
            </a>
            <a href={android} target="_blank" rel="noreferrer" style={{ ...authGhostBtn, background: AUTH.panel, border: "none", borderRadius: 0 }}>
              Google Play
            </a>
          </div>
        </>
      }
      formTitle={formTitle}
      formSubtitle={
        mode === "login"
          ? "Use your work email for the web dashboard and billing."
          : mode === "otp"
            ? `We emailed a code to ${email || "your inbox"}.`
            : mode === "forgot"
              ? "We’ll send a one-time code to reset your password."
              : "Enter the code from your email and choose a new password."
      }
      topLeft={<AuthLink href="/subscribe/startup">Start free trial</AuthLink>}
      topRight={
        <>
          New here? <AuthLink href="/subscribe">Compare plans</AuthLink>
        </>
      }
    >
      <AuthError>{error}</AuthError>
      {info ? (
        <div
          style={{
            padding: "12px 14px",
            border: `1px solid ${AUTH.line}`,
            background: "#ECFDF5",
            color: AUTH.ok,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {info}
        </div>
      ) : null}

      {mode === "login" && (
        <>
          <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
            <label>
              <span style={authLabelStyle}>Email</span>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                style={authInputStyle}
                placeholder="you@company.com"
              />
            </label>
            <label>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={authLabelStyle}>Password</span>
                <button
                  type="button"
                  onClick={() => {
                    setError("")
                    setInfo("")
                    setMode("forgot")
                  }}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: AUTH.accent,
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: "pointer",
                    padding: 0,
                    marginBottom: 6,
                  }}
                >
                  Forgot password?
                </button>
              </div>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                style={authInputStyle}
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: AUTH.inkMid }}>
              <input
                id="remember"
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
              />
              Remember me
            </label>
            <button type="submit" disabled={loading} style={{ ...authPrimaryBtn, opacity: loading ? 0.7 : 1 }}>
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <AuthDivider />
          <GoogleSignInButton portal="admin" next="/login" label="Continue with Google" />
          <p style={{ margin: 0, fontSize: 13, color: AUTH.inkMid, textAlign: "center" }}>
            New here? <AuthLink href="/subscribe/startup">Start free trial</AuthLink>
            {" · "}
            <AuthLink href="/account/login">Create account only</AuthLink>
          </p>
        </>
      )}

      {mode === "otp" && (
        <form onSubmit={handleOtpSubmit} style={{ display: "grid", gap: 12 }}>
          <div
            style={{
              padding: "12px 14px",
              border: `1px solid ${AUTH.line}`,
              background: AUTH.accentSoft,
              color: AUTH.accentInk,
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            Code sent to <strong>{email}</strong>. Expires in about 10 minutes.
          </div>
          <label>
            <span style={authLabelStyle}>One-time code</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\s/g, ""))}
              required
              minLength={4}
              maxLength={8}
              style={{
                ...authInputStyle,
                textAlign: "center",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                fontSize: 24,
                fontWeight: 800,
                letterSpacing: "0.28em",
              }}
            />
          </label>
          <button
            type="submit"
            disabled={loading || otp.trim().length < 4}
            style={{ ...authAccentBtn, opacity: loading || otp.trim().length < 4 ? 0.7 : 1 }}
          >
            {loading ? "Verifying…" : "Verify & continue"}
          </button>
          <button
            type="button"
            disabled={resendingOtp}
            onClick={() => void resendLoginOtp()}
            style={{ ...authGhostBtn, width: "100%" }}
          >
            {resendingOtp ? "Sending…" : "Resend code"}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("login")
              setOtp("")
              setError("")
              setInfo("")
            }}
            style={{ border: "none", background: "transparent", color: AUTH.inkMid, fontWeight: 700, cursor: "pointer" }}
          >
            Back to sign in
          </button>
        </form>
      )}

      {mode === "forgot" && (
        <form onSubmit={handleForgot} style={{ display: "grid", gap: 12 }}>
          <label>
            <span style={authLabelStyle}>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              style={authInputStyle}
            />
          </label>
          <button type="submit" disabled={loading} style={{ ...authAccentBtn, opacity: loading ? 0.7 : 1 }}>
            {loading ? "Sending…" : "Send reset code"}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("login")
              setError("")
              setInfo("")
            }}
            style={{ border: "none", background: "transparent", color: AUTH.inkMid, fontWeight: 700, cursor: "pointer" }}
          >
            Back to sign in
          </button>
        </form>
      )}

      {mode === "reset" && (
        <form onSubmit={handleReset} style={{ display: "grid", gap: 12 }}>
          <label>
            <span style={authLabelStyle}>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required style={authInputStyle} />
          </label>
          <label>
            <span style={authLabelStyle}>Reset code</span>
            <input
              type="text"
              inputMode="numeric"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              required
              style={authInputStyle}
            />
          </label>
          <label>
            <span style={authLabelStyle}>New password</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
              style={authInputStyle}
            />
          </label>
          <button type="submit" disabled={loading} style={{ ...authAccentBtn, opacity: loading ? 0.7 : 1 }}>
            {loading ? "Updating…" : "Update password"}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("login")
              setError("")
              setInfo("")
            }}
            style={{ border: "none", background: "transparent", color: AUTH.inkMid, fontWeight: 700, cursor: "pointer" }}
          >
            Back to sign in
          </button>
        </form>
      )}
    </AuthScreen>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-slate-400">Loading…</div>}>
      <LoginPageInner />
    </Suspense>
  )
}

