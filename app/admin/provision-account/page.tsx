"use client"

/**
 * Platform admin — one-shot provision for website leads / demos:
 * create OWNER + company + free trial + profile (+ optional logo).
 */
import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsPageHeader,
  OpsFlash,
  OpsPrimaryButton,
} from "@/components/ops/OpsChrome"
import { OpsSecondaryButton, OpsField, opsFieldCls } from "@/components/ops/OpsForm"
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  ImagePlus,
  Loader2,
  Sparkles,
  UserRound,
  X,
} from "lucide-react"
import { uiDateLocale } from "@/i18n/useTx"

type ProvisionResult = {
  company: {
    id: number
    name: string
    planTier: string
    subscriptionStatus: string
    isTrialActive: boolean
    trialEndsAt?: string | null
    slug: string
    workspaceUrl: string
  }
  owner: { id: number; email: string; firstName?: string; lastName?: string }
  logoUrl?: string | null
  passwordGenerated?: boolean
  temporaryPassword?: string
}

function authHeaders() {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      : null
  return token ? { Authorization: `Bearer ${token}` } : {}
}

const emptyForm = {
  ownerFirstName: "",
  ownerLastName: "",
  ownerEmail: "",
  ownerPhone: "",
  ownerPassword: "",
  generatePassword: true,
  companyName: "",
  companyDisplayName: "",
  address: "",
  companyPhone: "",
  companyEmail: "",
  website: "",
  taxRegistrationNumber: "",
  addressCountry: "GB",
  currency: "USD",
  timezone: "UTC",
  planTier: "STANDARD",
  isTrialActive: true,
  trialDays: "14",
  sendWelcomeEmail: true,
  notes: "",
}

