"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useParams } from "next/navigation"
import axios from "axios"
import Link from "next/link"
import {
  ArrowLeft,
  Building2,
  Clock,
  CreditCard,
  Edit,
  Mail,
  Phone,
  Users,
} from "lucide-react"
import AdminLayout from "@/components/AdminLayout"
import RequirePermission from "@/components/RequirePermission"
import LoginAsCompanyButton from "@/components/admin/LoginAsCompanyButton"
import { usePermissions } from "@/lib/hooks/usePermissions"
import { PERMISSIONS } from "@/lib/permission-keys"
import {
  OpsBadge,
  OpsCard,
  OpsEmpty,
  OpsFlash,
  OpsKpi,
  OpsPageHeader,
  OpsPrimaryButton,
  OpsRefreshButton,
  opsTd,
  opsTh,
} from "@/components/ops/OpsChrome"

interface CompanyUser {
  id: number
  email: string
  firstName?: string | null
  lastName?: string | null
  phone?: string | null
  role: string
  isActive: boolean
  createdAt?: string
}

interface CompanyDetail {
  id: number
  name: string
  planTier?: string | null
  subscriptionStatus: string
  basePrice: number
  propertyCount: number
  isTrialActive: boolean
  trialEndsAt?: string
  daysRemaining: number
  createdAt: string
  updatedAt: string
  stats: {
    users: number
    properties: number
    tasks: number
    billingRecords: number
  }
  totalRevenue: number
  billingRecords: Array<{
    id: number
    status: string
    amountPaid: number
    amountDue: number
    billingDate?: string
    nextBillingDate?: string
    propertyCount: number
    isTrialPeriod: boolean
    trialEndsAt?: string
    createdAt: string
  }>
  owner?: CompanyUser | null
  managers?: CompanyUser[]
  keyPeople?: CompanyUser[]
  users: CompanyUser[]
  properties: Array<{
    id: number
    address: string
    isActive: boolean
  }>
}

function displayName(user: Pick<CompanyUser, "firstName" | "lastName" | "email">) {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim()
  return name || user.email
}

function initials(user: Pick<CompanyUser, "firstName" | "lastName" | "email">) {
  const a = (user.firstName || "").trim()
  const b = (user.lastName || "").trim()
  if (a || b) return `${a.charAt(0)}${b.charAt(0)}`.toUpperCase() || "U"
  return user.email.slice(0, 2).toUpperCase()
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount || 0)
}

