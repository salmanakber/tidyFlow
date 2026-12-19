"use client"

import { Suspense } from "react"
import AiWorkforceApp from "@/components/coowner/AiWorkforceApp"

export default function AiWorkforcePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading AI Workforce…</div>}>
      <AiWorkforceApp />
    </Suspense>
  )
}
