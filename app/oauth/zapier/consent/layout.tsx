import { Suspense } from "react"

export default function ZapierConsentLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading connection request…</div>}>{children}</Suspense>
}
