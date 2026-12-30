"use client"

import React, { useEffect, useState } from "react"
import axios from "axios"
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, WifiOff } from "lucide-react"
import { getAdminAuthHeaders, withCompanyParams } from "@/lib/admin-session"
import { tx, useTx } from "@/i18n/useTx"

const REVEAL_STATUSES = ["ASSIGNED", "IN_PROGRESS", "PLANNED", "RESERVED", "AWAITING"]

type AccessPayload = {
  code: string
  note?: string | null
  label?: string
}

export default function TaskAccessCodeCard({
  taskId,
  status,
}: {
  taskId: number
  status?: string | null
}) {
  const t = useTx()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [payload, setPayload] = useState<AccessPayload | null>(null)
  const [visible, setVisible] = useState(false)
  const [copied, setCopied] = useState(false)

  const allowed = REVEAL_STATUSES.includes(String(status || "").toUpperCase())

  useEffect(() => {
    setLoading(false)
    setError("")
    setPayload(null)
    setVisible(false)
    setCopied(false)
  }, [taskId])

  if (!allowed) return null

  const reveal = async () => {
    setLoading(true)
    setError("")
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error(tx("Connect to the internet to reveal the access code"))
      }
      const res = await axios.get(`/api/tasks/${taskId}/access-code`, {
        headers: getAdminAuthHeaders(),
        params: withCompanyParams(),
      })
      const data = res.data?.data
      if (!res.data?.success || !data?.code) {
        throw new Error(res.data?.message || tx("Could not load access code"))
      }
      setPayload({
        code: String(data.code),
        note: data.note || data.instructions || null,
        label: data.label || tx("Property access code"),
      })
      setVisible(true)
    } catch (err: any) {
      const offline = err?.message === "Network Error" || err?.code === "ERR_NETWORK"
      setError(
        offline
          ? tx("Connect to the internet to reveal the access code")
          : err?.response?.data?.message || err?.message || tx("Could not load access code")
      )
    } finally {
      setLoading(false)
    }
  }

  const copy = async () => {
    if (!payload?.code) return
    try {
      await navigator.clipboard.writeText(payload.code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError(tx("Copy failed"))
    }
  }

  return (
    <section className="@[36rem]:col-span-2 overflow-hidden rounded-2xl border border-amber-200/80 bg-gradient-to-br from-navy-950 via-navy-900 to-[#13263a] text-white shadow-sm dark:border-amber-500/20">
      <div className="flex items-start gap-3 px-4 py-4 sm:px-5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/30">
          <KeyRound size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-amber-400">
            {t("Door access")}
          </p>
          <h3 className="mt-0.5 text-sm font-extrabold tracking-tight">
            {payload?.label || t("Property access code")}
          </h3>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            {t("Hidden until you reveal it. Each reveal is logged.")}
          </p>
        </div>
      </div>

      <div className="border-t border-white/10 bg-black/15 px-4 py-4 sm:px-5">
        {!payload ? (
          <button
            type="button"
            onClick={() => void reveal()}
            disabled={loading}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-sm font-bold text-navy-950 transition hover:bg-amber-400 disabled:opacity-70"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Eye size={16} />}
            {loading ? t("Revealing…") : t("Reveal access code")}
          </button>
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {visible ? t("Code") : t("Hidden")}
              </p>
              <p className="mt-1 break-all font-mono text-3xl font-black tracking-[0.28em] text-amber-300">
                {visible ? payload.code : "••••••"}
              </p>
            </div>
            {payload.note ? (
              <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t("Access note")}</p>
                <p className="mt-1 text-sm leading-5 text-slate-200">{payload.note}</p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setVisible((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-bold text-white hover:bg-white/10"
              >
                {visible ? <EyeOff size={13} /> : <Eye size={13} />}
                {visible ? t("Hide") : t("Show")}
              </button>
              <button
                type="button"
                onClick={() => void copy()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-bold text-white hover:bg-white/10"
              >
                {copied ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
                {copied ? t("Copied") : t("Copy")}
              </button>
            </div>
          </div>
        )}

        {error ? (
          <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-rose-300">
            {error.toLowerCase().includes("internet") ? <WifiOff size={13} /> : null}
            {error}
          </p>
        ) : null}
      </div>
    </section>
  )
}
