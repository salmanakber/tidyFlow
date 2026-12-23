"use client"

import { useEffect, useState } from "react"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsPageHeader,
  OpsCard,
  OpsKpi,
  OpsRefreshButton,
  OpsFlash,
  OpsEmpty,
  OpsBadge,
} from "@/components/ops/OpsChrome"
import { formatMoney, formatDate } from "@/lib/admin-session"
import { tx, useTx } from "@/i18n/useTx"

export default function BillingPage() {
  const tx = useTx()
  const [status, setStatus] = useState<any>(null); const [records, setRecords] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const headers = () => ({
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  })

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      const [st, bill] = await Promise.all([
        axios.get("/api/subscription/status", { headers: headers() }).catch(() => null),
        axios.get("/api/billing", { headers: headers() }).catch(() => null),
      ])
      if (st?.data?.success) setStatus(st.data.data)
      else if (st?.data) setStatus(st.data.data || st.data)
      if (bill?.data?.success) setRecords(bill.data.data || [])
      else if (Array.isArray(bill?.data?.data)) setRecords(bill.data.data)
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load billing"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const plan =
    status?.planTier || status?.plan || status?.subscription?.planTier || "—"
  const subStatus =
    status?.subscriptionStatus || status?.status || status?.subscription?.status || "—"

  return (
    <AdminLayout>
      <div className="space-y-5">
        <OpsPageHeader
          eyebrow={tx("Finance")}
          title={tx("Billing")}
          subtitle={tx("Your TidyFlow subscription and invoices")}
          actions={
            <div className="flex flex-wrap gap-2">
              <a
                href="/account/billing"
                className="inline-flex h-9 items-center rounded-lg border border-amber-600/40 bg-amber-50 px-3 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300"
              >{tx("Open billing portal")}</a>
              <OpsRefreshButton onClick={load} loading={loading} />
            </div>
          }
        />
        {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <OpsKpi label={tx("Plan")} value={String(plan)} />
          <OpsKpi label={tx("Status")} value={String(subStatus)} />
          <OpsKpi label={tx("Invoices")} value={records.length} />
        </div>

        <OpsCard padding={false}>
          <div className="border-b border-control-border px-5 py-4">
            <h2 className="text-sm font-bold text-navy-900 dark:text-white">{tx("Billing history")}</h2>
          </div>
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-400">{tx("Loading…")}</div>
          ) : records.length === 0 ? (
            <OpsEmpty message={tx("No billing records yet")} />
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 dark:bg-navy-950">
                <tr>
                  <th className="px-5 py-3">{tx("Date")}</th>
                  <th className="px-5 py-3">{tx("Description")}</th>
                  <th className="px-5 py-3">{tx("Amount")}</th>
                  <th className="px-5 py-3">{tx("Status")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                {records.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3">{formatDate(r.createdAt || r.periodStart)}</td>
                    <td className="px-5 py-3 font-medium">
                      {r.description || r.planTier || `Invoice #${r.id}`}
                    </td>
                    <td className="px-5 py-3 font-bold">
                      {formatMoney(r.amount ?? r.total ?? r.totalAmount)}
                    </td>
                    <td className="px-5 py-3">
                      <OpsBadge status={r.status || "paid"} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </OpsCard>
      </div>
    </AdminLayout>
  )
}
