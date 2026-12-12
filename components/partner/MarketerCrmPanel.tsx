"use client"

import { useEffect, useMemo, useState } from "react"
import axios from "axios"

const TOKEN_KEY = "partnerAuthToken"

const STAGES = ["NEW", "CONTACTED", "DEMO", "TRIAL", "WON", "LOST"] as const
const SOURCES = [
  { id: "LINKEDIN", label: "LinkedIn" },
  { id: "COLD_EMAIL", label: "Cold email" },
  { id: "EVENT", label: "Event" },
  { id: "PARTNER_SITE", label: "Partner site" },
  { id: "REFERRAL", label: "Referral" },
  { id: "OTHER", label: "Other" },
] as const
const ACTIVITY_TYPES = ["CALL", "EMAIL", "MEETING", "NOTE", "OTHER"] as const

function authHeaders() {
  const token = typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null
  return { Authorization: `Bearer ${token}` }
}

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n || 0)
}

function fmtDate(d?: string | null) {
  if (!d) return "—"
  return new Date(d).toLocaleDateString()
}

type Tab = "pipeline" | "progress" | "assets" | "payouts"

export default function MarketerCrmPanel({
  initialCrm,
  pendingCommission,
}: {
  initialCrm?: any
  pendingCommission?: number
}) {
  const [tab, setTab] = useState<Tab>("pipeline")
  const [crm, setCrm] = useState<any>(initialCrm || null)
  const [leads, setLeads] = useState<any[]>(initialCrm?.leads || [])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState("")
  const [stageFilter, setStageFilter] = useState<string>("ALL")

  const [leadForm, setLeadForm] = useState({
    name: "",
    email: "",
    phone: "",
    companyName: "",
    source: "LINKEDIN",
    nextFollowUpAt: "",
    notes: "",
  })
  const [activityForm, setActivityForm] = useState({
    type: "CALL",
    summary: "",
    detail: "",
    nextFollowUpAt: "",
  })
  const [progressForm, setProgressForm] = useState({
    targetLeads: 10,
    targetDemos: 5,
    targetWins: 2,
    actualLeads: 0,
    actualDemos: 0,
    actualWins: 0,
    notes: "",
    blockers: "",
  })
  const [payoutNote, setPayoutNote] = useState("")
  const [payoutMeta, setPayoutMeta] = useState<{
    availableBalance: number
    minPayout: number
    requests: any[]
  } | null>(null)

  const selected = useMemo(
    () => leads.find((l) => l.id === selectedId) || null,
    [leads, selectedId]
  )

  const filtered = useMemo(() => {
    if (stageFilter === "ALL") return leads
    return leads.filter((l) => l.stage === stageFilter)
  }, [leads, stageFilter])

  const reloadLeads = async () => {
    const res = await axios.get("/api/partner/leads", { headers: authHeaders() })
    if (res.data.success) setLeads(res.data.data || [])
  }

  const reloadPayouts = async () => {
    const res = await axios.get("/api/partner/payout-requests", { headers: authHeaders() })
    if (res.data.success) setPayoutMeta(res.data.data)
  }

  useEffect(() => {
    if (initialCrm) {
      setCrm(initialCrm)
      setLeads(initialCrm.leads || [])
    }
  }, [initialCrm])

  useEffect(() => {
    if (tab === "payouts") void reloadPayouts().catch(() => null)
    if (tab === "assets") {
      void axios
        .get("/api/partner/assets", { headers: authHeaders() })
        .then((res) => {
          if (res.data.success) {
            setCrm((c: any) => ({ ...(c || {}), assets: res.data.data || [] }))
          }
        })
        .catch(() => null)
    }
    if (tab === "progress") {
      void axios
        .get("/api/partner/progress", { headers: authHeaders() })
        .then((res) => {
          if (res.data.success) {
            setCrm((c: any) => ({ ...(c || {}), progressReports: res.data.data || [] }))
          }
        })
        .catch(() => null)
    }
  }, [tab])

  const createLead = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg("")
    try {
      const res = await axios.post(
        "/api/partner/leads",
        {
          ...leadForm,
          nextFollowUpAt: leadForm.nextFollowUpAt || undefined,
          initialNote: leadForm.notes || undefined,
        },
        { headers: authHeaders() }
      )
      if (!res.data.success) throw new Error(res.data.message)
      setLeadForm({
        name: "",
        email: "",
        phone: "",
        companyName: "",
        source: "LINKEDIN",
        nextFollowUpAt: "",
        notes: "",
      })
      setMsg("Lead added")
      await reloadLeads()
    } catch (err: any) {
      setMsg(err?.response?.data?.message || err.message || "Failed")
    } finally {
      setBusy(false)
    }
  }

  const setStage = async (leadId: number, stage: string) => {
    setBusy(true)
    try {
      await axios.patch(`/api/partner/leads/${leadId}`, { stage }, { headers: authHeaders() })
      await reloadLeads()
    } catch (err: any) {
      setMsg(err?.response?.data?.message || "Could not update stage")
    } finally {
      setBusy(false)
    }
  }

  const addActivity = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedId) return
    setBusy(true)
    setMsg("")
    try {
      const res = await axios.post(
        `/api/partner/leads/${selectedId}/activities`,
        {
          ...activityForm,
          nextFollowUpAt: activityForm.nextFollowUpAt || undefined,
        },
        { headers: authHeaders() }
      )
      if (!res.data.success) throw new Error(res.data.message)
      setActivityForm({ type: "CALL", summary: "", detail: "", nextFollowUpAt: "" })
      setMsg("Activity logged")
      const detail = await axios.get(`/api/partner/leads/${selectedId}`, { headers: authHeaders() })
      if (detail.data.success) {
        setLeads((prev) => prev.map((l) => (l.id === selectedId ? detail.data.data : l)))
      }
      await reloadLeads()
    } catch (err: any) {
      setMsg(err?.response?.data?.message || err.message || "Failed")
    } finally {
      setBusy(false)
    }
  }

  const submitProgress = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg("")
    try {
      const res = await axios.post("/api/partner/progress", progressForm, {
        headers: authHeaders(),
      })
      if (!res.data.success) throw new Error(res.data.message)
      setMsg(res.data.message || "Progress submitted")
      const list = await axios.get("/api/partner/progress", { headers: authHeaders() })
      if (list.data.success) {
        setCrm((c: any) => ({ ...(c || {}), progressReports: list.data.data }))
      }
    } catch (err: any) {
      setMsg(err?.response?.data?.message || err.message || "Failed")
    } finally {
      setBusy(false)
    }
  }

  const requestPayout = async () => {
    setBusy(true)
    setMsg("")
    try {
      const res = await axios.post(
        "/api/partner/payout-requests",
        { note: payoutNote || undefined },
        { headers: authHeaders() }
      )
      if (!res.data.success) throw new Error(res.data.message)
      setMsg(res.data.message || "Payout requested")
      setPayoutNote("")
      await reloadPayouts()
    } catch (err: any) {
      setMsg(err?.response?.data?.message || err.message || "Failed")
    } finally {
      setBusy(false)
    }
  }

  const funnel = crm?.funnel || { clicks: 0, signups: 0, trials: 0, paid: 0 }
  const overdue = crm?.overdueFollowUps || []
  const stageCounts = crm?.stageCounts || {}
  const assets = crm?.assets || []
  const reports = crm?.progressReports || []

  return (
    <div className="pd-crm">
      {msg ? <div className="pd-crm__msg">{msg}</div> : null}

      <div className="pd-crm__tabs">
        {(
          [
            ["pipeline", "Lead pipeline"],
            ["progress", "Weekly progress"],
            ["assets", "Shared assets"],
            ["payouts", "Payout request"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`pd-crm__tab${tab === id ? " is-on" : ""}`}
            onClick={() => setTab(id)}
          >
            {label}
            {id === "pipeline" && overdue.length > 0 ? (
              <span className="pd-crm__badge">{overdue.length}</span>
            ) : null}
          </button>
        ))}
      </div>

      {/* Funnel always visible */}
      <div className="pd-crm__funnel">
        <div>
          <strong>{funnel.clicks}</strong>
          <span>Link clicks</span>
        </div>
        <div>
          <strong>{funnel.signups}</strong>
          <span>Signups</span>
        </div>
        <div>
          <strong>{funnel.trials}</strong>
          <span>Trials</span>
        </div>
        <div>
          <strong>{funnel.paid}</strong>
          <span>Paid</span>
        </div>
      </div>

      {tab === "pipeline" && (
        <div className="pd-crm__grid">
          <div className="pd-crm__col">
            {overdue.length > 0 ? (
              <div className="pd-crm__alert">
                <strong>{overdue.length} overdue follow-up{overdue.length === 1 ? "" : "s"}</strong>
                <ul>
                  {overdue.slice(0, 5).map((l: any) => (
                    <li key={l.id}>
                      <button type="button" onClick={() => setSelectedId(l.id)}>
                        {l.name}
                      </button>{" "}
                      · due {fmtDate(l.nextFollowUpAt)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="pd-crm__stages">
              <button
                type="button"
                className={stageFilter === "ALL" ? "is-on" : ""}
                onClick={() => setStageFilter("ALL")}
              >
                All ({leads.length})
              </button>
              {STAGES.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={stageFilter === s ? "is-on" : ""}
                  onClick={() => setStageFilter(s)}
                >
                  {s} ({stageCounts[s] || 0})
                </button>
              ))}
            </div>

            <form className="pd-crm__form" onSubmit={createLead}>
              <div className="pd-crm__form-title">Add lead</div>
              <input
                required
                placeholder="Name"
                value={leadForm.name}
                onChange={(e) => setLeadForm({ ...leadForm, name: e.target.value })}
              />
              <input
                placeholder="Email"
                type="email"
                value={leadForm.email}
                onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })}
              />
              <input
                placeholder="Company"
                value={leadForm.companyName}
                onChange={(e) => setLeadForm({ ...leadForm, companyName: e.target.value })}
              />
              <select
                value={leadForm.source}
                onChange={(e) => setLeadForm({ ...leadForm, source: e.target.value })}
              >
                {SOURCES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={leadForm.nextFollowUpAt}
                onChange={(e) => setLeadForm({ ...leadForm, nextFollowUpAt: e.target.value })}
              />
              <button type="submit" disabled={busy}>
                Add lead
              </button>
            </form>

            <ul className="pd-crm__leads">
              {filtered.map((l) => (
                <li key={l.id} className={selectedId === l.id ? "is-on" : ""}>
                  <button type="button" className="pd-crm__lead" onClick={() => setSelectedId(l.id)}>
                    <div>
                      <strong>{l.name}</strong>
                      <span>
                        {l.companyName || l.email || "—"} · {l.source.replace(/_/g, " ")}
                      </span>
                    </div>
                    <em>{l.stage}</em>
                  </button>
                </li>
              ))}
              {filtered.length === 0 ? <li className="pd-crm__empty">No leads in this stage.</li> : null}
            </ul>
          </div>

          <div className="pd-crm__col">
            {!selected ? (
              <div className="pd-crm__empty-panel">Select a lead to update stage and log activity.</div>
            ) : (
              <>
                <div className="pd-crm__detail-head">
                  <div>
                    <h3>{selected.name}</h3>
                    <p>
                      {[selected.email, selected.phone, selected.companyName].filter(Boolean).join(" · ") ||
                        "No contact details"}
                    </p>
                  </div>
                  <select
                    value={selected.stage}
                    disabled={busy}
                    onChange={(e) => void setStage(selected.id, e.target.value)}
                  >
                    {STAGES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="pd-crm__meta">
                  Source: {String(selected.source || "").replace(/_/g, " ")} · Next follow-up:{" "}
                  {fmtDate(selected.nextFollowUpAt)}
                </p>

                <form className="pd-crm__form" onSubmit={addActivity}>
                  <div className="pd-crm__form-title">Log activity</div>
                  <select
                    value={activityForm.type}
                    onChange={(e) => setActivityForm({ ...activityForm, type: e.target.value })}
                  >
                    {ACTIVITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Summary (e.g. Discovery call)"
                    value={activityForm.summary}
                    onChange={(e) => setActivityForm({ ...activityForm, summary: e.target.value })}
                  />
                  <textarea
                    placeholder="Notes"
                    rows={3}
                    value={activityForm.detail}
                    onChange={(e) => setActivityForm({ ...activityForm, detail: e.target.value })}
                  />
                  <label className="pd-crm__label">
                    Next follow-up
                    <input
                      type="date"
                      value={activityForm.nextFollowUpAt}
                      onChange={(e) =>
                        setActivityForm({ ...activityForm, nextFollowUpAt: e.target.value })
                      }
                    />
                  </label>
                  <button type="submit" disabled={busy}>
                    Save activity
                  </button>
                </form>

                <ul className="pd-crm__acts">
                  {(selected.activities || []).map((a: any) => (
                    <li key={a.id}>
                      <strong>{a.type}</strong> · {a.summary}
                      <span>{fmtDate(a.occurredAt)}</span>
                      {a.detail ? <p>{a.detail}</p> : null}
                    </li>
                  ))}
                  {(selected.activities || []).length === 0 ? (
                    <li className="pd-crm__empty">No activity yet.</li>
                  ) : null}
                </ul>
              </>
            )}
          </div>
        </div>
      )}

      {tab === "progress" && (
        <div className="pd-crm__split">
          <form className="pd-crm__form" onSubmit={submitProgress}>
            <div className="pd-crm__form-title">This week’s progress</div>
            <div className="pd-crm__nums">
              {(
                [
                  ["targetLeads", "Target leads"],
                  ["actualLeads", "Actual leads"],
                  ["targetDemos", "Target demos"],
                  ["actualDemos", "Actual demos"],
                  ["targetWins", "Target wins"],
                  ["actualWins", "Actual wins"],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min={0}
                    value={(progressForm as any)[key]}
                    onChange={(e) =>
                      setProgressForm({ ...progressForm, [key]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
            </div>
            <textarea
              placeholder="What went well / plan for next week"
              rows={3}
              value={progressForm.notes}
              onChange={(e) => setProgressForm({ ...progressForm, notes: e.target.value })}
            />
            <textarea
              placeholder="Blockers"
              rows={2}
              value={progressForm.blockers}
              onChange={(e) => setProgressForm({ ...progressForm, blockers: e.target.value })}
            />
            <button type="submit" disabled={busy}>
              Submit weekly report
            </button>
          </form>

          <div className="pd-crm__list-card">
            <div className="pd-crm__form-title">Recent reports</div>
            <ul className="pd-crm__reports">
              {reports.map((r: any) => (
                <li key={r.id}>
                  <div>
                    <strong>
                      {fmtDate(r.weekStart)} – {fmtDate(r.weekEnd)}
                    </strong>
                    <span className="pd-crm__pill">{r.status}</span>
                  </div>
                  <p>
                    Leads {r.actualLeads}/{r.targetLeads} · Demos {r.actualDemos}/{r.targetDemos} ·
                    Wins {r.actualWins}/{r.targetWins}
                  </p>
                  {r.adminFeedback ? <em>Admin: {r.adminFeedback}</em> : null}
                </li>
              ))}
              {reports.length === 0 ? <li className="pd-crm__empty">No reports yet.</li> : null}
            </ul>
          </div>
        </div>
      )}

      {tab === "assets" && (
        <div className="pd-crm__assets">
          {assets.length === 0 ? (
            <p className="pd-crm__empty">No shared assets yet. Ask admin to upload pitch decks.</p>
          ) : (
            assets.map((a: any) => (
              <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="pd-crm__asset">
                <strong>{a.title}</strong>
                <span>{a.category}</span>
                {a.description ? <p>{a.description}</p> : null}
              </a>
            ))
          )}
        </div>
      )}

      {tab === "payouts" && (
        <div className="pd-crm__split">
          <div className="pd-crm__list-card">
            <div className="pd-crm__form-title">Request payout</div>
            <p className="pd-crm__meta">
              Available pending commission:{" "}
              <strong>
                {money(payoutMeta?.availableBalance ?? pendingCommission ?? 0)}
              </strong>
              {payoutMeta?.minPayout != null ? ` · Min $${payoutMeta.minPayout}` : ""}
            </p>
            <textarea
              placeholder="Optional note for admin (bank / PayPal details if needed)"
              rows={3}
              value={payoutNote}
              onChange={(e) => setPayoutNote(e.target.value)}
            />
            <button type="button" disabled={busy} onClick={() => void requestPayout()}>
              Request full available payout
            </button>
          </div>
          <div className="pd-crm__list-card">
            <div className="pd-crm__form-title">Your requests</div>
            <ul className="pd-crm__reports">
              {(payoutMeta?.requests || []).map((r: any) => (
                <li key={r.id}>
                  <div>
                    <strong>{money(Number(r.amount))}</strong>
                    <span className="pd-crm__pill">{r.status}</span>
                  </div>
                  <p>{fmtDate(r.createdAt)}</p>
                  {r.adminNote ? <em>Admin: {r.adminNote}</em> : null}
                </li>
              ))}
              {(payoutMeta?.requests || []).length === 0 ? (
                <li className="pd-crm__empty">No payout requests yet.</li>
              ) : null}
            </ul>
          </div>
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: CRM_CSS }} />
    </div>
  )
}

const CRM_CSS = `
.pd-crm { display: grid; gap: 14px; }
.pd-crm__msg { background:#fff8eb;border:1px solid #f3e0b5;color:#0b1e36;border-radius:12px;padding:10px 12px;font-size:13px;font-weight:700; }
.pd-crm__tabs { display:flex;flex-wrap:wrap;gap:8px; }
.pd-crm__tab { border:1px solid #e6e0d6;background:#fff;border-radius:999px;padding:8px 12px;font-size:12px;font-weight:800;color:#4a5d73;cursor:pointer; }
.pd-crm__tab.is-on { background:#061525;color:#fcd34d;border-color:#061525; }
.pd-crm__badge { margin-left:6px;background:#d97706;color:#061525;border-radius:999px;padding:1px 6px;font-size:10px; }
.pd-crm__funnel { display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px; }
.pd-crm__funnel > div { background:#fff;border:1px solid #e6e0d6;border-radius:14px;padding:12px;display:grid;gap:4px; }
.pd-crm__funnel strong { font-size:20px;color:#061525; }
.pd-crm__funnel span { font-size:11px;font-weight:700;color:#4a5d73;text-transform:uppercase;letter-spacing:0.04em; }
.pd-crm__grid { display:grid;gap:12px; }
@media (min-width:900px){ .pd-crm__grid{ grid-template-columns:1fr 1fr; } }
.pd-crm__col, .pd-crm__list-card { background:#fff;border:1px solid #e6e0d6;border-radius:16px;padding:14px;display:grid;gap:12px;align-content:start; }
.pd-crm__alert { background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:10px 12px;font-size:13px;color:#991b1b; }
.pd-crm__alert ul { margin:8px 0 0;padding-left:16px; }
.pd-crm__alert button { background:none;border:none;color:#991b1b;font-weight:800;cursor:pointer;padding:0;text-decoration:underline; }
.pd-crm__stages { display:flex;flex-wrap:wrap;gap:6px; }
.pd-crm__stages button { border:1px solid #e6e0d6;background:#fbf8f2;border-radius:999px;padding:5px 9px;font-size:10px;font-weight:800;cursor:pointer;color:#4a5d73; }
.pd-crm__stages button.is-on { background:#0b1e36;color:#fcd34d;border-color:#0b1e36; }
.pd-crm__form { display:grid;gap:8px; }
.pd-crm__form-title { font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#d97706; }
.pd-crm__form input, .pd-crm__form select, .pd-crm__form textarea, .pd-crm__list-card textarea { width:100%;border:1px solid #e6e0d6;border-radius:10px;padding:10px 11px;font-size:13px;box-sizing:border-box; }
.pd-crm__form button, .pd-crm__list-card > button { border:none;border-radius:12px;padding:11px 14px;background:#061525;color:#fff;font-weight:800;font-size:13px;cursor:pointer; }
.pd-crm__form button:disabled, .pd-crm__list-card > button:disabled { opacity:0.6; }
.pd-crm__leads { list-style:none;margin:0;padding:0;display:grid;gap:6px;max-height:360px;overflow:auto; }
.pd-crm__lead { width:100%;display:flex;justify-content:space-between;gap:8px;text-align:left;border:1px solid #e6e0d6;background:#ffFEFB;border-radius:12px;padding:10px 12px;cursor:pointer; }
.pd-crm__leads li.is-on .pd-crm__lead { border-color:#d97706;background:#fff8eb; }
.pd-crm__lead strong { display:block;color:#0b1e36;font-size:13px; }
.pd-crm__lead span { display:block;margin-top:2px;font-size:11px;color:#4a5d73; }
.pd-crm__lead em { font-style:normal;font-size:10px;font-weight:800;color:#d97706; }
.pd-crm__empty, .pd-crm__empty-panel { color:#8a9bb0;font-size:13px;padding:12px; }
.pd-crm__detail-head { display:flex;justify-content:space-between;gap:10px;align-items:flex-start; }
.pd-crm__detail-head h3 { margin:0;font-size:18px;color:#0b1e36; }
.pd-crm__detail-head p { margin:4px 0 0;font-size:12px;color:#4a5d73; }
.pd-crm__detail-head select { border:1px solid #e6e0d6;border-radius:10px;padding:8px 10px;font-weight:800; }
.pd-crm__meta { margin:0;font-size:12px;color:#4a5d73; }
.pd-crm__label { display:grid;gap:4px;font-size:11px;font-weight:700;color:#4a5d73; }
.pd-crm__acts { list-style:none;margin:0;padding:0;display:grid;gap:8px;max-height:280px;overflow:auto; }
.pd-crm__acts li { border:1px solid #f0ebe3;border-radius:12px;padding:10px;font-size:13px; }
.pd-crm__acts span { float:right;font-size:11px;color:#8a9bb0; }
.pd-crm__acts p { margin:6px 0 0;color:#4a5d73;white-space:pre-wrap; }
.pd-crm__split { display:grid;gap:12px; }
@media (min-width:900px){ .pd-crm__split{ grid-template-columns:1fr 1fr; } }
.pd-crm__nums { display:grid;grid-template-columns:1fr 1fr;gap:8px; }
.pd-crm__nums label { display:grid;gap:4px;font-size:11px;font-weight:700;color:#4a5d73; }
.pd-crm__reports { list-style:none;margin:0;padding:0;display:grid;gap:8px; }
.pd-crm__reports li { border:1px solid #f0ebe3;border-radius:12px;padding:10px 12px;font-size:13px; }
.pd-crm__reports p { margin:6px 0 0;color:#4a5d73; }
.pd-crm__reports em { display:block;margin-top:6px;color:#d97706;font-style:normal;font-size:12px; }
.pd-crm__pill { margin-left:8px;font-size:10px;font-weight:800;color:#d97706; }
.pd-crm__assets { display:grid;gap:10px;grid-template-columns:1fr; }
@media (min-width:700px){ .pd-crm__assets{ grid-template-columns:1fr 1fr; } }
.pd-crm__asset { display:block;text-decoration:none;background:#fff;border:1px solid #e6e0d6;border-radius:14px;padding:14px;color:inherit; }
.pd-crm__asset strong { display:block;color:#0b1e36; }
.pd-crm__asset span { display:inline-block;margin-top:6px;font-size:10px;font-weight:800;text-transform:uppercase;color:#d97706; }
.pd-crm__asset p { margin:8px 0 0;font-size:13px;color:#4a5d73; }
`