function formatDate(dateString?: string) {
  if (!dateString) return "—"
  return new Date(dateString).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

export default function CompanyDetailPage() {
  const { hasPermission } = usePermissions()
  const params = useParams()
  const companyId = params.id as string

  const [company, setCompany] = useState<CompanyDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [showEditModal, setShowEditModal] = useState(false)
  const [assignPlan, setAssignPlan] = useState("PREMIUM")
  const [assigningPlan, setAssigningPlan] = useState(false)

  const loadCompany = async () => {
    try {
      setLoading(true)
      setError("")
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const response = await axios.get(`/api/admin/companies/${companyId}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (response.data.success) {
        setCompany(response.data.data)
        const tier = String(response.data.data.planTier || "PREMIUM").toUpperCase()
        setAssignPlan(["STARTUP", "STANDARD", "PREMIUM"].includes(tier) ? tier : "PREMIUM")
      } else setError(response.data.error || "Failed to load company")
    } catch (e: any) {
      setError(e.response?.data?.error || "Failed to load company")
    } finally {
      setLoading(false)
    }
  }

  const grantPlan = async () => {
    if (!company) return
    setAssigningPlan(true)
    setError("")
    try {
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const response = await axios.patch(
        `/api/admin/companies/${company.id}`,
        {
          planTier: assignPlan,
          bypassBilling: true,
          subscriptionStatus: "active",
          isTrialActive: false,
          trialEndsAt: null,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (!response.data.success) {
        setError(response.data.error || "Failed to assign plan")
        return
      }
      setToast(`${assignPlan.charAt(0)}${assignPlan.slice(1).toLowerCase()} plan granted — no billing required`)
      await loadCompany()
    } catch (e: any) {
      setError(e.response?.data?.error || e.message || "Failed to assign plan")
    } finally {
      setAssigningPlan(false)
    }
  }

  useEffect(() => {
    if (companyId) void loadCompany()
  }, [companyId])

  const owner = company?.owner || company?.users.find((u) => u.role === "OWNER") || null
  const managers = useMemo(() => {
    if (!company) return []
    if (company.managers?.length) return company.managers.slice(0, 3)
    return company.users
      .filter((u) => u.role === "MANAGER" || u.role === "COMPANY_ADMIN")
      .slice(0, 3)
  }, [company])

  if (loading) {
    return (
      <AdminLayout>
        <div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-400">
          Loading company…
        </div>
      </AdminLayout>
    )
  }

  if (!company) {
    return (
      <AdminLayout>
        <div className="space-y-4">
          <OpsFlash ok={false} text={error || "Company not found"} onClose={() => setError("")} />
          <Link href="/admin/control-center" className="text-sm font-bold text-amber-700 hover:underline">
            ← Back to Control Center
          </Link>
        </div>
      </AdminLayout>
    )
  }

  return (
    <AdminLayout>
      <RequirePermission permission={PERMISSIONS.COMPANIES_VIEW}>
        <div className="space-y-5 pb-10">
          <OpsPageHeader
            eyebrow="Control Center"
            title={company.name}
            subtitle={`Company #${company.id} · ${company.planTier || "No plan"} · Created ${formatDate(company.createdAt)}`}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/admin/control-center"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-slate-700 hover:border-amber-600 hover:text-amber-700 dark:border-navy-700 dark:bg-control-darkCard dark:text-slate-200"
                >
                  <ArrowLeft size={14} />
                  Back
                </Link>
                <OpsRefreshButton onClick={loadCompany} loading={loading} />
                <LoginAsCompanyButton companyId={company.id} companyName={company.name} />
                {hasPermission(PERMISSIONS.COMPANIES_EDIT) && (
                  <OpsPrimaryButton onClick={() => setShowEditModal(true)}>
                    <Edit size={14} />
                    Edit company
                  </OpsPrimaryButton>
                )}
              </div>
            }
          />

          {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
          {error && !loading && (
            <OpsFlash ok={false} text={error} onClose={() => setError("")} />
          )}

          {company.isTrialActive && (
            <OpsCard className="border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                    <Clock size={20} />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-navy-900 dark:text-white">Trial period active</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {company.daysRemaining} days remaining
                      {company.trialEndsAt ? ` · ends ${formatDate(company.trialEndsAt)}` : ""}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-extrabold tabular-nums text-amber-700 dark:text-amber-300">
                    {company.daysRemaining}
                  </p>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Days left</p>
                </div>
              </div>
            </OpsCard>
          )}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <OpsKpi label="Users" value={company.stats.users} />
            <OpsKpi label="Properties" value={company.stats.properties} />
            <OpsKpi label="Tasks" value={company.stats.tasks} />
            <OpsKpi label="Revenue" value={formatCurrency(company.totalRevenue)} />
          </div>

          {/* Owner + managers — primary admin visibility */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <OpsCard className="xl:col-span-1">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
                    Primary contact
                  </p>
                  <h2 className="text-sm font-bold text-navy-900 dark:text-white">Owner</h2>
                </div>
                <Building2 size={16} className="text-slate-400" />
              </div>
              {owner ? (
                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-sm font-bold text-amber-300">
                      {initials(owner)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-base font-extrabold text-navy-900 dark:text-white">
                        {displayName(owner)}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <OpsBadge status="OWNER" />
                        <OpsBadge status={owner.isActive ? "active" : "inactive"} />
                      </div>
                    </div>
                  </div>
                  <div className="space-y-2 rounded-xl border border-control-border bg-slate-50/80 p-3 dark:border-navy-800 dark:bg-navy-950/40">
                    <p className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                      <Mail size={14} className="text-slate-400" />
                      <a href={`mailto:${owner.email}`} className="font-medium hover:text-amber-700">
                        {owner.email}
                      </a>
                    </p>
                    <p className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                      <Phone size={14} className="text-slate-400" />
                      {owner.phone || "No phone on file"}
                    </p>
                    <p className="font-mono text-[10px] text-slate-400">
                      USER #{owner.id}
                      {owner.createdAt ? ` · JOINED ${formatDate(owner.createdAt)}` : ""}
                    </p>
                  </div>
                </div>
              ) : (
                <OpsEmpty
                  message="No owner assigned"
                  hint="Attach an owner from Users & companies"
                  ctaLabel="Open users"
                  ctaHref={`/admin/users?companyId=${company.id}`}
                />
              )}
            </OpsCard>

            <OpsCard className="xl:col-span-2" padding={false}>
              <div className="flex items-center justify-between border-b border-control-border px-5 py-3.5 dark:border-navy-800">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
                    Leadership
                  </p>
                  <h2 className="text-sm font-bold text-navy-900 dark:text-white">
                    Managers ({managers.length})
                  </h2>
                </div>
                <Link
                  href={`/admin/users?companyId=${company.id}`}
                  className="text-xs font-bold text-amber-700 hover:underline"
                >
                  Manage users →
                </Link>
              </div>
              {managers.length === 0 ? (
                <OpsEmpty message="No managers yet" hint="Owners can invite managers from the app or admin users page" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px]">
                    <thead>
                      <tr>
                        <th className={opsTh}>Manager</th>
                        <th className={opsTh}>Role</th>
                        <th className={opsTh}>Contact</th>
                        <th className={opsTh}>Status</th>
                        <th className={opsTh}>Joined</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                      {managers.map((user) => (
                        <tr key={user.id} className="hover:bg-amber-50/40 dark:hover:bg-navy-900/40">
                          <td className={opsTd}>
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-[11px] font-bold text-navy-900 dark:bg-navy-900 dark:text-amber-300">
                                {initials(user)}
                              </div>
                              <div>
                                <p className="font-semibold text-navy-900 dark:text-white">{displayName(user)}</p>
                                <p className="font-mono text-[10px] text-slate-400">USER #{user.id}</p>
                              </div>
                            </div>
                          </td>
                          <td className={opsTd}>
                            <OpsBadge status={user.role} />
                          </td>
                          <td className={opsTd}>
                            <p className="text-sm text-slate-700 dark:text-slate-300">{user.email}</p>
                            <p className="text-xs text-slate-400">{user.phone || "No phone"}</p>
                          </td>
                          <td className={opsTd}>
                            <OpsBadge status={user.isActive ? "active" : "inactive"} />
                          </td>
                          <td className={`${opsTd} font-mono text-xs text-slate-500`}>
                            {formatDate(user.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </OpsCard>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <OpsCard className="lg:col-span-2">
              <h2 className="mb-1 text-sm font-bold text-navy-900 dark:text-white">Subscription</h2>
              <p className="mb-4 text-xs text-slate-500">
                Current access for this company. Assign any plan as admin — they get full features with no
                Stripe charge.
              </p>
              <div className="space-y-3">
                <Row label="Status" value={<OpsBadge status={company.subscriptionStatus} />} />
                <Row label="Plan tier" value={company.planTier || "—"} />
                <Row label="Base monthly price" value={formatCurrency(company.basePrice)} />
                <Row
                  label="Trial"
                  value={
                    company.isTrialActive
                      ? `Active · ${company.daysRemaining} days left`
                      : "Inactive"
                  }
                />
                {company.trialEndsAt && <Row label="Trial ends" value={formatDate(company.trialEndsAt)} />}
                <Row label="Created" value={formatDate(company.createdAt)} />
                <Row label="Updated" value={formatDate(company.updatedAt)} />
              </div>

              {hasPermission(PERMISSIONS.COMPANIES_EDIT) && (
                <div className="mt-5 rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 dark:border-amber-900/40 dark:bg-amber-950/20">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                    Assign plan (admin)
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    Pick Startup, Standard, or Premium. Access activates immediately without billing.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <select
                      value={assignPlan}
                      onChange={(e) => setAssignPlan(e.target.value)}
                      className="h-10 w-full rounded-lg border border-control-border bg-white px-3 text-sm font-semibold dark:border-navy-700 dark:bg-navy-950 sm:max-w-[200px]"
                    >
                      <option value="STARTUP">Startup</option>
                      <option value="STANDARD">Standard</option>
                      <option value="PREMIUM">Premium</option>
                    </select>
                    <OpsPrimaryButton
                      type="button"
                      disabled={assigningPlan}
                      onClick={() => void grantPlan()}
                    >
                      {assigningPlan ? "Assigning…" : "Assign plan"}
                    </OpsPrimaryButton>
                  </div>
                </div>
              )}
            </OpsCard>

            <OpsCard>
              <h2 className="mb-4 text-sm font-bold text-navy-900 dark:text-white">Quick links</h2>
              <div className="space-y-2">
                <QuickLink href={`/admin/users?companyId=${company.id}`} label="Users & attach company" />
                <QuickLink
                  href={`/admin/control-center/billing?companyId=${company.id}`}
                  label="Billing history"
                />
                <QuickLink href="/admin/control-center/audit-logs" label="Audit logs" />
              </div>
            </OpsCard>
          </div>

          <div className="overflow-hidden rounded-xl border border-control-border bg-white shadow-sm dark:border-amber-900/40 dark:bg-control-darkCard">
            <div className="flex items-center justify-between border-b border-control-border px-5 py-3.5 dark:border-navy-800">
              <div className="flex items-center gap-2">
                <CreditCard size={15} className="text-amber-600" />
                <h2 className="text-sm font-bold text-navy-900 dark:text-white">Billing records</h2>
              </div>
              <Link
                href={`/admin/control-center/billing?companyId=${company.id}`}
                className="text-xs font-bold text-amber-700 hover:underline"
              >
                View all →
              </Link>
            </div>
            {company.billingRecords.length === 0 ? (
              <OpsEmpty message="No billing records yet" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px]">
                  <thead>
                    <tr>
                      <th className={opsTh}>Date</th>
                      <th className={opsTh}>Status</th>
                      <th className={opsTh}>Paid</th>
                      <th className={opsTh}>Due</th>
                      <th className={opsTh}>Properties</th>
                      <th className={opsTh}>Trial</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                    {company.billingRecords.map((record) => (
                      <tr key={record.id}>
                        <td className={`${opsTd} font-mono text-xs`}>{formatDate(record.billingDate)}</td>
                        <td className={opsTd}>
                          <OpsBadge status={record.status} />
                        </td>
                        <td className={`${opsTd} font-bold`}>{formatCurrency(record.amountPaid)}</td>
                        <td className={opsTd}>{formatCurrency(record.amountDue)}</td>
                        <td className={`${opsTd} font-mono text-xs`}>{record.propertyCount}</td>
                        <td className={opsTd}>
                          {record.isTrialPeriod ? <OpsBadge status="trialing" /> : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-control-border bg-white shadow-sm dark:border-amber-900/40 dark:bg-control-darkCard">
            <div className="flex items-center justify-between border-b border-control-border px-5 py-3.5 dark:border-navy-800">
              <div className="flex items-center gap-2">
                <Users size={15} className="text-amber-600" />
                <h2 className="text-sm font-bold text-navy-900 dark:text-white">All company users</h2>
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-500 dark:border-navy-700 dark:bg-navy-950">
                  {company.users.length}
                </span>
              </div>
            </div>
            {company.users.length === 0 ? (
              <OpsEmpty message="No users in this company" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px]">
                  <thead>
                    <tr>
                      <th className={opsTh}>User</th>
                      <th className={opsTh}>Role</th>
                      <th className={opsTh}>Email</th>
                      <th className={opsTh}>Phone</th>
                      <th className={opsTh}>Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                    {company.users.map((user) => (
                      <tr key={user.id} className="hover:bg-amber-50/30 dark:hover:bg-navy-900/30">
                        <td className={opsTd}>
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold dark:bg-navy-900 dark:text-amber-300">
                              {initials(user)}
                            </div>
                            <span className="font-semibold text-navy-900 dark:text-white">
                              {displayName(user)}
                            </span>
                          </div>
                        </td>
                        <td className={opsTd}>
                          <OpsBadge status={user.role} />
                        </td>
                        <td className={`${opsTd} text-sm text-slate-600 dark:text-slate-300`}>{user.email}</td>
                        <td className={`${opsTd} text-sm text-slate-500`}>{user.phone || "—"}</td>
                        <td className={opsTd}>
                          <OpsBadge status={user.isActive ? "active" : "inactive"} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {showEditModal && (
          <EditCompanyModal
            company={company}
            onClose={() => {
              setShowEditModal(false)
              void loadCompany()
            }}
          />
        )}
      </RequirePermission>
    </AdminLayout>
  )
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 py-2.5 last:border-0 dark:border-navy-900">
      <span className="text-sm text-slate-500">{label}</span>
      <span className="text-sm font-semibold text-navy-900 dark:text-white">{value}</span>
    </div>
  )
}

function QuickLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="block rounded-lg border border-control-border px-3 py-2.5 text-sm font-medium text-navy-900 transition hover:border-amber-500 hover:bg-amber-50/50 dark:border-navy-800 dark:text-white dark:hover:bg-navy-900"
    >
      {label} →
    </Link>
  )
}

function EditCompanyModal({
  company,
  onClose,
}: {
  company: CompanyDetail
  onClose: () => void
}) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [formData, setFormData] = useState({
    name: company.name,
    basePrice: company.basePrice.toString(),
    planTier: (company.planTier || "STANDARD").toUpperCase(),
    subscriptionStatus: company.subscriptionStatus,
    bypassBilling: true,
    isTrialActive: company.isTrialActive,
    trialDays: company.trialEndsAt
      ? Math.max(
          1,
          Math.ceil((new Date(company.trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
        ).toString()
      : "14",
  })
  const [assignUserEmail, setAssignUserEmail] = useState("")
  const [assignUserRole, setAssignUserRole] = useState("CLEANER")
  const [assignUserLoading, setAssignUserLoading] = useState(false)
  const [assignUserError, setAssignUserError] = useState("")
  const [users, setUsers] = useState<
    Array<{ id: number; email: string; firstName?: string; lastName?: string; companyId?: number }>
  >([])
  const [searchLoading, setSearchLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setLoading(true)
    try {
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const trialEndsAt = formData.isTrialActive
        ? new Date(Date.now() + parseInt(formData.trialDays, 10) * 24 * 60 * 60 * 1000)
        : null
      const response = await axios.patch(
        `/api/admin/companies/${company.id}`,
        {
          name: formData.name,
          basePrice: parseFloat(formData.basePrice),
          planTier: formData.planTier,
          subscriptionStatus: formData.bypassBilling ? "active" : formData.subscriptionStatus,
          bypassBilling: formData.bypassBilling,
          isTrialActive: formData.bypassBilling ? false : formData.isTrialActive,
          trialEndsAt: formData.bypassBilling ? null : trialEndsAt?.toISOString(),
        },
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (response.data.success) onClose()
      else setError(response.data.error || "Failed to update company")
    } catch (e: any) {
      setError(e.response?.data?.error || e.message || "Failed to update company")
    } finally {
      setLoading(false)
    }
  }

  const handleSearchUser = async () => {
    if (!assignUserEmail) return
    setSearchLoading(true)
    setAssignUserError("")
    setUsers([])
    try {
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const response = await axios.get("/api/users", {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (response.data.success) {
        const allUsers = Array.isArray(response.data.data)
          ? response.data.data
          : response.data.data?.users || []
        const matchingUsers = allUsers.filter((u: any) =>
          u.email.toLowerCase().includes(assignUserEmail.toLowerCase())
        )
        setUsers(matchingUsers.slice(0, 10))
        if (matchingUsers.length === 0) setAssignUserError("No users found with that email")
      }
    } catch (e: any) {
      setAssignUserError(e.response?.data?.message || "Failed to search users")
    } finally {
      setSearchLoading(false)
    }
  }

  const handleAssignUser = async () => {
    const selectedUser = users.find((u) => u.email.toLowerCase() === assignUserEmail.toLowerCase())
    if (!selectedUser) {
      setAssignUserError("Please select a user from the search results")
      return
    }
    if (selectedUser.companyId && selectedUser.companyId !== company.id) {
      setAssignUserError(`User already belongs to another company (ID: ${selectedUser.companyId})`)
      return
    }
    setAssignUserLoading(true)
    setAssignUserError("")
    try {
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const response = await axios.patch(
        `/api/admin/companies/${company.id}`,
        { assignUser: { userId: selectedUser.id, role: assignUserRole } },
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (response.data.success) onClose()
      else setAssignUserError(response.data.error || "Failed to assign user")
    } catch (e: any) {
      setAssignUserError(e.response?.data?.error || e.message || "Failed to assign user")
    } finally {
      setAssignUserLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-control-border bg-white shadow-xl dark:border-amber-900/40 dark:bg-control-darkCard">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-control-border bg-white px-5 py-4 dark:border-navy-800 dark:bg-control-darkCard">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">Edit</p>
            <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">Company settings</h2>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
          )}

          <label className="block space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Company name</span>
            <input
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="h-10 w-full rounded-lg border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Plan</span>
              <select
                value={formData.planTier}
                onChange={(e) => setFormData({ ...formData, planTier: e.target.value })}
                className="h-10 w-full rounded-lg border border-control-border bg-white px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
              >
                <option value="STARTUP">Startup</option>
                <option value="STANDARD">Standard</option>
                <option value="PREMIUM">Premium</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Base price</span>
              <input
                type="number"
                step="0.01"
                value={formData.basePrice}
                onChange={(e) => setFormData({ ...formData, basePrice: e.target.value })}
                className="h-10 w-full rounded-lg border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Status</span>
            <select
              value={formData.subscriptionStatus}
              onChange={(e) => setFormData({ ...formData, subscriptionStatus: e.target.value })}
              disabled={formData.bypassBilling}
              className="h-10 w-full rounded-lg border border-control-border bg-white px-3 text-sm disabled:opacity-50 dark:border-navy-700 dark:bg-navy-950"
            >
              <option value="active">Active</option>
              <option value="trialing">Trialing</option>
              <option value="inactive">Inactive</option>
              <option value="unpaid">Unpaid</option>
              <option value="incomplete">Incomplete</option>
              <option value="past_due">Past Due</option>
              <option value="canceled">Canceled</option>
            </select>
          </label>

          <label className="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/60 px-3 py-3 dark:border-amber-900/40 dark:bg-amber-950/20">
            <input
              type="checkbox"
              checked={formData.bypassBilling}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  bypassBilling: e.target.checked,
                  subscriptionStatus: e.target.checked ? "active" : formData.subscriptionStatus,
                  isTrialActive: e.target.checked ? false : formData.isTrialActive,
                })
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
            />
            <span>
              <span className="block text-sm font-bold text-navy-900 dark:text-white">
                Grant plan without charging
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Activates the selected plan (including Premium) immediately — no Stripe payment.
              </span>
            </span>
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={formData.isTrialActive}
              disabled={formData.bypassBilling}
              onChange={(e) => setFormData({ ...formData, isTrialActive: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500 disabled:opacity-50"
            />
            <span className="text-sm font-medium text-navy-900 dark:text-white">Enable trial</span>
          </label>

          {formData.isTrialActive && (
            <label className="block space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Trial days</span>
              <input
                type="number"
                min="1"
                value={formData.trialDays}
                onChange={(e) => setFormData({ ...formData, trialDays: e.target.value })}
                className="h-10 w-full rounded-lg border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
              />
            </label>
          )}

          <div className="border-t border-control-border pt-4 dark:border-navy-800">
            <h3 className="mb-3 text-sm font-bold text-navy-900 dark:text-white">Assign user</h3>
            {assignUserError && (
              <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {assignUserError}
              </div>
            )}
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="email"
                  value={assignUserEmail}
                  onChange={(e) => setAssignUserEmail(e.target.value)}
                  placeholder="Search by email…"
                  className="h-10 flex-1 rounded-lg border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
                />
                <button
                  type="button"
                  onClick={handleSearchUser}
                  disabled={!assignUserEmail || searchLoading}
                  className="h-10 rounded-lg border border-control-border px-3 text-xs font-bold disabled:opacity-50"
                >
                  {searchLoading ? "…" : "Search"}
                </button>
              </div>
              {users.length > 0 && (
                <select
                  value={assignUserEmail}
                  onChange={(e) => setAssignUserEmail(e.target.value)}
                  className="h-10 w-full rounded-lg border border-control-border bg-white px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
                >
                  <option value="">Select a user</option>
                  {users.map((user) => (
                    <option key={user.id} value={user.email}>
                      {user.firstName && user.lastName
                        ? `${user.firstName} ${user.lastName} (${user.email})`
                        : user.email}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={assignUserRole}
                onChange={(e) => setAssignUserRole(e.target.value)}
                className="h-10 w-full rounded-lg border border-control-border bg-white px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
              >
                <option value="OWNER">Owner</option>
                <option value="MANAGER">Manager</option>
                <option value="CLEANER">Cleaner</option>
              </select>
              <button
                type="button"
                onClick={handleAssignUser}
                disabled={!assignUserEmail || assignUserLoading}
                className="h-10 w-full rounded-lg border border-amber-600/40 bg-amber-50 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                {assignUserLoading ? "Assigning…" : "Assign user to company"}
              </button>
            </div>
          </div>

          <div className="flex gap-2 border-t border-control-border pt-4 dark:border-navy-800">
            <button
              type="button"
              onClick={onClose}
              className="h-10 flex-1 rounded-lg border border-control-border text-sm font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="h-10 flex-1 rounded-lg bg-amber-600 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {loading ? "Saving…" : "Save company"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
