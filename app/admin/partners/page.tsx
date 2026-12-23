"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import Link from "next/link"
import {
  Users,
  Briefcase,
  Plus,
  RefreshCw,
  PiggyBank,
  ExternalLink,
  Copy,
  Mail,
  FileText,
  ClipboardList,
  Banknote,
} from "lucide-react"
import {
  OpsPageHeader,
  OpsCard,
  OpsPrimaryButton,
  OpsFlash,
} from "@/components/ops/OpsChrome"
import { uiDateLocale } from "@/i18n/useTx"

type PartnerType = "MARKETER" | "INVESTOR"
type Tab = PartnerType | "CLAIMS" | "ASSETS" | "PROGRESS" | "PAYOUTS"

interface PartnerRow {
  id: number
  type: PartnerType
  status: string
  email: string
  firstName?: string
  lastName?: string
  companyName?: string
  referralCode?: string
  commissionPercent: number
  investmentAmount?: number | null
  equityPercent?: number | null
  counts?: {
    referredCompanies: number
    commissions: number
    payouts: number
    referrals: number
  }
}

function authHeaders() {
  const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
  return { Authorization: `Bearer ${token}` }
}

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n || 0)
}

function partnerDisplayName(p: {
  firstName?: string | null
  lastName?: string | null
  companyName?: string | null
  email?: string
}) {
  return [p.firstName, p.lastName].filter(Boolean).join(" ") || p.companyName || p.email || "—"
}

const VALID_TABS: Tab[] = [
  "MARKETER",
  "INVESTOR",
  "CLAIMS",
  "ASSETS",
  "PROGRESS",
  "PAYOUTS",
]

