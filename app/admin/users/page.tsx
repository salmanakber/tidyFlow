"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import axios from "axios"
import Link from "next/link"
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Filter,
  LayoutList,
  Network,
  Plus,
  Search,
  Users,
} from "lucide-react"
import AdminLayout from "@/components/AdminLayout"
import ProtectedPage from "@/components/ProtectedPage"
import {
  OpsBadge,
  OpsCard,
  OpsEmpty,
  OpsFilterChips,
  OpsFlash,
  OpsKpi,
  OpsPageHeader,
  OpsPagination,
  OpsPrimaryButton,
  OpsRefreshButton,
  opsTd,
  opsTh,
  useOpsPageSlice,
} from "@/components/ops/OpsChrome"

type UserRole = "SUPER_ADMIN" | "OWNER" | "DEVELOPER" | "COMPANY_ADMIN" | "MANAGER" | "CLEANER"

interface User {
  id: number
  email: string
  firstName?: string | null
  lastName?: string | null
  role: UserRole
  companyId?: number | null
  isActive: boolean
  createdAt: string
  company?: { id?: number; name: string } | null
}

interface Company {
  id: number
  name: string
}

const api = axios.create({ baseURL: "/api" })
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

const DIRECTORY_ROLES = ["OWNER", "COMPANY_ADMIN", "MANAGER", "CLEANER"] as const
const PAGE_SIZE = 12

function displayName(user: Pick<User, "firstName" | "lastName" | "email">) {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim()
  return name || user.email
}

function initials(user: Pick<User, "firstName" | "lastName" | "email">) {
  const a = (user.firstName || "").trim()
  const b = (user.lastName || "").trim()
  if (a || b) return `${a.charAt(0)}${b.charAt(0)}`.toUpperCase() || "U"
  return user.email.slice(0, 2).toUpperCase()
}

