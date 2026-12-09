"use client"

import { useEffect, useState, type CSSProperties } from "react"
import Link from "next/link"
import axios from "axios"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"
import GoogleSignInButton from "@/components/GoogleSignInButton"
import { getCustomerToken, storeCustomerSession, clearAdminSession } from "@/lib/customer-account"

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
    <main style={shell}>
      <style>{`
        .al-shell { width: 100%; max-width: 960px; }
        .al-card {
          display: grid;
          grid-template-columns: 1fr;
          background: #fff;
          border: 1px solid ${T.border};
          border-radius: 22px;
          overflow: hidden;
          box-shadow: 0 24px 60px rgba(11,30,54,0.10);
        }
        .al-side {
          background: linear-gradient(160deg, ${T.navyDeep} 0%, ${T.navyMid || T.navy} 100%);
          color: #fff;
          padding: 16px 18px;
        }
        .al-form {
          padding: 18px 18px 20px;
        }
        .al-split {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .al-input {
          width: 100%;
          box-sizing: border-box;
          border: 1px solid ${T.border};
          border-radius: 10px;
          padding: 10px 12px;
          font-size: 14px;
          color: ${T.ink};
          outline: none;
          background: #fff;
        }
        .al-input:focus {
          border-color: ${T.amberDeep};
          box-shadow: 0 0 0 3px ${T.amberSoft};
        }
        .al-side-desktop { display: none; }
        .al-side-mobile {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        @media (min-width: 860px) {
          .al-card {
            grid-template-columns: 0.95fr 1.15fr;
            min-height: min(620px, calc(100vh - 48px));
          }
          .al-side {
            padding: 28px 26px;
            display: flex;
            flex-direction: column;
          }
          .al-form {
            padding: 26px 28px;
            display: flex;
            flex-direction: column;
            justify-content: center;
          }
          .al-side-desktop { display: block; }
          .al-side-mobile { display: none; }
        }
      `}</style>

      <div className="al-shell">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 10 }}>
          <Link href="/subscribe" style={{ color: T.navy, fontWeight: 800, fontSize: 13, textDecoration: "none" }}>
            ← Compare plans
          </Link>
          <p style={{ margin: 0, fontSize: 13, color: T.inkMid }}>
            Already have an account?{" "}
            <Link href="/login" style={{ color: T.navy, fontWeight: 800, textDecoration: "none" }}>
              Sign in
            </Link>
          </p>
        </div>

        <div className="al-card">
          <aside className="al-side">
            <div className="al-side-mobile">
              <div>
                <p style={{ margin: 0, color: T.amber, fontSize: 10, fontWeight: 800, letterSpacing: 1.1 }}>
                  TIDYFLOW
                </p>
                <p style={{ margin: "4px 0 0", fontSize: 18, fontWeight: 800 }}>Create account</p>
              </div>
              <Link
                href="/subscribe/startup"
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  color: T.navyDeep,
                  background: T.amber,
                  borderRadius: 999,
                  padding: "8px 12px",
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                }}
              >
                Start trial →
              </Link>
            </div>

            <div className="al-side-desktop">
              <p style={{ margin: 0, color: T.amber, fontSize: 11, fontWeight: 800, letterSpacing: 1.2 }}>
                TIDYFLOW ACCOUNT
              </p>
              <h1 style={{ margin: "12px 0 0", fontSize: 32, fontWeight: 800, letterSpacing: -0.9, lineHeight: 1.15 }}>
                Create your ops account
              </h1>
              <p style={{ margin: "12px 0 0", fontSize: 14, lineHeight: 1.5, color: "rgba(255,255,255,0.78)" }}>
                Prefer a free trial with a plan included? Start with Startup in one step.
              </p>

              <Link
                href="/subscribe/startup"
                style={{
                  display: "inline-flex",
                  marginTop: 20,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  padding: "12px 16px",
                  borderRadius: 12,
                  background: T.amber,
                  color: T.navyDeep,
                  fontWeight: 800,
                  fontSize: 14,
                  textDecoration: "none",
                  boxShadow: "0 10px 24px rgba(217,119,6,0.28)",
                  width: "fit-content",
                }}
              >
                Start Startup free trial →
              </Link>

              <ul
                style={{
                  listStyle: "none",
                  padding: 0,
                  margin: "28px 0 0",
                  display: "grid",
                  gap: 10,
                }}
              >
                {[
                  "Same login for web and mobile app",
                  "Pick a plan anytime from billing",
                  "Google sign-up supported",
                ].map((item) => (
                  <li
                    key={item}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      fontSize: 13,
                      fontWeight: 600,
                      color: "rgba(255,255,255,0.88)",
                    }}
                  >
                    <span
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 999,
                        background: "rgba(245,158,11,0.22)",
                        color: T.amber,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 11,
                        flexShrink: 0,
                      }}
                    >
                      ✓
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </aside>

          <section className="al-form">
            <div style={{ display: "grid", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: T.ink, letterSpacing: "-0.02em" }}>
                  Sign up without a plan
                </h2>
                <p style={{ margin: "6px 0 0", fontSize: 13, color: T.inkMid, lineHeight: 1.4 }}>
                  Then choose Startup, Standard, or Premium when you&apos;re ready.
                </p>
              </div>

              {error && (
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: "#FEF2F2",
                    border: "1px solid #FECACA",
                    color: "#991B1B",
                    fontSize: 13,
                  }}
                >
                  {error}
                </div>
              )}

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

              <GoogleSignInButton
                portal="customer"
                next="/account/billing"
                label="Sign up with Google"
              />

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  color: T.inkFaint,
                  fontSize: 12,
                }}
              >
                <span style={{ flex: 1, height: 1, background: T.border }} />
                or email
                <span style={{ flex: 1, height: 1, background: T.border }} />
              </div>

              <form onSubmit={handleSubmit} style={{ display: "grid", gap: 10 }}>
                <div className="al-split">
                  <div>
                    <label style={labelStyle}>First name</label>
                    <input
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="al-input"
                      placeholder="Alex"
                      autoComplete="given-name"
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Last name</label>
                    <input
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="al-input"
                      placeholder="Rivera"
                      autoComplete="family-name"
                    />
                  </div>
                </div>

                <div>
                  <label style={labelStyle}>
                    Company <span style={{ fontWeight: 500, color: T.inkFaint }}>(optional)</span>
                  </label>
                  <input
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="al-input"
                    placeholder="Your cleaning company"
                    autoComplete="organization"
                  />
                </div>

                <div>
                  <label style={labelStyle}>Work email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="al-input"
                    placeholder="you@company.com"
                    autoComplete="email"
                  />
                </div>

                <div>
                  <label style={labelStyle}>Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="al-input"
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                  />
                </div>

                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 13,
                    color: T.inkMid,
                  }}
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
                    border: "none",
                    borderRadius: 12,
                    padding: "12px 16px",
                    background: T.amberDeep,
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 14,
                    cursor: loading ? "not-allowed" : "pointer",
                    opacity: loading ? 0.7 : 1,
                    boxShadow: "0 10px 24px rgba(217,119,6,0.28)",
                  }}
                >
                  {loading ? "Creating account…" : "Create account"}
                </button>
              </form>
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}

const shell: CSSProperties = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: `
    radial-gradient(720px 360px at 12% -8%, ${T.amberGlow || T.amberSoft}, transparent 55%),
    radial-gradient(640px 400px at 100% 100%, rgba(11,30,54,0.08), transparent 50%),
    ${T.canvas}
  `,
  fontFamily:
    "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif",
  padding: "16px 14px",
  boxSizing: "border-box",
}

const labelStyle: CSSProperties = {
  display: "block",
  fontSize: 11,
  fontWeight: 800,
  color: T.inkMid,
  marginBottom: 4,
}
