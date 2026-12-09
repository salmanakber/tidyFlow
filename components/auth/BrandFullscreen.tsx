"use client"

import type { CSSProperties, ReactNode } from "react"
import Link from "next/link"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"

/**
 * Full-viewport auth shell using TidyFlow brand tokens.
 * Sharp edges (no rounded cards / shadows) — still navy + amber + logo.
 */
export const brandInput: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  border: `1px solid ${T.border}`,
  borderRadius: 0,
  padding: "12px 14px",
  fontSize: 15,
  color: T.ink,
  background: "#fff",
  outline: "none",
}

export const brandLabel: CSSProperties = {
  display: "block",
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: T.inkMid,
  marginBottom: 6,
}

export const brandPrimaryBtn: CSSProperties = {
  width: "100%",
  border: "none",
  borderRadius: 0,
  padding: "14px 16px",
  background: T.amberDeep,
  color: "#fff",
  fontWeight: 800,
  fontSize: 15,
  cursor: "pointer",
}

export const brandNavyBtn: CSSProperties = {
  ...brandPrimaryBtn,
  background: T.navy,
}

export const brandGhostBtn: CSSProperties = {
  border: `1px solid ${T.border}`,
  borderRadius: 0,
  padding: "12px 14px",
  background: "transparent",
  color: T.ink,
  fontWeight: 700,
  fontSize: 13,
  cursor: "pointer",
  textDecoration: "none",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
}

export function BrandFullscreen({
  eyebrow,
  title,
  body,
  sideExtra,
  formTitle,
  formSubtitle,
  topRight,
  children,
}: {
  eyebrow: string
  title: ReactNode
  body?: ReactNode
  sideExtra?: ReactNode
  formTitle: string
  formSubtitle?: ReactNode
  topRight?: ReactNode
  children: ReactNode
}) {
  return (
    <main className="tf-fs">
      <style dangerouslySetInnerHTML={{ __html: FS_CSS }} />

      <aside className="tf-fs-brand">
        <div className="tf-fs-brand-inner">
          <div className="tf-fs-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/logot-transparent.png"
              alt="TidyFlow"
              onError={(e) => {
                ;(e.target as HTMLImageElement).src = "/assets/new-icon.png"
              }}
            />
            <div>
              <p className="tf-fs-wordmark">
                Tidy<span>Flow</span>
              </p>
              <p className="tf-fs-eyebrow">{eyebrow}</p>
            </div>
          </div>

          <h1 className="tf-fs-title">{title}</h1>
          {body ? <div className="tf-fs-body">{body}</div> : null}
          {sideExtra ? <div className="tf-fs-side-extra">{sideExtra}</div> : null}
        </div>
      </aside>

      <section className="tf-fs-form">
        <div className="tf-fs-form-top">{topRight}</div>
        <div className="tf-fs-form-inner">
          <h2 className="tf-fs-form-title">{formTitle}</h2>
          {formSubtitle ? <div className="tf-fs-form-sub">{formSubtitle}</div> : null}
          <div className="tf-fs-form-body">{children}</div>
        </div>
      </section>
    </main>
  )
}

export function BrandLink({ href, children, light }: { href: string; children: ReactNode; light?: boolean }) {
  return (
    <Link href={href} className={light ? "tf-fs-link-light" : "tf-fs-link"}>
      {children}
    </Link>
  )
}

export function BrandError({ children }: { children: ReactNode }) {
  if (!children) return null
  return <div className="tf-fs-error">{children}</div>
}

export function BrandDivider({ label = "or" }: { label?: string }) {
  return (
    <div className="tf-fs-divider">
      <span />
      {label}
      <span />
    </div>
  )
}

