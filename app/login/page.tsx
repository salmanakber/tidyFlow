"use client"

import { Suspense, useState, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import axios from "axios"
import Link from "next/link"
import GoogleSignInButton from "@/components/GoogleSignInButton"
import AuthSplitShell, {
  AuthLink,
  authAlertError,
  authAlertInfo,
  authFieldLabel,
  authInputClass,
  authPrimaryBtn,
} from "@/components/auth/AuthSplitShell"
import { configureAdminApiClient } from "@/lib/admin-api-client"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"
import {
  CUSTOMER_TOKEN_KEY,
  CUSTOMER_USER_KEY,
  getAdminToken,
  storeAdminSession,
} from "@/lib/customer-account"
import { companyNeedsPlan, resolvePostLoginPath } from "@/lib/post-login-path"
import { buildCompanySlug } from "@/lib/company-slug"
import { isDesktopApp } from "@/lib/desktop"
import LanguageSwitcher from "@/components/i18n/LanguageSwitcher"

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
  // Desktop app must persist session across quit/relaunch (localStorage).
  const [rememberMe, setRememberMe] = useState(true)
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
    // Always persist on desktop so quitting the app does not clear the session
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

  const modeCopy =
    mode === "login"
      ? { title: "Sign in to workspace", subtitle: "Company owners and managers — same account as the mobile app." }
      : mode === "otp"
        ? { title: "Enter verification code", subtitle: "We emailed a one-time code to confirm this sign-in." }
        : mode === "forgot"
          ? { title: "Reset your password", subtitle: "We'll send a one-time code to your work email." }
          : { title: "Choose a new password", subtitle: "Enter the code from your email, then set a new password." }

  return (
    <AuthSplitShell
      kicker="OPERATIONS WORKSPACE"
      title="Run jobs, team & live GPS in one place."
      subtitle="Dispatch cleaners, approve hours, and manage your company — the same ops stack your mobile team already uses."
      highlights={["Smart assign", "Live GPS tracking", "Payroll & invoices"]}
      topLeft={<AuthLink href="/subscribe">← Compare plans</AuthLink>}
      topRight={
        <span className="inline-flex items-center gap-3">
          <LanguageSwitcher compact />
          <span>
            New here? <AuthLink href="/subscribe/startup">Start free trial</AuthLink>
          </span>
        </span>
      }
      formTitle={modeCopy.title}
      formSubtitle={modeCopy.subtitle}
    >
      {error ? <div style={authAlertError}>{error}</div> : null}
      {info ? <div style={authAlertInfo}>{info}</div> : null}

      {mode === "login" && (
        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
          <div>
            <label style={authFieldLabel} htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className={authInputClass}
              placeholder="you@company.com"
            />
          </div>

          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <label style={{ ...authFieldLabel, marginBottom: 5 }} htmlFor="password">
                Password
              </label>
              <button
                type="button"
                onClick={() => {
                  setError("")
                  setInfo("")
                  setMode("forgot")
                }}
                style={{
                  border: "none",
                  background: "none",
                  padding: 0,
                  fontSize: 11,
                  fontWeight: 800,
                  color: T.amberDeep,
                  cursor: "pointer",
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
              className={authInputClass}
              placeholder="Enter your password"
            />
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.inkMid }}>
            <input
              id="remember"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            Remember me
          </label>

          <button
            type="submit"
            disabled={loading}
            style={{ ...authPrimaryBtn, opacity: loading ? 0.7 : 1, color: "#fff", background: T.amberDeep }}
          >
            {loading ? "Signing in…" : "Sign in to workspace"}
          </button>
        </form>
      )}

      {mode === "otp" && (
        <form onSubmit={handleOtpSubmit} style={{ display: "grid", gap: 12 }}>
          <div
            style={{
              borderRadius: 12,
              border: `1px solid ${T.border}`,
              background: T.amberSoft,
              padding: "10px 12px",
              fontSize: 13,
              color: T.navyDeep,
            }}
          >
            Code sent to <strong>{email}</strong>. It expires in about 10 minutes.
          </div>
          <div>
            <label style={authFieldLabel}>One-time code</label>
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
              className={authInputClass}
              style={{ textAlign: "center", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 22, letterSpacing: "0.35em", fontWeight: 800 }}
              placeholder="••••••"
            />
          </div>
          <button
            type="submit"
            disabled={loading || otp.trim().length < 4}
            style={{
              ...authPrimaryBtn,
              opacity: loading || otp.trim().length < 4 ? 0.7 : 1,
              color: "#fff",
              background: T.amberDeep,
            }}
          >
            {loading ? "Verifying…" : "Verify & continue"}
          </button>
          <div style={{ display: "grid", gap: 8, textAlign: "center", fontSize: 13 }}>
            <button
              type="button"
              disabled={resendingOtp}
              onClick={() => void resendLoginOtp()}
              style={{ border: "none", background: "none", fontWeight: 700, color: T.amberDeep, cursor: "pointer" }}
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
              style={{ border: "none", background: "none", fontWeight: 700, color: T.inkMid, cursor: "pointer" }}
            >
              Back to sign in
            </button>
          </div>
        </form>
      )}

      {mode === "forgot" && (
        <form onSubmit={handleForgot} style={{ display: "grid", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 13, color: T.inkMid, lineHeight: 1.45 }}>
            Enter your work email and we&apos;ll send a one-time code to reset your password.
          </p>
          <div>
            <label style={authFieldLabel}>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className={authInputClass}
              placeholder="you@company.com"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            style={{ ...authPrimaryBtn, opacity: loading ? 0.7 : 1, color: "#fff", background: T.amberDeep }}
          >
            {loading ? "Sending…" : "Send reset code"}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("login")
              setError("")
              setInfo("")
            }}
            style={{ border: "none", background: "none", fontWeight: 700, color: T.inkMid, cursor: "pointer", fontSize: 13 }}
          >
            Back to sign in
          </button>
        </form>
      )}

      {mode === "reset" && (
        <form onSubmit={handleReset} style={{ display: "grid", gap: 12 }}>
          <div>
            <label style={authFieldLabel}>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className={authInputClass}
            />
          </div>
          <div>
            <label style={authFieldLabel}>Reset code</label>
            <input
              type="text"
              inputMode="numeric"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              required
              className={authInputClass}
              placeholder="6-digit code"
            />
          </div>
          <div>
            <label style={authFieldLabel}>New password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
              className={authInputClass}
              placeholder="At least 8 characters"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            style={{ ...authPrimaryBtn, opacity: loading ? 0.7 : 1, color: "#fff", background: T.amberDeep }}
          >
            {loading ? "Updating…" : "Update password"}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("login")
              setError("")
              setInfo("")
            }}
            style={{ border: "none", background: "none", fontWeight: 700, color: T.inkMid, cursor: "pointer", fontSize: 13 }}
          >
            Back to sign in
          </button>
        </form>
      )}

      {mode === "login" && (
        <>
          <div className="auth-split__divider">
            <span />
            or
            <span />
          </div>
          <GoogleSignInButton portal="admin" next="/login" label="Continue with Google" />
          <p style={{ margin: 0, textAlign: "center", fontSize: 12, color: T.inkMid }}>
            Or{" "}
            <Link href="/subscribe" style={{ color: T.ink, fontWeight: 700, textDecoration: "none" }}>
              compare plans
            </Link>
            {" · "}
            <Link href="/account/login" style={{ color: T.ink, fontWeight: 700, textDecoration: "none" }}>
              create account only
            </Link>
          </p>
        </>
      )}
    </AuthSplitShell>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-slate-400">Loading…</div>}>
      <LoginPageInner />
    </Suspense>
  )
}

