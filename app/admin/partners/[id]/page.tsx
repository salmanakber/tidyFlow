"use client"

import { useEffect, useMemo, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import Link from "next/link"
import {
  ArrowLeft,
  RefreshCw,
  CheckCircle2,
  Banknote,
  FileText,
  Megaphone,
  Copy,
  KeyRound,
  ExternalLink,
  Users,
  Target,
  ClipboardList,
  AlertTriangle,
  Trash2,
} from "lucide-react"
import {
  OpsPageHeader,
  OpsCard,
  OpsPrimaryButton,
  OpsFlash,
  OpsKpi,
} from "@/components/ops/OpsChrome"
import { uiDateLocale } from "@/i18n/useTx"

function authHeaders() {
  const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
  return { Authorization: `Bearer ${token}` }
}

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n || 0)
}

function displayName(p: any) {
  return [p?.firstName, p?.lastName].filter(Boolean).join(" ") || p?.companyName || p?.email || "—"
}

type Section =
  | "overview"
  | "crm"
  | "commissions"
  | "payouts"
  | "claims"
  | "tools"
  | "investor"

export default function AdminPartnerDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = String(params?.id || "")
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState<string | null>(null)
  const [messageOk, setMessageOk] = useState(true)
  const [section, setSection] = useState<Section>("overview")
  const [commissionPercent, setCommissionPercent] = useState(10)
  const [manualCompanyId, setManualCompanyId] = useState("")
  const [updateTitle, setUpdateTitle] = useState("")
  const [updateBody, setUpdateBody] = useState("")
  const [docTitle, setDocTitle] = useState("")
  const [docUrl, setDocUrl] = useState("")
  const [tempPassword, setTempPassword] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const origin = useMemo(() => {
    if (typeof window === "undefined") return ""
    return window.location.origin
  }, [])

  const load = async () => {
    setLoading(true)
    try {
      const res = await axios.get(`/api/admin/partners/${id}`, { headers: authHeaders() })
      if (res.data.success) {
        setData(res.data.data)
        setCommissionPercent(Number(res.data.data?.partner?.commissionPercent || 10))
      }
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || "Failed to load")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (id) void load()
  }, [id])

  const action = async (payload: any) => {
    setMessage(null)
    setBusy(true)
    try {
      const res = await axios.post(`/api/admin/partners/${id}/actions`, payload, {
        headers: authHeaders(),
      })
      if (!res.data.success) throw new Error(res.data.message)
      if (payload.action === "reset-password" && res.data.data?.temporaryPassword) {
        setTempPassword(res.data.data.temporaryPassword)
      }
      setMessageOk(true)
      setMessage(res.data.message || "Done")
      await load()
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || err.message || "Action failed")
    } finally {
      setBusy(false)
    }
  }

  const saveCommission = async () => {
    setBusy(true)
    try {
      await axios.patch(
        `/api/admin/partners/${id}`,
        { commissionPercent },
        { headers: authHeaders() }
      )
      setMessageOk(true)
      setMessage("Commission updated")
      await load()
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || "Update failed")
    } finally {
      setBusy(false)
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setMessageOk(true)
      setMessage("Copied")
    } catch {
      setMessage(text)
    }
  }

  if (loading) {
    return (
      <AdminLayout>
        <div className="p-10 text-center text-sm text-slate-500">Loading partner…</div>
      </AdminLayout>
    )
  }

  if (!data?.partner) {
    return (
      <AdminLayout>
        <div className="mx-auto max-w-lg space-y-4 p-10 text-center">
          <p className="text-slate-600">Partner not found</p>
          <button
            type="button"
            onClick={() => router.push("/admin/partners")}
            className="text-sm font-bold text-amber-800 hover:underline"
          >
            Back to partners
          </button>
        </div>
      </AdminLayout>
    )
  }

  const p = data.partner
  const isMarketer = p.type === "MARKETER"
  const summary = data.summary || {}
  const investment = data.investment
  const crm = data.crm || {}
  const funnel = crm.funnel || { clicks: 0, signups: 0, trials: 0, paid: 0 }
  const leads = crm.leads || []
  const overdue = crm.overdueFollowUps || []
  const progressReports = crm.progressReports || []
  const payoutRequests = crm.payoutRequests || []
  const stageCounts = crm.stageCounts || {}
  const status = String(p.status || "").toUpperCase()
  const statusClass =
    status === "ACTIVE"
      ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20"
      : status === "PENDING"
        ? "bg-amber-50 text-amber-800 ring-amber-600/20"
        : "bg-red-50 text-red-800 ring-red-600/20"
  const refLink = p.referralCode ? `${origin}/account/login?ref=${p.referralCode}` : ""

  const deletePartner = async () => {
    const label = displayName(p)
    if (
      !confirm(
        `Permanently delete ${label} (${p.email})?\n\nThis removes their leads, commissions, claims, and payout history. Prefer Suspend if you only want to block login.`
      )
    ) {
      return
    }
    if (!confirm("This cannot be undone. Delete permanently?")) return
    setBusy(true)
    setMessage(null)
    try {
      const res = await axios.delete(`/api/admin/partners/${id}`, { headers: authHeaders() })
      if (!res.data.success) throw new Error(res.data.message || "Delete failed")
      router.push("/admin/partners")
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || err.message || "Delete failed")
      setBusy(false)
    }
  }

  const tabs: { id: Section; label: string; show?: boolean }[] = isMarketer
    ? [
        { id: "overview", label: "Overview" },
        { id: "crm", label: "Sales CRM" },
        { id: "commissions", label: "Commissions" },
        { id: "payouts", label: "Payouts" },
        { id: "claims", label: "Claims" },
        { id: "tools", label: "Tools" },
      ]
    : [
        { id: "overview", label: "Overview" },
        { id: "investor", label: "Updates & docs" },
        { id: "tools", label: "Access" },
      ]

  const fieldCls =
    "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-navy-900 outline-none ring-amber-500/30 focus:border-amber-500 focus:ring-2"

  return (
    <AdminLayout>
      <div className="mx-auto max-w-7xl space-y-5 p-5 md:p-6">
        <OpsPageHeader
          eyebrow={isMarketer ? "Marketer" : "Investor"}
          title={displayName(p)}
          subtitle={`${p.email} · Portal: /partner/login`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/admin/partners"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft size={16} /> All partners
              </Link>
              <button
                type="button"
                onClick={() => load()}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw size={16} /> Refresh
              </button>
              <OpsPrimaryButton
                disabled={busy}
                onClick={() => {
                  if (confirm("Reset password and email a new temporary password?")) {
                    void action({ action: "reset-password" })
                  }
                }}
              >
                <KeyRound size={15} /> Reset password
              </OpsPrimaryButton>
              <button
                type="button"
                disabled={busy}
                onClick={() => void deletePartner()}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-red-200 bg-white px-4 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 size={15} /> Delete
              </button>
            </div>
          }
        />

        {message ? (
          <OpsFlash ok={messageOk} text={message} onClose={() => setMessage(null)} />
        ) : null}

        {tempPassword ? (
          <OpsCard className="border-amber-200 bg-amber-50/50">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-bold text-navy-900">New temporary password:</span>
              <code className="rounded-lg border border-amber-200 bg-white px-2 py-1 font-mono text-xs font-bold text-navy-900">
                {tempPassword}
              </code>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                onClick={() => copy(tempPassword)}
              >
                <Copy size={12} /> Copy
              </button>
              <button
                type="button"
                className="text-xs font-semibold text-slate-500 hover:underline"
                onClick={() => setTempPassword(null)}
              >
                Dismiss
              </button>
            </div>
          </OpsCard>
        ) : null}

        <OpsCard className="overflow-hidden p-0">
          <div className="flex flex-col gap-4 border-b border-slate-100 bg-gradient-to-br from-[#FBF8F2] to-white p-5 md:flex-row md:items-center md:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-inset ${statusClass}`}
                >
                  {status.toLowerCase()}
                </span>
                <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  {p.type}
                </span>
                {p.companyName ? (
                  <span className="text-sm text-slate-600">{p.companyName}</span>
                ) : null}
              </div>
              {refLink ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                  <span className="text-xs font-bold uppercase text-slate-500">Referral</span>
                  <code className="rounded-lg border border-amber-100 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900">
                    {p.referralCode}
                  </code>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                    onClick={() => copy(refLink)}
                  >
                    <Copy size={12} /> Copy link
                  </button>
                  <a
                    href={refLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:underline"
                  >
                    Open <ExternalLink size={12} />
                  </a>
                </div>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {(["ACTIVE", "PENDING", "SUSPENDED", "INACTIVE"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={busy || status === s}
                  onClick={() => action({ action: "set-status", status: s })}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold ring-1 ring-inset disabled:opacity-40 ${
                    status === s
                      ? "bg-navy-900 text-amber-300 ring-navy-900"
                      : "bg-white text-slate-700 ring-slate-200 hover:bg-amber-50"
                  }`}
                >
                  {s.toLowerCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSection(t.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  section === t.id
                    ? "bg-navy-900 text-amber-300"
                    : "bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-amber-50"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="space-y-5 p-5">
            {section === "overview" && isMarketer && (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
                  <OpsKpi label="Customers" value={String(summary.customersBrought ?? 0)} />
                  <OpsKpi label="Link clicks" value={String(summary.linkClicks ?? funnel.clicks ?? 0)} />
                  <OpsKpi label="Revenue" value={money(summary.totalRevenueCollected || 0)} />
                  <OpsKpi label="Commission" value={money(summary.totalCommissionEarned || 0)} />
                  <OpsKpi label="Pending" value={money(summary.pendingCommission || 0)} />
                  <OpsKpi
                    label="Overdue follow-ups"
                    value={String(summary.overdueFollowUps ?? overdue.length)}
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  {[
                    { label: "Clicks", value: funnel.clicks },
                    { label: "Signups", value: funnel.signups },
                    { label: "Trials", value: funnel.trials },
                    { label: "Paid", value: funnel.paid },
                  ].map((f) => (
                    <div
                      key={f.label}
                      className="rounded-xl border border-slate-200 bg-[#FBF8F2] px-4 py-3"
                    >
                      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                        {f.label}
                      </div>
                      <div className="mt-1 text-2xl font-extrabold tabular-nums text-navy-900">
                        {f.value ?? 0}
                      </div>
                    </div>
                  ))}
                </div>

                <Panel title="Referred companies">
                  <Table
                    headers={["Company", "Plan", "Status", "Joined"]}
                    rows={(data.companies || []).map((c: any) => [
                      c.name,
                      c.planTier || "—",
                      c.subscriptionStatus || "—",
                      c.createdAt ? new Date(c.createdAt).toLocaleDateString() : "—",
                    ])}
                  />
                </Panel>
              </>
            )}

            {section === "overview" && !isMarketer && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <OpsKpi label="Investment" value={money(Number(investment?.amount || 0))} />
                <OpsKpi label="Equity" value={`${Number(investment?.equityPercent || 0)}%`} />
                <OpsKpi label="MRR (approx)" value={money(data.platformMetrics?.mrrApprox || 0)} />
                <OpsKpi
                  label="Customers"
                  value={String(data.platformMetrics?.totalCompanies || 0)}
                />
              </div>
            )}

            {section === "crm" && isMarketer && (
              <>
                {overdue.length > 0 && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    <div className="mb-2 flex items-center gap-2 font-bold">
                      <AlertTriangle size={16} /> {overdue.length} overdue follow-up
                      {overdue.length === 1 ? "" : "s"}
                    </div>
                    <ul className="space-y-1 text-xs">
                      {overdue.slice(0, 8).map((l: any) => (
                        <li key={l.id}>
                          {l.name}
                          {l.companyName ? ` · ${l.companyName}` : ""} —{" "}
                          {l.nextFollowUpAt
                            ? new Date(l.nextFollowUpAt).toLocaleDateString()
                            : "—"}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {Object.entries(stageCounts).map(([stage, count]) => (
                    <span
                      key={stage}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-700 ring-1 ring-inset ring-slate-200"
                    >
                      <Target size={12} className="text-amber-700" />
                      {stage}: {count as number}
                    </span>
                  ))}
                </div>

                <Panel title={`Pipeline (${leads.length} leads)`}>
                  <Table
                    headers={["Lead", "Company", "Stage", "Source", "Follow-up", "Activities"]}
                    rows={leads.map((l: any) => [
                      l.name + (l.email ? `\n${l.email}` : ""),
                      l.companyName || "—",
                      l.stage,
                      l.source,
                      l.nextFollowUpAt
                        ? new Date(l.nextFollowUpAt).toLocaleDateString()
                        : "—",
                      String(l._count?.activities ?? l.activities?.length ?? 0),
                    ])}
                  />
                </Panel>

                <Panel title="Weekly progress reports">
                  {progressReports.length === 0 ? (
                    <p className="p-4 text-sm text-slate-500">No progress reports yet.</p>
                  ) : (
                    <Table
                      headers={["Week", "Targets L/D/W", "Actuals L/D/W", "Status", "Notes"]}
                      rows={progressReports.map((r: any) => [
                        r.weekStart ? new Date(r.weekStart).toLocaleDateString() : "—",
                        `${r.targetLeads}/${r.targetDemos}/${r.targetWins}`,
                        `${r.actualLeads}/${r.actualDemos}/${r.actualWins}`,
                        r.status,
                        (r.notes || r.blockers || "—").slice(0, 80),
                      ])}
                    />
                  )}
                </Panel>

                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/admin/partners?tab=PROGRESS"
                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                  >
                    <ClipboardList size={12} /> Review all progress
                  </Link>
                  <Link
                    href="/admin/partners?tab=ASSETS"
                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                  >
                    <FileText size={12} /> Shared assets
                  </Link>
                  <Link
                    href="/admin/partners?tab=PAYOUTS"
                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                  >
                    <Banknote size={12} /> Payout requests
                  </Link>
                </div>
              </>
            )}

            {section === "commissions" && isMarketer && (
              <>
                <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-[#FBF8F2] p-4">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Commission %
                    </span>
                    <input
                      type="number"
                      className={`${fieldCls} w-28`}
                      value={commissionPercent}
                      onChange={(e) => setCommissionPercent(Number(e.target.value))}
                    />
                  </label>
                  <OpsPrimaryButton disabled={busy} onClick={saveCommission}>
                    Save rate
                  </OpsPrimaryButton>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => action({ action: "sync-commissions" })}
                    className="inline-flex h-10 items-center rounded-full border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Sync from billing
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => action({ action: "approve-commissions" })}
                    className="inline-flex h-10 items-center gap-1 rounded-full border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <CheckCircle2 size={14} /> Approve pending
                  </button>
                </div>
                <Panel title="Commission ledger">
                  <Table
                    headers={["Company", "Revenue", "Commission", "Rate", "Status", "Period"]}
                    rows={(data.commissions || []).map((c: any) => [
                      c.company?.name || "—",
                      money(Number(c.revenueAmount)),
                      money(Number(c.commissionAmount)),
                      `${c.commissionRate}%`,
                      c.status,
                      c.periodLabel || "—",
                    ])}
                  />
                </Panel>
              </>
            )}

            {section === "payouts" && isMarketer && (
              <>
                <div className="flex flex-wrap gap-2">
                  <OpsPrimaryButton
                    disabled={busy}
                    onClick={() => action({ action: "create-payout" })}
                  >
                    <Banknote size={15} /> Create payout from approved
                  </OpsPrimaryButton>
                  <Link
                    href="/admin/partners?tab=PAYOUTS"
                    className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Open request queue
                  </Link>
                </div>
                <Panel title="Payout requests (from marketer)">
                  <Table
                    headers={["Amount", "Status", "Note", "Requested"]}
                    rows={payoutRequests.map((r: any) => [
                      money(Number(r.amount || 0)),
                      r.status,
                      r.note || "—",
                      r.createdAt
                        ? new Date(r.createdAt).toLocaleString(uiDateLocale(), {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })
                        : "—",
                    ])}
                  />
                </Panel>
                <Panel title="Payouts">
                  <Table
                    headers={["Amount", "Status", "Method", "Paid at"]}
                    rows={(data.payouts || []).map((payout: any) => [
                      money(Number(payout.amount)),
                      payout.status,
                      payout.method || "—",
                      payout.paidAt ? new Date(payout.paidAt).toLocaleDateString() : "—",
                    ])}
                  />
                </Panel>
              </>
            )}

            {section === "claims" && isMarketer && (
              <Panel title="Client claims">
                <Table
                  headers={["Email", "Company", "Status", "Submitted"]}
                  rows={(data.claims || []).map((c: any) => [
                    c.customerEmail,
                    c.companyName || c.company?.name || "—",
                    c.status,
                    c.createdAt ? new Date(c.createdAt).toLocaleDateString() : "—",
                  ])}
                />
              </Panel>
            )}

            {section === "tools" && (
              <div className="grid gap-4 md:grid-cols-2">
                {isMarketer && (
                  <OpsCard>
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-navy-900">
                      <Users size={16} className="text-amber-700" /> Manual attribute
                    </h3>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="block flex-1 space-y-1">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                          Company ID
                        </span>
                        <input
                          className={fieldCls}
                          value={manualCompanyId}
                          onChange={(e) => setManualCompanyId(e.target.value)}
                          placeholder="e.g. 42"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy}
                        className="inline-flex h-10 items-center rounded-full border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        onClick={() =>
                          action({
                            action: "manual-referral",
                            companyId: Number(manualCompanyId),
                          })
                        }
                      >
                        Attribute
                      </button>
                    </div>
                  </OpsCard>
                )}
                <OpsCard>
                  <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-navy-900">
                    <KeyRound size={16} className="text-amber-700" /> Portal access
                  </h3>
                  <p className="mb-3 text-xs text-slate-500">
                    Partners sign in at <strong>/partner/login</strong> (not the company admin
                    login). Reset sends a new temporary password by email.
                  </p>
                  <OpsPrimaryButton
                    disabled={busy}
                    onClick={() => {
                      if (confirm("Reset password and email partner?")) {
                        void action({ action: "reset-password" })
                      }
                    }}
                  >
                    Reset &amp; email password
                  </OpsPrimaryButton>
                </OpsCard>
              </div>
            )}

            {section === "investor" && !isMarketer && (
              <>
                <OpsCard>
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-navy-900">
                    <Megaphone size={16} className="text-amber-700" /> Publish investor update
                  </h3>
                  <div className="space-y-2">
                    <input
                      className={fieldCls}
                      placeholder="Title"
                      value={updateTitle}
                      onChange={(e) => setUpdateTitle(e.target.value)}
                    />
                    <textarea
                      className="min-h-[96px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none ring-amber-500/30 focus:border-amber-500 focus:ring-2"
                      rows={3}
                      placeholder="Update body / narrative"
                      value={updateBody}
                      onChange={(e) => setUpdateBody(e.target.value)}
                    />
                    <OpsPrimaryButton
                      disabled={busy}
                      onClick={() =>
                        action({
                          action: "publish-update",
                          title: updateTitle,
                          body: updateBody,
                          metrics: data.platformMetrics,
                        })
                      }
                    >
                      Publish to this investor
                    </OpsPrimaryButton>
                  </div>
                </OpsCard>

                <OpsCard>
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-navy-900">
                    <FileText size={16} className="text-amber-700" /> Add data-room document
                  </h3>
                  <div className="mb-2 grid gap-2 md:grid-cols-2">
                    <input
                      className={fieldCls}
                      placeholder="Title"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                    />
                    <input
                      className={fieldCls}
                      placeholder="URL"
                      value={docUrl}
                      onChange={(e) => setDocUrl(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    className="inline-flex h-10 items-center rounded-full border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    onClick={() =>
                      action({
                        action: "add-document",
                        title: docTitle,
                        url: docUrl,
                        category: "report",
                      })
                    }
                  >
                    Add document
                  </button>
                </OpsCard>

                <Panel title="Updates">
                  <ul className="divide-y divide-slate-100">
                    {(data.updates || []).length === 0 ? (
                      <li className="p-4 text-sm text-slate-500">No updates yet.</li>
                    ) : (
                      (data.updates || []).map((u: any) => (
                        <li key={u.id} className="px-4 py-3">
                          <div className="font-bold text-navy-900">{u.title}</div>
                          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{u.body}</p>
                        </li>
                      ))
                    )}
                  </ul>
                </Panel>

                <Panel title="Documents">
                  <ul className="space-y-2 p-4">
                    {(data.documents || []).length === 0 ? (
                      <li className="text-sm text-slate-500">No documents yet.</li>
                    ) : (
                      (data.documents || []).map((d: any) => (
                        <li key={d.id}>
                          <a
                            href={d.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sm font-bold text-amber-800 hover:underline"
                          >
                            {d.title}
                          </a>
                          <span className="ml-2 text-xs text-slate-400">{d.category}</span>
                        </li>
                      ))
                    )}
                  </ul>
                </Panel>
              </>
            )}
          </div>
        </OpsCard>
      </div>
    </AdminLayout>
  )
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 bg-[#FBF8F2] px-4 py-3 text-sm font-bold text-navy-900">
        {title}
      </div>
      <div>{children}</div>
    </div>
  )
}

function Table({ headers, rows }: { headers: string[]; rows: string[][] }) {
  if (!rows.length) return <p className="p-4 text-sm text-slate-500">No rows yet.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {headers.map((h) => (
              <th key={h} className="px-4 py-2.5">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <tr key={i} className="hover:bg-amber-50/40">
              {r.map((cell, j) => (
                <td key={j} className="whitespace-pre-line px-4 py-2.5 text-slate-800">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
