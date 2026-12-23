"use client"

import { useEffect, useState } from "react"
import AccountSetupModal from "@/components/account/AccountSetupModal"
import { getAdminToken } from "@/lib/customer-account"
import { useCurrency } from "@/contexts/CurrencyContext"
import { OpsFlash } from "@/components/ops/OpsChrome"
import { clearSetupPromptSkip, SETUP_SESSION_SKIP_KEY } from "@/components/account/accountUi"
import { tx } from "@/i18n/useTx"

function setupDoneKey(userId: number | string) {
  return `tidyflow_owner_setup_done_${userId}`
}

export function markOwnerSetupDone(userId: number | string) {
  if (typeof window === "undefined") return
  localStorage.setItem(setupDoneKey(userId), "1")
  clearSetupPromptSkip()
}

export function isOwnerSetupDone(userId: number | string) {
  if (typeof window === "undefined") return true
  return localStorage.getItem(setupDoneKey(userId)) === "1"
}

export default function CompanySetupHost({
  user,
}: {
  user: { id?: number; role?: string } | null
}) {
  const { refresh } = useCurrency()
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState("")

  useEffect(() => {
    if (!user?.id) return
    const role = String(user.role || "").toUpperCase()
    // Only owners (and company admin) need locale/currency onboarding
    if (role !== "OWNER" && role !== "COMPANY_ADMIN") return
    if (!getAdminToken()) return

    // Per-user completion — new owner login has a different user id → show again
    if (isOwnerSetupDone(user.id)) return
    // Session-only skip from "Remind me later"
    if (sessionStorage.getItem(SETUP_SESSION_SKIP_KEY) === "1") return

    // Small delay so workspace chrome paints first
    const t = setTimeout(() => setOpen(true), 400)
    return () => clearTimeout(t)
  }, [user])

  return (
    <>
      {toast ? (
        <div className="pointer-events-none fixed bottom-4 left-1/2 z-[90] w-full max-w-md -translate-x-1/2 px-4">
          <div className="pointer-events-auto">
            <OpsFlash ok text={toast} onClose={() => setToast("")} />
          </div>
        </div>
      ) : null}
      <AccountSetupModal
        open={open}
        onClose={() => {
          // Remind later — session skip only; will show again next session until completed
          setOpen(false)
        }}
        onComplete={async () => {
          if (user?.id) markOwnerSetupDone(user.id)
          await refresh()
          setToast(tx("Company preferences saved"))
          setOpen(false)
        }}
      />
    </>
  )
}
