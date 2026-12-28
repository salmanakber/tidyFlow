"use client"

import { useEffect, useMemo, useState } from "react"
import AdminLayout from "@/components/AdminLayout"
import ProtectedPage from "@/components/ProtectedPage"
import { adminGet, adminPost, formatDate, formatMoney } from "@/lib/admin-session"
import { useUrlQueryState } from "@/hooks/useUrlQueryState"
import {
  Wallet,
  AlertCircle,
  Play,
  FileDown,
  CheckCircle2,
  Banknote,
  X,
} from "lucide-react"
import {
  OpsPageHeader,
  OpsRefreshButton,
  OpsPrimaryButton,
  OpsFlash,
  OpsEmpty,
  OpsBadge,
  OpsKpi,
  OpsTableShell,
  OpsPagination,
  OpsSkeleton,
  opsTh,
  opsTd,
} from "@/components/ops/OpsChrome"
import {
  OpsDrawer,
  OpsField,
  OpsSecondaryButton,
  OpsRowAction,
  OpsDateField,
  opsFieldCls,
} from "@/components/ops/OpsForm"
import { OpsSpinner } from "@/components/ops/OpsLoader"
import { tx, useTx, uiDateLocale } from "@/i18n/useTx"
import Link from "next/link"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { ConnectedToolsStack, IntegrationMark, PageConnectedTools, useConnectedTools } from "@/components/ops/IntegrationMarks"

const PAGE_SIZE = 10

interface PayrollRecord {
  id: number
  status: string
  periodStart: string
  periodEnd: string
  totalAmount?: number
  netSalary?: number | null
  grossSalary?: number | null
  hoursWorked?: number | null
  payrollType?: string | null
  user?: { id: number; firstName?: string; lastName?: string; email?: string }
}

interface Alerts {
  pendingHoursCount: number
  unpaidPayrollCount: number
  pendingPayrollCount: number
  totalActionCount: number
}

function personName(u?: PayrollRecord["user"]) {
  if (!u) return "—"
  const n = [u.firstName, u.lastName].filter(Boolean).join(" ")
  return n || u.email || "—"
}

export default function PayrollPage() {
  const tx = useTx()
  return (
    <AdminLayout>
      <ProtectedPage>
        <PayrollContent />
      </ProtectedPage>
    </AdminLayout>
  )
}

