"use client"

import { Suspense, useRef, useState, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import axios from "axios"
import Link from "next/link"
import GoogleSignInButton from "@/components/GoogleSignInButton"
import LoginLanguageMenu from "@/components/auth/LoginLanguageMenu"
import LoginShowcase from "@/components/auth/LoginShowcase"
import { configureAdminApiClient } from "@/lib/admin-api-client"
import {
  CUSTOMER_TOKEN_KEY,
  CUSTOMER_USER_KEY,
  getAdminToken,
  storeAdminSession,
} from "@/lib/customer-account"
import { companyNeedsPlan, resolvePostLoginPath } from "@/lib/post-login-path"
import { buildCompanySlug } from "@/lib/company-slug"
import { isDesktopApp } from "@/lib/desktop"
import "./login.css"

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

function BrandMark() {
  return (
    <svg width="34" height="34" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <rect width="100" height="100" rx="22" fill="#23395D" />
      <path d="M22 23H76V26C76 33.732 69.732 40 62 40H22V23Z" fill="#FFB800" />
      <rect x="41" y="38" width="12" height="10" fill="#FFB800" />
      <path d="M41 58H53V77C53 78.6569 51.6569 80 50 80H44C42.3431 80 41 78.6569 41 77V58Z" fill="#FFB800" />
      <path d="M68 49H39C31 49 25 55.5 25 65C25 69.5 26 73 27 74.5C30 68 35 58 43 57H68C67.2 54.5 67.2 51.5 68 49Z" fill="#FFFFFF" />
      <circle cx="76" cy="53" r="6.5" fill="#FFB800" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg className="btn-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  )
}

function MailIcon() {
  return (
    <svg className="input-lead" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  )
}

function LockIcon() {
  return (
    <svg className="input-lead" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  )
}

/** Company owner / manager sign-in (platform admins also use this). New customers: /account/login · Billing: /account/signin */
function LoginPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const cardRef = useRef<HTMLDivElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [rememberMe, setRememberMe] = useState(true)
  const [mode, setMode] = useState<"login" | "otp" | "forgot" | "reset">("login")
  const [otp, setOtp] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [info, setInfo] = useState("")
  const [resendingOtp, setResendingOtp] = useState(false)

  const shakeCard = () => {
    const card = cardRef.current
    if (!card) return
    card.classList.remove("shake")
    void card.offsetWidth
    card.classList.add("shake")
  }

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
    const persist = rememberMe || isDesktopApp()
    storeAdminSession(token, user, persist)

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
    const emailEmpty = !email.trim()
    const pwEmpty = !password.trim()
    if (emailEmpty || pwEmpty) {
      shakeCard()
      ;(emailEmpty ? emailRef.current : passwordRef.current)?.focus()
      return
    }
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
    if (!email.trim()) {
      shakeCard()
      emailRef.current?.focus()
      return
    }
    setError("")
    setInfo("")
    setLoading(true)
    try {
      const res = await axios.post("/api/auth/forgot-password", { email })
      if (res.data?.success) {
        setInfo(res.data.message || "Check your email for a reset code.")
        setOtp("")
        setNewPassword("")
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

  const goLogin = () => {
    setMode("login")
    setOtp("")
    setError("")
    setInfo("")
  }

  return (
    <main className="tf-login">
      <div className="layout">
        <section className="auth-side">
          <header className="topbar">
            <Link href="/" className="brand-link" aria-label="Tidyflow Home">
              <BrandMark />
              <span className="brand-title">Tidyflow</span>
            </Link>
            <div className="topbar-controls">
              <Link href="/subscribe" className="btn-plans" aria-label="Compare plans">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
                </svg>
                <span>Compare plans</span>
              </Link>
              <LoginLanguageMenu />
            </div>
          </header>

          <div className="auth-card" ref={cardRef}>
            {error ? <div className="alert alert-error">{error}</div> : null}
            {info && mode !== "reset" ? <div className="alert alert-info">{info}</div> : null}

            {mode === "login" ? (
              <div className="view-panel">
                <div className="card-badge">
                  <span className="card-badge-dot" />
                  <span>Operations Workspace</span>
                </div>
                <h1 className="card-title">Sign in to Tidyflow</h1>
                <p className="card-desc">Owners &amp; managers — same account as your mobile app.</p>

                <form onSubmit={handleSubmit} noValidate>
                  <div className="field">
                    <div className="field-top">
                      <label htmlFor="email" className="field-label">Work email</label>
                    </div>
                    <div className="input-wrap">
                      <input
                        ref={emailRef}
                        type="email"
                        id="email"
                        className="input-box no-trail"
                        placeholder="name@company.com"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                      />
                      <MailIcon />
                    </div>
                  </div>

                  <div className="field">
                    <div className="field-top">
                      <label htmlFor="password" className="field-label">Password</label>
                      <button
                        type="button"
                        className="link-inline"
                        onClick={() => {
                          setError("")
                          setInfo("")
                          setMode("forgot")
                        }}
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="input-wrap">
                      <input
                        ref={passwordRef}
                        type={showPassword ? "text" : "password"}
                        id="password"
                        className="input-box"
                        placeholder="Enter your password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                      />
                      <LockIcon />
                      <button
                        type="button"
                        className="eye-toggle"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPassword((value) => !value)}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                          {showPassword ? (
                            <>
                              <path d="M3 3l18 18" />
                              <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                              <path d="M9.9 5.1A10.8 10.8 0 0 1 12 5c5 0 9.3 3.1 11 7.5a11.7 11.7 0 0 1-4 5.1" />
                              <path d="M6.1 6.1A11.6 11.6 0 0 0 1 12.5C2.7 16.9 7 20 12 20a10.8 10.8 0 0 0 4.1-.8" />
                            </>
                          ) : (
                            <>
                              <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
                              <circle cx="12" cy="12" r="3" />
                            </>
                          )}
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div className="options-row">
                    <label className="check-label">
                      <input
                        type="checkbox"
                        className="check-box"
                        checked={rememberMe}
                        onChange={(event) => setRememberMe(event.target.checked)}
                      />
                      <span>Remember me</span>
                    </label>
                  </div>

                  <button type="submit" className={`btn-logo-amber${loading ? " is-loading" : ""}`} disabled={loading}>
                    <span className="btn-content">
                      <span className="spinner" aria-hidden="true" />
                      <span>{loading ? "Signing in..." : "Sign in to workspace"}</span>
                      <ArrowIcon />
                    </span>
                  </button>
                </form>

                <div className="divider">or</div>
                <GoogleSignInButton portal="admin" next="/login" label="Continue with Google" className="btn-google" />
              </div>
            ) : null}

            {mode === "otp" ? (
              <div className="view-panel">
                <button type="button" className="back-btn" onClick={goLogin}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                  <span>Back to sign in</span>
                </button>
                <div className="card-badge">
                  <span className="card-badge-dot" />
                  <span>Secure sign-in</span>
                </div>
                <h1 className="card-title">Enter verification code</h1>
                <p className="card-desc">We emailed a one-time code to confirm this sign-in. It expires in about 10 minutes.</p>
                <form onSubmit={handleOtpSubmit} noValidate>
                  <div className="field">
                    <div className="field-top">
                      <label htmlFor="otp" className="field-label">One-time code</label>
                    </div>
                    <div className="input-wrap">
                      <input
                        id="otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        autoFocus
                        className="input-box otp no-trail"
                        value={otp}
                        onChange={(event) => setOtp(event.target.value.replace(/\s/g, ""))}
                        required
                        minLength={4}
                        maxLength={8}
                        placeholder="••••••"
                      />
                    </div>
                  </div>
                  <button type="submit" className={`btn-logo-amber${loading ? " is-loading" : ""}`} disabled={loading || otp.trim().length < 4}>
                    <span className="btn-content">
                      <span className="spinner" aria-hidden="true" />
                      <span>{loading ? "Verifying..." : "Verify & continue"}</span>
                      <ArrowIcon />
                    </span>
                  </button>
                </form>
                <div className="center-actions">
                  <button type="button" className="link-inline" disabled={resendingOtp} onClick={() => void resendLoginOtp()}>
                    {resendingOtp ? "Sending…" : "Resend code"}
                  </button>
                </div>
              </div>
            ) : null}

            {mode === "forgot" ? (
              <div className="view-panel">
                <button type="button" className="back-btn" onClick={goLogin}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                  <span>Back to sign in</span>
                </button>
                <div className="card-badge">
                  <span className="card-badge-dot" />
                  <span>Account Recovery</span>
                </div>
                <h2 className="card-title">Reset your password</h2>
                <p className="card-desc">Enter the email linked to your Tidyflow workspace and we’ll send a reset code.</p>
                <form onSubmit={handleForgot} noValidate>
                  <div className="field">
                    <div className="field-top">
                      <label htmlFor="resetEmail" className="field-label">Work email</label>
                    </div>
                    <div className="input-wrap">
                      <input
                        ref={emailRef}
                        type="email"
                        id="resetEmail"
                        className="input-box no-trail"
                        placeholder="name@company.com"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                      />
                      <MailIcon />
                    </div>
                  </div>
                  <button type="submit" className={`btn-logo-amber${loading ? " is-loading" : ""}`} disabled={loading}>
                    <span className="btn-content">
                      <span className="spinner" aria-hidden="true" />
                      <span>{loading ? "Sending reset code..." : "Send reset code"}</span>
                      <ArrowIcon />
                    </span>
                  </button>
                </form>
              </div>
            ) : null}

            {mode === "reset" ? (
              <div className="view-panel">
                <button type="button" className="back-btn" onClick={goLogin}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                  <span>Back to sign in</span>
                </button>
                <div className="card-badge">
                  <span className="card-badge-dot" />
                  <span>Account Recovery</span>
                </div>
                <h2 className="card-title">Choose a new password</h2>
                <p className="card-desc">Enter the code from your email, then set a new password.</p>
                <div className="reset-success-box">
                  <div className="reset-success-icon">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </div>
                  <div className="reset-success-text">
                    <h3>Reset code sent</h3>
                    <p>Check <strong>{email || "your inbox"}</strong> for the code to set a new password.</p>
                  </div>
                </div>
                <form onSubmit={handleReset} noValidate>
                  <div className="field">
                    <div className="field-top">
                      <label htmlFor="resetCode" className="field-label">Reset code</label>
                    </div>
                    <div className="input-wrap">
                      <input
                        id="resetCode"
                        type="text"
                        inputMode="numeric"
                        className="input-box no-trail"
                        value={otp}
                        onChange={(event) => setOtp(event.target.value)}
                        required
                        placeholder="6-digit code"
                      />
                    </div>
                  </div>
                  <div className="field">
                    <div className="field-top">
                      <label htmlFor="newPassword" className="field-label">New password</label>
                    </div>
                    <div className="input-wrap">
                      <input
                        id="newPassword"
                        type={showNewPassword ? "text" : "password"}
                        className="input-box"
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        required
                        minLength={8}
                        placeholder="At least 8 characters"
                        autoComplete="new-password"
                      />
                      <LockIcon />
                      <button
                        type="button"
                        className="eye-toggle"
                        aria-label={showNewPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowNewPassword((value) => !value)}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  <button type="submit" className={`btn-logo-amber${loading ? " is-loading" : ""}`} disabled={loading}>
                    <span className="btn-content">
                      <span className="spinner" aria-hidden="true" />
                      <span>{loading ? "Updating..." : "Update password"}</span>
                      <ArrowIcon />
                    </span>
                  </button>
                </form>
              </div>
            ) : null}
          </div>

          <div className="signup-strip">
            <div className="signup-copy">
              <span className="signup-heading">New to Tidyflow?</span>
              <span className="signup-sub">14-day free trial · No card needed</span>
            </div>
            <div className="signup-actions">
              <Link href="/account/login" className="btn-create">Create account</Link>
              <Link href="/subscribe/startup" className="btn-trial">Start free trial <span>→</span></Link>
            </div>
          </div>
        </section>

        <LoginShowcase />
      </div>
    </main>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="tf-login" style={{ display: "grid", placeItems: "center", minHeight: "100vh" }}>Loading…</div>}>
      <LoginPageInner />
    </Suspense>
  )
}
