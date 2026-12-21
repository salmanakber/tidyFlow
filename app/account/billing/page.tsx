"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import Link from "next/link"
import axios from "axios"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"
import {
  clearAdminSession,
  clearCustomerSession,
  getAccountAccessToken,
  getCustomerUserEmail,
  isTrialCurrentlyActive,
  trialDaysRemaining,
} from "@/lib/customer-account"
import AccountChrome from "@/components/account/AccountChrome"
import AccountSetupModal from "@/components/account/AccountSetupModal"
import AccountUpgradeBanner from "@/components/account/AccountUpgradeBanner"
import { shouldSkipSetupPrompt } from "@/components/account/accountUi"

type Tab = "overview" | "usage" | "plans" | "invoices"

interface BillingRecord {
  id: string
  companyName: string
  billingDate: string
  status: string
  amountPaid: number
  amountDue: number
  propertyCount: number
  nextBillingDate?: string
  isTrialPeriod: boolean
  trialEndsAt?: string
  invoiceUrl?: string | null
}

interface CompanyBillingInfo {
  name: string
  isTrialActive: boolean
  subscriptionStatus: string
  planTier?: string
  pendingPlanTier?: string | null
  pendingPlanEffectiveAt?: string | null
  monthlyCost: number
  propertyCount: number
  trialEndsAt?: string
}

interface CurrentSubscription {
  id: string
  subscriptionId: string
  status: string
  nextBillingDate?: string
  cancelAtPeriodEnd?: boolean
  cancelEffectiveAt?: string | null
}

interface PlanCard {
  tier: string
  label: string
  monthlyPrice: number
  maxProperties?: number
  maxCleaners?: number
  limits?: { properties?: number; cleaners?: number; maxProperties?: number; maxCleaners?: number; maxAiAgents?: number; aiWorkforceCredits?: number; aiWorkforceLiveMinutes?: number }
  scope?: { maxProperties?: number; maxCleaners?: number; maxAiAgents?: number; aiWorkforceCredits?: number; aiWorkforceLiveMinutes?: number }
  features?: Record<string, boolean>
}

interface UsageMeter {
  current: number
  max: number
  atLimit: boolean
}

interface UsageSnapshot {
  planTier?: string
  label?: string
  pendingPlanTier?: string | null
  pendingPlanLabel?: string | null
  pendingPlanEffectiveAt?: string | null
  subscriptionActive?: boolean
  usagePeriodStart?: string | null
  usagePeriodEnd?: string | null
  usagePeriodSource?: string
  remaining?: {
    aiThisMonth: number
    invoicesThisMonth: number
    photoVerificationsThisMonth: number
    pdfGenerationsThisMonth: number
  }
  usage?: {
    cleaners: UsageMeter
    properties: UsageMeter
    managers: UsageMeter
    aiThisMonth: UsageMeter
    invoicesThisMonth: UsageMeter
    photoVerificationsThisMonth: UsageMeter
    pdfGenerationsThisMonth: UsageMeter
  }
  blocked?: Record<string, boolean>
  planIncludes?: Record<string, boolean>
}

function formatMoney(amount: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(amount) || 0)
}

