"use client"

/**
 * Owner onboarding — multi-step locale & company setup.
 * Premium split-panel SaaS experience (navy / amber ops language).
 */
import { useEffect, useMemo, useState } from "react"
import axios from "axios"
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Globe2,
  Loader2,
  MapPin,
  UserRound,
} from "lucide-react"
import { getAccountAccessToken } from "@/lib/customer-account"
import {
  ACCOUNT_CURRENCIES,
  ACCOUNT_TIMEZONES,
  clearSetupPromptSkip,
  SETUP_SESSION_SKIP_KEY,
} from "@/components/account/accountUi"

type Country = { code: string; label: string }

const UI_LANGUAGE_KEY = "tidyflow_ui_language"

const LANGUAGE_OPTIONS = [
  { value: "en", label: "English" },
  { value: "ar", label: "Arabic" },
  { value: "fr", label: "French" },
  { value: "es", label: "Spanish" },
  { value: "de", label: "German" },
  { value: "pt", label: "Portuguese" },
  { value: "nl", label: "Dutch" },
  { value: "sv", label: "Swedish" },
] as const

const STEPS = [
  { id: "you", label: "You", icon: UserRound },
  { id: "company", label: "Company", icon: Building2 },
  { id: "locale", label: "Locale", icon: Globe2 },
] as const

type StepId = (typeof STEPS)[number]["id"]

const fieldCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-navy-800 focus:ring-2 focus:ring-navy-900/10 dark:border-navy-700 dark:bg-navy-950 dark:text-slate-100"

