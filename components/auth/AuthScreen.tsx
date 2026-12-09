"use client"

import type { CSSProperties, ReactNode } from "react"
import Link from "next/link"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"

/** Flat full-screen light theme shared by login / signup / billing auth surfaces. */
export const AUTH = {
  bg: "#F3F5F7",
  panel: "#FFFFFF",
  panelAlt: "#EAF0F5",
  ink: "#0B1E36",
  inkMid: "#4A5D73",
  inkFaint: "#7B8FA3",
  line: "#D5DEE8",
  lineStrong: "#0B1E36",
  accent: "#D97706",
  accentSoft: "#FFF4E0",
  accentInk: "#9A3412",
  navy: T.navy,
  navyDeep: T.navyDeep,
  danger: "#BE123C",
  ok: "#047857",
} as const

export const authInputStyle: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  border: `1px solid ${AUTH.line}`,
  borderRadius: 0,
  padding: "12px 14px",
  fontSize: 15,
  color: AUTH.ink,
  background: AUTH.panel,
  outline: "none",
}

export const authLabelStyle: CSSProperties = {
  display: "block",
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: AUTH.inkMid,
  marginBottom: 6,
}

export const authPrimaryBtn: CSSProperties = {
  width: "100%",
  border: "none",
  borderRadius: 0,
  padding: "14px 16px",
  background: AUTH.ink,
  color: "#fff",
  fontWeight: 800,
  fontSize: 14,
  letterSpacing: "0.02em",
  cursor: "pointer",
}

export const authAccentBtn: CSSProperties = {
  ...authPrimaryBtn,
  background: AUTH.accent,
  color: AUTH.ink,
}

export const authGhostBtn: CSSProperties = {
  border: `1px solid ${AUTH.line}`,
  borderRadius: 0,
  padding: "12px 14px",
  background: "transparent",
  color: AUTH.ink,
  fontWeight: 700,
  fontSize: 13,
  cursor: "pointer",
  textDecoration: "none",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
}

export function AuthScreen({
  brandEyebrow,
  brandTitle,
  brandBody,
  brandFooter,
  children,
  formTitle,
  formSubtitle,
  topLeft,
  topRight,
}: {
  brandEyebrow: string
  brandTitle: ReactNode
  brandBody?: ReactNode
  brandFooter?: ReactNode
  children: ReactNode
  formTitle: string
  formSubtitle?: ReactNode
  topLeft?: ReactNode
  topRight?: ReactNode
}) {
  return (
    <main className="auth-screen">
      <style dangerouslySetInnerHTML={{ __html: AUTH_CSS }} />
      <header className="auth-topbar">
        <div className="auth-topbar-inner">
          <div className="auth-brand-mark">
            <span className="auth-brand-dot" />
            <span>TidyFlow</span>
          </div>
          <div className="auth-top-links">
            {topLeft}
            {topRight}
          </div>
        </div>
      </header>

      <div className="auth-split">
        <aside className="auth-brand">
          <div className="auth-brand-inner">
            <p className="auth-eyebrow">{brandEyebrow}</p>
            <h1 className="auth-title">{brandTitle}</h1>
            {brandBody ? <div className="auth-body">{brandBody}</div> : null}
            {brandFooter ? <div className="auth-brand-footer">{brandFooter}</div> : null}
          </div>
        </aside>

        <section className="auth-form-panel">
          <div className="auth-form-inner">
            <h2 className="auth-form-title">{formTitle}</h2>
            {formSubtitle ? <div className="auth-form-sub">{formSubtitle}</div> : null}
            <div className="auth-form-body">{children}</div>
          </div>
        </section>
      </div>
    </main>
  )
}

export function AuthLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="auth-link">
      {children}
    </Link>
  )
}

export function AuthError({ children }: { children: ReactNode }) {
  if (!children) return null
  return <div className="auth-error">{children}</div>
}

export function AuthDivider({ label = "or" }: { label?: string }) {
  return (
    <div className="auth-divider">
      <span />
      {label}
      <span />
    </div>
  )
}

