"use client"

import type { CSSProperties, ReactNode } from "react"
import Link from "next/link"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"

type Highlight = string | { label: string; value?: string }

export default function AuthSplitShell({
  kicker = "TIDYFLOW",
  title,
  subtitle,
  highlights = [],
  panelExtra,
  topLeft,
  topRight,
  formTitle,
  formSubtitle,
  children,
  panelAlign = "start",
}: {
  kicker?: string
  title: string
  subtitle?: string
  highlights?: Highlight[]
  panelExtra?: ReactNode
  topLeft?: ReactNode
  topRight?: ReactNode
  formTitle?: string
  formSubtitle?: string
  children: ReactNode
  panelAlign?: "start" | "center"
}) {
  return (
    <main className="auth-split">
      <style dangerouslySetInnerHTML={{ __html: AUTH_SPLIT_CSS }} />

      <div className="auth-split__frame">
        {(topLeft || topRight) && (
          <div className="auth-split__top">
            <div>{topLeft}</div>
            <div>{topRight}</div>
          </div>
        )}

        <div className="auth-split__card">
          <aside
            className="auth-split__panel"
            style={{ justifyContent: panelAlign === "center" ? "center" : "flex-start" }}
          >
            <div className="auth-split__glow auth-split__glow--a" aria-hidden />
            <div className="auth-split__glow auth-split__glow--b" aria-hidden />
            <div className="auth-split__mesh" aria-hidden />
            <div className="auth-split__orb" aria-hidden />

            <div className="auth-split__panel-inner">
              <div className="auth-split__brand-row">
                <div className="auth-split__mark">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/assets/logot-transparent.png"
                    alt=""
                    onError={(e) => {
                      ;(e.target as HTMLImageElement).src = "/assets/new-icon.png"
                    }}
                  />
                </div>
                <p className="auth-split__kicker">{kicker}</p>
              </div>

              <h1 className="auth-split__title">{title}</h1>
              {subtitle ? <p className="auth-split__subtitle">{subtitle}</p> : null}
              {panelExtra}

              {highlights.length > 0 ? (
                <ul className="auth-split__highlights">
                  {highlights.map((item) => {
                    const label = typeof item === "string" ? item : item.label
                    const value = typeof item === "string" ? undefined : item.value
                    return (
                      <li key={label}>
                        <span className="auth-split__check" aria-hidden>
                          ✓
                        </span>
                        <span className="auth-split__hl-text">
                          {label}
                          {value ? <strong>{value}</strong> : null}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : null}
            </div>
          </aside>

          <section className="auth-split__form">
            <div className="auth-split__form-scroll">
              {(formTitle || formSubtitle) && (
                <div className="auth-split__form-head">
                  {formTitle ? <h2>{formTitle}</h2> : null}
                  {formSubtitle ? <p>{formSubtitle}</p> : null}
                </div>
              )}
              {children}
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}

export function AuthLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="auth-split__link">
      {children}
    </Link>
  )
}

export const authFieldLabel: CSSProperties = {
  display: "block",
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  color: T.inkMid,
  marginBottom: 5,
}

export const authInputClass = "auth-split__input"

export const authPrimaryBtn: CSSProperties = {
  width: "100%",
  border: "none",
  borderRadius: 12,
  padding: "12px 16px",
  background: `linear-gradient(135deg, ${T.amber} 0%, ${T.amberDeep} 100%)`,
  color: T.navyDeep,
  fontWeight: 800,
  fontSize: 14,
  cursor: "pointer",
  boxShadow: "0 10px 24px rgba(217,119,6,0.28)",
  boxSizing: "border-box",
}

export const authNavyBtn: CSSProperties = {
  width: "100%",
  border: "none",
  borderRadius: 12,
  padding: "12px 16px",
  background: `linear-gradient(135deg, ${T.navyDeep}, ${T.navyMid})`,
  color: "#fff",
  fontWeight: 800,
  fontSize: 14,
  cursor: "pointer",
  boxShadow: "0 10px 24px rgba(11,30,54,0.22)",
  boxSizing: "border-box",
}

export const authAlertError: CSSProperties = {
  padding: "10px 12px",
  borderRadius: 12,
  background: "#FEF2F2",
  border: "1px solid #FECACA",
  color: "#991B1B",
  fontSize: 13,
}

export const authAlertInfo: CSSProperties = {
  padding: "10px 12px",
  borderRadius: 12,
  background: "#ECFDF5",
  border: "1px solid #A7F3D0",
  color: "#065F46",
  fontSize: 13,
}

const AUTH_SPLIT_CSS = `
  .auth-split {
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    align-items: stretch;
    justify-content: center;
    background:
      radial-gradient(900px 420px at 8% -10%, ${T.amberGlow}, transparent 55%),
      radial-gradient(720px 380px at 100% 110%, rgba(11,30,54,0.08), transparent 50%),
      ${T.canvas};
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
    padding: 12px;
    box-sizing: border-box;
    color: ${T.ink};
  }
  .auth-split__frame {
    width: 100%;
    max-width: 1080px;
    margin: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .auth-split__top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    color: ${T.inkMid};
    padding: 0 2px;
  }
  .auth-split__link {
    color: ${T.navy};
    font-weight: 800;
    text-decoration: none;
  }
  .auth-split__link:hover { color: ${T.amberDeep}; }
  .auth-split__card {
    display: grid;
    grid-template-columns: 1fr;
    background: #fff;
    border: 1px solid ${T.border};
    border-radius: 24px;
    overflow: hidden;
    box-shadow: 0 28px 70px rgba(11,30,54,0.12);
    min-height: min(640px, calc(100dvh - 72px));
  }
  .auth-split__panel {
    position: relative;
    overflow: hidden;
    background: linear-gradient(155deg, ${T.navyDeep} 0%, ${T.navy} 48%, ${T.navyMid} 100%);
    color: #fff;
    padding: 18px 18px 16px;
    display: flex;
    flex-direction: column;
  }
  .auth-split__glow {
    position: absolute;
    border-radius: 50%;
    filter: blur(40px);
    pointer-events: none;
  }
  .auth-split__glow--a {
    width: 220px;
    height: 220px;
    top: -60px;
    right: -40px;
    background: rgba(245,158,11,0.28);
  }
  .auth-split__glow--b {
    width: 180px;
    height: 180px;
    bottom: -50px;
    left: -30px;
    background: rgba(245,158,11,0.12);
  }
  .auth-split__mesh {
    position: absolute;
    inset: 0;
    opacity: 0.18;
    background-image:
      linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px);
    background-size: 28px 28px;
    mask-image: radial-gradient(ellipse at 30% 20%, #000 20%, transparent 70%);
    pointer-events: none;
  }
  .auth-split__orb {
    position: absolute;
    width: 160px;
    height: 160px;
    right: -20px;
    bottom: 18%;
    border-radius: 40% 60% 55% 45%;
    border: 1px solid rgba(245,158,11,0.35);
    background: radial-gradient(circle at 30% 30%, rgba(245,158,11,0.25), transparent 65%);
    transform: rotate(18deg);
    pointer-events: none;
  }
  .auth-split__panel-inner {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
  }
  .auth-split__brand-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .auth-split__mark {
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: rgba(255,255,255,0.1);
    border: 1px solid rgba(245,158,11,0.35);
    display: grid;
    place-items: center;
    overflow: hidden;
    flex-shrink: 0;
  }
  .auth-split__mark img {
    width: 30px;
    height: 30px;
    object-fit: contain;
  }
  .auth-split__kicker {
    margin: 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.16em;
    color: ${T.amber};
  }
  .auth-split__title {
    margin: 4px 0 0;
    font-size: clamp(22px, 4.2vw, 34px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.12;
  }
  .auth-split__subtitle {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.5;
    color: rgba(255,255,255,0.76);
    max-width: 36ch;
  }
  .auth-split__highlights {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .auth-split__highlights li {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    font-size: 13px;
    font-weight: 600;
    color: rgba(255,255,255,0.9);
  }
  .auth-split__check {
    width: 20px;
    height: 20px;
    border-radius: 999px;
    background: rgba(245,158,11,0.22);
    color: ${T.amber};
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    flex-shrink: 0;
    margin-top: 1px;
  }
  .auth-split__hl-text {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: baseline;
  }
  .auth-split__hl-text strong {
    color: #fff;
    font-weight: 800;
  }
  .auth-split__form {
    display: flex;
    flex-direction: column;
    background: linear-gradient(180deg, #fff 0%, #FCFAF7 100%);
    min-height: 0;
  }
  .auth-split__form-scroll {
    padding: 18px 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: 1;
    justify-content: center;
  }
  .auth-split__form-head h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: ${T.ink};
  }
  .auth-split__form-head p {
    margin: 6px 0 0;
    font-size: 13px;
    color: ${T.inkMid};
    line-height: 1.45;
  }
  .auth-split__input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid ${T.border};
    border-radius: 11px;
    padding: 11px 12px;
    font-size: 14px;
    color: ${T.ink};
    outline: none;
    background: #fff;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .auth-split__input:focus {
    border-color: ${T.amberDeep};
    box-shadow: 0 0 0 3px ${T.amberSoft};
  }
  .auth-split__divider {
    display: flex;
    align-items: center;
    gap: 10px;
    color: ${T.inkFaint};
    font-size: 12px;
  }
  .auth-split__divider span:first-child,
  .auth-split__divider span:last-child {
    flex: 1;
    height: 1px;
    background: ${T.border};
  }
  .auth-split__split {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .auth-split__mobile-only { display: block; }
  .auth-split__desktop-only { display: none; }

  @media (max-width: 859px) {
    .auth-split {
      padding: 10px;
      align-items: flex-start;
    }
    .auth-split__card {
      min-height: auto;
    }
    .auth-split__panel {
      padding: 16px;
    }
    .auth-split__title {
      font-size: 22px;
    }
    .auth-split__highlights {
      display: none;
    }
    .auth-split__orb,
    .auth-split__glow--b {
      display: none;
    }
    .auth-split__form-scroll {
      padding: 16px 14px 18px;
      justify-content: flex-start;
    }
  }

  @media (min-width: 860px) {
    .auth-split {
      padding: 18px 20px;
      height: 100vh;
      height: 100dvh;
      overflow: hidden;
    }
    .auth-split__frame {
      height: calc(100dvh - 36px);
      max-height: 760px;
    }
    .auth-split__card {
      flex: 1;
      grid-template-columns: 0.95fr 1.15fr;
      min-height: 0;
      height: 100%;
    }
    .auth-split__panel {
      padding: 28px 26px;
    }
    .auth-split__form {
      min-height: 0;
      overflow: hidden;
    }
    .auth-split__form-scroll {
      padding: 24px 28px;
      overflow: auto;
      -webkit-overflow-scrolling: touch;
    }
    .auth-split__mobile-only { display: none !important; }
    .auth-split__desktop-only { display: block; }
  }

  @media (min-width: 860px) and (max-height: 720px) {
    .auth-split__title { font-size: 26px; }
    .auth-split__form-scroll { padding: 18px 22px; gap: 10px; }
    .auth-split__highlights { gap: 6px; }
  }
`