function formatDate(value?: string | null) {
  if (!value) return "—"
  return new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

function planPropertyLimit(p: PlanCard) {
  return Number(p.limits?.properties ?? p.limits?.maxProperties ?? p.scope?.maxProperties ?? p.maxProperties ?? 0)
}

function planCleanerLimit(p: PlanCard) {
  return Number(p.limits?.cleaners ?? p.limits?.maxCleaners ?? p.scope?.maxCleaners ?? p.maxCleaners ?? 0)
}

function planAiWorkforceLine(p: PlanCard) {
  const agents = Number(p.limits?.maxAiAgents ?? p.scope?.maxAiAgents ?? 0)
  const credits = Number(p.limits?.aiWorkforceCredits ?? p.scope?.aiWorkforceCredits ?? 0)
  const minutes = Number(p.limits?.aiWorkforceLiveMinutes ?? p.scope?.aiWorkforceLiveMinutes ?? 0)
  if (!p.features?.aiWorkforceEnabled || agents <= 0) return "AI Workforce not included"
  return `${agents} AI agent${agents === 1 ? "" : "s"} · ${credits.toLocaleString()} credits each · ${minutes} live minutes / month`
}

function statusStyle(status: string): CSSProperties {
  const s = (status || "").toLowerCase()
  if (["active", "paid", "processed", "trialing"].includes(s)) {
    return { background: "#ECFDF5", color: "#065F46", border: "1px solid #A7F3D0" }
  }
  if (s === "failed") {
    return { background: "#FEF2F2", color: "#991B1B", border: "1px solid #FECACA" }
  }
  return { background: "#FFFBEB", color: "#92400E", border: "1px solid #FDE68A" }
}

export default function CustomerBillingPage() {
  const [tab, setTab] = useState<Tab>("overview")
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState<string | null>(null)
  const [records, setRecords] = useState<BillingRecord[]>([])
  const [company, setCompany] = useState<CompanyBillingInfo | null>(null)
  const [currentSubscription, setCurrentSubscription] = useState<CurrentSubscription | null>(null)
  const [summary, setSummary] = useState({ total_transactions: 0, failed_payments: 0 })
  const [plans, setPlans] = useState<PlanCard[]>([])
  const [usage, setUsage] = useState<UsageSnapshot | null>(null)
  const [trialDaysConfig, setTrialDaysConfig] = useState(14)
  const [portalLoading, setPortalLoading] = useState(false)
  const [changingPlan, setChangingPlan] = useState<string | null>(null)
  const [canceling, setCanceling] = useState(false)
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null)
  const [invoiceLoadingId, setInvoiceLoadingId] = useState<string | null>(null)
  const [userEmail, setUserEmail] = useState("")
  const [showSetup, setShowSetup] = useState(false)
  const pendingCheckout = useRef<{ tier: string; useTrial: boolean } | null>(null)

  const authHeaders = () => ({ Authorization: `Bearer ${getAccountAccessToken()}` })

  const load = useCallback(async () => {
    setLoading(true)
    setMessage(null)
    try {
      const token = getAccountAccessToken()
      if (!token) {
        window.location.href = "/login"
        return
      }
      // Keep a customer-portal token for billing APIs even when arriving from admin login
      if (typeof window !== "undefined" && token) {
        const hasCustomer =
          localStorage.getItem("customerAuthToken") || sessionStorage.getItem("customerAuthToken")
        if (!hasCustomer) {
          localStorage.setItem("customerAuthToken", token)
        }
      }
      // Scrub leftover admin tokens + HTTP-only cookie from older builds
      clearAdminSession()
      await axios.post("/api/auth/clear-admin-session").catch(() => null)
      setUserEmail(getCustomerUserEmail())

      const [billingRes, plansRes, usageRes, pricingRes, meRes] = await Promise.all([
        axios.get("/api/billing", { headers: authHeaders(), params: { limit: 50 } }).catch((err) => {
          if (err?.response?.status === 401) throw err
          return err?.response || { data: { success: false, message: "Could not load billing" } }
        }),
        axios.get("/api/subscription/plans", { headers: authHeaders() }).catch(() => null),
        axios.get("/api/subscription/usage", { headers: authHeaders() }).catch(() => null),
        axios.get("/api/subscription/pricing", { headers: authHeaders() }).catch(() => null),
        axios.get("/api/auth/me", { headers: authHeaders() }).catch(() => null),
      ])

      if (billingRes.data.success) {
        setRecords(billingRes.data.billingRecords || [])
        setCompany(billingRes.data.company || null)
        setCurrentSubscription(billingRes.data.currentSubscription || null)
        setSummary(billingRes.data.summary || { total_transactions: 0, failed_payments: 0 })
        const status = String(billingRes.data.company?.subscriptionStatus || "").toLowerCase()
        const tabParam = new URLSearchParams(window.location.search).get("tab")
        if (!tabParam && ["unpaid", "incomplete", "incomplete_expired", "canceled", ""].includes(status)) {
          setTab("plans")
        }
      } else {
        setMessage(billingRes.data.message || "Could not load billing")
        setTab("plans")
      }

      if (plansRes?.data?.success) {
        setPlans(plansRes.data.data || [])
        if (plansRes.data.trialDays) setTrialDaysConfig(Number(plansRes.data.trialDays))
      }
      if (usageRes?.data?.success) setUsage(usageRes.data.data || null)
      const configuredTrial = pricingRes?.data?.data?.pricing?.trialDays
      if (configuredTrial != null) setTrialDaysConfig(Number(configuredTrial))
      if (meRes?.data?.success) {
        const meUser = meRes.data.data?.user
        if (meUser?.email) setUserEmail(meUser.email)
        if (meRes.data.data?.needsOnboarding && !shouldSkipSetupPrompt()) {
          setShowSetup(true)
        }
      }
    } catch (err: any) {
      if (err?.response?.status === 401) {
        clearCustomerSession()
        window.location.href = "/login"
        return
      }
      setMessage(err?.response?.data?.message || "Could not load billing")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (loading) return
    const params = new URLSearchParams(window.location.search)
    const tabParam = params.get("tab")
    if (tabParam === "plans" || tabParam === "usage" || tabParam === "invoices" || tabParam === "overview") {
      setTab(tabParam)
    }
    const pay = params.get("pay")
    if (pay) {
      pendingCheckout.current = { tier: pay.toUpperCase(), useTrial: params.get("trial") !== "0" }
      window.history.replaceState({}, "", "/account/billing")
      setTab("plans")
    }
  }, [loading])

  useEffect(() => {
    if (loading || showSetup || !pendingCheckout.current) return
    const next = pendingCheckout.current
    pendingCheckout.current = null
    void startCheckout(next.tier, next.useTrial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, showSetup])

  const pendingTier = (usage?.pendingPlanTier || company?.pendingPlanTier || "").toUpperCase() || null
  const subscriptionStatus = (
    currentSubscription?.status ||
    company?.subscriptionStatus ||
    ""
  ).toLowerCase()
  // Only show trial when flag is on AND end date is still in the future (never trust stale "trialing" alone)
  const onTrial = isTrialCurrentlyActive(company?.isTrialActive, company?.trialEndsAt)
  const trialDaysLeft = trialDaysRemaining(company?.trialEndsAt)
  const hasStripeSubscription = Boolean(currentSubscription?.subscriptionId)
  const isCancelScheduled =
    Boolean(currentSubscription?.cancelAtPeriodEnd) || subscriptionStatus === "canceling"
  const canCancel =
    hasStripeSubscription &&
    !isCancelScheduled &&
    !["canceled", "incomplete", "incomplete_expired"].includes(subscriptionStatus)
  const needsCheckout =
    !hasStripeSubscription &&
    !["active", "trialing"].includes(subscriptionStatus)
  const assignedTier = [usage?.planTier, company?.planTier]
    .map((t) => String(t || "").toUpperCase())
    .find((t) => ["STARTUP", "STANDARD", "PREMIUM"].includes(t))
  const currentTier = needsCheckout ? "" : assignedTier || ""

  const sortedPlans = useMemo(
    () => [...plans].sort((a, b) => Number(a.monthlyPrice) - Number(b.monthlyPrice)),
    [plans]
  )
  const currentPlan = sortedPlans.find((p) => p.tier.toUpperCase() === currentTier)
  const paidTotal = records.reduce((sum, r) => sum + Number(r.amountPaid || 0), 0)

  const openPortal = async () => {
    setPortalLoading(true)
    setMessage(null)
    try {
      const res = await axios.post("/api/subscription/billing-portal", {}, { headers: authHeaders() })
      const url = res.data?.data?.url
      if (!res.data?.success || !url) throw new Error(res.data?.message || "Could not open portal")
      window.open(url, "_blank", "noopener,noreferrer")
    } catch (err: any) {
      const code = err?.response?.data?.code
      if (code === "NO_CUSTOMER") {
        setMessage("Add a plan first, then you can manage your payment method.")
        setTab("plans")
      } else {
        setMessage(err?.response?.data?.message || err?.message || "Could not open billing portal")
      }
    } finally {
      setPortalLoading(false)
    }
  }

  const startCheckout = async (tier: string, useTrial: boolean) => {
    setCheckoutLoading(tier)
    setMessage(null)
    try {
      const res = await axios.post(
        "/api/subscription/checkout-session",
        {
          planTier: tier,
          useTrial,
          email: userEmail || undefined,
          source: "web_account_billing",
        },
        { headers: authHeaders() }
      )
      const url = res.data?.data?.url
      if (!res.data?.success || !url) throw new Error(res.data?.message || "Could not start checkout")
      window.location.href = url
    } catch (err: any) {
      setMessage(err?.response?.data?.message || err?.message || "Could not start checkout")
      setCheckoutLoading(null)
    }
  }

  const changePlan = async (plan: PlanCard) => {
    if (changingPlan) return
    const tier = plan.tier.toUpperCase()
    if (tier === currentTier) return

    const currentPrice = currentPlan?.monthlyPrice ?? 0
    const isUpgrade = plan.monthlyPrice > currentPrice
    const isDowngrade = plan.monthlyPrice < currentPrice

    const title = onTrial
      ? "Change plan during trial"
      : isUpgrade
        ? "Upgrade plan"
        : isDowngrade
          ? "Downgrade plan"
          : "Change plan"

    const confirmMsg = onTrial
      ? `Switch to ${plan.label}? Your free trial will end immediately and billing for the new plan will begin.`
      : isUpgrade
        ? `Upgrade to ${plan.label}? You'll be charged any price difference today and new features unlock right away.`
        : isDowngrade
          ? `Switch to ${plan.label}? You'll keep your current plan until the end of this billing period. The lower price starts on your next renewal.`
          : `Switch to the ${plan.label} plan?`

    if (!window.confirm(`${title}\n\n${confirmMsg}`)) return

    // No Stripe customer yet → checkout for this plan
    if (needsCheckout || !hasStripeSubscription) {
      await startCheckout(tier, onTrial || !hasStripeSubscription)
      return
    }

    setChangingPlan(tier)
    setMessage(null)
    try {
      const res = await axios.post(
        "/api/subscription/change-plan",
        { planTier: tier },
        { headers: authHeaders() }
      )
      if (res.data.success) {
        setMessage(res.data.message || "Plan updated")
        await load()
        setTab("overview")
      } else {
        setMessage(res.data.message || "Could not change plan")
      }
    } catch (err: any) {
      // Fall back to Stripe portal / checkout like Android external billing
      try {
        await openPortal()
      } catch {
        setMessage(err?.response?.data?.message || err?.message || "Could not change plan")
      }
    } finally {
      setChangingPlan(null)
    }
  }

  const cancelSubscription = async () => {
    const title = onTrial ? "Cancel trial?" : "Cancel subscription?"
    const body = onTrial
      ? `Cancel your trial now? You will not be charged and access ends immediately unless you subscribe again. (Configured trial: ${trialDaysConfig} days)`
      : "Cancel your subscription? You will keep access until the end of the current billing period."
    if (!window.confirm(`${title}\n\n${body}`)) return

    setCanceling(true)
    setMessage(null)
    try {
      const res = await axios.post("/api/subscription/cancel", {}, { headers: authHeaders() })
      if (res.data.success) {
        setMessage(res.data.message || "Subscription canceled")
        await load()
      } else {
        setMessage(res.data.message || "Failed to cancel")
      }
    } catch (err: any) {
      setMessage(err?.response?.data?.message || "Failed to cancel subscription")
    } finally {
      setCanceling(false)
    }
  }

  const openInvoice = async (record: BillingRecord) => {
    if (record.invoiceUrl) {
      window.open(record.invoiceUrl, "_blank", "noopener,noreferrer")
      return
    }
    setInvoiceLoadingId(record.id)
    try {
      const res = await axios.get(`/api/billing/${record.id}/invoice`, { headers: authHeaders() })
      const url = res.data?.data?.invoiceUrl
      if (res.data?.success && url) {
        setRecords((prev) => prev.map((r) => (r.id === record.id ? { ...r, invoiceUrl: url } : r)))
        window.open(url, "_blank", "noopener,noreferrer")
      } else {
        setMessage(res.data?.message || "Could not generate invoice")
      }
    } catch (err: any) {
      setMessage(err?.response?.data?.message || "Could not generate invoice")
    } finally {
      setInvoiceLoadingId(null)
    }
  }

  const trialProgress =
    onTrial && trialDaysConfig > 0
      ? Math.max(0, Math.min(100, Math.round(((trialDaysConfig - trialDaysLeft) / trialDaysConfig) * 100)))
      : 0

  return (
    <AccountChrome
      active="billing"
      title="Billing & plans"
      subtitle={`${company?.name || "Your account"}${userEmail ? ` · ${userEmail}` : ""}`}
      extraActions={
        <>
          <button type="button" onClick={() => load()} style={secondaryBtn}>
            Refresh
          </button>
          {canCancel ? (
            <button
              type="button"
              onClick={cancelSubscription}
              disabled={canceling}
              style={{ ...secondaryBtn, color: T.rose, borderColor: "#FECACA", background: "#FEF2F2" }}
            >
              {canceling ? "Canceling…" : onTrial ? "Cancel trial" : "Cancel subscription"}
            </button>
          ) : null}
          <button type="button" onClick={openPortal} disabled={portalLoading} style={primaryBtn}>
            {portalLoading ? "Opening…" : "Manage payment"}
          </button>
        </>
      }
    >
        <style dangerouslySetInnerHTML={{ __html: BILLING_CSS }} />

        <AccountSetupModal
          open={showSetup}
          onClose={() => {
            setShowSetup(false)
            if (needsCheckout) setTab("plans")
          }}
          onComplete={() => {
            setShowSetup(false)
            setTab("plans")
            void load()
          }}
        />

        {!loading ? (
          <AccountUpgradeBanner
            needsCheckout={needsCheckout}
            onTrial={onTrial}
            trialDaysLeft={trialDaysLeft}
            currentLabel={usage?.label || currentPlan?.label}
            onChoosePlan={() => setTab("plans")}
          />
        ) : null}

        <div className="billing-tabs" style={tabBar}>
          {(
            [
              ["overview", "Overview"],
              ["usage", "Usage"],
              ["plans", "Plans"],
              ["invoices", "Invoices"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              style={{
                ...tabBtn,
                ...(tab === id ? tabBtnActive : null),
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {message && (
          <div
            style={{
              marginBottom: 16,
              padding: "12px 14px",
              borderRadius: 12,
              background: "#FEF3C7",
              border: `1px solid ${T.border}`,
              color: T.ink,
              fontSize: 13,
            }}
          >
            {message}
          </div>
        )}

        {loading ? (
          <div style={{ ...card, padding: 40, textAlign: "center", color: T.inkMid }}>Loading billing…</div>
        ) : (
          <>
            {tab === "overview" && (
              <div className="billing-overview">
                <div className="billing-hero">
                  <div className="billing-hero__glow" aria-hidden />
                  <div className="billing-hero__top">
                    <div>
                      <p className="billing-hero__kicker">
                        {needsCheckout ? "PLAN STATUS" : "CURRENT PLAN"}
                      </p>
                      <h2 className="billing-hero__title">
                        {needsCheckout
                          ? "No plan selected"
                          : usage?.label || currentPlan?.label || currentTier || "No plan selected"}
                      </h2>
                      <p className="billing-hero__price">
                        {needsCheckout
                          ? "Choose Startup, Standard, or Premium to start"
                          : `${formatMoney(currentPlan?.monthlyPrice ?? company?.monthlyCost ?? 0)} / month`}
                      </p>
                    </div>

                    {onTrial ? (
                      <div className="billing-ring" aria-label="Trial progress">
                        <svg viewBox="0 0 76 76" width="76" height="76">
                          <circle cx="38" cy="38" r="30" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="7" />
                          <circle
                            cx="38"
                            cy="38"
                            r="30"
                            fill="none"
                            stroke={T.amber}
                            strokeWidth="7"
                            strokeLinecap="round"
                            strokeDasharray={`${Math.round(2 * Math.PI * 30 * (trialProgress / 100))} ${Math.round(2 * Math.PI * 30)}`}
                            transform="rotate(-90 38 38)"
                          />
                        </svg>
                        <div className="billing-ring__label">
                          <strong>{trialDaysLeft}</strong>
                          <span>days left</span>
                        </div>
                      </div>
                    ) : (
                      <div className="billing-status-pill">
                        {(subscriptionStatus || "unknown").replace(/_/g, " ")}
                      </div>
                    )}
                  </div>

                  {onTrial ? (
                    <div className="billing-hero__note">
                      <strong>Free trial active</strong>
                      <span>
                        {trialDaysLeft > 0
                          ? `Ends ${formatDate(company?.trialEndsAt)}. Switching plans ends the trial.`
                          : `Trial ends ${formatDate(company?.trialEndsAt)}.`}
                      </span>
                    </div>
                  ) : currentSubscription?.nextBillingDate ? (
                    <p className="billing-hero__meta">
                      Next billing {formatDate(currentSubscription.nextBillingDate)}
                    </p>
                  ) : null}

                  {pendingTier ? (
                    <div className="billing-hero__meta-box">
                      Downgrade to {usage?.pendingPlanLabel || pendingTier} scheduled for{" "}
                      {formatDate(usage?.pendingPlanEffectiveAt || company?.pendingPlanEffectiveAt)}
                    </div>
                  ) : null}

                  {isCancelScheduled ? (
                    <div className="billing-hero__meta-box">
                      Cancellation scheduled for{" "}
                      {formatDate(
                        currentSubscription?.cancelEffectiveAt || currentSubscription?.nextBillingDate
                      )}
                      . You keep access until then.
                    </div>
                  ) : null}

                  <div className="billing-hero__actions">
                    <button type="button" onClick={() => setTab("plans")} className="billing-hero__cta">
                      {needsCheckout ? "Choose a plan" : "Upgrade / switch"}
                    </button>
                    <button
                      type="button"
                      onClick={openPortal}
                      disabled={portalLoading}
                      className="billing-hero__ghost"
                    >
                      {portalLoading ? "Opening…" : "Manage payment"}
                    </button>
                  </div>
                </div>

                <div className="billing-stat-rail">
                  <div className="billing-stat">
                    <p style={statLabel}>Paid total</p>
                    <p style={statValue}>{formatMoney(paidTotal)}</p>
                    <p style={statHint}>{summary.total_transactions} transactions</p>
                  </div>
                  <div className="billing-stat">
                    <p style={statLabel}>Failed payments</p>
                    <p style={statValue}>{summary.failed_payments}</p>
                    <p style={statHint}>Properties: {company?.propertyCount ?? 0}</p>
                  </div>
                  <div className="billing-stat">
                    <p style={statLabel}>Plan usage</p>
                    <p style={statValue}>
                      {usage?.usage?.properties?.current ?? company?.propertyCount ?? 0}
                      <span style={{ fontSize: 13, fontWeight: 500, color: T.inkMid }}>
                        {" "}/ {usage?.usage?.properties?.max ?? "—"}
                      </span>
                    </p>
                    <p style={statHint}>
                      Cleaners {usage?.usage?.cleaners?.current ?? 0}/{usage?.usage?.cleaners?.max ?? "—"}
                    </p>
                    <button type="button" onClick={() => setTab("usage")} style={{ ...linkBtn, marginTop: 8 }}>
                      View usage →
                    </button>
                  </div>
                  <div className="billing-stat billing-stat--manage">
                    <p style={statLabel}>Quick links</p>
                    <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                      <Link href="/account/settings" style={secondaryBtn}>
                        Edit profile & company
                      </Link>
                      {canCancel ? (
                        <button
                          type="button"
                          onClick={cancelSubscription}
                          disabled={canceling}
                          style={{ ...secondaryBtn, color: T.rose, borderColor: "#FECACA", background: "#FEF2F2" }}
                        >
                          {canceling ? "Canceling…" : onTrial ? "Cancel trial" : "Cancel subscription"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === "usage" && (
              <UsageDashboard
                usage={usage}
                subscriptionActive={usage?.subscriptionActive ?? !needsCheckout}
                onUpgrade={() => setTab("plans")}
              />
            )}

            {tab === "plans" && (
              <div style={{ display: "grid", gap: 16 }}>
                {onTrial && (
                  <div
                    style={{
                      ...card,
                      background: T.amberSoft,
                      borderColor: "#F6D98A",
                    }}
                  >
                    <strong style={{ color: T.ink }}>Trial period</strong>
                    <p style={{ margin: "6px 0 0", fontSize: 13, color: T.inkMid, lineHeight: 1.45 }}>
                      You have {trialDaysLeft} day{trialDaysLeft === 1 ? "" : "s"} left
                      {company?.trialEndsAt ? ` (ends ${formatDate(company.trialEndsAt)})` : ""}.
                      Changing plan ends the trial immediately and starts billing for the new plan.
                    </p>
                  </div>
                )}

                {needsCheckout && (
                  <div style={card}>
                    <strong style={{ color: T.ink }}>Choose a plan</strong>
                    <p style={{ margin: "6px 0 0", fontSize: 13, color: T.inkMid, lineHeight: 1.45 }}>
                      Your account is ready. Nothing is billed until you pick a plan and finish checkout.
                      Trial days are added at checkout when available.
                    </p>
                    <Link
                      href="/subscribe"
                      style={{
                        display: "inline-block",
                        marginTop: 10,
                        color: T.amberDeep,
                        fontWeight: 700,
                        fontSize: 13,
                      }}
                    >
                      Compare full plan scope →
                    </Link>
                  </div>
                )}

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                    gap: 14,
                  }}
                >
                  {sortedPlans.map((p) => {
                    const tier = p.tier.toUpperCase()
                    const isCurrent = tier === currentTier
                    const isPending = !!pendingTier && tier === pendingTier
                    const isUpgrade = needsCheckout
                      ? false
                      : (currentPlan?.monthlyPrice ?? 0) < Number(p.monthlyPrice)
                    const busy = changingPlan === tier || checkoutLoading === tier

                    return (
                      <div
                        key={p.tier}
                        style={{
                          ...card,
                          borderColor: isCurrent ? T.amber : isPending ? "#93C5FD" : T.border,
                          boxShadow: isCurrent ? "0 10px 28px rgba(245,158,11,0.15)" : card.boxShadow,
                        }}
                      >
                        {(isCurrent || isPending) && (
                          <span
                            style={{
                              display: "inline-block",
                              marginBottom: 10,
                              padding: "3px 8px",
                              borderRadius: 999,
                              fontSize: 11,
                              fontWeight: 700,
                              background: isCurrent ? T.amberSoft : "#DBEAFE",
                              color: isCurrent ? T.amberDeep : "#1D4ED8",
                            }}
                          >
                            {isCurrent ? "Current plan" : "Scheduled"}
                          </span>
                        )}
                        <h3 style={{ margin: 0, fontSize: 18, color: T.ink }}>{p.label}</h3>
                        <p style={{ margin: "8px 0 0", fontSize: 24, fontWeight: 700, color: T.ink }}>
                          {formatMoney(p.monthlyPrice)}
                          <span style={{ fontSize: 13, fontWeight: 500, color: T.inkMid }}> /mo</span>
                        </p>
                        <p style={{ margin: "8px 0 0", fontSize: 13, color: T.inkMid }}>
                          {planPropertyLimit(p)} properties · {planCleanerLimit(p)} cleaners
                          <br />
                          {planAiWorkforceLine(p)}
                        </p>

                        {!isCurrent && !isPending ? (
                          <button
                            type="button"
                            disabled={!!changingPlan || !!checkoutLoading}
                            onClick={() =>
                              needsCheckout
                                ? startCheckout(tier, true)
                                : changePlan(p)
                            }
                            style={{
                              ...primaryBtn,
                              marginTop: 16,
                              width: "100%",
                              justifyContent: "center",
                              background: isUpgrade ? T.emerald : T.navy,
                            }}
                          >
                            {busy
                              ? "Working…"
                              : needsCheckout
                                ? `Choose ${p.label}`
                                : isUpgrade
                                  ? "Upgrade"
                                  : "Switch plan"}
                          </button>
                        ) : (
                          <p style={{ marginTop: 16, fontSize: 13, color: T.inkFaint }}>
                            {isCurrent ? "This is your active plan." : "Takes effect at period end."}
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>

                {canCancel ? (
                  <div style={{ ...card, borderColor: "#FECACA", background: "#FEF2F2" }}>
                    <strong style={{ color: T.ink }}>Cancel subscription</strong>
                    <p style={{ margin: "6px 0 12px", fontSize: 13, color: T.inkMid, lineHeight: 1.45 }}>
                      {onTrial
                        ? "Cancel now and you will not be charged. Access ends immediately."
                        : "You keep access until the end of the current billing period. After that, Stripe billing stops."}
                    </p>
                    <button
                      type="button"
                      onClick={cancelSubscription}
                      disabled={canceling}
                      style={{ ...primaryBtn, background: T.rose, color: "#fff" }}
                    >
                      {canceling ? "Canceling…" : onTrial ? "Cancel trial" : "Cancel subscription"}
                    </button>
                  </div>
                ) : isCancelScheduled ? (
                  <div style={card}>
                    <strong style={{ color: T.ink }}>Cancellation scheduled</strong>
                    <p style={{ margin: "6px 0 0", fontSize: 13, color: T.inkMid }}>
                      Your plan stays active until{" "}
                      {formatDate(
                        currentSubscription?.cancelEffectiveAt || currentSubscription?.nextBillingDate
                      )}
                      .
                    </p>
                  </div>
                ) : null}

                {!needsCheckout && (
                  <p style={{ fontSize: 12, color: T.inkFaint, margin: 0 }}>
                    Upgrades apply immediately. Downgrades are scheduled for the end of the billing period.
                    You can also{" "}
                    <button type="button" onClick={openPortal} style={linkBtn}>
                      manage payment method in Stripe
                    </button>
                    {" · "}
                    <Link href="/subscribe" style={linkBtn}>
                      Compare full plan scope
                    </Link>
                    .
                  </p>
                )}
              </div>
            )}

            {tab === "invoices" && (
              <div className="billing-invoices">
                <div className="billing-invoices__head">Billing history & invoices</div>

                {records.length === 0 ? (
                  <div className="billing-invoices__empty">
                    No billing records yet.{" "}
                    <button type="button" onClick={() => setTab("plans")} style={linkBtn}>
                      Choose a plan
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="billing-invoice-cards">
                      {records.map((r) => (
                        <article key={r.id} className="billing-invoice-card">
                          <div className="billing-invoice-card__top">
                            <div>
                              <p className="billing-invoice-card__date">{formatDate(r.billingDate)}</p>
                              {r.isTrialPeriod ? (
                                <span className="billing-invoice-card__trial">Trial period</span>
                              ) : null}
                            </div>
                            <span
                              style={{
                                ...statusStyle(r.status),
                                display: "inline-block",
                                padding: "3px 9px",
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 700,
                                textTransform: "capitalize",
                              }}
                            >
                              {r.status}
                            </span>
                          </div>
                          <div className="billing-invoice-card__amount">
                            {formatMoney(r.amountPaid || r.amountDue)}
                          </div>
                          <div className="billing-invoice-card__meta">
                            {r.propertyCount} properties
                          </div>
                          <button
                            type="button"
                            onClick={() => openInvoice(r)}
                            disabled={invoiceLoadingId === r.id}
                            className="billing-invoice-card__btn"
                          >
                            {invoiceLoadingId === r.id
                              ? "Generating…"
                              : r.invoiceUrl
                                ? "View invoice"
                                : "Generate invoice"}
                          </button>
                        </article>
                      ))}
                    </div>

                    <div className="billing-invoice-table-wrap">
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                        <thead>
                          <tr style={{ textAlign: "left", color: T.inkFaint, background: "#FCFAF7" }}>
                            <th style={th}>Date</th>
                            <th style={th}>Status</th>
                            <th style={th}>Amount</th>
                            <th style={th}>Properties</th>
                            <th style={th}>Invoice</th>
                          </tr>
                        </thead>
                        <tbody>
                          {records.map((r) => (
                            <tr key={r.id} style={{ borderTop: `1px solid ${T.border}` }}>
                              <td style={td}>
                                {formatDate(r.billingDate)}
                                {r.isTrialPeriod ? (
                                  <div style={{ fontSize: 12, color: T.amberDeep }}>Trial period</div>
                                ) : null}
                              </td>
                              <td style={td}>
                                <span
                                  style={{
                                    ...statusStyle(r.status),
                                    display: "inline-block",
                                    padding: "2px 8px",
                                    borderRadius: 999,
                                    fontSize: 12,
                                    fontWeight: 600,
                                    textTransform: "capitalize",
                                  }}
                                >
                                  {r.status}
                                </span>
                              </td>
                              <td style={{ ...td, fontWeight: 600 }}>
                                {formatMoney(r.amountPaid || r.amountDue)}
                              </td>
                              <td style={td}>{r.propertyCount}</td>
                              <td style={td}>
                                <button
                                  type="button"
                                  onClick={() => openInvoice(r)}
                                  disabled={invoiceLoadingId === r.id}
                                  style={linkBtn}
                                >
                                  {invoiceLoadingId === r.id
                                    ? "Generating…"
                                    : r.invoiceUrl
                                      ? "View invoice"
                                      : "Generate invoice"}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
    </AccountChrome>
  )
}

function UsageBar({
  label,
  meter,
  hint,
}: {
  label: string
  meter?: UsageMeter
  hint?: string
}) {
  const current = meter?.current ?? 0
  const max = meter?.max ?? 0
  const pct = max > 0 ? Math.min(100, Math.round((current / max) * 100)) : 0
  const over = !!meter?.atLimit
  return (
    <div style={card}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <p style={{ ...statLabel, margin: 0 }}>{label}</p>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: over ? T.rose : T.ink }}>
          {current} / {max || "∞"}
        </p>
      </div>
      <div
        style={{
          marginTop: 10,
          height: 8,
          borderRadius: 999,
          background: "#F1EEE8",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            background: over ? T.rose : pct > 80 ? T.amber : T.emerald,
          }}
        />
      </div>
      {hint ? <p style={statHint}>{hint}</p> : null}
    </div>
  )
}

function UsageDashboard({
  usage,
  subscriptionActive,
  onUpgrade,
}: {
  usage: UsageSnapshot | null
  subscriptionActive: boolean
  onUpgrade: () => void
}) {
  const u = usage?.usage
  const period =
    usage?.usagePeriodStart && usage?.usagePeriodEnd
      ? `${formatDate(usage.usagePeriodStart)} – ${formatDate(usage.usagePeriodEnd)}`
      : "Current billing period"

  const included = usage?.planIncludes || {}

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={card}>
        <p style={statLabel}>Plan scope</p>
        <h2 style={{ margin: "6px 0 0", fontSize: 22, color: T.ink }}>{usage?.label || "Current plan"}</h2>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: T.inkMid }}>
          Usage window: {period}
          {usage?.usagePeriodSource ? ` · ${usage.usagePeriodSource}` : ""}
        </p>
        {!subscriptionActive ? (
          <p style={{ margin: "10px 0 0", fontSize: 13, color: T.rose }}>
            Subscription inactive. Limits stay blocked until you subscribe.
          </p>
        ) : null}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 14,
        }}
      >
        <UsageBar label="Properties" meter={u?.properties} hint="Live property records on this account" />
        <UsageBar label="Cleaners" meter={u?.cleaners} hint="Active cleaner seats" />
        <UsageBar label="Managers" meter={u?.managers} hint="Managers + company admins" />
        <UsageBar label="AI requests" meter={u?.aiThisMonth} hint="Assignment, insights, and other AI this period" />
        <UsageBar
          label="Photo verifications"
          meter={u?.photoVerificationsThisMonth}
          hint={included.aiPhoto ? "AI photo checks this period" : "Not included on this plan"}
        />
        <UsageBar
          label="Invoices"
          meter={u?.invoicesThisMonth}
          hint={included.invoices ? "Client invoices this period" : "Invoicing not included"}
        />
        <UsageBar label="PDF exports" meter={u?.pdfGenerationsThisMonth} />
      </div>

      <div style={card}>
        <p style={statLabel}>Included features</p>
        <ul style={{ margin: "10px 0 0", paddingLeft: 18, color: T.inkMid, fontSize: 13, lineHeight: 1.7 }}>
          <li>Google Sheets: {included.googleSheets ? "Yes" : "No"}</li>
          <li>QuickBooks: {included.quickbooks ? "Yes" : "No"}</li>
          <li>AI insights: {included.aiInsights ? "Yes" : "No"}</li>
          <li>AI Workforce: {included.aiWorkforce ? "Yes" : "No"}</li>
          <li>Supply forecast: {included.aiSupplyForecast ? "Yes" : "No"}</li>
        </ul>
        <button type="button" onClick={onUpgrade} style={{ ...primaryBtn, marginTop: 14 }}>
          Upgrade for more capacity
        </button>
      </div>
    </div>
  )
}

const BILLING_CSS = `
  .billing-tabs {
    position: sticky;
    top: 8px;
    z-index: 20;
    backdrop-filter: blur(12px);
  }
  .billing-overview { display: grid; gap: 12px; }
  .billing-hero {
    position: relative;
    overflow: hidden;
    border-radius: 22px;
    padding: 18px 16px 16px;
    background: linear-gradient(145deg, ${T.navyDeep} 0%, ${T.navy} 48%, ${T.navyMid} 100%);
    color: #fff;
    box-shadow: 0 20px 44px rgba(11,30,54,0.22);
  }
  .billing-hero__glow {
    position: absolute;
    width: 220px;
    height: 220px;
    right: -60px;
    top: -70px;
    border-radius: 50%;
    background: rgba(245,158,11,0.22);
    filter: blur(30px);
    pointer-events: none;
  }
  .billing-hero__top {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }
  .billing-hero__kicker {
    margin: 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 1.2px;
    color: ${T.amber};
  }
  .billing-hero__title {
    margin: 8px 0 0;
    font-size: clamp(22px, 6vw, 28px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.15;
  }
  .billing-hero__price {
    margin: 6px 0 0;
    font-size: 14px;
    color: rgba(255,255,255,0.82);
  }
  .billing-ring {
    position: relative;
    width: 76px;
    height: 76px;
    flex-shrink: 0;
  }
  .billing-ring__label {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    text-align: center;
    line-height: 1.05;
  }
  .billing-ring__label strong {
    font-size: 18px;
    font-weight: 800;
  }
  .billing-ring__label span {
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    opacity: 0.75;
  }
  .billing-status-pill {
    flex-shrink: 0;
    align-self: flex-start;
    padding: 6px 10px;
    border-radius: 999px;
    background: rgba(255,255,255,0.12);
    border: 1px solid rgba(255,255,255,0.18);
    font-size: 11px;
    font-weight: 800;
    text-transform: capitalize;
  }
  .billing-hero__note {
    position: relative;
    z-index: 1;
    margin-top: 14px;
    padding: 11px 12px;
    border-radius: 14px;
    background: rgba(245,158,11,0.18);
    border: 1px solid rgba(245,158,11,0.35);
    display: grid;
    gap: 3px;
    font-size: 13px;
  }
  .billing-hero__note span { opacity: 0.92; font-size: 12.5px; }
  .billing-hero__meta {
    position: relative;
    z-index: 1;
    margin: 12px 0 0;
    font-size: 13px;
    opacity: 0.8;
  }
  .billing-hero__meta-box {
    position: relative;
    z-index: 1;
    margin-top: 10px;
    padding: 10px 12px;
    border-radius: 12px;
    background: rgba(255,255,255,0.1);
    font-size: 13px;
  }
  .billing-hero__actions {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: 1.2fr 1fr;
    gap: 8px;
    margin-top: 14px;
  }
  .billing-hero__cta,
  .billing-hero__ghost {
    min-height: 44px;
    border-radius: 12px;
    font-weight: 800;
    font-size: 13px;
    cursor: pointer;
  }
  .billing-hero__cta {
    border: none;
    background: linear-gradient(135deg, ${T.amber}, ${T.amberDeep});
    color: ${T.navyDeep};
    box-shadow: 0 10px 22px rgba(217,119,6,0.28);
  }
  .billing-hero__ghost {
    border: 1px solid rgba(255,255,255,0.22);
    background: rgba(255,255,255,0.08);
    color: #fff;
  }
  .billing-stat-rail {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(148px, 78%);
    gap: 10px;
    overflow-x: auto;
    padding-bottom: 4px;
    scroll-snap-type: x mandatory;
    -webkit-overflow-scrolling: touch;
  }
  .billing-stat {
    scroll-snap-align: start;
    background: rgba(255,255,255,0.96);
    border: 1px solid ${T.border};
    border-radius: 18px;
    padding: 16px;
    box-shadow: 0 12px 28px rgba(11,30,54,0.05);
  }
  .billing-invoices {
    background: rgba(255,255,255,0.96);
    border: 1px solid ${T.border};
    border-radius: 18px;
    overflow: hidden;
    box-shadow: 0 12px 32px rgba(11,30,54,0.05);
  }
  .billing-invoices__head {
    padding: 14px 16px;
    border-bottom: 1px solid ${T.border};
    font-weight: 800;
    color: ${T.ink};
  }
  .billing-invoices__empty {
    padding: 36px 16px;
    text-align: center;
    color: ${T.inkMid};
  }
  .billing-invoice-cards {
    display: grid;
    gap: 10px;
    padding: 12px;
  }
  .billing-invoice-card {
    border: 1px solid ${T.border};
    border-radius: 16px;
    padding: 14px;
    background: linear-gradient(180deg, #fff, #FCFAF7);
  }
  .billing-invoice-card__top {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    align-items: flex-start;
  }
  .billing-invoice-card__date {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    color: ${T.ink};
  }
  .billing-invoice-card__trial {
    display: inline-block;
    margin-top: 4px;
    font-size: 11px;
    font-weight: 700;
    color: ${T.amberDeep};
  }
  .billing-invoice-card__amount {
    margin-top: 10px;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: ${T.ink};
  }
  .billing-invoice-card__meta {
    margin-top: 4px;
    font-size: 12px;
    color: ${T.inkMid};
  }
  .billing-invoice-card__btn {
    margin-top: 12px;
    width: 100%;
    min-height: 42px;
    border: none;
    border-radius: 12px;
    background: ${T.navy};
    color: #fff;
    font-weight: 800;
    font-size: 13px;
    cursor: pointer;
  }
  .billing-invoice-table-wrap { display: none; }
  @media (min-width: 720px) {
    .billing-stat-rail {
      grid-auto-flow: unset;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      grid-auto-columns: unset;
      overflow: visible;
    }
    .billing-hero { padding: 22px 22px 18px; }
    .billing-hero__actions { max-width: 420px; }
    .billing-invoice-cards { display: none; }
    .billing-invoice-table-wrap { display: block; overflow-x: auto; }
  }
`

const card: CSSProperties = {
  background: "rgba(255,255,255,0.96)",
  border: `1px solid ${T.border}`,
  borderRadius: 18,
  padding: 18,
  boxShadow: "0 12px 32px rgba(11,30,54,0.05)",
}

const tabBar: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: 4,
  marginBottom: 12,
  padding: 4,
  borderRadius: 16,
  background: "rgba(255,255,255,0.86)",
  border: `1px solid ${T.border}`,
  boxShadow: "0 10px 24px rgba(11,30,54,0.05)",
}

const tabBtn: CSSProperties = {
  border: "1px solid transparent",
  background: "transparent",
  borderRadius: 12,
  padding: "11px 6px",
  fontSize: 12,
  fontWeight: 800,
  color: T.inkMid,
  cursor: "pointer",
  textAlign: "center",
}

const tabBtnActive: CSSProperties = {
  background: `linear-gradient(135deg, ${T.navyDeep}, ${T.navy})`,
  borderColor: T.navy,
  color: "#fff",
  boxShadow: "0 8px 18px rgba(15,39,68,0.2)",
}

const statLabel: CSSProperties = {
  margin: 0,
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: 0.8,
  textTransform: "uppercase",
  color: T.inkFaint,
}

const statValue: CSSProperties = {
  margin: "8px 0 0",
  fontSize: 22,
  fontWeight: 700,
  color: T.ink,
}

const statHint: CSSProperties = {
  margin: "6px 0 0",
  fontSize: 12,
  color: T.inkMid,
}

const th: CSSProperties = { padding: "12px 20px", fontWeight: 600, fontSize: 12 }
const td: CSSProperties = { padding: "14px 20px", color: T.ink, verticalAlign: "top" }

const primaryBtn: CSSProperties = {
  border: "none",
  borderRadius: 12,
  padding: "10px 14px",
  background: T.navy,
  color: "#fff",
  fontWeight: 700,
  fontSize: 13,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
}

const secondaryBtn: CSSProperties = {
  border: `1px solid ${T.border}`,
  borderRadius: 12,
  padding: "10px 14px",
  background: T.surface,
  color: T.ink,
  fontWeight: 600,
  fontSize: 13,
  cursor: "pointer",
  textDecoration: "none",
  display: "inline-flex",
  alignItems: "center",
}

const linkBtn: CSSProperties = {
  background: "none",
  border: "none",
  padding: 0,
  color: T.amberDeep,
  fontWeight: 700,
  cursor: "pointer",
  fontSize: 13,
}
