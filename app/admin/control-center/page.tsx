"use client"

import { useEffect, useMemo, useState } from "react"
import axios from "axios"
import Link from "next/link"
import {
  Building2,
  CreditCard,
  Plus,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react"
import AdminLayout from "@/components/AdminLayout"
import RequirePermission from "@/components/RequirePermission"
import LoginAsCompanyButton from "@/components/admin/LoginAsCompanyButton"
import { PERMISSIONS } from "@/lib/permission-keys"
import {
  OpsBadge,
  OpsCard,
  OpsEmpty,
  OpsFilterChips,
  OpsFlash,
  OpsKpi,
  OpsPageHeader,
  OpsPagination,
  OpsRefreshButton,
  opsTd,
  opsTh,
  useOpsPageSlice,
} from "@/components/ops/OpsChrome"

interface CompanyPerson {
  id: number
  email: string
  firstName?: string | null
  lastName?: string | null
  phone?: string | null
  role?: string
  isActive?: boolean
}

interface Company {
  id: number
  name: string
  email?: string | null
  plan_tier?: string | null
  subscription_status: string
  is_trial_active?: boolean
  monthly_cost: number
  properties_count: number
  users_count?: number
  created_at: string
  owner?: CompanyPerson | null
  managers?: CompanyPerson[]
}

interface BillingSummary {
  total_revenue: string
  total_transactions: number
  failed_payments: number
}

type TabType = "companies" | "users" | "billing" | "audit"

function personName(p?: CompanyPerson | null) {
  if (!p) return "—"
  const name = [p.firstName, p.lastName].filter(Boolean).join(" ").trim()
  return name || p.email
}

export default function AdminControlCenter() {
  const [companies, setCompanies] = useState<Company[]>([])
  const [billingSummary, setBillingSummary] = useState<BillingSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [activeTab, setActiveTab] = useState<TabType>("companies")
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")

  const loadDashboard = async () => {
    try {
      setLoading(true)
      setError("")
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const selectedCompanyId = localStorage.getItem("selectedCompanyId")

      const [companiesRes, billingRes] = await Promise.allSettled([
        axios.get("/api/admin/companies", {
          headers: { Authorization: `Bearer ${token}` },
        }),
        axios.get(`/api/admin/billing${selectedCompanyId ? `?companyId=${selectedCompanyId}` : ""}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ])

      if (companiesRes.status === "fulfilled" && companiesRes.value.data.success) {
        setCompanies(companiesRes.value.data.data || [])
      } else {
        const reason =
          companiesRes.status === "fulfilled"
            ? companiesRes.value.data.error
            : companiesRes.reason?.response?.data?.error || companiesRes.reason?.response?.data?.message
        setError(reason || "Failed to load companies")
      }

      if (billingRes.status === "fulfilled" && billingRes.value.data.success) {
        setBillingSummary(billingRes.value.data.summary)
      }
    } catch (e: any) {
      setError(e.response?.data?.error || e.response?.data?.message || "Failed to load control center")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadDashboard()
  }, [])

  const filteredCompanies = useMemo(() => {
    const term = searchTerm.toLowerCase().trim()
    return companies.filter((c) => {
      const hay = `${c.name} ${c.email || ""} ${c.owner?.email || ""} ${personName(c.owner)}`.toLowerCase()
      const matchesSearch = !term || hay.includes(term)
      const status = (c.subscription_status || "").toLowerCase()
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "trialing" && (status === "trialing" || !!c.is_trial_active)) ||
        status === statusFilter
      return matchesSearch && matchesStatus
    })
  }, [companies, searchTerm, statusFilter])

  const { page, setPage, pageSize, total, slice } = useOpsPageSlice(filteredCompanies, 10)

  useEffect(() => {
    setPage(1)
  }, [searchTerm, statusFilter, setPage])

  const trialCount = companies.filter(
    (c) => c.is_trial_active || (c.subscription_status || "").toLowerCase() === "trialing"
  ).length
  const activeCount = companies.filter((c) => (c.subscription_status || "").toLowerCase() === "active").length

  return (
    <AdminLayout>
      <RequirePermission permission={PERMISSIONS.CONTROL_CENTER_VIEW}>
        <div className="space-y-5 pb-10">
          <OpsPageHeader
            eyebrow="Platform"
            title="Control Center"
            subtitle="Companies, billing health, and audit access across the platform"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <OpsRefreshButton onClick={loadDashboard} loading={loading} />
                <Link
                  href="/admin/provision-account"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-600/40 bg-amber-50 px-3 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300"
                >
                  <Plus size={14} />
                  Provision account
                </Link>
                <Link
                  href="/admin/control-center/add-company"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 text-xs font-bold text-white shadow-amber-glow hover:bg-amber-700"
                >
                  <Plus size={14} />
                  Add company
                </Link>
              </div>
            }
          />

          {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <OpsKpi label="Companies" value={companies.length} />
            <OpsKpi label="Active plans" value={activeCount} />
            <OpsKpi label="On trial" value={trialCount} />
            <OpsKpi
              label="Revenue"
              value={billingSummary ? `$${billingSummary.total_revenue}` : "—"}
              hint={
                billingSummary
                  ? `${billingSummary.total_transactions} tx · ${billingSummary.failed_payments} failed`
                  : undefined
              }
            />
          </div>

          <div className="flex flex-wrap gap-1 rounded-xl border border-control-border bg-slate-100/80 p-1 dark:border-navy-800 dark:bg-navy-950">
            {(
              [
                { id: "companies", label: "Companies", icon: Building2 },
                { id: "users", label: "Users", icon: Users },
                { id: "billing", label: "Billing", icon: CreditCard },
                { id: "audit", label: "Audit", icon: ShieldCheck },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-xs font-bold transition md:flex-none ${
                    active
                      ? "bg-white text-amber-800 shadow-sm dark:bg-navy-800 dark:text-amber-300"
                      : "text-slate-500 hover:text-navy-900 dark:hover:text-white"
                  }`}
                >
                  <Icon size={14} />
                  {tab.label}
                </button>
              )
            })}
          </div>

          {activeTab === "companies" && (
            <div className="space-y-4">
              <OpsCard>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="relative w-full max-w-md">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                      size={15}
                    />
                    <input
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search company, owner, or email…"
                      className="h-10 w-full rounded-lg border border-control-border bg-white pl-9 pr-3 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 dark:border-navy-700 dark:bg-navy-950"
                    />
                  </div>
                  <OpsFilterChips
                    value={statusFilter}
                    onChange={setStatusFilter}
                    options={[
                      { id: "all", label: "All" },
                      { id: "active", label: "Active" },
                      { id: "trialing", label: "Trial" },
                      { id: "unpaid", label: "Unpaid" },
                      { id: "canceled", label: "Canceled" },
                    ]}
                  />
                </div>
              </OpsCard>

              <div className="overflow-hidden rounded-xl border border-control-border bg-white shadow-sm dark:border-amber-900/40 dark:bg-control-darkCard">
                <div className="flex items-center justify-between border-b border-control-border px-5 py-3.5 dark:border-navy-800">
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-sm font-bold text-navy-900 dark:text-white">Companies</h2>
                    <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-500 dark:border-navy-700 dark:bg-navy-950">
                      {total} MATCHES
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  {loading ? (
                    <div className="py-16 text-center text-sm text-slate-400">Loading companies…</div>
                  ) : slice.length === 0 ? (
                    <OpsEmpty
                      message="No companies match these filters"
                      ctaLabel="Add company"
                      ctaHref="/admin/control-center/add-company"
                    />
                  ) : (
                    <table className="w-full min-w-[980px]">
                      <thead>
                        <tr>
                          <th className={opsTh}>Company</th>
                          <th className={opsTh}>Owner</th>
                          <th className={opsTh}>Managers</th>
                          <th className={opsTh}>Plan</th>
                          <th className={opsTh}>Status</th>
                          <th className={opsTh}>Props</th>
                          <th className={opsTh}>Monthly</th>
                          <th className={`${opsTh} text-right`}>Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                        {slice.map((company) => (
                          <tr key={company.id} className="hover:bg-amber-50/40 dark:hover:bg-navy-900/40">
                            <td className={opsTd}>
                              <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy-900 text-xs font-bold text-amber-300">
                                  {company.name.slice(0, 2).toUpperCase()}
                                </div>
                                <div>
                                  <p className="font-semibold text-navy-900 dark:text-white">{company.name}</p>
                                  <p className="text-xs text-slate-500">
                                    {company.email || company.owner?.email || "No owner email"}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className={opsTd}>
                              {company.owner ? (
                                <div>
                                  <p className="text-sm font-medium text-navy-900 dark:text-white">
                                    {personName(company.owner)}
                                  </p>
                                  <p className="text-xs text-slate-500">{company.owner.email}</p>
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400">No owner</span>
                              )}
                            </td>
                            <td className={opsTd}>
                              {(company.managers || []).length > 0 ? (
                                <div className="space-y-0.5">
                                  {(company.managers || []).slice(0, 2).map((m) => (
                                    <p key={m.id} className="text-xs text-slate-600 dark:text-slate-300">
                                      {personName(m)}
                                    </p>
                                  ))}
                                  {(company.managers || []).length > 2 && (
                                    <p className="text-[10px] font-bold text-slate-400">
                                      +{(company.managers || []).length - 2} more
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </td>
                            <td className={opsTd}>
                              <span className="font-mono text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                                {company.plan_tier || "—"}
                              </span>
                            </td>
                            <td className={opsTd}>
                              <OpsBadge status={company.subscription_status || "inactive"} />
                            </td>
                            <td className={`${opsTd} font-mono text-xs`}>{company.properties_count || 0}</td>
                            <td className={opsTd}>
                              <span className="font-bold text-navy-900 dark:text-white">
                                ${Number(company.monthly_cost || 0).toFixed(2)}
                              </span>
                            </td>
                            <td className={`${opsTd} text-right`}>
                              <div className="inline-flex flex-wrap items-center justify-end gap-3">
                                <LoginAsCompanyButton
                                  companyId={company.id}
                                  companyName={company.name}
                                  compact
                                />
                                <Link
                                  href={`/admin/control-center/company/${company.id}`}
                                  className="text-xs font-bold text-navy-900 hover:text-amber-700 dark:text-white"
                                >
                                  Details →
                                </Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
                <OpsPagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
              </div>
            </div>
          )}

          {activeTab === "users" && (
            <OpsCard>
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
                    Directory
                  </p>
                  <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">Users & company attach</h2>
                  <p className="mt-1 max-w-xl text-sm text-slate-500">
                    Browse owners, managers, and cleaners in a filterable table or company tree. Attach users to
                    companies from the same screen.
                  </p>
                </div>
                <Link
                  href="/admin/users"
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-600 px-4 text-xs font-bold text-white hover:bg-amber-700"
                >
                  <Users size={14} />
                  Open user directory
                </Link>
              </div>
            </OpsCard>
          )}

          {activeTab === "billing" && (
            <OpsCard>
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
                    Finance
                  </p>
                  <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">Billing & invoicing</h2>
                  <p className="mt-1 max-w-xl text-sm text-slate-500">
                    Cross-company revenue, transactions, failed payments, and invoice history.
                  </p>
                </div>
                <Link
                  href="/admin/control-center/billing"
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-600 px-4 text-xs font-bold text-white hover:bg-amber-700"
                >
                  <CreditCard size={14} />
                  Open billing
                </Link>
              </div>
            </OpsCard>
          )}

          {activeTab === "audit" && (
            <OpsCard>
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
                    Security
                  </p>
                  <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">Audit logs</h2>
                  <p className="mt-1 max-w-xl text-sm text-slate-500">
                    Review admin actions and entity changes across companies.
                  </p>
                </div>
                <Link
                  href="/admin/control-center/audit-logs"
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-600 px-4 text-xs font-bold text-white hover:bg-amber-700"
                >
                  <ShieldCheck size={14} />
                  View audit trail
                </Link>
              </div>
            </OpsCard>
          )}
        </div>
      </RequirePermission>
    </AdminLayout>
  )
}