const FS_CSS = `
  .tf-fs {
    min-height: 100vh;
    min-height: 100dvh;
    display: grid;
    grid-template-columns: 1fr;
    background: ${T.canvas};
    color: ${T.ink};
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  }
  .tf-fs-brand {
    background: linear-gradient(165deg, ${T.navyDeep} 0%, ${T.navy} 55%, ${T.navyMid} 100%);
    color: #fff;
    padding: 28px 22px 24px;
    border-bottom: 3px solid ${T.amber};
  }
  .tf-fs-brand-inner { max-width: 480px; }
  .tf-fs-logo {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 28px;
  }
  .tf-fs-logo img {
    width: 44px;
    height: 44px;
    object-fit: contain;
    background: rgba(255,255,255,0.08);
    border: 1px solid rgba(245,158,11,0.35);
    padding: 4px;
  }
  .tf-fs-wordmark {
    margin: 0;
    font-size: 18px;
    font-weight: 900;
    letter-spacing: -0.02em;
  }
  .tf-fs-wordmark span { color: ${T.amber}; }
  .tf-fs-eyebrow {
    margin: 2px 0 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: ${T.amber};
  }
  .tf-fs-title {
    margin: 0;
    font-size: clamp(26px, 5vw, 40px);
    font-weight: 900;
    letter-spacing: -0.035em;
    line-height: 1.08;
  }
  .tf-fs-body {
    margin-top: 14px;
    font-size: 15px;
    line-height: 1.55;
    color: rgba(255,255,255,0.78);
  }
  .tf-fs-side-extra { margin-top: 24px; }
  .tf-fs-form {
    background: ${T.canvas};
    padding: 24px 20px 40px;
    display: flex;
    flex-direction: column;
  }
  .tf-fs-form-top {
    display: flex;
    justify-content: flex-end;
    gap: 12px;
    flex-wrap: wrap;
    font-size: 13px;
    color: ${T.inkMid};
    margin-bottom: 18px;
  }
  .tf-fs-form-inner {
    width: 100%;
    max-width: 440px;
    margin: 0 auto;
    background: #fff;
    border: 1px solid ${T.border};
    border-top: 3px solid ${T.amber};
    padding: 24px 20px 28px;
  }
  .tf-fs-form-title {
    margin: 0;
    font-size: 22px;
    font-weight: 900;
    letter-spacing: -0.03em;
    color: ${T.ink};
  }
  .tf-fs-form-sub {
    margin-top: 8px;
    font-size: 14px;
    line-height: 1.45;
    color: ${T.inkMid};
  }
  .tf-fs-form-body {
    margin-top: 20px;
    display: grid;
    gap: 14px;
  }
  .tf-fs-link {
    color: ${T.navy};
    font-weight: 800;
    text-decoration: none;
    border-bottom: 1px solid ${T.amber};
  }
  .tf-fs-link-light {
    color: ${T.amber};
    font-weight: 800;
    text-decoration: none;
  }
  .tf-fs-error {
    padding: 12px 14px;
    border: 1px solid #FECACA;
    background: #FEF2F2;
    color: #991B1B;
    font-size: 13px;
    font-weight: 600;
  }
  .tf-fs-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    color: ${T.inkFaint};
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .tf-fs-divider span {
    flex: 1;
    height: 1px;
    background: ${T.border};
  }
  .tf-fs-grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .tf-fs-checks {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 10px;
  }
  .tf-fs-checks li {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    font-size: 14px;
    font-weight: 600;
    color: rgba(255,255,255,0.86);
  }
  .tf-fs-checks i {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    background: ${T.amber};
    color: ${T.navyDeep};
    font-style: normal;
    font-size: 11px;
    font-weight: 900;
    margin-top: 1px;
  }
  .tf-fs-stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
    background: rgba(255,255,255,0.18);
    border: 1px solid rgba(255,255,255,0.18);
    margin-top: 8px;
  }
  .tf-fs-stat {
    background: rgba(6,21,37,0.35);
    padding: 12px 14px;
  }
  .tf-fs-stat span {
    display: block;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: rgba(255,255,255,0.55);
  }
  .tf-fs-stat strong {
    display: block;
    margin-top: 4px;
    font-size: 18px;
    font-weight: 900;
    color: #fff;
  }
  @media (min-width: 900px) {
    .tf-fs {
      grid-template-columns: minmax(340px, 0.95fr) minmax(400px, 1.05fr);
    }
    .tf-fs-brand {
      border-bottom: none;
      border-right: 3px solid ${T.amber};
      padding: 48px 44px;
      display: flex;
      align-items: center;
      min-height: 100vh;
      min-height: 100dvh;
    }
    .tf-fs-form {
      padding: 40px 48px;
      justify-content: center;
      min-height: 100vh;
      min-height: 100dvh;
    }
    .tf-fs-form-inner {
      margin: 0;
      max-width: 460px;
      padding: 28px 28px 32px;
    }
    .tf-fs-form-top { margin-bottom: 20px; }
  }
`