export default function AdminPartnersPage() {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>("MARKETER")
  const [rows, setRows] = useState<PartnerRow[]>([])
  const [claims, setClaims] = useState<any[]>([])
  const [pendingClaimCount, setPendingClaimCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState<string | null>(null)
  const [messageOk, setMessageOk] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [claimNote, setClaimNote] = useState("")
  const [reviewingId, setReviewingId] = useState<number | null>(null)
  const [assets, setAssets] = useState<any[]>([])
  const [progressRows, setProgressRows] = useState<any[]>([])
  const [payoutReqs, setPayoutReqs] = useState<any[]>([])
  const [assetForm, setAssetForm] = useState({
    title: "",
    url: "",
    description: "",
    category: "pitch",
  })
  const [progressFeedback, setProgressFeedback] = useState("")
  const [payoutNote, setPayoutNote] = useState("")
  const [lastCreated, setLastCreated] = useState<{
    email: string
    temporaryPassword?: string
    welcomeEmailSent?: boolean
    referralLink?: string | null
  } | null>(null)
  const [form, setForm] = useState({
    email: "",
    firstName: "",
    lastName: "",
    companyName: "",
    phone: "",
    commissionPercent: 10,
    referralCode: "",
    investmentAmount: "",
    equityPercent: "",
    investmentDate: "",
    notes: "",
  })

  const origin = useMemo(() => {
    if (typeof window === "undefined") return ""
    return window.location.origin
  }, [])

  const loadPendingCount = useCallback(async () => {
    try {
      const res = await axios.get("/api/admin/partners/claims", {
        headers: authHeaders(),
        params: { status: "PENDING" },
      })
      if (res.data.success) {
        const list = res.data.data || []
        setPendingClaimCount(list.length)
        if (tab === "CLAIMS") setClaims(list)
      }
    } catch {
      /* ignore badge errors */
    }
  }, [tab])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      if (tab === "CLAIMS") {
        const res = await axios.get("/api/admin/partners/claims", {
          headers: authHeaders(),
          params: { status: "PENDING" },
        })
        if (res.data.success) {
          setClaims(res.data.data || [])
          setPendingClaimCount((res.data.data || []).length)
        }
      } else if (tab === "ASSETS") {
        const res = await axios.get("/api/admin/partners/assets", { headers: authHeaders() })
        if (res.data.success) setAssets(res.data.data || [])
      } else if (tab === "PROGRESS") {
        const res = await axios.get("/api/admin/partners/progress", {
          headers: authHeaders(),
          params: { status: "SUBMITTED" },
        })
        if (res.data.success) setProgressRows(res.data.data || [])
      } else if (tab === "PAYOUTS") {
        const res = await axios.get("/api/admin/partners/payout-requests", {
          headers: authHeaders(),
          params: { status: "PENDING" },
        })
        if (res.data.success) setPayoutReqs(res.data.data || [])
      } else {
        const [partnersRes] = await Promise.all([
          axios.get("/api/admin/partners", {
            headers: authHeaders(),
            params: { type: tab },
          }),
          loadPendingCount(),
        ])
        if (partnersRes.data.success) setRows(partnersRes.data.data || [])
      }
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || "Failed to load partners")
    } finally {
      setLoading(false)
    }
  }, [tab, loadPendingCount])

  useEffect(() => {
    if (typeof window === "undefined") return
    const t = String(new URLSearchParams(window.location.search).get("tab") || "").toUpperCase()
    if (VALID_TABS.includes(t as Tab)) setTab(t as Tab)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const selectTab = (id: Tab) => {
    setTab(id)
    setShowForm(false)
    router.replace(`/admin/partners?tab=${id}`, { scroll: false })
  }

  const reviewClaim = async (claimId: number, approve: boolean) => {
    setReviewingId(claimId)
    setMessage(null)
    try {
      const res = await axios.post(
        "/api/admin/partners/claims",
        { claimId, approve, adminNote: claimNote || undefined },
        { headers: authHeaders() }
      )
      if (!res.data.success) throw new Error(res.data.message)
      setMessageOk(true)
      setMessage(res.data.message || (approve ? "Claim approved" : "Claim rejected"))
      setClaimNote("")
      await load()
      await loadPendingCount()
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || err.message || "Review failed")
    } finally {
      setReviewingId(null)
    }
  }

  const createAsset = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setMessage(null)
    try {
      const res = await axios.post("/api/admin/partners/assets", assetForm, {
        headers: authHeaders(),
      })
      if (!res.data.success) throw new Error(res.data.message)
      setMessageOk(true)
      setMessage("Marketing asset added")
      setAssetForm({ title: "", url: "", description: "", category: "pitch" })
      await load()
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || err.message || "Failed to add asset")
    } finally {
      setSaving(false)
    }
  }

  const toggleAsset = async (id: number, isActive: boolean) => {
    setReviewingId(id)
    try {
      const res = await axios.patch(
        "/api/admin/partners/assets",
        { id, isActive },
        { headers: authHeaders() }
      )
      if (!res.data.success) throw new Error(res.data.message)
      await load()
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || err.message || "Update failed")
    } finally {
      setReviewingId(null)
    }
  }

  const deleteAsset = async (id: number) => {
    if (!confirm("Delete this marketing asset?")) return
    setReviewingId(id)
    try {
      const res = await axios.delete("/api/admin/partners/assets", {
        headers: authHeaders(),
        params: { id },
      })
      if (!res.data.success) throw new Error(res.data.message)
      setMessageOk(true)
      setMessage("Asset deleted")
      await load()
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || err.message || "Delete failed")
    } finally {
      setReviewingId(null)
    }
  }

  const reviewProgress = async (id: number) => {
    setReviewingId(id)
    setMessage(null)
    try {
      const res = await axios.post(
        "/api/admin/partners/progress",
        { id, adminFeedback: progressFeedback || undefined },
        { headers: authHeaders() }
      )
      if (!res.data.success) throw new Error(res.data.message)
      setMessageOk(true)
      setMessage(res.data.message || "Progress report reviewed")
      setProgressFeedback("")
      await load()
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || err.message || "Review failed")
    } finally {
      setReviewingId(null)
    }
  }

  const reviewPayoutReq = async (id: number, approve: boolean) => {
    setReviewingId(id)
    setMessage(null)
    try {
      const res = await axios.post(
        "/api/admin/partners/payout-requests",
        { id, approve, adminNote: payoutNote || undefined },
        { headers: authHeaders() }
      )
      if (!res.data.success) throw new Error(res.data.message)
      setMessageOk(true)
      setMessage(res.data.message || (approve ? "Payout approved" : "Payout rejected"))
      setPayoutNote("")
      await load()
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || err.message || "Review failed")
    } finally {
      setReviewingId(null)
    }
  }

  const createPartner = async (e: React.FormEvent) => {
    e.preventDefault()
    if (tab !== "MARKETER" && tab !== "INVESTOR") return
    setSaving(true)
    setMessage(null)
    setLastCreated(null)
    try {
      const payload: any = {
        type: tab as PartnerType,
        email: form.email,
        firstName: form.firstName,
        lastName: form.lastName,
        companyName: form.companyName,
        phone: form.phone,
        notes: form.notes,
        sendWelcomeEmail: true,
      }
      if (tab === "MARKETER") {
        payload.commissionPercent = Number(form.commissionPercent)
        if (form.referralCode) payload.referralCode = form.referralCode
      } else {
        payload.investmentAmount = Number(form.investmentAmount || 0)
        payload.equityPercent = Number(form.equityPercent || 0)
        if (form.investmentDate) payload.investmentDate = form.investmentDate
      }
      const res = await axios.post("/api/admin/partners", payload, { headers: authHeaders() })
      if (!res.data.success) throw new Error(res.data.message)
      const created = res.data.data || {}
      setLastCreated({
        email: form.email,
        temporaryPassword: created.temporaryPassword,
        welcomeEmailSent: created.welcomeEmailSent,
        referralLink: created.referralLink
          ? `${origin}${created.referralLink.startsWith("/") ? "" : "/"}${created.referralLink}`
          : null,
      })
      setMessageOk(!!created.welcomeEmailSent)
      setMessage(
        res.data.message ||
          (tab === "MARKETER" ? "Marketer created." : "Investor account created.")
      )
      setShowForm(false)
      setForm({
        email: "",
        firstName: "",
        lastName: "",
        companyName: "",
        phone: "",
        commissionPercent: 10,
        referralCode: "",
        investmentAmount: "",
        equityPercent: "",
        investmentDate: "",
        notes: "",
      })
      await load()
    } catch (err: any) {
      setMessageOk(false)
      setMessage(err?.response?.data?.message || err.message || "Create failed")
    } finally {
      setSaving(false)
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setMessageOk(true)
      setMessage("Copied to clipboard")
    } catch {
      setMessage(text)
    }
  }

  const fieldCls =
    "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-navy-900 outline-none ring-amber-500/30 focus:border-amber-500 focus:ring-2 dark:border-navy-700 dark:bg-navy-950 dark:text-white"

  const createPartnerForm = (
    <OpsCard className="border-amber-200/80 bg-gradient-to-br from-white to-amber-50/40">
      <form onSubmit={createPartner} className="space-y-4 p-1">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-navy-900">
              Add {tab === "MARKETER" ? "marketer" : "investor"}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              We’ll create their portal login, generate a temporary password, and email them the
              welcome kit automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowForm(false)}
            className="text-sm font-semibold text-slate-500 hover:text-navy-900"
          >
            Cancel
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Email</span>
            <input
              required
              type="email"
              className={fieldCls}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Phone</span>
            <input
              className={fieldCls}
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              First name
            </span>
            <input
              className={fieldCls}
              value={form.firstName}
              onChange={(e) => setForm({ ...form, firstName: e.target.value })}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Last name
            </span>
            <input
              className={fieldCls}
              value={form.lastName}
              onChange={(e) => setForm({ ...form, lastName: e.target.value })}
            />
          </label>
          <label className="block space-y-1 md:col-span-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Company / agency
            </span>
            <input
              className={fieldCls}
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
            />
          </label>

          {tab === "MARKETER" ? (
            <>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Commission %
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  className={fieldCls}
                  value={form.commissionPercent}
                  onChange={(e) => setForm({ ...form, commissionPercent: Number(e.target.value) })}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Referral code (optional)
                </span>
                <input
                  className={fieldCls}
                  value={form.referralCode}
                  onChange={(e) => setForm({ ...form, referralCode: e.target.value })}
                />
              </label>
            </>
          ) : (
            <>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Investment amount
                </span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  className={fieldCls}
                  value={form.investmentAmount}
                  onChange={(e) => setForm({ ...form, investmentAmount: e.target.value })}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Equity %
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  className={fieldCls}
                  value={form.equityPercent}
                  onChange={(e) => setForm({ ...form, equityPercent: e.target.value })}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Investment date
                </span>
                <input
                  type="date"
                  className={fieldCls}
                  value={form.investmentDate}
                  onChange={(e) => setForm({ ...form, investmentDate: e.target.value })}
                />
              </label>
            </>
          )}
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Internal notes
          </span>
          <textarea
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-navy-900 outline-none ring-amber-500/30 focus:border-amber-500 focus:ring-2"
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <OpsPrimaryButton type="submit" disabled={saving}>
            {saving ? (
              "Creating…"
            ) : (
              <>
                <Mail size={15} /> Create &amp; email access
              </>
            )}
          </OpsPrimaryButton>
          <span className="text-xs text-slate-500">
            Password is auto-generated and included in the welcome email.
          </span>
        </div>
      </form>
    </OpsCard>
  )

  const tabBtn = (id: Tab, label: string, icon: React.ReactNode, badge?: number) => {
    const active = tab === id
    return (
      <button
        key={id}
        type="button"
        onClick={() => selectTab(id)}
        className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition ${
          active
            ? "bg-navy-900 text-amber-300 shadow-sm"
            : "bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-amber-50 hover:text-amber-900"
        }`}
      >
        {icon}
        {label}
        {typeof badge === "number" && badge > 0 && (
          <span
            className={`ml-0.5 inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-bold ${
              active ? "bg-amber-300/20 text-amber-200" : "bg-amber-100 text-amber-800"
            }`}
          >
            {badge}
          </span>
        )}
      </button>
    )
  }

  return (
    <AdminLayout>
      <div className="mx-auto max-w-7xl space-y-5 p-5 md:p-6">
        <OpsPageHeader
          eyebrow="Platform"
          title="Partners & Investors"
          subtitle={`Manage marketers and investors. Portal: ${origin || ""}/partner/login`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => load()}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw size={16} /> Refresh
              </button>
              {(tab === "MARKETER" || tab === "INVESTOR") && (
                <OpsPrimaryButton onClick={() => setShowForm((v) => !v)}>
                  <Plus size={16} /> Add {tab === "MARKETER" ? "marketer" : "investor"}
                </OpsPrimaryButton>
              )}
            </div>
          }
        />

        {message ? (
          <OpsFlash ok={messageOk} text={message} onClose={() => setMessage(null)} />
        ) : null}

        {lastCreated ? (
          <OpsCard className="border-amber-200 bg-amber-50/50">
            <div className="flex flex-col gap-2 p-1 text-sm">
              <div className="font-bold text-navy-900">
                Account ready for {lastCreated.email}
                {lastCreated.welcomeEmailSent
                  ? " — welcome email sent."
                  : " — email failed; share credentials manually."}
              </div>
              {lastCreated.temporaryPassword ? (
                <div className="flex flex-wrap items-center gap-2 text-slate-700">
                  <span>Temp password:</span>
                  <code className="rounded-lg border border-amber-200 bg-white px-2 py-1 font-mono text-xs font-bold text-navy-900">
                    {lastCreated.temporaryPassword}
                  </code>
                  <button
                    type="button"
                    className="text-xs font-bold text-amber-800 hover:underline"
                    onClick={() => copy(lastCreated.temporaryPassword || "")}
                  >
                    Copy
                  </button>
                  <a
                    href="/partner/login"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-bold text-navy-900 hover:underline"
                  >
                    Open partner login
                  </a>
                </div>
              ) : null}
              {lastCreated.referralLink ? (
                <div className="flex flex-wrap items-center gap-2 text-slate-700">
                  <span>Referral link:</span>
                  <code className="max-w-full truncate rounded-lg border border-amber-200 bg-white px-2 py-1 text-xs text-navy-900">
                    {lastCreated.referralLink}
                  </code>
                  <button
                    type="button"
                    className="text-xs font-bold text-amber-800 hover:underline"
                    onClick={() => copy(lastCreated.referralLink || "")}
                  >
                    Copy
                  </button>
                </div>
              ) : null}
            </div>
          </OpsCard>
        ) : null}

        <OpsCard className="space-y-3">
          <div>
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Accounts
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tabBtn("MARKETER", "Marketers", <Users size={16} />)}
              {tabBtn("INVESTOR", "Investors", <PiggyBank size={16} />)}
            </div>
          </div>
          <div className="border-t border-slate-100 pt-3">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Marketing ops &amp; tracking
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tabBtn("CLAIMS", "Client claims", <Briefcase size={16} />, pendingClaimCount)}
              {tabBtn("ASSETS", "Shared assets", <FileText size={16} />)}
              {tabBtn("PROGRESS", "Weekly progress", <ClipboardList size={16} />)}
              {tabBtn("PAYOUTS", "Payout requests", <Banknote size={16} />)}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Open a marketer for their pipeline, funnel, and follow-ups. Queues above are shared
              across all marketers.
            </p>
          </div>
        </OpsCard>

        {showForm && (tab === "MARKETER" || tab === "INVESTOR") && createPartnerForm}

        <OpsCard className="overflow-hidden p-0">
          {tab === "CLAIMS" && (
            <div className="border-b border-amber-100 bg-amber-50/50 px-4 py-3">
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-amber-800">
                Admin note (applied on approve / reject)
              </label>
              <input
                placeholder="Optional note stored on the claim record"
                className="h-10 w-full max-w-xl rounded-xl border border-amber-200 bg-white px-3 text-sm outline-none ring-amber-500/30 focus:border-amber-500 focus:ring-2"
                value={claimNote}
                onChange={(e) => setClaimNote(e.target.value)}
              />
            </div>
          )}
          {tab === "PROGRESS" && (
            <div className="border-b border-amber-100 bg-amber-50/50 px-4 py-3">
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-amber-800">
                Feedback (applied when marking reviewed)
              </label>
              <input
                placeholder="Optional feedback for the marketer"
                className="h-10 w-full max-w-xl rounded-xl border border-amber-200 bg-white px-3 text-sm outline-none ring-amber-500/30 focus:border-amber-500 focus:ring-2"
                value={progressFeedback}
                onChange={(e) => setProgressFeedback(e.target.value)}
              />
            </div>
          )}
          {tab === "PAYOUTS" && (
            <div className="border-b border-amber-100 bg-amber-50/50 px-4 py-3">
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-amber-800">
                Admin note (applied on approve / reject)
              </label>
              <input
                placeholder="Optional note on the payout request"
                className="h-10 w-full max-w-xl rounded-xl border border-amber-200 bg-white px-3 text-sm outline-none ring-amber-500/30 focus:border-amber-500 focus:ring-2"
                value={payoutNote}
                onChange={(e) => setPayoutNote(e.target.value)}
              />
            </div>
          )}

          {loading ? (
            <div className="px-4 py-16 text-center text-sm text-slate-500">Loading…</div>
          ) : tab === "ASSETS" ? (
            <div className="space-y-0">
              <form
                onSubmit={createAsset}
                className="grid grid-cols-1 gap-3 border-b border-slate-100 bg-[#FBF8F2] p-4 md:grid-cols-2"
              >
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Title
                  </span>
                  <input
                    required
                    className={fieldCls}
                    value={assetForm.title}
                    onChange={(e) => setAssetForm({ ...assetForm, title: e.target.value })}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    URL
                  </span>
                  <input
                    required
                    type="url"
                    className={fieldCls}
                    value={assetForm.url}
                    onChange={(e) => setAssetForm({ ...assetForm, url: e.target.value })}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Category
                  </span>
                  <select
                    className={fieldCls}
                    value={assetForm.category}
                    onChange={(e) => setAssetForm({ ...assetForm, category: e.target.value })}
                  >
                    <option value="pitch">Pitch</option>
                    <option value="one-pager">One-pager</option>
                    <option value="demo">Demo</option>
                    <option value="brand">Brand</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Description
                  </span>
                  <input
                    className={fieldCls}
                    value={assetForm.description}
                    onChange={(e) => setAssetForm({ ...assetForm, description: e.target.value })}
                  />
                </label>
                <div className="md:col-span-2">
                  <OpsPrimaryButton type="submit" disabled={saving}>
                    <Plus size={15} /> {saving ? "Saving…" : "Add asset"}
                  </OpsPrimaryButton>
                </div>
              </form>
              {assets.length === 0 ? (
                <div className="px-4 py-16 text-center">
                  <FileText className="mx-auto mb-2 text-slate-300" size={32} />
                  <div className="text-sm font-bold text-navy-900">No shared assets yet</div>
                  <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                    Add pitch decks, one-pagers, and demo links marketers can reuse.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="px-4 py-3">Asset</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {assets.map((a) => (
                        <tr key={a.id} className="hover:bg-amber-50/40">
                          <td className="px-4 py-3">
                            <div className="font-bold text-navy-900">{a.title}</div>
                            {a.description && (
                              <div className="mt-0.5 text-xs text-slate-500">{a.description}</div>
                            )}
                            <a
                              href={a.url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                            >
                              Open link <ExternalLink size={12} />
                            </a>
                          </td>
                          <td className="px-4 py-3 capitalize text-slate-700">{a.category}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-inset ${
                                a.isActive
                                  ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20"
                                  : "bg-slate-50 text-slate-600 ring-slate-500/20"
                              }`}
                            >
                              {a.isActive ? "active" : "hidden"}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={reviewingId === a.id}
                                onClick={() => toggleAsset(a.id, !a.isActive)}
                                className="inline-flex h-8 items-center rounded-full border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                {a.isActive ? "Hide" : "Show"}
                              </button>
                              <button
                                type="button"
                                disabled={reviewingId === a.id}
                                onClick={() => deleteAsset(a.id)}
                                className="inline-flex h-8 items-center rounded-full border border-red-200 bg-white px-3 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : tab === "PROGRESS" ? (
            progressRows.length === 0 ? (
              <div className="px-4 py-16 text-center">
                <ClipboardList className="mx-auto mb-2 text-slate-300" size={32} />
                <div className="text-sm font-bold text-navy-900">No submitted reports</div>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                  Weekly progress from marketers waiting for review will show here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FBF8F2] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-3">Marketer</th>
                      <th className="px-4 py-3">Week</th>
                      <th className="px-4 py-3">Targets</th>
                      <th className="px-4 py-3">Actuals</th>
                      <th className="px-4 py-3">Notes</th>
                      <th className="px-4 py-3 text-right">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {progressRows.map((r) => (
                      <tr key={r.id} className="hover:bg-amber-50/40">
                        <td className="px-4 py-3">
                          <div className="font-bold text-navy-900">
                            {partnerDisplayName(r.partner || {})}
                          </div>
                          <div className="text-xs text-slate-500">{r.partner?.email}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700">
                          {r.weekStart
                            ? new Date(r.weekStart).toLocaleDateString()
                            : "—"}
                          {r.weekEnd
                            ? ` – ${new Date(r.weekEnd).toLocaleDateString()}`
                            : ""}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          L {r.targetLeads ?? 0} · D {r.targetDemos ?? 0} · W {r.targetWins ?? 0}
                        </td>
                        <td className="px-4 py-3 text-xs font-bold text-navy-900">
                          L {r.actualLeads ?? 0} · D {r.actualDemos ?? 0} · W {r.actualWins ?? 0}
                        </td>
                        <td className="max-w-[220px] px-4 py-3">
                          {r.notes && (
                            <div className="line-clamp-3 text-xs text-slate-600">{r.notes}</div>
                          )}
                          {r.blockers && (
                            <div className="mt-1 line-clamp-2 text-xs text-amber-800">
                              Blockers: {r.blockers}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={reviewingId === r.id}
                              onClick={() => reviewProgress(r.id)}
                              className="inline-flex h-8 items-center rounded-full bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Mark reviewed
                            </button>
                            <Link
                              href={`/admin/partners/${r.partnerId}`}
                              className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                            >
                              Open <ExternalLink size={12} />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : tab === "PAYOUTS" ? (
            payoutReqs.length === 0 ? (
              <div className="px-4 py-16 text-center">
                <Banknote className="mx-auto mb-2 text-slate-300" size={32} />
                <div className="text-sm font-bold text-navy-900">No pending payout requests</div>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                  When marketers request a payout, approve to create a pending payout record.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FBF8F2] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-3">Marketer</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Note</th>
                      <th className="px-4 py-3">Requested</th>
                      <th className="px-4 py-3 text-right">Decision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payoutReqs.map((r) => (
                      <tr key={r.id} className="hover:bg-amber-50/40">
                        <td className="px-4 py-3">
                          <div className="font-bold text-navy-900">
                            {partnerDisplayName(r.partner || {})}
                          </div>
                          <div className="text-xs text-slate-500">{r.partner?.email}</div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-bold text-navy-900">
                          {money(Number(r.amount || 0))}
                        </td>
                        <td className="max-w-[220px] px-4 py-3 text-xs text-slate-600">
                          {r.note || "—"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-600">
                          {r.createdAt
                            ? new Date(r.createdAt).toLocaleString(uiDateLocale(), {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })
                            : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={reviewingId === r.id}
                              onClick={() => reviewPayoutReq(r.id, true)}
                              className="inline-flex h-8 items-center rounded-full bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={reviewingId === r.id}
                              onClick={() => reviewPayoutReq(r.id, false)}
                              className="inline-flex h-8 items-center rounded-full border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              Reject
                            </button>
                            <Link
                              href={`/admin/partners/${r.partnerId}`}
                              className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                            >
                              Open <ExternalLink size={12} />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : tab === "CLAIMS" ? (
            claims.length === 0 ? (
              <div className="px-4 py-16 text-center">
                <Briefcase className="mx-auto mb-2 text-slate-300" size={32} />
                <div className="text-sm font-bold text-navy-900">No pending claims</div>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                  When marketers submit a client by email, rows appear here for review.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FBF8F2] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-3">Customer email</th>
                      <th className="px-4 py-3">Company</th>
                      <th className="px-4 py-3">Subscription</th>
                      <th className="px-4 py-3">Claimed by</th>
                      <th className="px-4 py-3">Submitted</th>
                      <th className="px-4 py-3 text-right">Decision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {claims.map((c) => (
                      <tr key={c.id} className="hover:bg-amber-50/40">
                        <td className="px-4 py-3">
                          <div className="font-bold text-navy-900">{c.customerEmail}</div>
                          {c.note && (
                            <div className="mt-0.5 line-clamp-2 text-xs text-slate-500">{c.note}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-800">
                          {c.companyName || c.company?.name || "—"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-slate-800">{c.company?.planTier || "—"}</div>
                          <div className="text-xs capitalize text-slate-500">
                            {c.company?.subscriptionStatus || "—"}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-navy-900">
                            {partnerDisplayName(c.partner || {})}
                          </div>
                          <div className="text-xs text-slate-500">{c.partner?.email}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-600">
                          {c.createdAt
                            ? new Date(c.createdAt).toLocaleString(uiDateLocale(), {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })
                            : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={reviewingId === c.id}
                              onClick={() => reviewClaim(c.id, true)}
                              className="inline-flex h-8 items-center rounded-full bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={reviewingId === c.id}
                              onClick={() => reviewClaim(c.id, false)}
                              className="inline-flex h-8 items-center rounded-full border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              Reject
                            </button>
                            <Link
                              href={`/admin/partners/${c.partnerId}`}
                              className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                            >
                              Open <ExternalLink size={12} />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : rows.length === 0 ? (
            <div className="px-4 py-16 text-center">
              {tab === "MARKETER" ? (
                <Users className="mx-auto mb-2 text-slate-300" size={32} />
              ) : (
                <PiggyBank className="mx-auto mb-2 text-slate-300" size={32} />
              )}
              <div className="text-sm font-bold text-navy-900">
                No {tab === "MARKETER" ? "marketers" : "investors"} yet
              </div>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                Create a {tab === "MARKETER" ? "marketer" : "investor"} to get started.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#FBF8F2] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3">Name / email</th>
                    <th className="px-4 py-3">Status</th>
                    {tab === "MARKETER" ? (
                      <>
                        <th className="px-4 py-3 text-right">Rate</th>
                        <th className="px-4 py-3 text-right">Customers</th>
                        <th className="px-4 py-3">Referral code</th>
                      </>
                    ) : (
                      <>
                        <th className="px-4 py-3 text-right">Investment</th>
                        <th className="px-4 py-3 text-right">Equity</th>
                      </>
                    )}
                    <th className="px-4 py-3 text-right"> </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((p) => {
                    const refLink = p.referralCode
                      ? `${origin}/account/login?ref=${p.referralCode}`
                      : ""
                    const status = String(p.status || "").toUpperCase()
                    const statusClass =
                      status === "ACTIVE" || status === "APPROVED"
                        ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20"
                        : status === "PENDING"
                          ? "bg-amber-50 text-amber-800 ring-amber-600/20"
                          : status === "REJECTED" ||
                              status === "SUSPENDED" ||
                              status === "INACTIVE"
                            ? "bg-red-50 text-red-800 ring-red-600/20"
                            : "bg-slate-50 text-slate-700 ring-slate-500/20"
                    return (
                      <tr key={p.id} className="hover:bg-amber-50/40">
                        <td className="px-4 py-3">
                          <div className="font-bold text-navy-900">{partnerDisplayName(p)}</div>
                          <div className="text-xs text-slate-500">{p.email}</div>
                          {p.companyName && (
                            <div className="mt-0.5 text-xs text-slate-400">{p.companyName}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-inset ${statusClass}`}
                          >
                            {status.toLowerCase()}
                          </span>
                        </td>
                        {tab === "MARKETER" ? (
                          <>
                            <td className="px-4 py-3 text-right tabular-nums text-slate-800">
                              {p.commissionPercent}%
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums font-bold text-navy-900">
                              {p.counts?.referredCompanies ?? 0}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <code className="rounded-lg border border-amber-100 bg-amber-50 px-1.5 py-0.5 text-xs font-bold text-amber-900">
                                  {p.referralCode || "—"}
                                </code>
                                {refLink && (
                                  <button
                                    type="button"
                                    className="text-slate-500 hover:text-amber-700"
                                    onClick={() => copy(refLink)}
                                    title="Copy referral link"
                                  >
                                    <Copy size={14} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-4 py-3 text-right tabular-nums text-navy-900">
                              {money(Number(p.investmentAmount || 0))}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-slate-800">
                              {Number(p.equityPercent || 0)}%
                            </td>
                          </>
                        )}
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/admin/partners/${p.id}`}
                            className="inline-flex items-center gap-1 text-sm font-bold text-amber-800 hover:underline"
                          >
                            Open <ExternalLink size={14} />
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </OpsCard>
      </div>
    </AdminLayout>
  )
}
