"use client"

import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import AdminLayout from "@/components/AdminLayout"
import { uiDateLocale } from "@/i18n/useTx"
import { adminGet } from "@/lib/admin-session"
import { feedbackTopicLabel, PRODUCT_FEEDBACK_TOPICS } from "@/lib/product-feedback"
import {
  OpsCard,
  OpsEmpty,
  OpsFilterChips,
  OpsKpi,
  OpsPageHeader,
  OpsPagination,
} from "@/components/ops/OpsChrome"

type ResponseItem = {
  id: number
  topic: string
  rating: number
  comment: string | null
  createdAt: string
}

type Summary = {
  overallCount: number
  overallAverage: number
  features: Array<{ topic: string; label: string; count: number; average: number }>
}

const PAGE_SIZE = 10

export default function ProductFeedbackPage() {
  const { t } = useTranslation()
  const [items, setItems] = useState<ResponseItem[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [topic, setTopic] = useState("all")
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setFailed(false)
    adminGet<{ items: ResponseItem[]; total: number; summary: Summary }>("/api/product-feedback", {
      params: { page, pageSize: PAGE_SIZE, topic: topic === "all" ? undefined : topic },
      signal: controller.signal,
    }).then(({ data }) => {
      if (controller.signal.aborted) return
      setItems(data.items || [])
      setTotal(data.total || 0)
      setSummary(data.summary || null)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [page, topic])

  return (
    <AdminLayout>
      <div className="space-y-4">
        <OpsPageHeader
          eyebrow="Platform"
          title="Product feedback"
          subtitle="Overall scores and feature-level reviews from company workspaces."
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <OpsKpi label="Responses" value={summary?.overallCount || 0} />
          <OpsKpi label="Average rating" value={summary?.overallAverage ? `${summary.overallAverage}/5` : "—"} />
          <OpsKpi label="Features rated" value={summary?.features.filter((row) => row.count).length || 0} />
          <OpsKpi label="This page" value={items.length} />
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {(summary?.features || PRODUCT_FEEDBACK_TOPICS.map((item) => ({ topic: item.id, label: item.label, count: 0, average: 0 }))).map((feature) => (
            <button
              key={feature.topic}
              type="button"
              onClick={() => {
                setTopic(feature.topic)
                setPage(1)
              }}
              className={`rounded-xl border p-4 text-left transition ${
                topic === feature.topic
                  ? "border-amber-400 bg-amber-50 dark:border-amber-600 dark:bg-amber-950/30"
                  : "border-control-border bg-white dark:border-navy-800 dark:bg-control-darkCard"
              }`}
            >
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">{t(feature.label)}</p>
              <p className="mt-2 text-2xl font-extrabold text-navy-900 dark:text-white">{feature.average ? `${feature.average}/5` : "—"}</p>
              <p className="mt-1 text-xs text-slate-500">{feature.count} {t("reviews")}</p>
            </button>
          ))}
        </div>
        <OpsCard padding={false}>
          <div className="border-b border-control-border px-5 py-4 dark:border-navy-800">
            <OpsFilterChips
              value={topic}
              onChange={(value) => {
                setTopic(value)
                setPage(1)
              }}
              options={[
                { id: "all", label: "All" },
                ...PRODUCT_FEEDBACK_TOPICS.map((item) => ({ id: item.id, label: item.label })),
              ]}
            />
          </div>
          <div className="divide-y divide-slate-100 dark:divide-navy-800">
            {items.map((item) => (
              <article key={item.id} className="px-5 py-4">
                <header className="flex flex-wrap items-center gap-3 text-sm">
                  <strong>{t(feedbackTopicLabel(item.topic))}</strong>
                  <span dir="ltr" className="rounded-md bg-amber-100 px-2 py-1 font-bold text-amber-900">{item.rating}/5</span>
                  <time className="ms-auto text-xs text-slate-500 dark:text-slate-400" dateTime={item.createdAt}>
                    {new Date(item.createdAt).toLocaleString(uiDateLocale())}
                  </time>
                </header>
                {item.comment ? <p dir="auto" className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-600 dark:text-slate-300">{item.comment}</p> : (
                  <p className="mt-2 text-xs text-slate-400">{t("No comment")}</p>
                )}
              </article>
            ))}
            {loading ? <p className="px-5 py-8" role="status">{t("common.loading")}</p> : null}
            {failed ? <p className="px-5 py-8" role="alert">{t("Could not load feedback")}</p> : null}
            {!loading && !failed && !items.length ? (
              <div className="px-5 py-8">
                <OpsEmpty message="No feedback yet" hint="Feature reviews will appear here after workspace surveys are sent." />
              </div>
            ) : null}
          </div>
          <OpsPagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
        </OpsCard>
      </div>
    </AdminLayout>
  )
}
