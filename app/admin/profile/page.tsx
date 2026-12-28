"use client"

import { useEffect, useState } from "react"
import AdminLayout from "@/components/AdminLayout"
import { adminGet, adminPatch, adminPost } from "@/lib/admin-session"
import {
  OpsPageHeader,
  OpsCard,
  OpsRefreshButton,
  OpsPrimaryButton,
  OpsFlash,
  OpsBadge,
} from "@/components/ops/OpsChrome"
import { Loader2, Save, Settings, User } from "lucide-react"
import LanguageSwitcher from "@/components/i18n/LanguageSwitcher"
import { useTranslation } from "react-i18next"
import { tx, useTx } from "@/i18n/useTx"
import { useCurrency } from "@/contexts/CurrencyContext"
import { STRIPE_CURRENCY_CODES } from "@/lib/stripe-currencies"
import { ACCOUNT_TIMEZONES } from "@/components/account/accountUi"

function readLocalUser(): any | null {
  try {
    const raw =
      localStorage.getItem("userData") ||
      sessionStorage.getItem("userData") ||
      localStorage.getItem("user") ||
      sessionStorage.getItem("user")
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export default function ProfilePage() {
  const tx = useTx()
  return (
    <AdminLayout>
      <Content />
    </AdminLayout>
  )
}

function currencyLabel(code: string) {
  try {
    const name = new Intl.DisplayNames(["en"], { type: "currency" }).of(code)
    return name ? `${name} (${code})` : code
  } catch {
    return code
  }
}

function canEditWorkspaceSettings(role: unknown) {
  return ["OWNER", "COMPANY_ADMIN", "MANAGER", "DEVELOPER", "SUPER_ADMIN", "ADMIN_UNIQUE"].includes(
    String(role || "").toUpperCase()
  )
}

function canEditCurrencyAndCountry(role: unknown) {
  return ["OWNER", "COMPANY_ADMIN", "DEVELOPER", "SUPER_ADMIN", "ADMIN_UNIQUE"].includes(
    String(role || "").toUpperCase()
  )
}

function Content() {
  const tx = useTx()
  const { t } = useTranslation()
  const { currency, updateCurrency } = useCurrency()
  const [user, setUser] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [pwdSaving, setPwdSaving] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [pwdSupported, setPwdSupported] = useState(true)
  const [form, setForm] = useState({ firstName: "", lastName: "", phone: "" })
  const [countries, setCountries] = useState<Array<{ code: string; label: string }>>([])
  const [settings, setSettings] = useState({
    addressCountry: "GB",
    currency: "USD",
    timezone: "UTC",
    photoCountRequirement: 20,
    watermarkEnabled: false,
    geofenceRadius: 150,
    dataRetentionDays: 365,
  })
  const [pwd, setPwd] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  })

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      let data: any = null

      try {
        const me = await adminGet("/api/users/me")
        if (me.data?.success) {
          data = me.data.data?.user || me.data.data
        }
      } catch {
        /* fall through */
      }

      if (!data) {
        try {
          const auth = await adminGet("/api/auth/me")
          if (auth.data?.success) data = auth.data.data?.user || auth.data.data
        } catch {
          /* fall through */
        }
      }

      if (!data) data = readLocalUser()

      if (!data) {
        setError(tx("Could not load profile"))
        setUser(null)
        return
      }

      setUser(data)
      setForm({
        firstName: data.firstName || "",
        lastName: data.lastName || "",
        phone: data.phone || "",
      })

      const [profileRes, configRes] = await Promise.all([
        adminGet("/api/company/profile").catch(() => null),
        adminGet("/api/company/admin-config").catch(() => null),
      ])
      const companyProfile = profileRes?.data?.data || {}
      const config = configRes?.data?.data || {}
      setCountries(Array.isArray(companyProfile.countries) ? companyProfile.countries : [])
      setSettings({
        addressCountry: companyProfile.addressCountry || config.addressCountry || "GB",
        currency: config.currency || currency || "USD",
        timezone: config.timezone || "UTC",
        photoCountRequirement: Number(config.photoCountRequirement ?? 20),
        watermarkEnabled: !!config.watermarkEnabled,
        geofenceRadius: Number(config.geofenceRadius ?? 150),
        dataRetentionDays: Number(config.dataRetentionDays ?? 365),
      })
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load profile"))
      const local = readLocalUser()
      if (local) {
        setUser(local)
        setForm({
          firstName: local.firstName || "",
          lastName: local.lastName || "",
          phone: local.phone || "",
        })
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    if (loading) return
    if (typeof window === "undefined" || window.location.hash !== "#settings") return
    document.getElementById("settings")?.scrollIntoView({ behavior: "smooth", block: "start" })
  }, [loading])

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user?.id) {
      setError(tx("Missing user id"))
      return
    }
    try {
      setSaving(true)
      setError("")
      const res = await adminPatch(`/api/users/${user.id}`, {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim() || null,
      })
      if (res.data?.success) {
        setToast(tx("Profile updated"))
        const next = { ...user, ...form }
        setUser(next)
        try {
          localStorage.setItem("userData", JSON.stringify(next))
        } catch {
          /* ignore */
        }
        await load()
      } else setError(res.data?.message || tx("Failed"))
    } catch (err: any) {
      setError(err.response?.data?.message || tx("Failed to update profile"))
    } finally {
      setSaving(false)
    }
  }

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canEditWorkspaceSettings(user?.role)) {
      setError(tx("You cannot update these settings."))
      return
    }
    try {
      setSettingsSaving(true)
      setError("")
      const configRes = await adminPatch("/api/company/admin-config", {
        timezone: settings.timezone,
        photoCountRequirement: settings.photoCountRequirement,
        watermarkEnabled: settings.watermarkEnabled,
        geofenceRadius: settings.geofenceRadius,
        dataRetentionDays: settings.dataRetentionDays,
        ...(canEditCurrencyAndCountry(user?.role) ? { addressCountry: settings.addressCountry } : {}),
      })
      if (!configRes.data?.success) {
        setError(configRes.data?.message || tx("Failed to save settings"))
        return
      }
      if (canEditCurrencyAndCountry(user?.role)) {
        try {
          await adminPatch("/api/company/profile", { addressCountry: settings.addressCountry })
        } catch {
          /* admin-config already stored the country */
        }
        if (settings.currency !== currency) {
          const currencyRes = await updateCurrency(settings.currency)
          if (!currencyRes.success) {
            setError(currencyRes.message || tx("Failed to update currency"))
            return
          }
        }
      }
      setToast(tx("Settings saved"))
      await load()
    } catch (err: any) {
      setError(err.response?.data?.message || tx("Failed to save settings"))
    } finally {
      setSettingsSaving(false)
    }
  }

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pwd.newPassword) return
    if (pwd.newPassword.length < 6) {
      setError(tx("New password must be at least 6 characters"))
      return
    }
    if (pwd.newPassword !== pwd.confirmPassword) {
      setError(tx("New passwords do not match"))
      return
    }
    if (!pwd.currentPassword) {
      setError(tx("Current password is required"))
      return
    }
    try {
      setPwdSaving(true)
      setError("")
      const res = await adminPost("/api/users/change-password", {
        currentPassword: pwd.currentPassword,
        newPassword: pwd.newPassword,
      })
      if (res.data?.success) {
        setToast(tx("Password changed"))
        setPwd({ currentPassword: "", newPassword: "", confirmPassword: "" })
      } else setError(res.data?.message || tx("Failed"))
    } catch (err: any) {
      const status = err.response?.status
      if (status === 404) {
        setPwdSupported(false)
        setError(tx("Password change is not available on this server"))
      } else {
        setError(err.response?.data?.message || tx("Failed to change password"))
      }
    } finally {
      setPwdSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <OpsPageHeader
        eyebrow={tx("Account")}
        title={tx("Profile")}
        subtitle={tx("Update your name, phone, password, and workspace settings")}
        actions={<OpsRefreshButton onClick={load} loading={loading} />}
      />

      {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      {loading ? (
        <div className="py-16 text-center text-sm text-slate-400">{tx("Loading…")}</div>
      ) : !user ? (
        <OpsCard>
          <p className="text-sm text-slate-500">{tx("No profile data available.")}</p>
        </OpsCard>
      ) : (
        <>
          <OpsCard>
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-navy-900 text-amber-400">
                <User size={24} />
              </div>
              <div>
                <p className="text-lg font-bold text-navy-900 dark:text-white">
                  {[form.firstName, form.lastName].filter(Boolean).join(" ") || user.email}
                </p>
                <p className="font-mono text-xs text-slate-500">{user.email}</p>
                <div className="mt-1">
                  <OpsBadge status={user.role || "user"} />
                </div>
              </div>
            </div>
          </OpsCard>

          <OpsCard>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {t("sidebar.selectLanguage")}
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  {t("web.shell.languageHint")}
                </p>
              </div>
              <LanguageSwitcher />
            </div>
          </OpsCard>

          <OpsCard>
            <form id="settings" onSubmit={saveSettings} className="space-y-4">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-900 text-amber-400">
                  <Settings size={16} />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Settings")}</p>
                  <p className="mt-1 text-sm text-slate-500">
                    {tx("Country, currency, timezone, and job settings used by the team.")}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="space-y-1 text-xs font-semibold">{tx("Address search country")}
                  <select
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={settings.addressCountry}
                    disabled={!canEditCurrencyAndCountry(user.role)}
                    onChange={(e) => setSettings({ ...settings, addressCountry: e.target.value })}
                  >
                    {(countries.length ? countries : [{ code: "GB", label: "United Kingdom" }]).map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <span className="block text-[11px] font-normal text-slate-400">
                    {tx("Limits property address autocomplete to this country")}
                  </span>
                </label>
                <label className="space-y-1 text-xs font-semibold">{tx("Currency")}
                  <select
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={settings.currency}
                    disabled={!canEditCurrencyAndCountry(user.role)}
                    onChange={(e) => setSettings({ ...settings, currency: e.target.value })}
                  >
                    {STRIPE_CURRENCY_CODES.map((code) => (
                      <option key={code} value={code}>
                        {currencyLabel(code)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold">{tx("Timezone")}
                  <select
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={settings.timezone}
                    disabled={!canEditWorkspaceSettings(user.role)}
                    onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                  >
                    {(ACCOUNT_TIMEZONES.includes(settings.timezone as (typeof ACCOUNT_TIMEZONES)[number])
                      ? ACCOUNT_TIMEZONES
                      : [settings.timezone, ...ACCOUNT_TIMEZONES]
                    ).map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold">{tx("Required photos")}
                  <input
                    type="number"
                    min={0}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={settings.photoCountRequirement}
                    disabled={!canEditWorkspaceSettings(user.role)}
                    onChange={(e) =>
                      setSettings({ ...settings, photoCountRequirement: Number(e.target.value) || 0 })
                    }
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold">{tx("Geofence radius (m)")}
                  <input
                    type="number"
                    min={0}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={settings.geofenceRadius}
                    disabled={!canEditWorkspaceSettings(user.role)}
                    onChange={(e) =>
                      setSettings({ ...settings, geofenceRadius: Number(e.target.value) || 0 })
                    }
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold">{tx("Data retention (days)")}
                  <input
                    type="number"
                    min={1}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={settings.dataRetentionDays}
                    disabled={!canEditWorkspaceSettings(user.role)}
                    onChange={(e) =>
                      setSettings({ ...settings, dataRetentionDays: Number(e.target.value) || 1 })
                    }
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm text-navy-900 dark:text-white">
                <input
                  type="checkbox"
                  checked={settings.watermarkEnabled}
                  disabled={!canEditWorkspaceSettings(user.role)}
                  onChange={(e) => setSettings({ ...settings, watermarkEnabled: e.target.checked })}
                />
                {tx("Add watermark to job photos")}
              </label>
              {!canEditCurrencyAndCountry(user.role) ? (
                <p className="text-xs text-slate-500">{tx("Country and currency are set by the company owner.")}</p>
              ) : null}
              {canEditWorkspaceSettings(user.role) ? (
                <div className="flex justify-end">
                  <OpsPrimaryButton type="submit" disabled={settingsSaving}>
                    {settingsSaving ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
                    {tx("Save settings")}
                  </OpsPrimaryButton>
                </div>
              ) : null}
            </form>
          </OpsCard>

          <OpsCard>
            <form onSubmit={saveProfile} className="space-y-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Personal details")}</p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="space-y-1 text-xs font-semibold">{tx("First name")}<input
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={form.firstName}
                    onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold">{tx("Last name")}<input
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={form.lastName}
                    onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold md:col-span-2">{tx("Phone")}<input
                    type="tel"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold">{tx("Email")}<input
                    disabled
                    value={user.email || ""}
                    className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500 dark:border-navy-800 dark:bg-navy-950"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold">{tx("Role")}<input
                    disabled
                    value={user.role || ""}
                    className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500 dark:border-navy-800 dark:bg-navy-950"
                  />
                </label>
              </div>
              <div className="flex justify-end">
                <OpsPrimaryButton type="submit" disabled={saving}>
                  {saving ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
                  {tx("Save profile")}
                </OpsPrimaryButton>
              </div>
            </form>
          </OpsCard>

          {pwdSupported && (
            <OpsCard>
              <form onSubmit={changePassword} className="space-y-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Change password")}</p>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <label className="space-y-1 text-xs font-semibold">{tx("Current")}<input
                      type="password"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                      value={pwd.currentPassword}
                      onChange={(e) => setPwd({ ...pwd, currentPassword: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold">{tx("New")}<input
                      type="password"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                      value={pwd.newPassword}
                      onChange={(e) => setPwd({ ...pwd, newPassword: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold">{tx("Confirm")}<input
                      type="password"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                      value={pwd.confirmPassword}
                      onChange={(e) => setPwd({ ...pwd, confirmPassword: e.target.value })}
                    />
                  </label>
                </div>
                <div className="flex justify-end">
                  <OpsPrimaryButton type="submit" disabled={pwdSaving || !pwd.newPassword}>
                    {pwdSaving && <Loader2 className="animate-spin" size={14} />}
                    {tx("Update password")}
                  </OpsPrimaryButton>
                </div>
              </form>
            </OpsCard>
          )}
        </>
      )}
    </div>
  )
}