function PayrollContent() {
  const tx = useTx()
  const { href: wsHref } = useCompanyWorkspace()
  const now = new Date()
  const [records, setRecords] = useState<PayrollRecord[]>([]); const [alerts, setAlerts] = useState<Alerts | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [generating, setGenerating] = useState(false)
  const [showRun, setShowRun] = useState(false)
  const ymd = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  const [periodStart, setPeriodStart] = useState(ymd(new Date(now.getFullYear(), now.getMonth(), 1)))
  const [periodEnd, setPeriodEnd] = useState(ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)))
  const [payrollType, setPayrollType] = useState<"auto" | "hourly" | "fixed">("auto"); const [actionId, setActionId] = useState<number | null>(null)
  const [tab, setTab] = useUrlQueryState("status", "all")
  const [page, setPage] = useState(1)
  const [gustoOn, setGustoOn] = useState(false)
  const [gustoNoticeOpen, setGustoNoticeOpen] = useState(true)
  const connectedTools = useConnectedTools()

  useEffect(() => {
    try {
      setGustoNoticeOpen(localStorage.getItem("tidyflow_payroll_gusto_notice") !== "closed")
    } catch {
      setGustoNoticeOpen(true)
    }
  }, [])

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      const [listRes, alertsRes, hubRes] = await Promise.all([
        adminGet("/api/payroll", { params: { page: 1, limit: 50, month, year } }),
        adminGet("/api/payroll/alerts"),
        adminGet("/api/integrations/connections").catch(() => null),
      ])
      const gusto = hubRes?.data?.data?.connections?.find((row: any) => row.provider === "gusto")
      setGustoOn(gusto?.status === "connected")
      if (listRes.data.success) {
        const raw = listRes.data.data
        setRecords(Array.isArray(raw) ? raw : [])
      } else {
        setRecords([])
        setError(listRes.data.message || tx("Failed to load payroll"))
      }
      if (alertsRes.data.success) setAlerts(alertsRes.data.data)
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load payroll"))
      setRecords([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [month, year])

  useEffect(() => {
    setPage(1)
  }, [tab, month, year])

  const safeRecords = Array.isArray(records) ? records : []

  const stats = useMemo(() => {
    const pending = safeRecords.filter((r) => r.status === "pending").length
    const approved = safeRecords.filter((r) => r.status === "approved").length
    const paid = safeRecords.filter((r) => r.status === "paid").length
    const total = safeRecords.reduce(
      (s, r) => s + Number(r.netSalary ?? r.totalAmount ?? 0),
      0
    )
    return { pending, approved, paid, total }
  }, [safeRecords])

  const filtered =
    tab === "all" ? safeRecords : safeRecords.filter((r) => String(r.status) === tab)
  const pageSlice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const openRunForMonth = () => {
    const ymd = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    const start = ymd(new Date(year, month - 1, 1))
    const end = ymd(new Date(year, month, 0))
    setPeriodStart(start)
    setPeriodEnd(end)
    setShowRun(true)
  }

  const generate = async () => {
    try {
      setGenerating(true)
      setError("")
      const res = await adminPost("/api/payroll/generate", {
        periodStart,
        periodEnd,
        // auto = each cleaner's salaryType (monthly→fixed, hourly→hours); override only when set
        ...(payrollType !== "auto" ? { payrollType } : {}),
        useAutoTax: true,
        autoApproveHours: false,
      })
      if (res.data.success) {
        const count = res.data.data?.generated ?? res.data.generated ?? 0
        const gustoNotes = Array.isArray(res.data.data?.errors) ? res.data.data.errors.join(" ") : ""
        const detail =
          res.data.data?.message ||
          gustoNotes ||
          res.data.message ||
          `Generated ${count} record(s)`
        if (count > 0) {
          setToast(gustoNotes ? `${detail} ${gustoNotes}` : detail)
          setShowRun(false)
        } else {
          setError(detail || tx("No payroll records generated"))
        }
        await load()
      } else {
        setError(res.data.message || tx("Generate failed"))
      }
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Generate failed"))
    } finally {
      setGenerating(false)
    }
  }

  const setStatus = async (id: number, status: string) => {
    try {
      setActionId(id)
      const res = await adminPost(`/api/payroll/${id}/approve`, { status })
      if (res.data.success) {
        setToast(tx("Payroll marked {{status}}", { status: tx(status) }))
        await load()
      } else setError(res.data.message || tx("Update failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Update failed"))
    } finally {
      setActionId(null)
    }
  }

  const openInvoice = async (id: number) => {
    const popup = window.open("", "_blank")
    try {
      setActionId(id)
      setError("")
      await adminGet(`/api/payroll/${id}/invoice`)
      const pdf = await adminGet(`/api/payroll/${id}/invoice/download`, { responseType: "blob" })
      const blob = pdf.data instanceof Blob ? pdf.data : new Blob([pdf.data], { type: "application/pdf" })
      if (blob.type && blob.type.includes("application/json")) {
        const text = await blob.text()
        const parsed = JSON.parse(text)
        throw new Error(parsed.message || tx("Could not open invoice"))
      }
      const url = URL.createObjectURL(blob)
      if (popup) {
        popup.location.href = url
      } else {
        const opened = window.open(url, "_blank")
        if (!opened) {
          const link = document.createElement("a")
          link.href = url
          link.download = `payslip-${id}.pdf`
          link.click()
        }
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e: any) {
      if (popup) popup.close()
      const blob = e.response?.data
      if (blob instanceof Blob) {
        try {
          const parsed = JSON.parse(await blob.text())
          setError(parsed.message || tx("Could not open invoice"))
          return
        } catch {
          /* fall through */
        }
      }
      setError(e.response?.data?.message || e.message || tx("Could not open invoice"))
    } finally {
      setActionId(null)
    }
  }

  const syncGusto = async (id: number) => {
    try {
      setActionId(id)
      setError("")
      const res = await adminPost(`/api/payroll/${id}/gusto`)
      if (res.data?.success) setToast(res.data.message || tx("Payroll sent to Gusto"))
      else setError(res.data?.message || tx("Could not send payroll to Gusto"))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Could not send payroll to Gusto"))
    } finally {
      setActionId(null)
    }
  }

  const syncAllGusto = async () => {
    if (!filtered.length) return
    try {
      setActionId(-1)
      setError("")
      let synced = 0
      const notes: string[] = []
      for (const row of filtered) {
        try {
          const res = await adminPost(`/api/payroll/${row.id}/gusto`)
          if (res.data?.success && res.data?.data?.synced !== false) synced += 1
          else notes.push(res.data?.message || tx("Could not send payroll to Gusto"))
        } catch (e: any) {
          notes.push(e.response?.data?.message || tx("Could not send payroll to Gusto"))
        }
      }
      if (synced) setToast(tx("Synced {{count}} payroll records to Gusto").replace("{{count}}", String(synced)))
      if (notes.length) setError(notes.slice(0, 3).join(" "))
      else if (!synced) setError(tx("Could not sync payroll to Gusto"))
      await load()
    } finally {
      setActionId(null)
    }
  }

  const monthLabel = new Date(year, month - 1, 1).toLocaleString(uiDateLocale(), {
    month: "long",
    year: "numeric",
  })

  return (
    <div className="space-y-5">
      <OpsPageHeader
        eyebrow={tx("Finance")}
        title={tx("Payroll")}
        subtitle={tx("Generate, approve, and pay staff for the selected period")}
        actions={
          <div className="flex flex-wrap gap-2">
            <PageConnectedTools scope="payroll" />
            <OpsRefreshButton onClick={load} loading={loading} />
            {gustoOn ? (
              <OpsSecondaryButton onClick={() => void syncAllGusto()} disabled={actionId === -1 || !filtered.length}>
                {tx("Sync to Gusto")}
              </OpsSecondaryButton>
            ) : null}
            <OpsPrimaryButton onClick={openRunForMonth}>
              <Play size={14} />{tx("Run payroll")}</OpsPrimaryButton>
          </div>
        }
      />

      {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      {gustoNoticeOpen ? (
      <div className="relative overflow-hidden rounded-[24px] border border-[#F45D48]/20 bg-gradient-to-br from-[#fff7f5] via-white to-[#fff1ee] p-5 shadow-[0_18px_40px_rgba(244,93,72,0.08)] dark:from-navy-950 dark:via-control-darkCard dark:to-navy-950">
        <button
          type="button"
          aria-label={tx("Dismiss")}
          onClick={() => {
            setGustoNoticeOpen(false)
            try {
              localStorage.setItem("tidyflow_payroll_gusto_notice", "closed")
            } catch {
              /* ignore */
            }
          }}
          className="absolute right-3 top-3 rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-navy-900 dark:hover:bg-navy-900 dark:hover:text-white"
        >
          <X size={16} />
        </button>
        <div className="flex flex-col gap-4 pr-8 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <IntegrationMark provider="gusto" size="md" connected={gustoOn} />
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#F45D48]">{tx("Payroll connection")}</p>
              <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">{gustoOn ? tx("Gusto is connected") : tx("Connect Gusto payroll")}</h2>
              <p className="mt-1 max-w-xl text-sm text-slate-500">{tx("Keep staff pay, contractor payouts, and employee records aligned with TidyFlow payroll runs.")}</p>
            </div>
          </div>
          <Link href={wsHref("integrations")} className="inline-flex h-10 items-center justify-center rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300">
            {gustoOn ? tx("Manage Gusto") : tx("Connect Gusto")}
          </Link>
        </div>
      </div>
      ) : null}

      {alerts && (alerts.pendingPayrollCount > 0 || alerts.unpaidPayrollCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-navy-950 p-4 text-white shadow-sm">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20">
              <AlertCircle className="text-amber-400" size={18} />
            </span>
            <div className="text-sm">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-400">{tx("Actions needed")}</span>
              <p className="mt-0.5 text-slate-300">
                {tx("{{pending}} pending payroll · {{unpaid}} unpaid", {
                  pending: alerts.pendingPayrollCount,
                  unpaid: alerts.unpaidPayrollCount,
                })}
              </p>
            </div>
          </div>
          <OpsPrimaryButton onClick={openRunForMonth}>
            <Wallet size={14} />{tx("Run now")}</OpsPrimaryButton>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <OpsKpi label={tx("Pending")} value={stats.pending} />
        <OpsKpi label={tx("Approved")} value={stats.approved} />
        <OpsKpi label={tx("Paid")} value={stats.paid} />
        <OpsKpi label={tx("Period total")} value={formatMoney(stats.total)} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-control-border bg-white px-4 py-3 dark:border-amber-900/40 dark:bg-control-darkCard">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">{tx("Viewing period")}</p>
          <p className="text-sm font-bold text-navy-900 dark:text-white">{monthLabel}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className={`${opsFieldCls} h-9 w-auto py-1.5 text-xs font-semibold`}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {new Date(2000, i, 1).toLocaleString(uiDateLocale(), { month: "long" })}
              </option>
            ))}
          </select>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className={`${opsFieldCls} h-9 w-auto py-1.5 text-xs font-semibold`}
          >
            {[year - 1, year, year + 1].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      <OpsTableShell
        title={tx("Payroll records")}
        stickyHeader
        badge={
          <span className="rounded bg-navy-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
            {filtered.length}
          </span>
        }
        tabs={[
          { id: "all", label: tx("All") },
          { id: "pending", label: tx("Pending") },
          { id: "approved", label: tx("Approved") },
          { id: "paid", label: tx("Paid") },
        ]}
        activeTab={tab}
        onTabChange={setTab}
        footer={<span>{tx("STAFF PAY")} · {monthLabel}</span>}
      >
        {loading ? (
          <OpsSkeleton rows={6} cols={6} />
        ) : filtered.length === 0 ? (
          <OpsEmpty
            message={tx("No payroll records for this month")}
            hint={tx("Run payroll for the period to generate staff payment lines")}
            ctaLabel={tx("Run payroll")}
            onCta={openRunForMonth}
          />
        ) : (
          <>
            <table className="w-full text-left">
              <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
                <tr>
                  <th className={opsTh}>{tx("Employee")}</th>
                  <th className={opsTh}>{tx("Period")}</th>
                  <th className={opsTh}>{tx("Hours")}</th>
                  <th className={opsTh}>{tx("Net")}</th>
                  <th className={opsTh}>{tx("Status")}</th>
                  <th className={`${opsTh} text-right`}>{tx("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                {pageSlice.map((r) => (
                  <tr key={r.id} className="hover:bg-amber-50/40 dark:hover:bg-navy-900/50">
                    <td className={opsTd}>
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-100 text-xs font-bold text-navy-800 dark:bg-navy-900 dark:text-amber-400">
                          {personName(r.user).slice(0, 1).toUpperCase()}
                        </span>
                        <div>
                          <p className="flex items-center gap-2 font-bold text-navy-900 dark:text-white">
                            {personName(r.user)}
                            <ConnectedToolsStack
                              providers={["gusto", "quickbooks"]}
                              connected={connectedTools}
                              size="sm"
                            />
                          </p>
                          <p className="font-mono text-[10px] uppercase text-slate-400">
                            {r.payrollType || "—"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className={`${opsTd} text-slate-600 dark:text-slate-300`}>
                      {formatDate(r.periodStart)} – {formatDate(r.periodEnd)}
                    </td>
                    <td className={`${opsTd} font-mono text-slate-600`}>
                      {r.hoursWorked != null ? Number(r.hoursWorked).toFixed(1) : "—"}
                    </td>
                    <td className={`${opsTd} font-mono text-base font-black text-navy-900 dark:text-white`}>
                      {formatMoney(r.netSalary ?? r.totalAmount)}
                    </td>
                    <td className={opsTd}>
                      <OpsBadge status={r.status} />
                    </td>
                    <td className={opsTd}>
                      <div className="flex flex-wrap justify-end gap-1">
                        {r.status === "pending" && (
                          <OpsRowAction
                            tone="emerald"
                            onClick={() => setStatus(r.id, "approved")}
                            disabled={actionId === r.id}
                          >
                            <CheckCircle2 size={12} />{tx("Approve")}</OpsRowAction>
                        )}
                        {(r.status === "approved" || r.status === "pending") && (
                          <OpsRowAction
                            tone="amber"
                            onClick={() => setStatus(r.id, "paid")}
                            disabled={actionId === r.id}
                          >
                            <Banknote size={12} />{tx("Mark paid")}</OpsRowAction>
                        )}
                        {gustoOn ? (
                          <OpsRowAction
                            tone="neutral"
                            onClick={() => syncGusto(r.id)}
                            disabled={actionId === r.id}
                          >
                            {tx("Send to Gusto")}
                          </OpsRowAction>
                        ) : null}
                        <OpsRowAction
                          tone="neutral"
                          onClick={() => openInvoice(r.id)}
                          disabled={actionId === r.id}
                        >
                          <FileDown size={12} />{tx("Payslip")}</OpsRowAction>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <OpsPagination
              page={page}
              pageSize={PAGE_SIZE}
              total={filtered.length}
              onPageChange={setPage}
            />
          </>
        )}
      </OpsTableShell>

      <OpsDrawer
        open={showRun}
        onClose={() => setShowRun(false)}
        eyebrow={tx("Payroll run")}
        title={tx("Generate payroll")}
        subtitle={tx("Create payment lines for the selected period")}
        footer={
          <>
            <OpsSecondaryButton onClick={() => setShowRun(false)}>{tx("Cancel")}</OpsSecondaryButton>
            <OpsPrimaryButton onClick={generate} disabled={generating}>
              {generating ? <OpsSpinner className="border-amber-100 border-t-white" /> : <Wallet size={14} />}
              {tx("Generate records")}
            </OpsPrimaryButton>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-slate-50 p-4 dark:border-amber-900/40 dark:from-amber-950/20 dark:via-navy-950 dark:to-navy-950">
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">{tx("Run preview")}</p>
            <p className="mt-1 text-lg font-black text-navy-900 dark:text-white">
              {formatDate(periodStart)} → {formatDate(periodEnd)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {tx("Type")}:{" "}
              <span className="font-bold capitalize text-navy-800 dark:text-slate-200">
                {payrollType === "auto" ? tx("Per employee") : tx(payrollType)}
              </span>
              {" · "}{tx("Tax auto-calc enabled")}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <OpsDateField
              label={tx("Period start")}
              required
              value={periodStart}
              onChange={setPeriodStart}
            />
            <OpsDateField
              label={tx("Period end")}
              required
              value={periodEnd}
              onChange={setPeriodEnd}
            />
          </div>

          <OpsField label={tx("Pay type")} required>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    id: "auto",
                    label: tx("Per employee"),
                    hint: tx("Uses each cleaner’s hourly / fixed setting"),
                  },
                  { id: "hourly", label: tx("Hourly"), hint: tx("Fallback if unset") },
                  { id: "fixed", label: tx("Fixed"), hint: tx("Fallback if unset") },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPayrollType(opt.id)}
                  className={`rounded-xl border px-3 py-3 text-left transition ${
                    payrollType === opt.id
                      ? "border-amber-500 bg-amber-50 dark:border-amber-600 dark:bg-amber-950/40"
                      : "border-slate-200 bg-white hover:border-amber-300 dark:border-navy-800 dark:bg-navy-950"
                  }`}
                >
                  <p className="text-sm font-bold text-navy-900 dark:text-white">{opt.label}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{opt.hint}</p>
                </button>
              ))}
            </div>
          </OpsField>

          <p className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-500 dark:border-navy-800 dark:bg-navy-950">
            {tx("{{mode}} matches mobile: monthly salary cleaners get fixed pay from basic salary; hourly cleaners use hours already approved in Working hours.", { mode: tx("Per employee") })}</p>
        </div>
      </OpsDrawer>
    </div>
  )
}
