"use client"

import { useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import axios from "axios"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"
import {
  clearAdminSession,
  clearCustomerSession,
  getAccountAccessToken,
  getCustomerUser,
  storeAdminSession,
} from "@/lib/customer-account"
import AppDownloadBanner from "@/components/AppDownloadBanner"
import { getAndroidPlayStoreUrl, getIosAppStoreUrl } from "@/lib/app-store-links"
import { ghostBtn } from "@/components/account/accountUi"
import { tx, useTx } from "@/i18n/useTx"

type AccountPage = "billing" | "settings"

const WORKSPACE_ROLES = new Set([
  "OWNER",
  "MANAGER",
  "COMPANY_ADMIN",
  "DEVELOPER",
  "SUPER_ADMIN",
  "ADMIN_UNIQUE",
])

export default function AccountChrome({
  title,
  subtitle,
  active,
  extraActions,
  children,
}: {
  title: string
  subtitle?: string
  active: AccountPage
  extraActions?: ReactNode
  children: ReactNode
}) {
  const tx = useTx()
  const stored = getCustomerUser()
  const [profileImage, setProfileImage] = useState(stored?.profileImage || "")
  const [firstName, setFirstName] = useState(stored?.firstName || "")
  const [lastName, setLastName] = useState(stored?.lastName || "")
  const [email, setEmail] = useState(stored?.email || "")
  const [role, setRole] = useState(String(stored?.role || "").toUpperCase())
  const [openingWorkspace, setOpeningWorkspace] = useState(false)
  const [workspaceError, setWorkspaceError] = useState("")
  const [showMoreActions, setShowMoreActions] = useState(false)

  useEffect(() => {
    const token = getAccountAccessToken()
    if (!token) return
    axios
      .get("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        const user = res.data?.data?.user
        if (!user) return
        setProfileImage(user.profileImage || "")
        setFirstName(user.firstName || "")
        setLastName(user.lastName || "")
        setEmail(user.email || "")
        setRole(String(user.role || "").toUpperCase())
      })
      .catch(() => null)
  }, [])

  const canOpenWorkspace = !role || WORKSPACE_ROLES.has(role)
  const ios = getIosAppStoreUrl()
  const android = getAndroidPlayStoreUrl()

  const openWorkspace = async () => {
    const token = getAccountAccessToken()
    if (!token) {
      window.location.href = "/login"
      return
    }
    try {
      setOpeningWorkspace(true)
      setWorkspaceError("")
      const res = await axios.post(
        "/api/auth/open-workspace",
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (!res.data?.success) {
        setWorkspaceError(res.data?.message || tx("Could not open workspace"))
        return
      }
      const { token: adminToken, user, company, path } = res.data.data
      storeAdminSession(adminToken, user, true, { keepCustomer: true })
      try {
        localStorage.setItem("customerAuthToken", adminToken)
        localStorage.setItem("customerUserData", JSON.stringify(user || {}))
      } catch {
        /* ignore */
      }
      if (company?.id) localStorage.setItem("selectedCompanyId", String(company.id))
      window.location.href = path || "/login"
    } catch (e: any) {
      setWorkspaceError(
        e.response?.data?.message || e.message || tx("Could not open workspace")
      )
    } finally {
      setOpeningWorkspace(false)
    }
  }

  const signOut = async () => {
    clearCustomerSession()
    clearAdminSession()
    try {
      await axios.post("/api/auth/clear-admin-session").catch(() => null)
    } catch {
      /* ignore */
    }
    window.location.href = "/login"
  }

  const initials = `${(firstName || email || "T").slice(0, 1)}${(lastName || "").slice(0, 1)}`.toUpperCase()
  const displayName = [firstName, lastName].filter(Boolean).join(" ") || email || tx("Your account")

  return (
    <main className="account-shell">
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .account-shell {
          min-height: 100vh;
          min-height: 100dvh;
          background:
            radial-gradient(900px 380px at 12% -10%, rgba(245,158,11,0.2), transparent 55%),
            radial-gradient(700px 320px at 100% 0%, rgba(15,39,68,0.09), transparent 50%),
            ${T.canvas};
          font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
          padding: 10px 10px 120px;
          box-sizing: border-box;
        }
        .account-wrap { max-width: 980px; margin: 0 auto; width: 100%; }
        .account-header {
          display: flex;
          flex-direction: column;
          gap: 12px;
          margin-bottom: 12px;
          padding: 14px;
          border-radius: 22px;
          border: 1px solid rgba(255,255,255,0.7);
          background:
            linear-gradient(180deg, rgba(255,255,255,0.98), rgba(252,250,247,0.94));
          box-shadow: 0 18px 40px rgba(15,39,68,0.08);
          backdrop-filter: blur(10px);
        }
        .account-identity {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 0;
        }
        .account-avatar {
          width: 48px;
          height: 48px;
          border-radius: 16px;
          object-fit: cover;
          border: 2px solid rgba(245,158,11,0.35);
          background: linear-gradient(145deg, ${T.amberSoft}, #fff);
          color: ${T.navy};
          display: grid;
          place-items: center;
          font-weight: 800;
          font-size: 15px;
          flex-shrink: 0;
          box-shadow: 0 8px 18px rgba(217,119,6,0.15);
        }
        .account-title {
          font-size: 21px;
          font-weight: 800;
          color: ${T.ink};
          margin: 2px 0 0;
          line-height: 1.15;
          letter-spacing: -0.03em;
        }
        .account-sub {
          margin: 4px 0 0;
          font-size: 12px;
          color: ${T.inkMid};
          word-break: break-word;
        }
        .account-nav {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }
        .account-go {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }
        .account-go-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          min-height: 48px;
          border-radius: 14px;
          padding: 10px 12px;
          font-size: 13px;
          font-weight: 800;
          text-decoration: none;
          border: none;
          cursor: pointer;
          text-align: center;
        }
        .account-go-primary {
          background: linear-gradient(135deg, ${T.amber}, ${T.amberDeep});
          color: ${T.navyDeep};
          box-shadow: 0 10px 22px rgba(217, 119, 6, 0.28);
        }
        .account-go-primary:disabled { opacity: 0.65; cursor: wait; }
        .account-go-secondary {
          background: linear-gradient(135deg, ${T.navyDeep}, ${T.navyMid});
          color: #fff;
          box-shadow: 0 10px 22px rgba(11,30,54,0.18);
        }
        .account-more-toggle {
          border: none;
          background: transparent;
          color: ${T.inkMid};
          font-size: 12px;
          font-weight: 700;
          padding: 4px 0;
          cursor: pointer;
          text-align: left;
        }
        .account-actions {
          display: none;
          flex-wrap: wrap;
          gap: 8px;
        }
        .account-actions.is-open {
          display: flex;
        }
        .account-actions > * {
          flex: 1 1 calc(50% - 4px);
          justify-content: center;
          min-height: 42px;
          border-radius: 12px !important;
        }
        .account-body { display: grid; gap: 12px; }
        .account-desktop-actions { display: none; }
        .account-quick-access {
          margin-bottom: 12px;
          padding: 16px;
          border-radius: 20px;
          border: 1px solid rgba(245,158,11,0.25);
          background:
            radial-gradient(420px 180px at 100% 0%, rgba(245,158,11,0.22), transparent 55%),
            linear-gradient(145deg, ${T.navyDeep}, ${T.navyMid});
          color: #fff;
          box-shadow: 0 16px 36px rgba(11,30,54,0.18);
          position: relative;
          overflow: hidden;
        }
        .account-quick-access::after {
          content: "";
          position: absolute;
          width: 140px;
          height: 140px;
          right: -30px;
          bottom: -40px;
          border-radius: 40%;
          border: 1px solid rgba(245,158,11,0.28);
          pointer-events: none;
        }
        @media (min-width: 720px) {
          .account-shell { padding: 28px 16px 120px; }
          .account-header {
            flex-direction: row;
            align-items: flex-start;
            justify-content: space-between;
            gap: 14px;
            padding: 16px 18px;
            border-radius: 22px;
            margin-bottom: 18px;
          }
          .account-title { font-size: 26px; }
          .account-avatar { width: 56px; height: 56px; font-size: 16px; }
          .account-go { display: none; }
          .account-more-toggle { display: none; }
          .account-actions { display: none !important; }
          .account-quick-access { display: none; }
          .account-desktop-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            width: auto;
          }
          .account-desktop-actions > * { flex: 0 0 auto; border-radius: 12px !important; }
          .account-nav { margin-top: 10px; }
        }
      `,
        }}
      />
      <div className="account-wrap">
        <header className="account-header">
          <div style={{ minWidth: 0, flex: "1 1 240px" }}>
            <div className="account-identity">
              <Link href="/account/settings" aria-label={tx("Open settings")} style={{ textDecoration: "none" }}>
                {profileImage ? (
                  <img src={profileImage} alt="" className="account-avatar" />
                ) : (
                  <span className="account-avatar">{initials}</span>
                )}
              </Link>
              <div style={{ minWidth: 0 }}>
                <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: 1.5, color: T.amberDeep, margin: 0 }}>
                  {tx("TIDYFLOW ACCOUNT")}
                </p>
                <h1 className="account-title">{title}</h1>
                <p className="account-sub">{subtitle || displayName}</p>
              </div>
            </div>
            <nav className="account-nav">
              <NavLink href="/account/billing" label={tx("Billing")} current={active === "billing"} />
              <NavLink href="/account/settings" label={tx("Settings")} current={active === "settings"} />
            </nav>
            {workspaceError ? (
              <p style={{ margin: "10px 0 0", color: "#b91c1c", fontSize: 12, fontWeight: 600 }}>
                {workspaceError}
              </p>
            ) : null}
          </div>

          {/* Mobile: two clear destinations */}
          <div className="account-go">
            {canOpenWorkspace ? (
              <button
                type="button"
                className="account-go-btn account-go-primary"
                disabled={openingWorkspace}
                onClick={openWorkspace}
              >
                {openingWorkspace ? tx("Opening…") : tx("Web dashboard")}
              </button>
            ) : (
              <Link href="/login" className="account-go-btn account-go-primary">
                {tx("Web dashboard")}
              </Link>
            )}
            <a
              href={ios || android}
              target="_blank"
              rel="noreferrer"
              className="account-go-btn account-go-secondary"
              onClick={(e) => {
                // Prefer letting user pick via sticky banner if both exist
                if (ios && android) {
                  e.preventDefault()
                  const el = document.getElementById("account-get-app")
                  el?.scrollIntoView({ behavior: "smooth", block: "center" })
                }
              }}
            >
              {tx("Get mobile app")}
            </a>
          </div>

          <button
            type="button"
            className="account-more-toggle"
            onClick={() => setShowMoreActions((v) => !v)}
          >
            {showMoreActions ? tx("Hide more actions ▲") : tx("More actions · payment, refresh, sign out ▼")}
          </button>

          <div className={`account-actions${showMoreActions ? " is-open" : ""}`}>
            {extraActions}
            <button type="button" onClick={signOut} style={ghostBtn}>
              {tx("Sign out")}
            </button>
          </div>

          {/* Desktop actions stay in the header */}
          <div className="account-desktop-actions">
            {canOpenWorkspace && (
              <button
                type="button"
                className="account-go-btn account-go-primary"
                style={{ minHeight: 42, padding: "10px 14px" }}
                disabled={openingWorkspace}
                onClick={openWorkspace}
              >
                {openingWorkspace ? tx("Opening…") : tx("Open web app")}
              </button>
            )}
            {extraActions}
            <button type="button" onClick={signOut} style={ghostBtn}>
              {tx("Sign out")}
            </button>
          </div>
        </header>

        <div id="account-get-app" className="account-quick-access">
          <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: 1.2, color: T.amber, position: "relative", zIndex: 1 }}>
            {tx("QUICK ACCESS")}
          </p>
          <p style={{ margin: "6px 0 12px", fontSize: 15, fontWeight: 800, lineHeight: 1.3, position: "relative", zIndex: 1 }}>
            {tx("Open the web dashboard or get the mobile app")}
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, position: "relative", zIndex: 1 }}>
            <a
              href={ios}
              target="_blank"
              rel="noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: 44,
                borderRadius: 12,
                background: "rgba(255,255,255,0.12)",
                border: "1px solid rgba(255,255,255,0.22)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 13,
                textDecoration: "none",
              }}
            >
              {tx("App Store")}
            </a>
            <a
              href={android}
              target="_blank"
              rel="noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: 44,
                borderRadius: 12,
                background: "rgba(255,255,255,0.12)",
                border: "1px solid rgba(255,255,255,0.22)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 13,
                textDecoration: "none",
              }}
            >
              {tx("Google Play")}
            </a>
          </div>
        </div>

        <div className="account-body">{children}</div>
      </div>
      <AppDownloadBanner variant="sticky" />
    </main>
  )
}

function NavLink({ href, label, current }: { href: string; label: string; current: boolean }) {
  return (
    <Link
      href={href}
      style={{
        textDecoration: "none",
        fontSize: 13,
        fontWeight: 700,
        padding: "7px 12px",
        borderRadius: 999,
        border: `1px solid ${current ? T.navy : T.border}`,
        background: current ? T.navy : T.surface,
        color: current ? "#fff" : T.inkMid,
      }}
    >
      {label}
    </Link>
  )
}
