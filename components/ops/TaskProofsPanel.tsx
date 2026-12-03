"use client"

/**
 * Job proofs studio — stage & organize before/after uploads, compare gallery,
 * lightbox, PDF generate + history. Ops navy/amber language (not generic cards).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import axios from "axios"
import {
  Upload,
  ImagePlus,
  FileText,
  Download,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ArrowLeftRight,
  Trash2,
  ExternalLink,
  History,
  GripVertical,
} from "lucide-react"
import { OpsLoader, OpsSpinner } from "@/components/ops/OpsLoader"
import TaskPhotoAIPanel from "@/components/TaskPhotoAIPanel"

export type ProofPhoto = {
  id: number | string
  url?: string
  imageUrl?: string
  secureUrl?: string
  photoType?: string
  type?: string
  createdAt?: string
  takenAt?: string
}

export type ProofPdfRecord = {
  id: number
  url: string
  generatedAt?: string
  fileSize?: number | null
  pdfType?: string | null
}

type Staged = {
  id: string
  file: File
  preview: string
  side: "before" | "after"
}

function photoUrl(p: ProofPhoto) {
  return p.url || p.imageUrl || p.secureUrl || ""
}

function isBefore(p: ProofPhoto) {
  return String(p.photoType || p.type || "").toLowerCase().includes("before")
}

function isAfter(p: ProofPhoto) {
  return String(p.photoType || p.type || "").toLowerCase().includes("after")
}

function fmtWhen(iso?: string) {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

function fmtSize(n?: number | null) {
  if (n == null || !Number.isFinite(n)) return ""
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function pdfTypeLabel(t?: string | null) {
  const s = String(t || "").toLowerCase()
  if (s === "before") return "Before"
  if (s === "after") return "After"
  if (s === "combined") return "Before & after"
  return t || "Report"
}

export default function TaskProofsPanel({
  taskId,
  companyId,
  photos,
  pdfRecords,
  detailLoading,
  canShowPhotoVerify,
  onPhotosChange,
  onPdfRecordsChange,
  onError,
  onFlash,
}: {
  taskId: number
  companyId?: number | null
  photos: ProofPhoto[]
  pdfRecords: ProofPdfRecord[]
  detailLoading?: boolean
  canShowPhotoVerify?: boolean
  onPhotosChange: (photos: ProofPhoto[]) => void
  onPdfRecordsChange: (records: ProofPdfRecord[]) => void
  onError: (msg: string) => void
  onFlash: (msg: string) => void
}) {
  const [staged, setStaged] = useState<Staged[]>([])
  const [dragOver, setDragOver] = useState<"inbox" | "before" | "after" | null>(null)
  const [uploadBusy, setUploadBusy] = useState(false)
  const [uploadProgress, setUploadProgress] = useState("")
  const [pdfBusy, setPdfBusy] = useState<"before" | "after" | "combined" | null>(null)
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | number | null>(null)
  const [deletingPdfId, setDeletingPdfId] = useState<number | null>(null)
  const [lightbox, setLightbox] = useState<{
    pairIndex: number
    focus: "before" | "after"
  } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragItem = useRef<string | null>(null)

  const byCaptureOrder = (a: ProofPhoto, b: ProofPhoto) => {
    const ta = new Date(a.takenAt || a.createdAt || 0).getTime()
    const tb = new Date(b.takenAt || b.createdAt || 0).getTime()
    if (ta !== tb) return ta - tb
    return Number(a.id) - Number(b.id)
  }

  const beforePhotos = useMemo(
    () => photos.filter(isBefore).sort(byCaptureOrder),
    [photos]
  )
  const afterPhotos = useMemo(
    () => photos.filter(isAfter).sort(byCaptureOrder),
    [photos]
  )

  const pairs = useMemo(() => {
    const n = Math.max(beforePhotos.length, afterPhotos.length)
    return Array.from({ length: n }, (_, i) => ({
      index: i + 1,
      before: beforePhotos[i] || null,
      after: afterPhotos[i] || null,
    }))
  }, [beforePhotos, afterPhotos])

  const stagedBefore = staged.filter((s) => s.side === "before")
  const stagedAfter = staged.filter((s) => s.side === "after")

  useEffect(() => {
    return () => {
      staged.forEach((s) => URL.revokeObjectURL(s.preview))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!lightbox) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null)
      if (e.key === "ArrowLeft") {
        setLightbox((s) =>
          s ? { ...s, pairIndex: Math.max(0, s.pairIndex - 1) } : s
        )
      }
      if (e.key === "ArrowRight") {
        setLightbox((s) =>
          s
            ? {
                ...s,
                pairIndex: Math.min(pairs.length - 1, s.pairIndex + 1),
              }
            : s
        )
      }
      if (e.key === "Tab" || e.key.toLowerCase() === "s") {
        e.preventDefault()
        setLightbox((s) =>
          s ? { ...s, focus: s.focus === "before" ? "after" : "before" } : s
        )
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [lightbox, pairs.length])

  const addFiles = useCallback((files: FileList | File[], defaultSide?: "before" | "after") => {
    const images = Array.from(files).filter((f) => f.type.startsWith("image/"))
    if (!images.length) {
      onError("Please drop image files only")
      return
    }
    setStaged((prev) => [
      ...prev,
      ...images.map((file, i) => ({
        id: `${Date.now()}-${i}-${file.name}`,
        file,
        preview: URL.createObjectURL(file),
        side: defaultSide || (i % 2 === 0 ? "before" : "after"),
      })),
    ])
  }, [onError])

  const moveStaged = (id: string, side: "before" | "after") => {
    setStaged((prev) => prev.map((s) => (s.id === id ? { ...s, side } : s)))
  }

  const removeStaged = (id: string) => {
    setStaged((prev) => {
      const hit = prev.find((s) => s.id === id)
      if (hit) URL.revokeObjectURL(hit.preview)
      return prev.filter((s) => s.id !== id)
    })
  }

  const clearStaged = () => {
    staged.forEach((s) => URL.revokeObjectURL(s.preview))
    setStaged([])
  }

  const reloadTaskMedia = async () => {
    const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
    const res = await axios.get(`/api/tasks/${taskId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const d = res.data?.data?.task || res.data?.data || res.data
    onPhotosChange(Array.isArray(d?.photos) ? d.photos : [])
    onPdfRecordsChange(Array.isArray(d?.pdfRecords) ? d.pdfRecords : [])
  }

  const reorderStaged = (id: string, dir: -1 | 1) => {
    setStaged((prev) => {
      const item = prev.find((s) => s.id === id)
      if (!item) return prev
      const sideItems = prev.filter((s) => s.side === item.side)
      const idx = sideItems.findIndex((s) => s.id === id)
      const swapWith = sideItems[idx + dir]
      if (!swapWith) return prev
      const a = prev.findIndex((s) => s.id === id)
      const b = prev.findIndex((s) => s.id === swapWith.id)
      const next = [...prev]
      ;[next[a], next[b]] = [next[b], next[a]]
      return next
    })
  }

  /** Primary: signed direct Cloudinary (cloudinary.ts sign). Fallback: server /api/photos/upload. */
  const uploadOneViaCloudinary = async (
    item: Staged,
    index: number,
    token: string | null
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const signRes = await axios.post(
        "/api/photos/sign",
        { taskId, photoType: item.side },
        { headers: { Authorization: `Bearer ${token}` }, timeout: 30_000 }
      )
      const signed = signRes.data?.data
      if (!signRes.data?.success || !signed?.signature || !signed?.cloudName) {
        throw new Error(signRes.data?.message || "Could not sign Cloudinary upload")
      }

      const cloudForm = new FormData()
      cloudForm.append("file", item.file, item.file.name || `photo-${item.side}-${index + 1}.jpg`)
      cloudForm.append("api_key", signed.apiKey)
      cloudForm.append("timestamp", String(signed.timestamp))
      cloudForm.append("signature", signed.signature)
      cloudForm.append("folder", signed.folder)
      cloudForm.append("public_id", signed.publicId)
      cloudForm.append("context", signed.context)

      const cloudRes = await axios.post(
        `https://api.cloudinary.com/v1_1/${signed.cloudName}/image/upload`,
        cloudForm,
        { timeout: 120_000 }
      )
      const secureUrl = cloudRes.data?.secure_url || cloudRes.data?.url
      if (!secureUrl) {
        throw new Error(cloudRes.data?.error?.message || "Cloudinary returned no URL")
      }

      const reg = await axios.post(
        "/api/photos/register",
        {
          taskId,
          photoType: item.side,
          url: secureUrl,
          publicId: cloudRes.data?.public_id,
        },
        { headers: { Authorization: `Bearer ${token}` }, timeout: 30_000 }
      )
      if (!reg.data?.success || !reg.data?.data?.photo) {
        throw new Error(reg.data?.message || "Failed to register photo")
      }
      return { ok: true }
    } catch (err: any) {
      return {
        ok: false,
        error:
          err.response?.data?.error?.message ||
          err.response?.data?.message ||
          err.message ||
          "Cloudinary upload failed",
      }
    }
  }

  const uploadOneViaServer = async (
    item: Staged,
    index: number,
    token: string | null
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const formData = new FormData()
      formData.append("taskId", String(taskId))
      formData.append("photoType", item.side)
      formData.append(
        "file",
        item.file,
        item.file.name || `photo-${item.side}-${index + 1}.jpg`
      )
      const res = await axios.post("/api/photos/upload", formData, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 120_000,
      })
      if (res.data?.success && res.data?.data?.photo) {
        return { ok: true }
      }
      return { ok: false, error: res.data?.message || "Server upload failed" }
    } catch (err: any) {
      return {
        ok: false,
        error: err.response?.data?.message || err.message || "Server upload failed",
      }
    }
  }

  const uploadStaged = async () => {
    if (!staged.length) return
    // Before queue then after so pair indices stay aligned (1|1, 2|2).
    const queue = [
      ...staged.filter((s) => s.side === "before"),
      ...staged.filter((s) => s.side === "after"),
    ]
    try {
      setUploadBusy(true)
      setUploadProgress(`0 / ${queue.length}`)
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const succeededIds = new Set<string>()
      const failures: string[] = []

      for (let i = 0; i < queue.length; i++) {
        const item = queue[i]
        setUploadProgress(`${succeededIds.size} / ${queue.length}`)

        // 1) Primary — direct Cloudinary via cloudinary.ts signed params
        let result = await uploadOneViaCloudinary(item, i, token)

        // 2) Fallback — server multipart → uploadPhotoToCloudinary
        if (!result.ok) {
          setUploadProgress(`fallback ${succeededIds.size} / ${queue.length}`)
          result = await uploadOneViaServer(item, i, token)
        }

        if (result.ok) {
          succeededIds.add(item.id)
        } else {
          failures.push(`${item.file.name}: ${result.error || "Upload failed"}`)
        }
        setUploadProgress(`${succeededIds.size} / ${queue.length}`)
      }

      setStaged((prev) => {
        const keep = prev.filter((s) => !succeededIds.has(s.id))
        prev.forEach((s) => {
          if (succeededIds.has(s.id)) URL.revokeObjectURL(s.preview)
        })
        return keep
      })

      await reloadTaskMedia()

      const ok = succeededIds.size
      if (ok > 0 && failures.length === 0) {
        onFlash(ok === 1 ? "1 photo uploaded" : `${ok} photos uploaded`)
      } else if (ok > 0) {
        onFlash(`${ok} of ${queue.length} photos uploaded — retry remaining`)
      }
      if (failures.length) {
        onError(
          failures.length === 1
            ? failures[0]
            : `${failures.length} uploads failed (e.g. ${failures[0]})`
        )
      }
    } finally {
      setUploadBusy(false)
      setUploadProgress("")
    }
  }

  const deletePhoto = async (photo: ProofPhoto, e?: React.MouseEvent) => {
    e?.preventDefault()
    e?.stopPropagation()
    if (!photo?.id) return
    if (!window.confirm("Delete this photo? This cannot be undone.")) return
    try {
      setDeletingPhotoId(photo.id)
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      await axios.delete(`/api/photos/${photo.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      onPhotosChange(photos.filter((p) => String(p.id) !== String(photo.id)))
      onFlash("Photo deleted")
    } catch (err: any) {
      onError(err.response?.data?.message || "Could not delete photo")
    } finally {
      setDeletingPhotoId(null)
    }
  }

  const deletePdf = async (rec: ProofPdfRecord) => {
    if (!window.confirm("Delete this PDF from history? This cannot be undone.")) return
    try {
      setDeletingPdfId(rec.id)
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      await axios.delete(`/api/pdf/${rec.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      onPdfRecordsChange(pdfRecords.filter((p) => p.id !== rec.id))
      onFlash("PDF deleted")
    } catch (err: any) {
      onError(err.response?.data?.message || "Could not delete PDF")
    } finally {
      setDeletingPdfId(null)
    }
  }

  const generatePdf = async (pdfType: "before" | "after" | "combined") => {
    try {
      setPdfBusy(pdfType)
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const res = await axios.post(
        "/api/pdf/generate",
        { taskId, pdfType },
        { headers: { Authorization: `Bearer ${token}` } }
      )
      const pdfUrl = res.data?.data?.pdfUrl as string | undefined
      if (!pdfUrl) {
        onError(res.data?.message || "PDF generation failed")
        return
      }
      onFlash(
        pdfType === "combined"
          ? "Before & after PDF ready"
          : pdfType === "before"
            ? "Before PDF ready"
            : "After PDF ready"
      )
      window.open(pdfUrl, "_blank", "noopener,noreferrer")
      await reloadTaskMedia()
    } catch (err: any) {
      onError(err.response?.data?.message || "Could not generate PDF")
    } finally {
      setPdfBusy(null)
    }
  }

  const onDropZone = (
    e: React.DragEvent,
    zone: "inbox" | "before" | "after"
  ) => {
    e.preventDefault()
    setDragOver(null)
    const stagedId = e.dataTransfer.getData("text/staged-id")
    if (stagedId && (zone === "before" || zone === "after")) {
      moveStaged(stagedId, zone)
      return
    }
    if (e.dataTransfer.files?.length) {
      addFiles(e.dataTransfer.files, zone === "inbox" ? undefined : zone)
    }
  }

  if (detailLoading) {
    return (
      <div className="flex justify-center py-10">
        <OpsLoader message="Loading proofs…" size="sm" />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Staging studio */}
      <section className="overflow-hidden rounded-2xl border border-navy-900/10 bg-gradient-to-br from-slate-50 via-white to-amber-50/40 dark:border-navy-800 dark:from-navy-950 dark:via-control-darkCard dark:to-navy-950">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3 dark:border-navy-800">
          <div>
            <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-amber-700 dark:text-amber-400">
              <ImagePlus size={12} /> Proof studio
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Drop images, sort into before / after, then upload in order.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-navy-900/10 bg-white px-3 py-1.5 text-[11px] font-bold text-navy-900 shadow-sm hover:border-amber-400 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-100"
          >
            <Upload size={12} /> Browse
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const list = e.target.files
              e.target.value = ""
              if (list?.length) addFiles(list)
            }}
          />
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver("inbox")
          }}
          onDragLeave={() => setDragOver(null)}
          onDrop={(e) => onDropZone(e, "inbox")}
          className={`mx-4 mt-4 rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
            dragOver === "inbox"
              ? "border-amber-500 bg-amber-50/80 dark:bg-amber-950/20"
              : "border-slate-200 bg-white/70 dark:border-navy-800 dark:bg-navy-950/50"
          }`}
        >
          <p className="text-sm font-semibold text-navy-900 dark:text-white">
            Drop photos here to stage
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Then drag each into Before or After below — order is preserved for the PDF pairs.
          </p>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-2">
          {(["before", "after"] as const).map((side) => {
            const list = side === "before" ? stagedBefore : stagedAfter
            const accent =
              side === "before"
                ? "border-navy-800 bg-navy-950 text-amber-300"
                : "border-amber-500/40 bg-amber-600 text-white"
            return (
              <div
                key={side}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragOver(side)
                }}
                onDragLeave={() => setDragOver(null)}
                onDrop={(e) => onDropZone(e, side)}
                className={`min-h-[160px] rounded-xl border transition ${
                  dragOver === side
                    ? "border-amber-500 bg-amber-50/60 dark:bg-amber-950/30"
                    : "border-slate-200 bg-white dark:border-navy-800 dark:bg-navy-950"
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 dark:border-navy-900">
                  <span
                    className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${accent}`}
                  >
                    {side}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {list.length} staged
                  </span>
                </div>
                <ul className="space-y-2 p-2.5">
                  {list.length === 0 ? (
                    <li className="flex h-24 items-center justify-center rounded-lg border border-dashed border-slate-200 text-[11px] text-slate-400 dark:border-navy-800">
                      Drop or move here
                    </li>
                  ) : (
                    list.map((item, idx) => (
                      <li
                        key={item.id}
                        draggable
                        onDragStart={(e) => {
                          dragItem.current = item.id
                          e.dataTransfer.setData("text/staged-id", item.id)
                          e.dataTransfer.effectAllowed = "move"
                        }}
                        className="group flex items-center gap-2 rounded-lg border border-slate-100 bg-gradient-to-r from-slate-50 to-white p-1.5 dark:border-navy-900 dark:from-navy-900/60 dark:to-navy-950"
                      >
                        <GripVertical size={12} className="shrink-0 text-slate-300" />
                        <span className="flex h-12 w-7 shrink-0 flex-col items-center justify-center rounded-md bg-navy-950 font-mono text-[10px] font-bold text-amber-300">
                          {idx + 1}
                        </span>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.preview}
                          alt=""
                          className="h-10 w-10 rounded-md object-cover ring-1 ring-black/5"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11px] font-semibold text-navy-900 dark:text-white">
                            {item.file.name}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              moveStaged(item.id, side === "before" ? "after" : "before")
                            }
                            className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 hover:underline dark:text-amber-400"
                          >
                            <ArrowLeftRight size={10} />
                            Move to {side === "before" ? "after" : "before"}
                          </button>
                        </div>
                        <div className="flex flex-col gap-0.5 opacity-0 transition group-hover:opacity-100">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => reorderStaged(item.id, -1)}
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-navy-900 disabled:opacity-20 dark:hover:bg-navy-800"
                            aria-label="Move up"
                          >
                            <ChevronUp size={12} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === list.length - 1}
                            onClick={() => reorderStaged(item.id, 1)}
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-navy-900 disabled:opacity-20 dark:hover:bg-navy-800"
                            aria-label="Move down"
                          >
                            <ChevronDown size={12} />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeStaged(item.id)}
                          className="rounded p-1 text-slate-400 opacity-0 hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                          aria-label="Remove"
                        >
                          <Trash2 size={13} />
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-white/60 px-4 py-3 dark:border-navy-800 dark:bg-navy-950/40">
          <p className="text-[11px] text-slate-500">
            {staged.length
              ? `${stagedBefore.length} before · ${stagedAfter.length} after ready`
              : "No staged photos yet"}
          </p>
          <div className="flex items-center gap-2">
            {staged.length > 0 && (
              <button
                type="button"
                disabled={uploadBusy}
                onClick={clearStaged}
                className="rounded-lg px-3 py-1.5 text-[11px] font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-900"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              disabled={uploadBusy || !staged.length}
              onClick={() => void uploadStaged()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy-950 px-3.5 py-1.5 text-[11px] font-bold text-amber-300 hover:bg-navy-900 disabled:opacity-40"
            >
              {uploadBusy ? <OpsSpinner className="border-white/30 border-t-amber-300" /> : <Upload size={12} />}
              {uploadBusy ? `Uploading ${uploadProgress}…` : "Upload staged"}
            </button>
          </div>
        </div>
      </section>

      {/* Comparison gallery */}
      <section>
        <div className="mb-2 flex items-end justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              Comparison
            </p>
            <p className="text-sm font-bold text-navy-900 dark:text-white">
              {beforePhotos.length} before · {afterPhotos.length} after
            </p>
          </div>
        </div>

        {pairs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400 dark:border-navy-800">
            No photo proofs yet — stage uploads above.
          </div>
        ) : (
          <div className="@container">
            <div className="grid grid-cols-2 gap-2 @[28rem]:grid-cols-3 @[42rem]:grid-cols-4">
              {pairs.map((pair) => (
                <div
                  key={pair.index}
                  className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-amber-400/60 hover:shadow-md dark:border-navy-800 dark:bg-navy-950"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 px-2 py-1 dark:border-navy-900">
                    <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Pair {pair.index}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setLightbox({
                          pairIndex: pair.index - 1,
                          focus: pair.before ? "before" : "after",
                        })
                      }
                      className="text-[9px] font-bold uppercase tracking-wide text-amber-700 hover:underline dark:text-amber-400"
                    >
                      View
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-px bg-slate-100 dark:bg-navy-900">
                    {(["before", "after"] as const).map((side) => {
                      const photo = side === "before" ? pair.before : pair.after
                      return (
                        <div key={side} className="relative bg-white dark:bg-control-darkCard">
                          <span
                            className={`absolute left-1 top-1 z-[1] rounded px-1 py-0.5 font-mono text-[8px] font-bold uppercase ${
                              side === "before"
                                ? "bg-navy-950/90 text-amber-300"
                                : "bg-amber-500/95 text-navy-950"
                            }`}
                          >
                            {side === "before" ? "B" : "A"}
                            {pair.index}
                          </span>
                          {photo ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setLightbox({
                                    pairIndex: pair.index - 1,
                                    focus: side,
                                  })
                                }
                                className="block w-full"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={photoUrl(photo)}
                                  alt=""
                                  className="aspect-square h-auto w-full object-cover"
                                />
                              </button>
                              <button
                                type="button"
                                disabled={deletingPhotoId === photo.id}
                                onClick={(e) => void deletePhoto(photo, e)}
                                className="absolute right-1 top-1 z-[1] rounded-md bg-red-600/90 p-1 text-white opacity-0 shadow transition hover:bg-red-700 group-hover:opacity-100 disabled:opacity-50"
                                aria-label={`Delete ${side} photo`}
                                title="Delete photo"
                              >
                                {deletingPhotoId === photo.id ? (
                                  <OpsSpinner className="!h-3 !w-3 border-white/30 border-t-white" />
                                ) : (
                                  <Trash2 size={11} />
                                )}
                              </button>
                            </>
                          ) : (
                            <div className="flex aspect-square items-center justify-center bg-slate-50 text-[9px] text-slate-400 dark:bg-navy-950">
                              —
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {canShowPhotoVerify && (
          <div className="mt-3">
            <TaskPhotoAIPanel taskId={taskId} companyId={companyId ?? null} />
          </div>
        )}
      </section>

      {/* PDF generate + history */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 dark:border-navy-800">
        <div className="border-b border-slate-200 bg-navy-950 px-4 py-3 text-white dark:border-navy-800">
          <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-amber-400">
            <FileText size={12} /> Cleaning report PDF
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Combined reports pair before &amp; after in the same row (1|1, 2|2…).
          </p>
        </div>
        <div className="space-y-3 bg-slate-50/80 p-4 dark:bg-navy-950/40">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!!pdfBusy || beforePhotos.length === 0}
              onClick={() => void generatePdf("before")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:border-amber-400 disabled:opacity-40 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-200"
            >
              {pdfBusy === "before" ? <OpsSpinner /> : <Download size={12} />}
              Before only
            </button>
            <button
              type="button"
              disabled={!!pdfBusy || afterPhotos.length === 0}
              onClick={() => void generatePdf("after")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:border-amber-400 disabled:opacity-40 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-200"
            >
              {pdfBusy === "after" ? <OpsSpinner /> : <Download size={12} />}
              After only
            </button>
            <button
              type="button"
              disabled={!!pdfBusy || photos.length === 0}
              onClick={() => void generatePdf("combined")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 disabled:opacity-40"
            >
              {pdfBusy === "combined" ? (
                <OpsSpinner className="border-amber-100 border-t-white" />
              ) : (
                <Download size={12} />
              )}
              Before &amp; after
            </button>
          </div>

          <div>
            <p className="mb-2 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <History size={11} /> Generation history
            </p>
            {pdfRecords.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center text-[12px] text-slate-400 dark:border-navy-800">
                No PDFs generated yet for this job.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-navy-900 dark:border-navy-800 dark:bg-navy-950">
                {pdfRecords.map((rec) => (
                  <li
                    key={rec.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-navy-900 dark:text-white">
                        {pdfTypeLabel(rec.pdfType)}
                      </p>
                      <p className="truncate font-mono text-[10px] text-slate-400">
                        {fmtWhen(rec.generatedAt)}
                        {rec.fileSize ? ` · ${fmtSize(rec.fileSize)}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <a
                        href={rec.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-800 hover:border-amber-400 dark:border-navy-700 dark:text-amber-300"
                      >
                        <ExternalLink size={11} /> Open
                      </a>
                      <button
                        type="button"
                        disabled={deletingPdfId === rec.id}
                        onClick={() => void deletePdf(rec)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
                        aria-label="Delete PDF"
                        title="Delete PDF"
                      >
                        {deletingPdfId === rec.id ? (
                          <OpsSpinner className="!h-3 !w-3" />
                        ) : (
                          <Trash2 size={11} />
                        )}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[90] flex flex-col bg-[radial-gradient(ellipse_at_top,_#1a2744_0%,_#0b1220_55%,_#05080f_100%)]"
          role="dialog"
          aria-modal
          aria-label="Photo lightbox"
        >
          <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgba(255,255,255,0.4)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.4)_1px,transparent_1px)] [background-size:48px_48px]" />
          <div className="relative flex items-center justify-between border-b border-white/10 px-4 py-3 text-white">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-amber-400">
                Proof compare
              </p>
              <p className="text-sm font-semibold">
                Pair {lightbox.pairIndex + 1} of {pairs.length}
                <span className="ml-2 text-xs font-normal text-white/50">
                  ← → navigate · S swap · Esc close
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setLightbox((s) =>
                    s
                      ? {
                          ...s,
                          focus: s.focus === "before" ? "after" : "before",
                        }
                      : s
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-400/20"
              >
                <ArrowLeftRight size={12} /> Swap focus
              </button>
              {(() => {
                const pair = pairs[lightbox.pairIndex]
                const focused =
                  lightbox.focus === "before" ? pair?.before : pair?.after
                if (!focused) return null
                return (
                  <button
                    type="button"
                    disabled={deletingPhotoId === focused.id}
                    onClick={() => void deletePhoto(focused)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-400/40 bg-red-500/15 px-2.5 py-1 text-[11px] font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-50"
                  >
                    {deletingPhotoId === focused.id ? (
                      <OpsSpinner className="border-white/30 border-t-red-200" />
                    ) : (
                      <Trash2 size={12} />
                    )}
                    Delete {lightbox.focus}
                  </button>
                )
              })()}
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="rounded-lg border border-white/10 p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center gap-2 px-3 py-4 sm:gap-4 sm:px-6">
            <button
              type="button"
              disabled={lightbox.pairIndex <= 0}
              onClick={() =>
                setLightbox((s) =>
                  s ? { ...s, pairIndex: Math.max(0, s.pairIndex - 1) } : s
                )
              }
              className="rounded-full border border-white/15 bg-white/5 p-2.5 text-white backdrop-blur disabled:opacity-30"
              aria-label="Previous pair"
            >
              <ChevronLeft size={20} />
            </button>

            <div className="grid max-h-full w-full max-w-5xl grid-cols-1 gap-3 sm:grid-cols-2">
              {(["before", "after"] as const).map((side) => {
                const pair = pairs[lightbox.pairIndex]
                const photo = side === "before" ? pair?.before : pair?.after
                const active = lightbox.focus === side
                return (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setLightbox((s) => (s ? { ...s, focus: side } : s))}
                    className={`overflow-hidden rounded-2xl border text-left shadow-2xl transition ${
                      active
                        ? "border-amber-400/80 ring-2 ring-amber-400/30"
                        : "border-white/10 opacity-75 hover:opacity-100"
                    }`}
                  >
                    <div
                      className={`flex items-center justify-between px-3 py-2 ${
                        side === "before" ? "bg-navy-950" : "bg-amber-600"
                      }`}
                    >
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-white">
                        {side} · #{pair?.index}
                      </span>
                      <span className="text-[10px] text-white/80">
                        {photo ? fmtWhen(photo.takenAt || photo.createdAt) : "Missing"}
                      </span>
                    </div>
                    {photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photoUrl(photo)}
                        alt=""
                        className="max-h-[58vh] w-full object-contain bg-black"
                      />
                    ) : (
                      <div className="flex h-48 items-center justify-center bg-navy-900 text-sm text-slate-500">
                        No {side} photo
                      </div>
                    )}
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              disabled={lightbox.pairIndex >= pairs.length - 1}
              onClick={() =>
                setLightbox((s) =>
                  s
                    ? {
                        ...s,
                        pairIndex: Math.min(pairs.length - 1, s.pairIndex + 1),
                      }
                    : s
                )
              }
              className="rounded-full border border-white/15 bg-white/5 p-2.5 text-white backdrop-blur disabled:opacity-30"
              aria-label="Next pair"
            >
              <ChevronRight size={20} />
            </button>
          </div>

          {pairs.length > 1 && (
            <div className="relative border-t border-white/10 px-4 py-3">
              <div className="mx-auto flex max-w-5xl gap-2 overflow-x-auto pb-1">
                {pairs.map((pair, i) => {
                  const thumb =
                    (pair.before && photoUrl(pair.before)) ||
                    (pair.after && photoUrl(pair.after)) ||
                    ""
                  const active = i === lightbox.pairIndex
                  return (
                    <button
                      key={pair.index}
                      type="button"
                      onClick={() =>
                        setLightbox((s) => (s ? { ...s, pairIndex: i } : s))
                      }
                      className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border ${
                        active
                          ? "border-amber-400 ring-1 ring-amber-400/40"
                          : "border-white/15 opacity-60 hover:opacity-100"
                      }`}
                    >
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumb} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center bg-navy-900 text-[10px] text-slate-500">
                          #{pair.index}
                        </div>
                      )}
                      <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 font-mono text-[9px] text-amber-300">
                        {pair.index}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
