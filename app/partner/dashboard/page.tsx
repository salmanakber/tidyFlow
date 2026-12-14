"use client"

import { useEffect, useState } from "react"
import axios from "axios"
import Link from "next/link"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"
import MarketerCrmPanel from "@/components/partner/MarketerCrmPanel"
import PartnerProfilePanel from "@/components/partner/PartnerProfilePanel"

const TOKEN_KEY = "partnerAuthToken"
const USER_KEY = "partnerUserData"

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n || 0)
}

export default function PartnerDashboardPage() {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<"home" | "profile">("home")

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY)
    if (!token) {
      window.location.href = "/partner/login"
      return
    }
    axios
      .get("/api/partner/dashboard", { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        if (!res.data.success) throw new Error(res.data.message || "Failed")
        setData(res.data.data)
        try {
          localStorage.setItem(USER_KEY, JSON.stringify(res.data.data.partner))
        } catch {
          /* ignore */
        }
      })
      .catch((err) => {
        setError(err?.response?.data?.message || err.message || "Failed to load")
        if (err?.response?.status === 401) {
          localStorage.removeItem(TOKEN_KEY)
          window.location.href = "/partner/login"
        }
      })
      .finally(() => setLoading(false))
  }, [])

  const logout = async () => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    await axios.post("/api/partner/logout").catch(() => null)
    window.location.href = "/partner/login"
  }

  if (loading) {
    return (
      <Shell>
        <p style={{ color: T.inkMid }}>Loading dashboard…</p>
      </Shell>
    )
  }

  if (error || !data?.partner) {
    return (
      <Shell>
        <p style={{ color: "#991B1B", marginBottom: 12 }}>{error || "Unable to load"}</p>
        <Link href="/partner/login" style={{ color: T.amberDeep, fontWeight: 800 }}>
          Back to login
        </Link>
      </Shell>
    )
  }

  const p = data.partner
  const isInvestor = p.type === "INVESTOR"
  const name = [p.firstName, p.lastName].filter(Boolean).join(" ") || p.email

  return (
    <Shell
      title={view === "profile" ? "Profile & security" : isInvestor ? "Investor portal" : "Marketer portal"}
      subtitle={name}
      partner={p}
      onLogout={logout}
      onProfile={() => setView((v) => (v === "profile" ? "home" : "profile"))}
      profileOpen={view === "profile"}
    >
      <style dangerouslySetInnerHTML={{ __html: DASH_CSS }} />
      {view === "profile" ? (
        <Section title="Your account">
          <div className="pd-pad">
            <PartnerProfilePanel
              partner={p}
              onUpdated={(next) => {
                setData((d: any) => ({ ...d, partner: next }))
              }}
            />
          </div>
        </Section>
      ) : isInvestor ? (
        <InvestorView data={data} />
      ) : (
        <MarketerView data={data} />
      )}
    </Shell>
  )
}