const AUTH_CSS = `
  .auth-screen {
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    background: ${AUTH.bg};
    color: ${AUTH.ink};
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  }
  .auth-topbar {
    border-bottom: 1px solid ${AUTH.line};
    background: ${AUTH.panel};
  }
  .auth-topbar-inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 20px;
    max-width: 1400px;
    margin: 0 auto;
    width: 100%;
    box-sizing: border-box;
  }
  .auth-brand-mark {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 15px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: ${AUTH.ink};
  }
  .auth-brand-dot {
    width: 10px;
    height: 10px;
    background: ${AUTH.accent};
  }
  .auth-top-links {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
    justify-content: flex-end;
    font-size: 13px;
    color: ${AUTH.inkMid};
  }
  .auth-link {
    color: ${AUTH.ink};
    font-weight: 800;
    text-decoration: none;
    border-bottom: 1px solid transparent;
  }
  .auth-link:hover { border-bottom-color: ${AUTH.accent}; }
  .auth-split {
    flex: 1;
    display: grid;
    grid-template-columns: 1fr;
    min-height: 0;
  }
  .auth-brand {
    background: ${AUTH.panelAlt};
    border-bottom: 1px solid ${AUTH.line};
    padding: 28px 20px;
  }
  .auth-brand-inner { max-width: 460px; }
  .auth-eyebrow {
    margin: 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: ${AUTH.accent};
  }
  .auth-title {
    margin: 14px 0 0;
    font-size: clamp(28px, 5vw, 44px);
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 1.05;
    color: ${AUTH.ink};
  }
  .auth-body {
    margin-top: 14px;
    font-size: 15px;
    line-height: 1.55;
    color: ${AUTH.inkMid};
  }
  .auth-brand-footer { margin-top: 28px; }
  .auth-form-panel {
    background: ${AUTH.panel};
    padding: 28px 20px 40px;
  }
  .auth-form-inner {
    width: 100%;
    max-width: 420px;
    margin: 0 auto;
  }
  .auth-form-title {
    margin: 0;
    font-size: 24px;
    font-weight: 900;
    letter-spacing: -0.03em;
    color: ${AUTH.ink};
  }
  .auth-form-sub {
    margin-top: 8px;
    font-size: 14px;
    line-height: 1.45;
    color: ${AUTH.inkMid};
  }
  .auth-form-body {
    margin-top: 22px;
    display: grid;
    gap: 14px;
  }
  .auth-error {
    padding: 12px 14px;
    border: 1px solid #FECDD3;
    background: #FFF1F2;
    color: ${AUTH.danger};
    font-size: 13px;
    font-weight: 600;
  }
  .auth-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    color: ${AUTH.inkFaint};
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .auth-divider span {
    flex: 1;
    height: 1px;
    background: ${AUTH.line};
  }
  .auth-field-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .auth-checklist {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 10px;
  }
  .auth-checklist li {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    font-size: 14px;
    color: ${AUTH.inkMid};
    font-weight: 600;
  }
  .auth-checklist i {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    background: ${AUTH.accent};
    color: ${AUTH.ink};
    font-style: normal;
    font-size: 11;
    font-weight: 900;
    margin-top: 1px;
  }
  .auth-stat-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
    background: ${AUTH.line};
    border: 1px solid ${AUTH.line};
    margin-top: 22px;
  }
  .auth-stat {
    background: ${AUTH.panel};
    padding: 14px 14px;
  }
  .auth-stat span {
    display: block;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: ${AUTH.inkFaint};
  }
  .auth-stat strong {
    display: block;
    margin-top: 6px;
    font-size: 20px;
    font-weight: 900;
    letter-spacing: -0.03em;
    color: ${AUTH.ink};
  }
  @media (min-width: 900px) {
    .auth-split {
      grid-template-columns: minmax(320px, 0.95fr) minmax(380px, 1.05fr);
    }
    .auth-brand {
      border-bottom: none;
      border-right: 1px solid ${AUTH.line};
      padding: 56px 48px;
      display: flex;
      align-items: center;
    }
    .auth-form-panel {
      padding: 56px 48px;
      display: flex;
      align-items: center;
    }
    .auth-form-inner { margin: 0; max-width: 440px; }
  }
`