export default function ProvisionAccountPage() {
  const [form, setForm] = useState(emptyForm)
  const [logo, setLogo] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [result, setResult] = useState<ProvisionResult | null>(null)
  const [defaultTrialDays, setDefaultTrialDays] = useState(14)

  useEffect(() => {
    void (async () => {
      try {
        const res = await axios.get("/api/subscription/pricing", { headers: authHeaders() })
        const days = res.data?.data?.trialDays
        if (days != null) {
          setDefaultTrialDays(Number(days) || 14)
          setForm((f) => ({ ...f, trialDays: String(Number(days) || 14) }))
        }
      } catch {
        /* ignore — keep 14 */
      }
    })()
  }, [])

  const set = (key: keyof typeof emptyForm, value: string | boolean) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  const trialEndLabel = useMemo(() => {
    if (!form.isTrialActive) return null
    const days = Math.max(0, parseInt(form.trialDays, 10) || 0)
    const d = new Date(Date.now() + days * 86400000)
    return d.toLocaleDateString(uiDateLocale(), {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  }, [form.isTrialActive, form.trialDays])

  const onLogo = (file: File | null) => {
    setLogo(file)
    if (logoPreview) URL.revokeObjectURL(logoPreview)
    setLogoPreview(file ? URL.createObjectURL(file) : null)
  }

  const reset = () => {
    setForm({ ...emptyForm, trialDays: String(defaultTrialDays) })
    onLogo(null)
    setResult(null)
    setError("")
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setBusy(true)
    setResult(null)
    try {
      const fd = new FormData()
      Object.entries(form).forEach(([k, v]) => {
        if (k === "generatePassword") return
        if (k === "ownerPassword" && form.generatePassword) return
        fd.append(k, String(v))
      })
      if (logo) fd.append("logo", logo)

      const res = await axios.post("/api/admin/provision-account", fd, {
        headers: { ...authHeaders(), "Content-Type": "multipart/form-data" },
      })
      if (!res.data?.success) {
        setError(res.data?.message || "Provisioning failed")
        return
      }
      setResult(res.data.data)
      setToast(`Account ready · ${res.data.data.company.name}`)
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || "Provisioning failed")
    } finally {
      setBusy(false)
    }
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setToast("Copied")
    } catch {
      setError("Could not copy")
    }
  }

  return (
    <AdminLayout>
      <div className="space-y-5">
        <OpsPageHeader
          eyebrow="Platform"
          title="Provision account"
          subtitle="Create owner + company + free trial in one step — for website leads and demos"
          actions={
            <Link
              href="/admin/control-center"
              className="inline-flex h-9 items-center rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-control-darkBorder dark:bg-control-darkCard"
            >
              Control Center
            </Link>
          }
        />

        {toast ? <OpsFlash ok text={toast} onClose={() => setToast("")} /> : null}
        {error ? <OpsFlash ok={false} text={error} onClose={() => setError("")} /> : null}

        {result ? (
          <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-white shadow-sm dark:border-emerald-900/40 dark:from-emerald-950/30 dark:via-control-darkCard dark:to-control-darkCard">
            <div className="border-b border-emerald-100 px-5 py-4 dark:border-emerald-900/40">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-white">
                  <Check size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold text-navy-900 dark:text-white">
                    {result.company.name} is ready
                  </h2>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Owner {result.owner.email} · {result.company.planTier} ·{" "}
                    {result.company.isTrialActive ? "Trial active" : result.company.subscriptionStatus}
                  </p>
                </div>
              </div>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <InfoRow label="Workspace" value={result.company.workspaceUrl} />
              <InfoRow label="Company ID" value={String(result.company.id)} />
              <InfoRow label="Owner email" value={result.owner.email} />
              {result.temporaryPassword ? (
                <InfoRow label="Temp password" value={result.temporaryPassword} secret />
              ) : (
                <InfoRow label="Password" value="As entered (not shown)" />
              )}
              {result.company.trialEndsAt ? (
                <InfoRow
                  label="Trial ends"
                  value={new Date(result.company.trialEndsAt).toLocaleString()}
                />
              ) : null}
              {result.logoUrl ? (
                <div className="sm:col-span-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Logo
                  </p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={result.logoUrl}
                    alt="Logo"
                    className="mt-2 h-12 w-auto rounded-lg border border-slate-200 bg-white object-contain p-1 dark:border-navy-700"
                  />
                </div>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2 border-t border-emerald-100 px-5 py-4 dark:border-emerald-900/40">
              <OpsPrimaryButton
                onClick={() => copyText(result.company.workspaceUrl)}
              >
                <Copy size={14} /> Copy workspace path
              </OpsPrimaryButton>
              {result.temporaryPassword ? (
                <OpsSecondaryButton onClick={() => copyText(result.temporaryPassword!)}>
                  <Copy size={14} /> Copy password
                </OpsSecondaryButton>
              ) : null}
              <Link
                href={`/admin/control-center/company/${result.company.id}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-control-darkBorder dark:bg-control-darkCard"
              >
                <ExternalLink size={14} /> Open company
              </Link>
              <OpsSecondaryButton onClick={reset}>Provision another</OpsSecondaryButton>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            <Section
              icon={UserRound}
              title="Owner login"
              subtitle="The person who will own this workspace"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <OpsField label="First name" required>
                  <input
                    className={opsFieldCls}
                    value={form.ownerFirstName}
                    onChange={(e) => set("ownerFirstName", e.target.value)}
                    required
                  />
                </OpsField>
                <OpsField label="Last name" required>
                  <input
                    className={opsFieldCls}
                    value={form.ownerLastName}
                    onChange={(e) => set("ownerLastName", e.target.value)}
                    required
                  />
                </OpsField>
                <OpsField label="Email" required>
                  <input
                    type="email"
                    className={opsFieldCls}
                    value={form.ownerEmail}
                    onChange={(e) => set("ownerEmail", e.target.value)}
                    required
                  />
                </OpsField>
                <OpsField label="Phone">
                  <input
                    className={opsFieldCls}
                    value={form.ownerPhone}
                    onChange={(e) => set("ownerPhone", e.target.value)}
                  />
                </OpsField>
              </div>
              <div className="mt-4 space-y-3">
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={form.generatePassword}
                    onChange={(e) => set("generatePassword", e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-amber-600"
                  />
                  Generate a temporary password
                </label>
                {!form.generatePassword ? (
                  <OpsField label="Password" required>
                    <input
                      type="text"
                      className={opsFieldCls}
                      value={form.ownerPassword}
                      onChange={(e) => set("ownerPassword", e.target.value)}
                      minLength={8}
                      required={!form.generatePassword}
                      autoComplete="new-password"
                    />
                  </OpsField>
                ) : null}
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={form.sendWelcomeEmail}
                    onChange={(e) => set("sendWelcomeEmail", e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-amber-600"
                  />
                  Email login details to the owner
                </label>
              </div>
            </Section>

            <Section
              icon={Building2}
              title="Company profile"
              subtitle="Shown on invoices, booking page, and workspace"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <OpsField label="Company name" required>
                  <input
                    className={opsFieldCls}
                    value={form.companyName}
                    onChange={(e) => {
                      set("companyName", e.target.value)
                      if (!form.companyDisplayName || form.companyDisplayName === form.companyName) {
                        set("companyDisplayName", e.target.value)
                      }
                    }}
                    required
                  />
                </OpsField>
                <OpsField label="Invoice display name">
                  <input
                    className={opsFieldCls}
                    value={form.companyDisplayName}
                    onChange={(e) => set("companyDisplayName", e.target.value)}
                  />
                </OpsField>
                <div className="sm:col-span-2">
                  <OpsField label="Business address">
                    <textarea
                      className={`${opsFieldCls} min-h-[72px]`}
                      value={form.address}
                      onChange={(e) => set("address", e.target.value)}
                      rows={2}
                    />
                  </OpsField>
                </div>
                <OpsField label="Company phone">
                  <input
                    className={opsFieldCls}
                    value={form.companyPhone}
                    onChange={(e) => set("companyPhone", e.target.value)}
                  />
                </OpsField>
                <OpsField label="Company email">
                  <input
                    type="email"
                    className={opsFieldCls}
                    value={form.companyEmail}
                    onChange={(e) => set("companyEmail", e.target.value)}
                    placeholder="Defaults to owner email"
                  />
                </OpsField>
                <OpsField label="Website">
                  <input
                    className={opsFieldCls}
                    value={form.website}
                    onChange={(e) => set("website", e.target.value)}
                  />
                </OpsField>
                <OpsField label="Tax / registration #">
                  <input
                    className={opsFieldCls}
                    value={form.taxRegistrationNumber}
                    onChange={(e) => set("taxRegistrationNumber", e.target.value)}
                  />
                </OpsField>
              </div>

              <div className="mt-5">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                  Company logo
                </p>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex h-24 w-24 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-slate-400 transition hover:border-navy-400 hover:bg-white dark:border-navy-700 dark:bg-navy-950">
                    {logoPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={logoPreview}
                        alt="Preview"
                        className="h-full w-full rounded-2xl object-contain p-2"
                      />
                    ) : (
                      <>
                        <ImagePlus size={20} />
                        <span className="mt-1 text-[10px] font-semibold">Upload</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => onLogo(e.target.files?.[0] || null)}
                    />
                  </label>
                  {logo ? (
                    <button
                      type="button"
                      onClick={() => onLogo(null)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-red-600"
                    >
                      <X size={12} /> Remove
                    </button>
                  ) : (
                    <p className="max-w-xs text-xs text-slate-400">
                      Optional. Used on invoices and the public booking page.
                    </p>
                  )}
                </div>
              </div>
            </Section>

            <Section
              icon={Sparkles}
              title="Plan & free trial"
              subtitle="Defaults from system trial settings — override per lead"
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <OpsField label="Plan">
                  <select
                    className={opsFieldCls}
                    value={form.planTier}
                    onChange={(e) => set("planTier", e.target.value)}
                  >
                    <option value="STARTUP">Startup</option>
                    <option value="STANDARD">Standard</option>
                    <option value="PREMIUM">Premium</option>
                  </select>
                </OpsField>
                <OpsField label="Country">
                  <input
                    className={opsFieldCls}
                    value={form.addressCountry}
                    onChange={(e) => set("addressCountry", e.target.value.toUpperCase())}
                    maxLength={2}
                    placeholder="GB"
                  />
                </OpsField>
                <OpsField label="Currency">
                  <select
                    className={opsFieldCls}
                    value={form.currency}
                    onChange={(e) => set("currency", e.target.value)}
                  >
                    {["USD", "GBP", "EUR", "AED", "AUD", "CAD", "SAR"].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </OpsField>
                <OpsField label="Timezone">
                  <input
                    className={opsFieldCls}
                    value={form.timezone}
                    onChange={(e) => set("timezone", e.target.value)}
                    placeholder="Europe/London"
                  />
                </OpsField>
                <OpsField label="Trial days">
                  <input
                    type="number"
                    min={0}
                    max={365}
                    className={opsFieldCls}
                    value={form.trialDays}
                    disabled={!form.isTrialActive}
                    onChange={(e) => set("trialDays", e.target.value)}
                  />
                </OpsField>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={form.isTrialActive}
                    onChange={(e) => set("isTrialActive", e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-amber-600"
                  />
                  Start free trial
                </label>
                {trialEndLabel ? (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                    Ends {trialEndLabel}
                  </span>
                ) : null}
              </div>
              <div className="mt-4">
                <OpsField label="Internal notes">
                  <textarea
                    className={`${opsFieldCls} min-h-[64px]`}
                    value={form.notes}
                    onChange={(e) => set("notes", e.target.value)}
                    placeholder="Lead source, demo call date, etc."
                    rows={2}
                  />
                </OpsField>
              </div>
            </Section>

            <div className="flex flex-wrap justify-end gap-2">
              <OpsSecondaryButton type="button" onClick={reset} disabled={busy}>
                Reset
              </OpsSecondaryButton>
              <OpsPrimaryButton type="submit" disabled={busy}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {busy ? "Creating…" : "Create owner & company"}
              </OpsPrimaryButton>
            </div>
          </form>
        )}
      </div>
    </AdminLayout>
  )
}

function Section({
  icon: Icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>
  title: string
  subtitle: string
  children: React.ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-control-border bg-white shadow-sm dark:border-control-darkBorder dark:bg-control-darkCard">
      <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-4 dark:border-navy-800">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-950 text-amber-300">
          <Icon size={16} />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-navy-900 dark:text-white">{title}</h2>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>
      </header>
      <div className="p-5">{children}</div>
    </section>
  )
}

function InfoRow({
  label,
  value,
  secret,
}: {
  label: string
  value: string
  secret?: boolean
}) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p
        className={`mt-0.5 break-all text-sm font-medium text-navy-900 dark:text-white ${
          secret ? "font-mono" : ""
        }`}
      >
        {value}
      </p>
    </div>
  )
}