function MarketerView({ data }: { data: any }) {
  const s = data.summary || {}
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const refLink = data.partner?.referralCode
    ? `${origin}/account/login?ref=${data.partner.referralCode}`
    : ""
  const [claims, setClaims] = useState<any[]>(data.claims || [])
  const [email, setEmail] = useState("")
  const [note, setNote] = useState("")
  const [claimMsg, setClaimMsg] = useState<string | null>(null)
  const [claimBusy, setClaimBusy] = useState(false)
  const [preview, setPreview] = useState<any>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setClaims(data.claims || [])
  }, [data.claims])

  const token = typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null

  const verifyEmail = async () => {
    setClaimMsg(null)
    setPreview(null)
    setClaimBusy(true)
    try {
      const res = await axios.post(
        "/api/partner/claims",
        { customerEmail: email, validateOnly: true },
        { headers: { Authorization: `Bearer ${token}` } }
      )
      setClaimMsg(res.data.message || (res.data.success ? "Verified" : "Could not verify"))
      if (res.data.success) setPreview(res.data.data)
    } catch (err: any) {
      setClaimMsg(err?.response?.data?.message || err.message || "Verification failed")
    } finally {
      setClaimBusy(false)
    }
  }

  const submitClaim = async () => {
    setClaimMsg(null)
    setClaimBusy(true)
    try {
      const res = await axios.post(
        "/api/partner/claims",
        { customerEmail: email, note },
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (!res.data.success) throw new Error(res.data.message)
      setClaimMsg(res.data.message || "Submitted for admin review")
      setEmail("")
      setNote("")
      setPreview(null)
      const list = await axios.get("/api/partner/claims", {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (list.data.success) setClaims(list.data.data || [])
    } catch (err: any) {
      setClaimMsg(err?.response?.data?.message || err.message || "Submit failed")
    } finally {
      setClaimBusy(false)
    }
  }

  const copyLink = async () => {
    if (!refLink) return
    try {
      await navigator.clipboard.writeText(refLink)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="pd-stack">
      <div className="pd-kpis">
        <Card label="Customers brought" value={String(s.customersBrought || 0)} />
        <Card label="Revenue collected" value={money(s.totalRevenueCollected || 0)} />
        <Card label="Your commission" value={money(s.totalCommissionEarned || 0)} accent />
        <Card label="Pending / unpaid" value={money(s.pendingCommission || 0)} />
      </div>

      <Section title="Sales CRM & progress">
        <div className="pd-pad">
          <MarketerCrmPanel
            initialCrm={data.crm}
            pendingCommission={Number(s.pendingCommission || 0)}
          />
        </div>
      </Section>

      {refLink ? (
        <div className="pd-panel pd-ref">
          <div className="pd-eyebrow">Your referral link</div>
          <p className="pd-ref__link">{refLink}</p>
          <div className="pd-ref__row">
            <p className="pd-muted">
              Commission rate: <strong>{s.commissionPercent}%</strong> of collected subscription
              revenue from customers you refer.
            </p>
            <button type="button" className="pd-btn pd-btn--amber" onClick={copyLink}>
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        </div>
      ) : null}

      <Section title="Add existing client">
        <div className="pd-pad">
          <p className="pd-muted">
            Claim a customer who already registered and has an active subscription. We verify their
            email, then an admin reviews before they are linked to you.
          </p>
          <div className="pd-claim-row">
            <input
              type="email"
              placeholder="Customer email"
              className="pd-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button
              type="button"
              disabled={claimBusy || !email.trim()}
              onClick={verifyEmail}
              className="pd-btn pd-btn--ghost"
            >
              Verify
            </button>
            <button
              type="button"
              disabled={claimBusy || !email.trim()}
              onClick={submitClaim}
              className="pd-btn pd-btn--navy"
            >
              Submit for review
            </button>
          </div>
          <textarea
            placeholder="Optional note for admin"
            className="pd-input pd-textarea"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {preview ? (
            <div className="pd-ok">
              Verified: {preview.user?.email}
              {preview.company?.name ? ` · ${preview.company.name}` : ""}
              {preview.company?.planTier ? ` · ${preview.company.planTier}` : ""}
            </div>
          ) : null}
          {claimMsg ? <p className="pd-muted">{claimMsg}</p> : null}
        </div>
      </Section>

      <Section title="Your client claims">
        <SimpleTable
          headers={["Email", "Company", "Status", "Submitted"]}
          rows={(claims || []).map((c: any) => [
            c.customerEmail,
            c.companyName || c.company?.name || "—",
            c.status,
            c.createdAt ? new Date(c.createdAt).toLocaleDateString() : "—",
          ])}
        />
      </Section>

      <Section title="Your customers">
        <SimpleTable
          headers={["Company", "Plan", "Status"]}
          rows={(data.companies || []).map((c: any) => [c.name, c.planTier, c.subscriptionStatus])}
        />
      </Section>

      <Section title="Commission ledger">
        <SimpleTable
          headers={["Company", "Revenue", "Commission", "Status"]}
          rows={(data.commissions || []).map((c: any) => [
            c.company?.name || "—",
            money(Number(c.revenueAmount)),
            money(Number(c.commissionAmount)),
            c.status,
          ])}
        />
      </Section>

      <Section title="Payouts to you">
        <SimpleTable
          headers={["Amount", "Status", "Date"]}
          rows={(data.payouts || []).map((p: any) => [
            money(Number(p.amount)),
            p.status,
            p.paidAt
              ? new Date(p.paidAt).toLocaleDateString()
              : new Date(p.createdAt).toLocaleDateString(),
          ])}
        />
      </Section>
    </div>
  )
}

function InvestorView({ data }: { data: any }) {
  const inv = data.investment || {}
  const m = data.platformMetrics || {}

  return (
    <div className="pd-stack">
      <div className="pd-kpis">
        <Card label="Your investment" value={money(Number(inv.amount || 0))} accent />
        <Card label="Equity" value={`${Number(inv.equityPercent || 0)}%`} />
        <Card label="Platform MRR (approx)" value={money(Number(m.mrrApprox || 0))} />
        <Card label="Active subscriptions" value={String(m.activeSubscriptions || 0)} />
      </div>

      <div className="pd-panel">
        <h3 className="pd-h3">Investment snapshot</h3>
        <dl className="pd-dl">
          <div>
            <dt>Currency</dt>
            <dd>{inv.currency || "USD"}</dd>
          </div>
          <div>
            <dt>Investment date</dt>
            <dd>{inv.date ? new Date(inv.date).toLocaleDateString() : "—"}</dd>
          </div>
          <div>
            <dt>Board observer</dt>
            <dd>{inv.boardObserver ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt>Lifetime revenue</dt>
            <dd>{money(Number(m.lifetimeRevenue || 0))}</dd>
          </div>
        </dl>
        {inv.termSheetUrl ? (
          <a href={inv.termSheetUrl} target="_blank" rel="noreferrer" className="pd-link">
            View term sheet
          </a>
        ) : null}
        {inv.dataRoomNotes ? <p className="pd-notes">{inv.dataRoomNotes}</p> : null}
      </div>

      <Section title="Platform metrics">
        <div className="pd-kpis pd-pad">
          <Card label="Total companies" value={String(m.totalCompanies || 0)} />
          <Card label="Owner accounts" value={String(m.ownerAccounts || 0)} />
          <Card label="ARR (approx)" value={money(Number(m.arrApprox || 0))} />
        </div>
      </Section>

      <Section title="Founder updates">
        {(data.updates || []).length === 0 ? (
          <p className="pd-empty">No updates published yet.</p>
        ) : (
          <ul className="pd-updates">
            {(data.updates || []).map((u: any) => (
              <li key={u.id}>
                <div className="pd-update__title">{u.title}</div>
                <div className="pd-update__date">
                  {u.publishedAt ? new Date(u.publishedAt).toLocaleDateString() : ""}
                </div>
                <p className="pd-update__body">{u.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Data room">
        {(data.documents || []).length === 0 ? (
          <p className="pd-empty">No documents yet.</p>
        ) : (
          <ul className="pd-docs">
            {(data.documents || []).map((d: any) => (
              <li key={d.id}>
                <a href={d.url} target="_blank" rel="noreferrer" className="pd-link">
                  {d.title}
                </a>
                <span className="pd-muted">{d.category}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}

function Shell({
  children,
  title = "Partner portal",
  subtitle,
  partner,
  onLogout,
  onProfile,
  profileOpen,
}: {
  children: React.ReactNode
  title?: string
  subtitle?: string
  partner?: any
  onLogout?: () => void
  onProfile?: () => void
  profileOpen?: boolean
}) {
  const avatar = partner?.profileImage
  const initials = (() => {
    const a = String(partner?.firstName || "").trim().charAt(0)
    const b = String(partner?.lastName || "").trim().charAt(0)
    return `${a}${b}`.toUpperCase() || String(partner?.email || "P").charAt(0).toUpperCase()
  })()

  return (
    <main className="pd-shell">
      <style dangerouslySetInnerHTML={{ __html: SHELL_CSS }} />
      <header className="pd-hero">
        <div className="pd-hero__inner">
          <div className="pd-hero__left">
            {partner ? (
              <div className="pd-hero-avatar" aria-hidden>
                {avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatar} alt="" />
                ) : (
                  <span>{initials}</span>
                )}
              </div>
            ) : null}
            <div>
              <p className="pd-kicker">TidyFlow partners</p>
              <h1>{title}</h1>
              {subtitle ? <p className="pd-sub">{subtitle}</p> : null}
            </div>
          </div>
          <div className="pd-hero__actions">
            {onProfile ? (
              <button type="button" onClick={onProfile} className="pd-ghost">
                {profileOpen ? "Back to dashboard" : "Profile & password"}
              </button>
            ) : null}
            {onLogout ? (
              <button type="button" onClick={onLogout} className="pd-ghost">
                Sign out
              </button>
            ) : null}
          </div>
        </div>
      </header>
      <div className="pd-body">{children}</div>
    </main>
  )
}

function Card({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`pd-card${accent ? " is-accent" : ""}`}>
      <div className="pd-card__label">{label}</div>
      <div className="pd-card__value">{value}</div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="pd-panel">
      <div className="pd-panel__head">{title}</div>
      {children}
    </section>
  )
}

function SimpleTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  if (!rows.length) return <p className="pd-empty">Nothing here yet.</p>
  return (
    <div className="pd-table-wrap">
      <table className="pd-table">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const SHELL_CSS = `
  .pd-shell {
    min-height: 100vh;
    background:
      radial-gradient(900px 380px at 10% -10%, rgba(245,158,11,0.14), transparent 55%),
      ${T.canvas};
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
    color: ${T.ink};
  }
  .pd-hero {
    background: linear-gradient(155deg, ${T.navyDeep} 0%, ${T.navy} 50%, ${T.navyMid} 100%);
    color: #fff;
    padding: 22px 16px 28px;
  }
  .pd-hero__inner {
    max-width: 1080px;
    margin: 0 auto;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }
  .pd-hero__left {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }
  .pd-hero-avatar {
    width: 52px;
    height: 52px;
    border-radius: 999px;
    overflow: hidden;
    flex-shrink: 0;
    background: rgba(255,255,255,0.12);
    border: 2px solid rgba(252,211,77,0.55);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 800;
    color: ${T.amber};
  }
  .pd-hero-avatar img { width: 100%; height: 100%; object-fit: cover; }
  .pd-hero__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-end;
  }
  .pd-kicker {
    margin: 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: ${T.amber};
  }
  .pd-hero h1 {
    margin: 8px 0 0;
    font-size: clamp(24px, 4vw, 34px);
    font-weight: 800;
    letter-spacing: -0.03em;
  }
  .pd-sub {
    margin: 6px 0 0;
    color: rgba(255,255,255,0.72);
    font-size: 14px;
  }
  .pd-ghost {
    border: 1px solid rgba(255,255,255,0.22);
    background: rgba(255,255,255,0.08);
    color: #fff;
    border-radius: 999px;
    padding: 9px 14px;
    font-weight: 800;
    font-size: 13px;
    cursor: pointer;
  }
  .pd-body {
    max-width: 1080px;
    margin: -14px auto 0;
    padding: 0 16px 36px;
    position: relative;
    z-index: 1;
  }
`

const DASH_CSS = `
  .pd-stack { display: grid; gap: 16px; }
  .pd-kpis {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  @media (min-width: 900px) {
    .pd-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
  .pd-card {
    background: #fff;
    border: 1px solid ${T.border};
    border-radius: 18px;
    padding: 14px 16px;
    box-shadow: 0 10px 28px rgba(11,30,54,0.05);
  }
  .pd-card.is-accent {
    background: linear-gradient(145deg, ${T.navyDeep}, ${T.navyMid});
    border-color: transparent;
    color: #fff;
  }
  .pd-card__label {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: ${T.inkMid};
  }
  .pd-card.is-accent .pd-card__label { color: rgba(255,255,255,0.7); }
  .pd-card__value {
    margin-top: 6px;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: ${T.navyDeep};
  }
  .pd-card.is-accent .pd-card__value { color: ${T.amber}; }
  .pd-panel {
    background: #fff;
    border: 1px solid ${T.border};
    border-radius: 18px;
    overflow: hidden;
    box-shadow: 0 10px 28px rgba(11,30,54,0.05);
  }
  .pd-panel__head {
    padding: 12px 16px;
    border-bottom: 1px solid ${T.border};
    font-weight: 800;
    color: ${T.navyDeep};
    background: #FBF8F2;
  }
  .pd-pad { padding: 14px 16px; display: grid; gap: 10px; }
  .pd-eyebrow {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: ${T.amberDeep};
  }
  .pd-ref { padding: 16px; }
  .pd-ref__link {
    margin: 8px 0 0;
    font-size: 14px;
    font-weight: 700;
    color: ${T.navy};
    word-break: break-all;
  }
  .pd-ref__row {
    margin-top: 12px;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
  }
  .pd-muted { margin: 0; font-size: 13px; color: ${T.inkMid}; line-height: 1.45; }
  .pd-muted strong { color: ${T.navyDeep}; }
  .pd-claim-row {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  @media (min-width: 700px) {
    .pd-claim-row { flex-direction: row; align-items: stretch; }
  }
  .pd-input {
    width: 100%;
    border: 1px solid ${T.border};
    border-radius: 12px;
    padding: 11px 12px;
    font-size: 14px;
    color: ${T.ink};
    background: #fff;
    box-sizing: border-box;
  }
  .pd-textarea { resize: vertical; min-height: 72px; }
  .pd-btn {
    border: none;
    border-radius: 12px;
    padding: 11px 14px;
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
    white-space: nowrap;
  }
  .pd-btn:disabled { opacity: 0.55; cursor: not-allowed; }
  .pd-btn--navy { background: ${T.navyDeep}; color: #fff; }
  .pd-btn--amber { background: linear-gradient(90deg, ${T.amber}, ${T.amberDeep}); color: ${T.navyDeep}; }
  .pd-btn--ghost {
    background: #fff;
    color: ${T.navy};
    border: 1px solid ${T.border};
  }
  .pd-ok {
    background: #ECFDF5;
    border: 1px solid #A7F3D0;
    color: #065F46;
    border-radius: 12px;
    padding: 10px 12px;
    font-size: 13px;
  }
  .pd-empty { padding: 16px; margin: 0; font-size: 13px; color: ${T.inkMid}; }
  .pd-table-wrap { overflow-x: auto; }
  .pd-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .pd-table th {
    text-align: left;
    padding: 10px 16px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: ${T.inkMid};
    background: #FFFEFB;
  }
  .pd-table td {
    padding: 12px 16px;
    border-top: 1px solid #F0EBE3;
    color: ${T.ink};
  }
  .pd-h3 { margin: 0 0 12px; font-size: 16px; font-weight: 800; color: ${T.navyDeep}; }
  .pd-dl {
    display: grid;
    grid-template-columns: 1fr;
    gap: 10px;
    margin: 0;
  }
  @media (min-width: 640px) {
    .pd-dl { grid-template-columns: 1fr 1fr; }
  }
  .pd-dl dt { font-size: 12px; color: ${T.inkMid}; }
  .pd-dl dd { margin: 2px 0 0; font-weight: 800; color: ${T.navyDeep}; }
  .pd-link {
    display: inline-block;
    margin-top: 12px;
    color: ${T.amberDeep};
    font-weight: 800;
    font-size: 13px;
    text-decoration: none;
  }
  .pd-notes {
    margin: 12px 0 0;
    white-space: pre-wrap;
    font-size: 13px;
    color: ${T.inkMid};
    line-height: 1.5;
  }
  .pd-updates { list-style: none; margin: 0; padding: 0; }
  .pd-updates li { padding: 14px 16px; border-top: 1px solid #F0EBE3; }
  .pd-updates li:first-child { border-top: none; }
  .pd-update__title { font-weight: 800; color: ${T.navyDeep}; }
  .pd-update__date { margin-top: 2px; font-size: 12px; color: ${T.inkFaint}; }
  .pd-update__body { margin: 8px 0 0; font-size: 13px; color: ${T.inkMid}; white-space: pre-wrap; line-height: 1.5; }
  .pd-docs { list-style: none; margin: 0; padding: 14px 16px; display: grid; gap: 8px; }
  .pd-docs li { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
`
