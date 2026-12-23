"use client"

import { Suspense } from "react"
import AiWorkforceApp from "@/components/coowner/AiWorkforceApp"
import { tx, useTx } from "@/i18n/useTx"

export default function AiWorkforcePage() {
  const tx = useTx()
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">{tx("Loading AI Workforce…")}</div>}>
      <AiWorkforceApp />
    </Suspense>
  )
}
