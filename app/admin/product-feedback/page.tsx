"use client"

import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import AdminLayout from "@/components/AdminLayout"
import { uiDateLocale } from "@/i18n/useTx"
import { adminGet } from "@/lib/admin-session"

type ResponseItem = {
  id: number
  topic: "tidyflow" | "agent"
  rating: number
  comment: string | null
  createdAt: string
}

export default function ProductFeedbackPage() {
  const { t } = useTranslation()
  const [items, setItems] = useState<ResponseItem[]>([])
  const [before, setBefore] = useState<number>()
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    adminGet<{ items: ResponseItem[]; hasMore: boolean }>("/api/product-feedback", {
      params: { before },
      signal: controller.signal,
    }).then(({ data }) => {
      if (controller.signal.aborted) return
      setItems((current) => [...current, ...data.items])
      setHasMore(data.hasMore)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [before])

  return (
    <AdminLayout>
      <div className="mx-auto max-w-3xl space-y-3">
        <h1 className="text-2xl font-bold">{t("Product feedback")}</h1>
        {items.map((item) => (
          <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-navy-800 dark:bg-control-darkCard">
            <header className="flex flex-wrap items-center gap-3 text-sm">
              <strong>{item.topic === "agent" ? t("Agents") : t("TidyFlow")}</strong>
              <span dir="ltr" className="rounded-md bg-amber-100 px-2 py-1 font-bold text-amber-900">{item.rating}/5</span>
              <time className="ms-auto text-xs text-slate-500 dark:text-slate-400" dateTime={item.createdAt}>
                {new Date(item.createdAt).toLocaleString(uiDateLocale())}
              </time>
            </header>
            {item.comment && <p dir="auto" className="mt-2 whitespace-pre-wrap break-words">{item.comment}</p>}
          </article>
        ))}
        {loading && <p role="status">{t("common.loading")}</p>}
        {failed && <p role="alert">{t("Could not load feedback")}</p>}
        {!loading && !failed && !items.length && <p>{t("No feedback yet")}</p>}
        {!loading && !failed && hasMore && (
          <button className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-bold text-white" onClick={() => setBefore(items[items.length - 1].id)}>
            {t("Load more")}
          </button>
        )}
      </div>
    </AdminLayout>
  )
}