export default function UserManagementPage() {
  const [users, setUsers] = useState<User[]>([])
  const [companies, setCompanies] = useState<Company[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")

  const [searchTerm, setSearchTerm] = useState("")
  const [roleFilter, setRoleFilter] = useState("all")
  const [statusFilter, setStatusFilter] = useState("all")
  const [companyFilter, setCompanyFilter] = useState("all")
  const [showAdvanced, setShowAdvanced] = useState(true)
  const [viewMode, setViewMode] = useState<"table" | "tree">("table")
  const [expandedCompanies, setExpandedCompanies] = useState<Record<string, boolean>>({})

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [selectedUser, setSelectedUser] = useState<User | null>(null)

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const [usersRes, companiesRes] = await Promise.all([
        api.get("/users"),
        api.get("/admin/companies").catch(() => null),
      ])
      if (usersRes.data.success) {
        const list = Array.isArray(usersRes.data.data)
          ? usersRes.data.data
          : Array.isArray(usersRes.data.data?.users)
            ? usersRes.data.data.users
            : []
        setUsers(list)
      } else {
        setError(usersRes.data.message || "Failed to load users")
      }
      if (companiesRes?.data?.success) {
        setCompanies(companiesRes.data.data || [])
      }
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to load users")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchUsers()
  }, [fetchUsers])

  useEffect(() => {
    if (typeof window === "undefined") return
    const cid = new URLSearchParams(window.location.search).get("companyId")
    if (cid) {
      setCompanyFilter(cid)
      setShowAdvanced(true)
    }
  }, [])

  const directoryUsers = useMemo(
    () => users.filter((u) => DIRECTORY_ROLES.includes(u.role as any)),
    [users]
  )

  const companyOptions = useMemo(() => {
    const map = new Map<number, string>()
    companies.forEach((c) => map.set(c.id, c.name))
    directoryUsers.forEach((u) => {
      if (u.companyId && u.company?.name) map.set(u.companyId, u.company.name)
    })
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [companies, directoryUsers])

  const filteredUsers = useMemo(() => {
    const term = searchTerm.toLowerCase().trim()
    return directoryUsers.filter((user) => {
      const hay = `${user.email} ${user.firstName || ""} ${user.lastName || ""} ${user.company?.name || ""}`.toLowerCase()
      const matchesSearch = !term || hay.includes(term)
      const matchesRole = roleFilter === "all" || user.role === roleFilter
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && user.isActive) ||
        (statusFilter === "inactive" && !user.isActive)
      const matchesCompany =
        companyFilter === "all" ||
        (companyFilter === "none" && !user.companyId) ||
        String(user.companyId || "") === companyFilter
      return matchesSearch && matchesRole && matchesStatus && matchesCompany
    })
  }, [directoryUsers, searchTerm, roleFilter, statusFilter, companyFilter])

  const { page, setPage, pageSize, total, slice } = useOpsPageSlice(filteredUsers, PAGE_SIZE)

  useEffect(() => {
    setPage(1)
  }, [searchTerm, roleFilter, statusFilter, companyFilter, viewMode, setPage])

  const groupedTree = useMemo(() => {
    const grouped: Record<
      string,
      {
        companyId: number | null
        companyName: string
        owners: User[]
        managers: User[]
        cleaners: User[]
      }
    > = {}

    filteredUsers.forEach((user) => {
      const key = String(user.companyId || 0)
      if (!grouped[key]) {
        grouped[key] = {
          companyId: user.companyId || null,
          companyName: user.company?.name || (user.companyId ? `Company #${user.companyId}` : "Unassigned"),
          owners: [],
          managers: [],
          cleaners: [],
        }
      }
      if (user.role === "OWNER") grouped[key].owners.push(user)
      else if (user.role === "MANAGER" || user.role === "COMPANY_ADMIN") grouped[key].managers.push(user)
      else grouped[key].cleaners.push(user)
    })

    return Object.values(grouped).sort((a, b) => a.companyName.localeCompare(b.companyName))
  }, [filteredUsers])

  const kpis = useMemo(() => {
    const owners = directoryUsers.filter((u) => u.role === "OWNER").length
    const managers = directoryUsers.filter((u) => u.role === "MANAGER" || u.role === "COMPANY_ADMIN").length
    const cleaners = directoryUsers.filter((u) => u.role === "CLEANER").length
    const active = directoryUsers.filter((u) => u.isActive).length
    return { owners, managers, cleaners, active, total: directoryUsers.length }
  }, [directoryUsers])

  const deleteUser = async (userId: number) => {
    if (!window.confirm("Delete this user? This cannot be undone.")) return
    try {
      await api.delete(`/users/${userId}`)
      setUsers((prev) => prev.filter((u) => u.id !== userId))
      setToast("User deleted")
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to delete user")
    }
  }

  const toggleStatus = async (user: User) => {
    const next = !user.isActive
    setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, isActive: next } : u)))
    try {
      await api.patch(`/users/${user.id}`, { isActive: next })
      setToast(next ? "User enabled" : "User disabled")
    } catch (e: any) {
      setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, isActive: user.isActive } : u)))
      setError(e.response?.data?.message || "Failed to update status")
    }
  }

  const clearFilters = () => {
    setSearchTerm("")
    setRoleFilter("all")
    setStatusFilter("all")
    setCompanyFilter("all")
  }

  const activeFilterCount = [
    roleFilter !== "all",
    statusFilter !== "all",
    companyFilter !== "all",
    !!searchTerm.trim(),
  ].filter(Boolean).length

  return (
    <AdminLayout>
      <ProtectedPage>
        <div className="space-y-5">
          <OpsPageHeader
            eyebrow="Platform"
            title="Users & companies"
            subtitle="Directory of owners, managers, and cleaners — filter, attach to companies, and manage access"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <OpsRefreshButton onClick={fetchUsers} loading={loading} />
                <OpsPrimaryButton
                  onClick={() => {
                    setSelectedUser(null)
                    setIsModalOpen(true)
                  }}
                >
                  <Plus size={14} />
                  Add user
                </OpsPrimaryButton>
              </div>
            }
          />

          {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}
          {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <OpsKpi label="Directory" value={kpis.total} hint="Owners · managers · cleaners" />
            <OpsKpi label="Owners" value={kpis.owners} />
            <OpsKpi label="Managers" value={kpis.managers} />
            <OpsKpi label="Cleaners" value={kpis.cleaners} />
            <OpsKpi label="Active" value={kpis.active} />
          </div>

          <OpsCard>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative max-w-md w-full">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                  <input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search name, email, or company…"
                    className="h-10 w-full rounded-lg border border-control-border bg-white pl-9 pr-3 text-sm text-navy-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-slate-700 hover:border-amber-600 hover:text-amber-700 dark:border-navy-700 dark:bg-control-darkCard dark:text-slate-200"
                  >
                    <Filter size={14} />
                    Filters
                    {activeFilterCount > 0 && (
                      <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                  <div className="flex rounded-lg border border-control-border bg-slate-50 p-0.5 dark:border-navy-700 dark:bg-navy-950">
                    <button
                      type="button"
                      onClick={() => setViewMode("table")}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[10px] font-bold uppercase tracking-wide ${
                        viewMode === "table"
                          ? "bg-white text-amber-700 shadow-sm dark:bg-navy-800 dark:text-amber-300"
                          : "text-slate-500"
                      }`}
                    >
                      <LayoutList size={13} />
                      Table
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("tree")}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[10px] font-bold uppercase tracking-wide ${
                        viewMode === "tree"
                          ? "bg-white text-amber-700 shadow-sm dark:bg-navy-800 dark:text-amber-300"
                          : "text-slate-500"
                      }`}
                    >
                      <Network size={13} />
                      Company tree
                    </button>
                  </div>
                </div>
              </div>

              {showAdvanced && (
                <div className="grid grid-cols-1 gap-4 rounded-xl border border-dashed border-control-border bg-slate-50/70 p-4 md:grid-cols-3 dark:border-navy-800 dark:bg-navy-950/40">
                  <div className="space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Role</p>
                    <OpsFilterChips
                      value={roleFilter}
                      onChange={setRoleFilter}
                      options={[
                        { id: "all", label: "All" },
                        { id: "OWNER", label: "Owner" },
                        { id: "MANAGER", label: "Manager" },
                        { id: "CLEANER", label: "Cleaner" },
                      ]}
                    />
                  </div>
                  <div className="space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Status</p>
                    <OpsFilterChips
                      value={statusFilter}
                      onChange={setStatusFilter}
                      options={[
                        { id: "all", label: "All" },
                        { id: "active", label: "Active" },
                        { id: "inactive", label: "Inactive" },
                      ]}
                    />
                  </div>
                  <div className="space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Company</p>
                    <select
                      value={companyFilter}
                      onChange={(e) => setCompanyFilter(e.target.value)}
                      className="h-9 w-full rounded-lg border border-control-border bg-white px-3 text-sm text-navy-900 outline-none focus:border-amber-500 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
                    >
                      <option value="all">All companies</option>
                      <option value="none">Unassigned</option>
                      {companyOptions.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="text-[11px] font-bold text-amber-700 hover:underline"
                      >
                        Clear all filters
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </OpsCard>

          {viewMode === "table" ? (
            <div className="overflow-hidden rounded-xl border border-control-border bg-white shadow-sm dark:border-amber-900/40 dark:bg-control-darkCard">
              <div className="flex items-center justify-between border-b border-control-border px-5 py-3.5 dark:border-navy-800">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-sm font-bold text-navy-900 dark:text-white">User directory</h2>
                  <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-500 dark:border-navy-700 dark:bg-navy-950">
                    {total} MATCHES
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                {loading ? (
                  <div className="py-16 text-center text-sm text-slate-400">Loading directory…</div>
                ) : slice.length === 0 ? (
                  <OpsEmpty
                    message="No users match these filters"
                    hint="Try clearing filters or add a new user"
                    ctaLabel="Add user"
                    onCta={() => {
                      setSelectedUser(null)
                      setIsModalOpen(true)
                    }}
                  />
                ) : (
                  <table className="w-full min-w-[860px]">
                    <thead>
                      <tr>
                        <th className={opsTh}>User</th>
                        <th className={opsTh}>Role</th>
                        <th className={opsTh}>Company</th>
                        <th className={opsTh}>Status</th>
                        <th className={opsTh}>Joined</th>
                        <th className={`${opsTh} text-right`}>Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                      {slice.map((user) => (
                        <tr key={user.id} className="hover:bg-amber-50/40 dark:hover:bg-navy-900/40">
                          <td className={opsTd}>
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-900 text-[11px] font-bold text-amber-300">
                                {initials(user)}
                              </div>
                              <div>
                                <p className="font-semibold text-navy-900 dark:text-white">{displayName(user)}</p>
                                <p className="text-xs text-slate-500">{user.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className={opsTd}>
                            <OpsBadge status={user.role} />
                          </td>
                          <td className={opsTd}>
                            {user.companyId ? (
                              <Link
                                href={`/admin/control-center/company/${user.companyId}`}
                                className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-900 hover:text-amber-700 dark:text-white"
                              >
                                <Building2 size={13} className="text-slate-400" />
                                {user.company?.name || `Company #${user.companyId}`}
                              </Link>
                            ) : (
                              <span className="text-xs text-slate-400">Unassigned</span>
                            )}
                          </td>
                          <td className={opsTd}>
                            <OpsBadge status={user.isActive ? "active" : "inactive"} />
                          </td>
                          <td className={`${opsTd} font-mono text-xs text-slate-500`}>
                            {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "—"}
                          </td>
                          <td className={`${opsTd} text-right`}>
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedUser(user)
                                  setIsModalOpen(true)
                                }}
                                className="text-xs font-bold text-amber-700 hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void toggleStatus(user)}
                                className="text-xs font-bold text-slate-600 hover:underline dark:text-slate-300"
                              >
                                {user.isActive ? "Disable" : "Enable"}
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteUser(user.id)}
                                className="text-xs font-bold text-red-600 hover:underline"
                              >
                                Delete
                              </button>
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
          ) : (
            <OpsCard padding={false}>
              <div className="flex items-center justify-between border-b border-control-border px-5 py-3.5 dark:border-navy-800">
                <div className="flex items-center gap-2">
                  <Users size={15} className="text-amber-600" />
                  <h2 className="text-sm font-bold text-navy-900 dark:text-white">Company tree</h2>
                  <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-500 dark:border-navy-700 dark:bg-navy-950">
                    {groupedTree.length} COMPANIES
                  </span>
                </div>
              </div>
              {loading ? (
                <div className="py-16 text-center text-sm text-slate-400">Loading tree…</div>
              ) : groupedTree.length === 0 ? (
                <OpsEmpty message="No companies match these filters" />
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-navy-900">
                  {groupedTree.map((group) => {
                    const key = String(group.companyId || 0)
                    const expanded = expandedCompanies[key] ?? true
                    const totalPeople =
                      group.owners.length + group.managers.length + group.cleaners.length
                    return (
                      <div key={key} className="px-5 py-4">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCompanies((prev) => ({ ...prev, [key]: !expanded }))
                          }
                          className="flex w-full items-center justify-between gap-3 text-left"
                        >
                          <div className="flex items-center gap-3">
                            {expanded ? (
                              <ChevronDown size={16} className="text-slate-400" />
                            ) : (
                              <ChevronRight size={16} className="text-slate-400" />
                            )}
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy-900 text-xs font-bold text-amber-300">
                              {group.companyName.slice(0, 2).toUpperCase()}
                            </div>
                            <div>
                              <p className="font-bold text-navy-900 dark:text-white">{group.companyName}</p>
                              <p className="text-xs text-slate-500">
                                {group.owners.length} owner · {group.managers.length} manager ·{" "}
                                {group.cleaners.length} cleaner
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-500 dark:bg-navy-900">
                              {totalPeople}
                            </span>
                            {group.companyId ? (
                              <Link
                                href={`/admin/control-center/company/${group.companyId}`}
                                onClick={(e) => e.stopPropagation()}
                                className="text-xs font-bold text-amber-700 hover:underline"
                              >
                                Open
                              </Link>
                            ) : null}
                          </div>
                        </button>

                        {expanded && (
                          <div className="mt-4 space-y-2 border-l-2 border-amber-200 pl-4 dark:border-amber-900/50">
                            {[
                              { label: "Owners", users: group.owners },
                              { label: "Managers", users: group.managers },
                              { label: "Cleaners", users: group.cleaners },
                            ].map((section) =>
                              section.users.length ? (
                                <div key={section.label} className="space-y-1.5">
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    {section.label}
                                  </p>
                                  {section.users.map((user) => (
                                    <div
                                      key={user.id}
                                      className="flex flex-col gap-2 rounded-lg border border-control-border bg-white px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-navy-800 dark:bg-control-darkCard"
                                    >
                                      <div className="flex items-center gap-3">
                                        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold text-navy-900 dark:bg-navy-900 dark:text-amber-300">
                                          {initials(user)}
                                        </div>
                                        <div>
                                          <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-sm font-semibold text-navy-900 dark:text-white">
                                              {displayName(user)}
                                            </span>
                                            <OpsBadge status={user.role} />
                                            <OpsBadge status={user.isActive ? "active" : "inactive"} />
                                          </div>
                                          <p className="text-xs text-slate-500">{user.email}</p>
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2 pl-11 sm:pl-0">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedUser(user)
                                            setIsModalOpen(true)
                                          }}
                                          className="text-xs font-bold text-amber-700 hover:underline"
                                        >
                                          Edit / attach
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void toggleStatus(user)}
                                          className="text-xs font-bold text-slate-600 hover:underline"
                                        >
                                          {user.isActive ? "Disable" : "Enable"}
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : null
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </OpsCard>
          )}
        </div>

        {isModalOpen && (
          <UserFormModal
            user={selectedUser}
            companies={companyOptions}
            onClose={() => setIsModalOpen(false)}
            onSuccess={() => {
              setIsModalOpen(false)
              setToast(selectedUser ? "User updated" : "User created")
              fetchUsers()
            }}
          />
        )}
      </ProtectedPage>
    </AdminLayout>
  )
}

function UserFormModal({
  user,
  companies,
  onClose,
  onSuccess,
}: {
  user: User | null
  companies: Company[]
  onClose: () => void
  onSuccess: () => void
}) {
  const isEditing = !!user
  const [formData, setFormData] = useState({
    email: user?.email || "",
    password: "",
    firstName: user?.firstName || "",
    lastName: user?.lastName || "",
    role: (user?.role || "CLEANER") as UserRole,
    companyId: user?.companyId?.toString() || "",
    isActive: user?.isActive ?? true,
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    if (!formData.companyId) {
      setError("Please select a company to attach this user")
      return
    }
    setLoading(true)
    try {
      const payload: Record<string, unknown> = {
        email: formData.email,
        firstName: formData.firstName,
        lastName: formData.lastName,
        role: formData.role,
        companyId: parseInt(formData.companyId, 10),
        isActive: formData.isActive,
      }
      if (!isEditing) payload.password = formData.password
      if (isEditing) await api.patch(`/users/${user!.id}`, payload)
      else await api.post("/users", payload)
      onSuccess()
    } catch (err: any) {
      setError(err.response?.data?.message || "Operation failed. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-control-border bg-white shadow-xl dark:border-amber-900/40 dark:bg-control-darkCard">
        <div className="flex items-center justify-between border-b border-control-border px-5 py-4 dark:border-navy-800">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
              {isEditing ? "Update" : "Create"}
            </p>
            <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">
              {isEditing ? "Edit user & company" : "Add user & attach company"}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Email</span>
            <input
              type="email"
              required
              disabled={isEditing}
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className="h-10 w-full rounded-lg border border-control-border px-3 text-sm disabled:bg-slate-50 dark:border-navy-700 dark:bg-navy-950"
            />
          </label>

          {!isEditing && (
            <label className="block space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Password</span>
              <input
                type="password"
                required
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                className="h-10 w-full rounded-lg border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
              />
            </label>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">First name</span>
              <input
                value={formData.firstName}
                onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                className="h-10 w-full rounded-lg border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Last name</span>
              <input
                value={formData.lastName}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                className="h-10 w-full rounded-lg border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Attach company
              </span>
              <select
                required
                value={formData.companyId}
                onChange={(e) => setFormData({ ...formData, companyId: e.target.value })}
                className="h-10 w-full rounded-lg border border-control-border bg-white px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
              >
                <option value="">Select company</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Role</span>
              <select
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value as UserRole })}
                className="h-10 w-full rounded-lg border border-control-border bg-white px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
              >
                <option value="OWNER">Owner</option>
                <option value="MANAGER">Manager</option>
                <option value="CLEANER">Cleaner</option>
              </select>
            </label>
          </div>

          {isEditing && (
            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={formData.isActive}
                onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
              />
              <span className="text-sm font-medium text-navy-900 dark:text-white">Account active</span>
            </label>
          )}

          <div className="flex gap-2 border-t border-control-border pt-4 dark:border-navy-800">
            <button
              type="button"
              onClick={onClose}
              className="h-10 flex-1 rounded-lg border border-control-border text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-navy-700 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="h-10 flex-1 rounded-lg bg-amber-600 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {loading ? "Saving…" : isEditing ? "Save changes" : "Create user"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
