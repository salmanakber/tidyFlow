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
    <section className="@[36rem]:col-span-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 dark:border-navy-800 dark:bg-navy-950/60">
      <div className="flex items-center gap-2.5">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-slate-500 ring-1 ring-slate-200 dark:bg-navy-900 dark:text-slate-300 dark:ring-navy-700">
          <KeyRound size={13} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {t("Door access")}
          </p>
          <p className="truncate text-xs font-semibold text-navy-900 dark:text-white">
            {payload?.label || t("Property access code")}
          </p>
        </div>
        {!payload ? (
          <button
            type="button"
            onClick={() => void reveal()}
            disabled={loading}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-navy-900 hover:border-slate-300 disabled:opacity-70 dark:border-navy-700 dark:bg-navy-900 dark:text-white"
          >
            {loading ? <Loader2 size={13} className="animate-spin" /> : <Eye size={13} />}
            {loading ? t("Revealing…") : t("Reveal access code")}
          </button>
        ) : null}
      </div>

      {payload ? (
        <div className="mt-2 space-y-2 border-t border-slate-200/80 pt-2 dark:border-navy-800">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-sm font-bold tracking-[0.18em] text-navy-900 dark:text-amber-200">
              {visible ? payload.code : "••••••"}
            </p>
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-navy-900"
            >
              {visible ? <EyeOff size={12} /> : <Eye size={12} />}
              {visible ? t("Hide") : t("Show")}
            </button>
            <button
              type="button"
              onClick={() => void copy()}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-navy-900"
            >
              {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
              {copied ? t("Copied") : t("Copy")}
            </button>
          </div>
          {payload.note ? (
            <p className="text-xs leading-5 text-slate-500">{payload.note}</p>
          ) : null}
        </div>
      ) : (
        <p className="mt-1.5 pl-[38px] text-[11px] leading-4 text-slate-400">
          {t("Hidden until you reveal it. Each reveal is logged.")}
        </p>
      )}

      {error ? (
        <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-rose-600">
          {error.toLowerCase().includes("internet") ? <WifiOff size={13} /> : null}
          {error}
        </p>
      ) : null}
    </section>
  )
}
