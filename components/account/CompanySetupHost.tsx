"use client"

import { useEffect, useState } from "react"
import axios from "axios"
import AccountSetupModal from "@/components/account/AccountSetupModal"
import { shouldSkipSetupPrompt } from "@/components/account/accountUi"
import { getAdminToken } from "@/lib/customer-account"
import { useCurrency } from "@/contexts/CurrencyContext"
import { OpsFlash } from "@/components/ops/OpsChrome"

export default function CompanySetupHost({
  user,
}: {
  user: { role?: string } | null
}) {
  const { refresh } = useCurrency()
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState("")

  useEffect(() => {
    if (!user) return
    const role = String(user.role || "").toUpperCase()
    if (role !== "OWNER" && role !== "COMPANY_ADMIN") return
    if (shouldSkipSetupPrompt()) return

    const token = getAdminToken()
    if (!token) return

    let cancelled = false
    ;(async () => {
      try {
        const res = await axios.get("/api/company/profile", {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (cancelled) return
        const country = res.data?.data?.addressCountry
        if (!country || !String(country).trim()) {
          setOpen(true)
        }
      } catch {
        /* ignore — do not block workspace */
      }
    })()

    return () => {
      cancelled = true
    }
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
        onClose={() => setOpen(false)}
        onComplete={async () => {
          await refresh()
          setToast("Company profile saved — currency and locale updated")
          setOpen(false)
        }}
      />
    </>
  )
}