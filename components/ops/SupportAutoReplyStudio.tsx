"use client"

import { useState } from "react"
import axios from "axios"
import { OpsCard, OpsFlash, OpsPrimaryButton } from "@/components/ops/OpsChrome"
import { MessageSquareText, Send, Sparkles } from "lucide-react"

function headers() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

/**
 * Production studio to draft / send client support auto-replies (ETA, reschedule, review).
 */
export default function SupportAutoReplyStudio() {
  const [message, setMessage] = useState("Hi — what time is the cleaner arriving today?")
  const [clientPhone, setClientPhone] = useState("")
  const [clientName, setClientName] = useState("")
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [result, setResult] = useState<any>(null)

  const run = async (send: boolean) => {
    if (send) setSending(true)
    else setLoading(true)
    setError("")
    setToast("")
    try {
      const res = await axios.post(
        "/api/ai/support-reply",
        {
          message,
          clientPhone: clientPhone || undefined,
          clientName: clientName || undefined,
          send,
        },
        { headers: headers() }
      )
      if (!res.data?.success) throw new Error(res.data?.message || "Failed")
      setResult(res.data.data)
      if (send) {
        setToast(
          res.data.data?.delivery?.sent
            ? `Sent via ${res.data.data.delivery.via}`
            : "Draft ready — SMS not delivered (check Twilio)"
        )
      }
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Could not draft reply")
    } finally {
      setLoading(false)
      setSending(false)
    }
  }

  return (
    <OpsCard>
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-950/40">
          <MessageSquareText size={18} />
        </div>
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
            Client support AI
          </p>
          <h2 className="text-sm font-bold text-navy-900 dark:text-white">Auto-reply studio</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Draft SMS/WhatsApp answers for ETA, reschedule, and review recovery using live jobs.
            Point Twilio inbound webhook to <code className="font-mono text-[10px]">/api/webhooks/twilio-sms</code>.
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-3">
          <OpsFlash ok={false} text={error} onClose={() => setError("")} />
        </div>
      )}
      {toast && (
        <div className="mb-3">
          <OpsFlash ok text={toast} onClose={() => setToast("")} />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Client name
          </span>
          <input
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            className="h-10 w-full rounded-lg border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
            placeholder="Optional"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Client phone
          </span>
          <input
            value={clientPhone}
            onChange={(e) => setClientPhone(e.target.value)}
            className="h-10 w-full rounded-lg border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
            placeholder="+44… (required to send)"
          />
        </label>
      </div>

      <label className="mt-3 block space-y-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Inbound message
        </span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={3}
          className="w-full rounded-lg border border-control-border px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950"
        />
      </label>

      <div className="mt-3 flex flex-wrap gap-2">
        <OpsPrimaryButton onClick={() => void run(false)} disabled={loading || sending}>
          <Sparkles size={14} />
          {loading ? "Drafting…" : "Draft reply"}
        </OpsPrimaryButton>
        <button
          type="button"
          disabled={loading || sending || !clientPhone.trim()}
          onClick={() => void run(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
        >
          <Send size={14} />
          {sending ? "Sending…" : "Draft & send SMS"}
        </button>
      </div>

      {result && (
        <div className="mt-4 space-y-3 rounded-xl border border-control-border bg-slate-50/80 p-4 dark:border-navy-800 dark:bg-navy-950/40">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
              {result.intent}
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              confidence {Math.round((result.confidence || 0) * 100)}%
            </span>
            {result.needsHuman ? (
              <span className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700">
                Needs human
              </span>
            ) : null}
          </div>
          <p className="text-sm leading-relaxed text-navy-900 dark:text-white">{result.replyText}</p>
          {(result.suggestedActions || []).length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
              {result.suggestedActions.map((a: string) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          ) : null}
          {(result.matchedJobs || []).length > 0 ? (
            <div className="border-t border-control-border pt-3 dark:border-navy-800">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Matched jobs
              </p>
              <div className="flex flex-wrap gap-2">
                {result.matchedJobs.map((j: any) => (
                  <span
                    key={j.id}
                    className="rounded-lg border border-control-border bg-white px-2.5 py-1 font-mono text-[11px] text-navy-900 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
                  >
                    #{j.id} · {j.status}
                    {j.scheduledDate
                      ? ` · ${new Date(j.scheduledDate).toLocaleString()}`
                      : ""}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </OpsCard>
  )
}
