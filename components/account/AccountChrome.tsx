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
import { getAndroidPlayStoreUrl, getIosAppStoreUrl } from "@/lib/app-store-links"
import { ghostBtn } from "@/components/account/accountUi"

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
        setWorkspaceError(res.data?.message || "Could not open workspace")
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
        e.response?.data?.message || e.message || "Could not open workspace"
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

  const displayName = [firstName, lastName].filter(Boolean).join(" ") || email || "Your account"
  const headerSub = subtitle || displayName

  return (
    <main className="tf-account">
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .tf-account {
          min-height: 100vh;
          min-height: 100dvh;
          background: ${T.canvas};
          font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
          color: ${T.ink};
          display: flex;
          flex-direction: column;
        }
        .tf-account-bar {
          background: linear-gradient(165deg, ${T.navyDeep} 0%, ${T.navy} 55%, ${T.navyMid} 100%);
          border-bottom: 3px solid ${T.amber};
          padding: 16px 18px 0;
        }
        .tf-account-bar-top {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
          padding-bottom: 14px;
        }
        .tf-account-brand {
          display: flex;
          align-items: flex-start;
          gap: 14px;
          min-width: 0;
        }
        .tf-account-brand img {
          width: 44px;
          height: 44px;
          object-fit: contain;
          background: rgba(255,255,255,0.08);
          border: 1px solid rgba(245,158,11,0.35);
          padding: 4px;
          flex-shrink: 0;
        }
        .tf-account-title {
          margin: 4px 0 0;
          font-size: clamp(20px, 4vw, 26px);
          font-weight: 900;
          letter-spacing: -0.03em;
          color: #fff;
          line-height: 1.15;
        }
        .tf-account-sub {
          margin: 6px 0 0;
          font-size: 13px;
          color: rgba(255,255,255,0.72);
          word-break: break-word;
        }
        .tf-account-eyebrow {
          margin: 0;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          color: ${T.amber};
        }
        .tf-account-wordmark {
          margin: 0;
          font-size: 15px;
          font-weight: 900;
          color: #fff;
        }
        .tf-account-wordmark span { color: ${T.amber}; }
        .tf-account-nav {
          display: flex;
          gap: 0;
          border-top: 1px solid rgba(255,255,255,0.12);
        }
        .tf-account-nav a {
          flex: 1;
          text-align: center;
          padding: 12px 10px;
          font-size: 13px;
          font-weight: 800;
          color: rgba(255,255,255,0.65);
          text-decoration: none;
          border-bottom: 3px solid transparent;
        }
        .tf-account-nav a.is-active {
          color: #fff;
          border-bottom-color: ${T.amber};
        }
        .tf-account-go {
          display: grid;
          grid-template-columns: 1fr;
          gap: 1px;
          background: ${T.border};
          border-bottom: 1px solid ${T.border};
        }
        @media (min-width: 600px) {
          .tf-account-go {
            grid-template-columns: 1fr 1fr 1fr;
          }
        }
        .tf-account-go-cell {
          background: #fff;
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 52px;
          padding: 10px 14px;
          font-size: 13px;
          font-weight: 800;
          text-decoration: none;
          border: none;
          cursor: pointer;
          color: ${T.ink};
          box-sizing: border-box;
          width: 100%;
        }
        .tf-account-go-cell.is-amber {
          background: ${T.amberDeep};
          color: #fff;
        }
        .tf-account-go-cell.is-navy {
          background: ${T.navy};
          color: #fff;
        }
        .tf-account-go-cell:disabled {
          opacity: 0.7;
          cursor: wait;
        }
        .tf-account-more {
          padding: 12px 18px;
          border-bottom: 1px solid ${T.border};
          background: #fff;
        }
        .tf-account-more-toggle {
          border: none;
          background: transparent;
          color: ${T.inkMid};
          font-size: 12px;
          font-weight: 700;
          padding: 0;
          cursor: pointer;
          text-align: left;
        }
        .tf-account-actions {
          display: none;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 12px;
        }
        .tf-account-actions.is-open {
          display: flex;
        }
        .tf-account-actions > * {
          flex: 1 1 calc(50% - 4px);
          justify-content: center;
        }
        .tf-account-body {
          flex: 1;
          padding: 18px;
          width: 100%;
          max-width: 980px;
          margin: 0 auto;
          box-sizing: border-box;
        }
        .tf-account-avatar-link {
          text-decoration: none;
          flex-shrink: 0;
        }
        .tf-account-avatar {
          width: 44px;
          height: 44px;
          object-fit: cover;
          border: 2px solid rgba(245,158,11,0.45);
          background: ${T.amberSoft};
          color: ${T.navy};
          display: grid;
          place-items: center;
          font-weight: 800;
          font-size: 14px;
        }
      `,
        }}
      />

      <header className="tf-account-bar">
        <div className="tf-account-bar-top">
          <div className="tf-account-brand">
            <Link href="/account/settings" className="tf-account-avatar-link" aria-label="Open settings">
              {profileImage ? (
                <img src={profileImage} alt="" className="tf-account-avatar" style={{ padding: 0 }} />
              ) : (
                <span className="tf-account-avatar">
                  {`${(firstName || email || "T").slice(0, 1)}${(lastName || "").slice(0, 1)}`.toUpperCase()}
                </span>
              )}
            </Link>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/assets/logot-transparent.png"
                  alt=""
                  width={32}
                  height={32}
                  style={{
                    objectFit: "contain",
                    background: "rgba(255,255,255,0.08)",
                    border: "1px solid rgba(245,158,11,0.35)",
                    padding: 3,
                  }}
                />
                <p className="tf-account-wordmark">
                  Tidy<span>Flow</span>
                </p>
              </div>
              <p className="tf-account-eyebrow">Account</p>
              <h1 className="tf-account-title">{title}</h1>
              <p className="tf-account-sub">{headerSub}</p>
            </div>
          </div>
        </div>

        <nav className="tf-account-nav" aria-label="Account sections">
          <NavLink href="/account/billing" label="Billing" current={active === "billing"} />
          <NavLink href="/account/settings" label="Settings" current={active === "settings"} />
        </nav>
      </header>

      <div className="tf-account-go">
        {canOpenWorkspace ? (
          <button
            type="button"
            className="tf-account-go-cell is-amber"
            disabled={openingWorkspace}
            onClick={openWorkspace}
          >
            {openingWorkspace ? "Opening…" : "Open web dashboard"}
          </button>
        ) : (
          <Link href="/login" className="tf-account-go-cell is-amber">
            Open web dashboard
          </Link>
        )}
        <a
          href={ios || "#"}
          target="_blank"
          rel="noreferrer"
          className="tf-account-go-cell is-navy"
          aria-disabled={!ios}
          onClick={(e) => {
            if (!ios) e.preventDefault()
          }}
        >
          App Store
        </a>
        <a
          href={android || "#"}
          target="_blank"
          rel="noreferrer"
          className="tf-account-go-cell is-navy"
          aria-disabled={!android}
          onClick={(e) => {
            if (!android) e.preventDefault()
          }}
        >
          Google Play
        </a>
      </div>

      {workspaceError ? (
        <p style={{ margin: 0, padding: "10px 18px", color: "#b91c1c", fontSize: 12, fontWeight: 600, background: "#fff" }}>
          {workspaceError}
        </p>
      ) : null}

      <div className="tf-account-more">
        <button
          type="button"
          className="tf-account-more-toggle"
          onClick={() => setShowMoreActions((v) => !v)}
        >
          {showMoreActions ? "Hide more actions ▲" : "More actions ▼"}
        </button>
        <div className={`tf-account-actions${showMoreActions ? " is-open" : ""}`}>
          {extraActions}
          <button type="button" onClick={signOut} style={{ ...ghostBtn, width: "100%", border: `1px solid ${T.border}` }}>
            Sign out
          </button>
        </div>
      </div>

      <div className="tf-account-body">{children}</div>
    </main>
  )
}

function NavLink({ href, label, current }: { href: string; label: string; current: boolean }) {
  return (
    <Link href={href} className={current ? "is-active" : undefined}>
      {label}
    </Link>
  )
}