export default function AccountSetupModal({
  open,
  onClose,
  onComplete,
}: {
  open: boolean
  onClose: () => void
  onComplete: () => void
}) {
  const [step, setStep] = useState<StepId>("you")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [countries, setCountries] = useState<Country[]>([])
  const [userEmail, setUserEmail] = useState("")
  const [uiLanguage, setUiLanguage] = useState("en")
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    phone: "",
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
  })

  const authHeaders = () => {
    const token = getAccountAccessToken()
    return token ? { Authorization: `Bearer ${token}` } : {}
  }
  const set = (key: keyof typeof form, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  const stepIndex = STEPS.findIndex((s) => s.id === step)

  useEffect(() => {
    if (!open) return
    setStep("you")
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError("")
      try {
        const storedLang = localStorage.getItem(UI_LANGUAGE_KEY)
        if (storedLang) setUiLanguage(storedLang)
        const [meRes, profileRes, configRes, invoiceRes] = await Promise.all([
          axios.get("/api/auth/me", { headers: authHeaders() }),
          axios.get("/api/company/profile", { headers: authHeaders() }).catch(() => null),
          axios.get("/api/company/admin-config", { headers: authHeaders() }).catch(() => null),
          axios.get("/api/company/invoice-settings", { headers: authHeaders() }).catch(() => null),
        ])
        if (cancelled) return
        const me = meRes.data?.data
        const user = me?.user || {}
        const profile = profileRes?.data?.data || {}
        const config = configRes?.data?.data || {}
        const invoice = invoiceRes?.data?.data || {}
        const placeholder = !!me?.placeholderCompanyName
        const email = user.email || ""
        setUserEmail(email)
        const companyName = placeholder ? "" : profile.companyName || me?.company?.name || ""
        setCountries(profile.countries || [])
        setForm({
          firstName: user.firstName || "",
          lastName: user.lastName || "",
          phone: user.phone || "",
          companyName,
          companyDisplayName:
            profile.companyDisplayName || invoice.companyDisplayName || companyName,
          address: profile.address || invoice.address || "",
          companyPhone: profile.phone || invoice.phone || "",
          companyEmail: profile.email || invoice.email || email,
          website: profile.website || invoice.website || "",
          taxRegistrationNumber: invoice.taxRegistrationNumber || "",
          addressCountry: profile.addressCountry || "GB",
          currency: config.currency || "USD",
          timezone: config.timezone || "UTC",
        })
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.response?.data?.message || "Could not load account details")
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open])

  const countryOptions = useMemo(
    () =>
      countries.length
        ? countries
        : [
            { code: "GB", label: "United Kingdom" },
            { code: "US", label: "United States" },
            { code: "AE", label: "United Arab Emirates" },
            { code: "AU", label: "Australia" },
            { code: "CA", label: "Canada" },
          ],
    [countries]
  )

  const validateStep = (id: StepId) => {
    if (id === "you") {
      if (!form.firstName.trim() || !form.lastName.trim()) {
        setError("Please enter your first and last name.")
        return false
      }
    }
    if (id === "company") {
      if (!form.companyName.trim()) {
        setError("Please enter your company name.")
        return false
      }
      if (!form.companyDisplayName.trim()) {
        setError("Please enter the name that should appear on invoices.")
        return false
      }
      if (!form.address.trim() || !form.companyPhone.trim() || !form.companyEmail.trim()) {
        setError("Please enter company address, phone, and email.")
        return false
      }
    }
    setError("")
    return true
  }

  const goNext = () => {
    if (!validateStep(step)) return
    const next = STEPS[stepIndex + 1]
    if (next) setStep(next.id)
  }

  const goBack = () => {
    setError("")
    const prev = STEPS[stepIndex - 1]
    if (prev) setStep(prev.id)
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validateStep("you") || !validateStep("company") || !validateStep("locale")) return
    setSaving(true)
    setError("")
    try {
      await axios.patch(
        "/api/auth/me",
        {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          phone: form.phone.trim(),
        },
        { headers: authHeaders() }
      )
      await axios.patch(
        "/api/company/profile",
        {
          companyName: form.companyName.trim(),
          companyDisplayName: form.companyDisplayName.trim(),
          address: form.address.trim(),
          phone: form.companyPhone.trim(),
          email: form.companyEmail.trim(),
          website: form.website.trim(),
          addressCountry: form.addressCountry,
        },
        { headers: authHeaders() }
      )
      await axios
        .patch(
          "/api/company/invoice-settings",
          { taxRegistrationNumber: form.taxRegistrationNumber.trim() || null },
          { headers: authHeaders() }
        )
        .catch(() => null)
      await axios.patch(
        "/api/company/admin-config",
        { timezone: form.timezone },
        { headers: authHeaders() }
      )
      await axios
        .patch("/api/company/currency", { currency: form.currency }, { headers: authHeaders() })
        .catch(() => null)
      try {
        localStorage.setItem(UI_LANGUAGE_KEY, uiLanguage)
      } catch {
        /* ignore */
      }
      clearSetupPromptSkip()
      onComplete()
    } catch (err: any) {
      setError(err?.response?.data?.message || "Could not save company details")
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-title"
      className="fixed inset-0 z-[100] flex items-stretch justify-center bg-[#061525]/70 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
    >
      <form
        onSubmit={save}
        className="flex h-[100dvh] w-full max-w-5xl overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[min(92vh,760px)] sm:rounded-2xl dark:bg-control-darkCard"
      >
        {/* Brand panel */}
        <aside className="relative hidden w-[38%] shrink-0 flex-col justify-between overflow-hidden bg-navy-950 px-8 py-9 text-white lg:flex">
          <div className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:linear-gradient(rgba(255,255,255,0.5)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.5)_1px,transparent_1px)] [background-size:32px_32px]" />
          <div className="pointer-events-none absolute -right-16 top-24 h-64 w-64 rounded-full bg-amber-500/20 blur-3xl" />
          <div className="pointer-events-none absolute -left-10 bottom-10 h-48 w-48 rounded-full bg-sky-500/10 blur-3xl" />

          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/logot-transparent.png"
              alt="TidyFlow"
              className="h-9 w-auto object-contain brightness-110"
            />
            <p className="mt-10 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-amber-400">
              Workspace setup
            </p>
            <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-tight">
              Make TidyFlow
              <br />
              feel like home
            </h2>
            <p className="mt-4 max-w-[16rem] text-sm leading-relaxed text-slate-400">
              Set your company identity and locale once. Scheduling, invoices, and address
              suggestions will follow.
            </p>
          </div>

          <ul className="relative space-y-3">
            {[
              { icon: MapPin, text: "Country-aware address suggestions" },
              { icon: Globe2, text: "Currency & timezone for the whole team" },
              { icon: Building2, text: "Invoice-ready company profile" },
            ].map((item) => (
              <li key={item.text} className="flex items-center gap-3 text-sm text-slate-300">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5">
                  <item.icon size={14} className="text-amber-400" />
                </span>
                {item.text}
              </li>
            ))}
          </ul>
        </aside>

        {/* Form panel */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="border-b border-slate-100 px-5 py-4 sm:px-8 dark:border-navy-800">
            <div className="flex items-start justify-between gap-3 lg:hidden">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-400">
                  Workspace setup
                </p>
                <h2
                  id="setup-title"
                  className="mt-1 text-lg font-semibold text-navy-900 dark:text-white"
                >
                  Set up your company
                </h2>
              </div>
            </div>
            <h2
              id="setup-title-desktop"
              className="hidden text-xl font-semibold tracking-tight text-navy-900 lg:block dark:text-white"
            >
              {step === "you" && "About you"}
              {step === "company" && "Company profile"}
              {step === "locale" && "Region & preferences"}
            </h2>
            <p className="mt-1 hidden text-sm text-slate-500 lg:block">
              {step === "you" && "How you appear as the account owner."}
              {step === "company" && "Details used on invoices and client communications."}
              {step === "locale" &&
                "Controls address suggestions, money, calendars, and language."}
            </p>

            {/* Progress */}
            <ol className="mt-5 flex items-center gap-2">
              {STEPS.map((s, i) => {
                const done = i < stepIndex
                const active = s.id === step
                const Icon = s.icon
                return (
                  <li key={s.id} className="flex min-w-0 flex-1 items-center gap-2">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs transition ${
                        done
                          ? "border-navy-900 bg-navy-900 text-amber-300"
                          : active
                            ? "border-navy-900 bg-white text-navy-900 dark:border-amber-400 dark:bg-navy-950 dark:text-amber-300"
                            : "border-slate-200 bg-slate-50 text-slate-400 dark:border-navy-700 dark:bg-navy-950"
                      }`}
                    >
                      {done ? <Check size={14} /> : <Icon size={14} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-[11px] font-semibold ${
                          active || done
                            ? "text-navy-900 dark:text-white"
                            : "text-slate-400"
                        }`}
                      >
                        {s.label}
                      </p>
                      <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-slate-100 dark:bg-navy-800">
                        <div
                          className={`h-full rounded-full transition-all ${
                            done || active ? "w-full bg-navy-900 dark:bg-amber-500" : "w-0"
                          }`}
                        />
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6">
            {loading ? (
              <div className="flex h-48 flex-col items-center justify-center gap-3 text-slate-400">
                <Loader2 className="animate-spin" size={22} />
                <p className="text-sm">Loading your details…</p>
              </div>
            ) : (
              <div className="mx-auto max-w-lg space-y-5">
                {error ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                    {error}
                  </div>
                ) : null}

                {step === "you" && (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field
                        label="First name"
                        required
                        value={form.firstName}
                        onChange={(v) => set("firstName", v)}
                      />
                      <Field
                        label="Last name"
                        required
                        value={form.lastName}
                        onChange={(v) => set("lastName", v)}
                      />
                    </div>
                    <Field
                      label="Your phone"
                      value={form.phone}
                      onChange={(v) => set("phone", v)}
                      hint="Optional — used for account recovery and team contact."
                    />
                    {userEmail ? (
                      <p className="rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500 dark:border-navy-800 dark:bg-navy-950">
                        Signed in as{" "}
                        <span className="font-medium text-navy-900 dark:text-slate-200">
                          {userEmail}
                        </span>
                      </p>
                    ) : null}
                  </div>
                )}

                {step === "company" && (
                  <div className="space-y-4">
                    <Field
                      label="Company name"
                      required
                      value={form.companyName}
                      onChange={(v) => set("companyName", v)}
                      hint="Your cleaning business name — not your personal name."
                    />
                    <Field
                      label="Invoice display name"
                      required
                      value={form.companyDisplayName}
                      onChange={(v) => set("companyDisplayName", v)}
                      hint="Shown at the top of customer invoices."
                    />
                    <Field
                      label="Business address"
                      required
                      multiline
                      value={form.address}
                      onChange={(v) => set("address", v)}
                    />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field
                        label="Company phone"
                        required
                        value={form.companyPhone}
                        onChange={(v) => set("companyPhone", v)}
                      />
                      <Field
                        label="Company email"
                        required
                        value={form.companyEmail}
                        onChange={(v) => set("companyEmail", v)}
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field
                        label="Website"
                        value={form.website}
                        onChange={(v) => set("website", v)}
                      />
                      <Field
                        label="Tax / registration #"
                        value={form.taxRegistrationNumber}
                        onChange={(v) => set("taxRegistrationNumber", v)}
                      />
                    </div>
                  </div>
                )}

                {step === "locale" && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-navy-800 dark:bg-navy-950/50">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                        Operating region
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        Address autocomplete, money formatting, and schedules follow these
                        settings for everyone on your team.
                      </p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <SelectField
                        label="Country"
                        required
                        value={form.addressCountry}
                        onChange={(v) => set("addressCountry", v)}
                        options={countryOptions.map((c) => ({
                          value: c.code,
                          label: c.label,
                        }))}
                      />
                      <SelectField
                        label="Currency"
                        required
                        value={form.currency}
                        onChange={(v) => set("currency", v)}
                        options={ACCOUNT_CURRENCIES.map((c) => ({ value: c, label: c }))}
                      />
                      <SelectField
                        label="Timezone"
                        required
                        value={form.timezone}
                        onChange={(v) => set("timezone", v)}
                        options={ACCOUNT_TIMEZONES.map((tz) => ({ value: tz, label: tz }))}
                      />
                      <SelectField
                        label="App language"
                        value={uiLanguage}
                        onChange={(v) => {
                          setUiLanguage(v)
                          try {
                            localStorage.setItem(UI_LANGUAGE_KEY, v)
                          } catch {
                            /* ignore */
                          }
                        }}
                        options={LANGUAGE_OPTIONS.map((o) => ({
                          value: o.value,
                          label: o.label,
                        }))}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/80 px-5 py-4 sm:px-8 dark:border-navy-800 dark:bg-navy-950/40">
            <button
              type="button"
              onClick={() => {
                sessionStorage.setItem(SETUP_SESSION_SKIP_KEY, "1")
                onClose()
              }}
              className="text-xs font-medium text-slate-500 hover:text-navy-900 dark:hover:text-white"
            >
              Remind me later
            </button>
            <div className="flex items-center gap-2">
              {stepIndex > 0 ? (
                <button
                  type="button"
                  onClick={goBack}
                  disabled={saving || loading}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-200"
                >
                  <ChevronLeft size={16} /> Back
                </button>
              ) : null}
              {stepIndex < STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={goNext}
                  disabled={loading}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-navy-950 px-5 text-sm font-semibold text-amber-300 hover:bg-navy-900 disabled:opacity-50"
                >
                  Continue <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={saving || loading}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-950 px-5 text-sm font-semibold text-amber-300 hover:bg-navy-900 disabled:opacity-50"
                >
                  {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                  {saving ? "Saving…" : "Finish setup"}
                </button>
              )}
            </div>
          </footer>
        </div>
      </form>
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
  required,
  multiline,
  hint,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  multiline?: boolean
  hint?: string
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
        {label}
        {required ? <span className="text-amber-700"> *</span> : null}
      </span>
      {multiline ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          rows={3}
          className={`${fieldCls} min-h-[72px] resize-y`}
        />
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          className={fieldCls}
        />
      )}
      {hint ? <span className="block text-[11px] leading-snug text-slate-400">{hint}</span> : null}
    </label>
  )
}

function SelectField({
  label,
  value,
  onChange,
  options,
  required,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  required?: boolean
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
        {label}
        {required ? <span className="text-amber-700"> *</span> : null}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        className={fieldCls}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}
