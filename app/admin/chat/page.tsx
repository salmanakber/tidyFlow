"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsPageHeader,
  OpsFlash,
  OpsEmpty,
  OpsRefreshButton,
} from "@/components/ops/OpsChrome"
import AssigneeAvatarStack, {
  type AssigneeBubble,
} from "@/components/ops/AssigneeAvatarStack"
import { useOpsRealtime } from "@/hooks/useOpsRealtime"
import {
  MessageCircle,
  Send,
  ArrowLeft,
  Loader2,
  Wifi,
  WifiOff,
  MapPin,
  UserX,
  Paperclip,
  FileText,
  Search,
  CheckCheck,
  Archive,
  RotateCcw,
  Inbox,
  SlidersHorizontal,
  Check,
  X,
  Download,
  FileSpreadsheet,
  FileArchive,
  Presentation,
} from "lucide-react"
import { tx, useTx, uiDateLocale } from "@/i18n/useTx"

type InboxTask = {
  taskId: number
  title: string
  status?: string | null
  scheduledDate?: string | null
  address?: string | null
  unreadCount?: number
  assignees?: AssigneeBubble[]
  hasAssignees?: boolean
  chatEnabled?: boolean
  archived?: boolean
}

type InboxFilter = "all" | "unread" | "read" | "archived"

type ChatMessage = {
  id: number
  message: string
  senderId: number
  sender?: { id?: number; firstName?: string | null; lastName?: string | null; role?: string | null }
  createdAt: string
  kind?: "user" | "system" | "voice" | "file"
  answeredBy?: { id: number; name: string } | null
  isMe?: boolean
  voice?: { url: string; durationSec?: number } | null
  file?: { url: string; name: string; mimeType?: string; size?: number } | null
  pending?: boolean
}

function authHeaders() {
  const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
  return { Authorization: `Bearer ${token}` }
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return "?"
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("")
}

function senderName(msg: ChatMessage) {
  if (msg.isMe) return tx("You")
  const s = msg.sender
  if (!s) return tx("Team")
  return [s.firstName, s.lastName].filter(Boolean).join(" ").trim() || tx("Team")
}

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString(uiDateLocale(), { hour: "2-digit", minute: "2-digit" })
  } catch {
    return ""
  }
}

function statusTone(status?: string | null) {
  const s = String(status || "").toLowerCase()
  if (s.includes("complete") || s === "done") return "bg-emerald-100 text-emerald-800"
  if (s.includes("progress") || s.includes("started")) return "bg-sky-100 text-sky-800"
  if (s.includes("cancel")) return "bg-rose-100 text-rose-800"
  return "bg-slate-100 text-slate-600"
}

function isChatEnabled(task: InboxTask) {
  if (typeof task.chatEnabled === "boolean") return task.chatEnabled
  return (task.assignees?.length || 0) > 0
}

type ChatFile = { url: string; name: string; mimeType?: string; size?: number }

function isImageFile(file?: ChatFile | null) {
  if (!file) return false
  if (file.mimeType?.startsWith("image/")) return true
  return /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(file.name || file.url || "")
}

function chatFileKind(file?: ChatFile | null) {
  if (!file) return "file"
  if (isImageFile(file)) return "image"
  const mime = (file.mimeType || "").toLowerCase()
  const name = `${file.name || ""} ${file.url || ""}`.toLowerCase()
  if (mime.includes("pdf") || /\.pdf(\?|$)/i.test(name)) return "pdf"
  if (mime.includes("word") || mime.includes("msword") || /\.docx?(\?|$)/i.test(name)) return "word"
  if (mime.includes("excel") || mime.includes("spreadsheet") || /\.xlsx?(\?|$)/i.test(name)) return "excel"
  if (mime.includes("powerpoint") || mime.includes("presentation") || /\.pptx?(\?|$)/i.test(name)) return "ppt"
  if (mime.startsWith("text/") || /\.(txt|csv)(\?|$)/i.test(name)) return "text"
  if (mime.includes("zip") || /\.zip(\?|$)/i.test(name)) return "zip"
  return "file"
}

function formatBytes(size?: number) {
  if (!size || size < 0) return ""
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function filePreviewSrc(file: ChatFile) {
  const kind = chatFileKind(file)
  if (kind === "pdf" || kind === "text" || kind === "image") return file.url
  if (kind === "word" || kind === "excel" || kind === "ppt") {
    return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(file.url)}`
  }
  return ""
}

function fileKindLabel(kind: string) {
  if (kind === "pdf") return "PDF"
  if (kind === "word") return "Word"
  if (kind === "excel") return "Excel"
  if (kind === "ppt") return "PowerPoint"
  if (kind === "text") return "Text"
  if (kind === "zip") return "ZIP"
  return "File"
}

function FileKindIcon({ kind, className }: { kind: string; className?: string }) {
  if (kind === "excel") return <FileSpreadsheet className={className} size={18} />
  if (kind === "ppt") return <Presentation className={className} size={18} />
  if (kind === "zip") return <FileArchive className={className} size={18} />
  return <FileText className={className} size={18} />
}

export default function ChatPage() {
  const tx = useTx()
  return (
    <AdminLayout>
      <Content />
    </AdminLayout>
  )
}

function Content() {
  const tx = useTx()
  const [inbox, setInbox] = useState<InboxTask[]>([]); const [totalUnread, setTotalUnread] = useState(0); const [loadingInbox, setLoadingInbox] = useState(true); const [activeTaskId, setActiveTaskId] = useState<number | null>(null); const [threadTitle, setThreadTitle] = useState(""); const [activeAssignees, setActiveAssignees] = useState<AssigneeBubble[]>([]); const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loadingThread, setLoadingThread] = useState(false)
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<InboxFilter>("all")
  const [filterOpen, setFilterOpen] = useState(false)
  const [markingRead, setMarkingRead] = useState(false)
  const [archiveTarget, setArchiveTarget] = useState<InboxTask | null>(null)
  const [archiveRestore, setArchiveRestore] = useState(false)
  const [archiveBusy, setArchiveBusy] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null); const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const filterMenuRef = useRef<HTMLDivElement>(null)
  const deepLinkHandled = useRef(false)
  const inboxReq = useRef(0)
  const [previewFile, setPreviewFile] = useState<ChatFile | null>(null)

  useEffect(() => {
    if (!previewFile) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewFile(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [previewFile])

  const loadInbox = useCallback(async (silent = false) => {
    const req = ++inboxReq.current
    try {
      if (!silent) setLoadingInbox(true)
      const res = await axios.get("/api/chat/inbox", {
        headers: authHeaders(),
        params: { filter, q: search.trim() || undefined },
      })
      if (req !== inboxReq.current) return
      if (res.data?.success) {
        setInbox(Array.isArray(res.data.data?.tasks) ? res.data.data.tasks : [])
        setTotalUnread(Number(res.data.data?.totalUnread || 0))
      }
    } catch (e: any) {
      if (req !== inboxReq.current) return
      if (!silent) setError(e.response?.data?.message || tx("Failed to load chat inbox"))
    } finally {
      if (req === inboxReq.current && !silent) setLoadingInbox(false)
    }
  }, [filter, search])

  const loadThread = useCallback(async (taskId: number, silent = false) => {
    try {
      if (!silent) setLoadingThread(true)
      const res = await axios.get("/api/chat", {
        headers: authHeaders(),
        params: { taskId },
      })
      if (res.data?.success) {
        const list = Array.isArray(res.data.data?.messages)
          ? res.data.data.messages
          : Array.isArray(res.data.data)
            ? res.data.data
            : []
        setMessages(list)
        void loadInbox(true)
      }
    } catch (e: any) {
      if (!silent) setError(e.response?.data?.message || tx("Failed to load conversation"))
    } finally {
      if (!silent) setLoadingThread(false)
    }
  }, [loadInbox])

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void loadInbox()
    }, search.trim() ? 220 : 0)
    return () => window.clearTimeout(handle)
  }, [loadInbox, search])

  useEffect(() => {
    if (!filterOpen) return
    const onDoc = (event: MouseEvent) => {
      if (!filterMenuRef.current?.contains(event.target as Node)) setFilterOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [filterOpen])

  // Deep-link from notifications: ?taskId=
  useEffect(() => {
    if (deepLinkHandled.current || loadingInbox || !inbox.length) return
    if (typeof window === "undefined") return
    const id = Number(new URLSearchParams(window.location.search).get("taskId") || 0)
    if (!id) return
    const task = inbox.find((t) => t.taskId === id)
    if (task && isChatEnabled(task)) {
      deepLinkHandled.current = true
      setActiveTaskId(task.taskId)
      setThreadTitle(task.title || `Task #${task.taskId}`)
      setActiveAssignees(task.assignees || [])
    } else if (task && !isChatEnabled(task)) {
      deepLinkHandled.current = true
      setError(tx("This job has no assigned cleaners — assign someone before chatting."))
    }
  }, [inbox, loadingInbox])

  useEffect(() => {
    if (activeTaskId) loadThread(activeTaskId)
  }, [activeTaskId, loadThread])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, activeTaskId])

  const { status: socketStatus } = useOpsRealtime((eventName, payload) => {
    if (eventName === "chat:message" || eventName === "notification:new") {
      const taskId = Number(payload?.taskId)
      if (activeTaskId && (!taskId || taskId === activeTaskId)) {
        loadThread(activeTaskId, true)
      }
      loadInbox(true)
    }
  })

  const filteredInbox = inbox

  const openThread = (task: InboxTask) => {
    if (!isChatEnabled(task)) {
      setError(tx("Assign a cleaner to this job before opening chat."))
      return
    }
    setActiveTaskId(task.taskId)
    setThreadTitle(task.title || `Task #${task.taskId}`)
    setActiveAssignees(task.assignees || [])
    setDraft("")
    setError("")
  }

  const sendMessage = async () => {
    const text = draft.trim()
    if (!text || !activeTaskId || sending) return
    const optimistic: ChatMessage = {
      id: -Date.now(),
      message: text,
      senderId: 0,
      createdAt: new Date().toISOString(),
      kind: "user",
      isMe: true,
      pending: true,
    }
    setMessages((prev) => [...prev, optimistic])
    setDraft("")
    setSending(true)
    try {
      const res = await axios.post(
        "/api/chat",
        { taskId: activeTaskId, message: text },
        { headers: authHeaders() }
      )
      if (res.data?.success) {
        const list = Array.isArray(res.data.data?.messages) ? res.data.data.messages : null
        if (list) setMessages(list)
        else await loadThread(activeTaskId, true)
        await loadInbox(true)
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id))
        setDraft(text)
        setError(res.data?.message || tx("Message not sent"))
      }
    } catch (e: any) {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id))
      setDraft(text)
      setError(e.response?.data?.message || tx("Message not sent"))
    } finally {
      setSending(false)
      inputRef.current?.focus()
    }
  }

  const sendFile = async (file: File) => {
    if (!activeTaskId || sending) return
    if (file.size > 10 * 1024 * 1024) {
      setError(tx("Files must be 10 MB or smaller"))
      return
    }
    const optimistic: ChatMessage = {
      id: -Date.now(),
      message: "",
      senderId: 0,
      createdAt: new Date().toISOString(),
      kind: "file",
      isMe: true,
      pending: true,
      file: { url: URL.createObjectURL(file), name: file.name, mimeType: file.type, size: file.size },
    }
    setMessages((prev) => [...prev, optimistic])
    setSending(true)
    try {
      const form = new FormData()
      form.append("taskId", String(activeTaskId))
      form.append("file", file)
      const res = await axios.post("/api/chat/file", form, { headers: authHeaders() })
      if (res.data?.success) {
        const list = Array.isArray(res.data.data?.messages) ? res.data.data.messages : null
        if (list) setMessages(list)
        else await loadThread(activeTaskId, true)
        await loadInbox(true)
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id))
        setError(res.data?.message || tx("File not sent"))
      }
    } catch (e: any) {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id))
      setError(e.response?.data?.message || tx("File not sent"))
    } finally {
      setSending(false)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const markAllRead = async () => {
    if (markingRead || totalUnread === 0) return
    setMarkingRead(true)
    try {
      await axios.post("/api/chat/read-all", {}, { headers: authHeaders() })
      await loadInbox(true)
      window.dispatchEvent(new CustomEvent("tidyflow:realtime", { detail: { eventName: "chat:message" } }))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Could not mark chats as read"))
    } finally {
      setMarkingRead(false)
    }
  }

  const confirmArchive = async () => {
    if (!archiveTarget || archiveBusy) return
    setArchiveBusy(true)
    try {
      const archived = !archiveRestore
      await axios.post(
        "/api/chat/archive",
        { taskId: archiveTarget.taskId, archived },
        { headers: authHeaders() }
      )
      if (activeTaskId === archiveTarget.taskId && archived) setActiveTaskId(null)
      setArchiveTarget(null)
      setArchiveRestore(false)
      await loadInbox(true)
      window.dispatchEvent(new CustomEvent("tidyflow:realtime", { detail: { eventName: "chat:message" } }))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Could not update this chat"))
    } finally {
      setArchiveBusy(false)
    }
  }

  return (
    <div className="flex h-[calc(100vh-7.5rem)] min-h-[560px] flex-col gap-4">
      <OpsPageHeader
        eyebrow={tx("Team communication")}
        title={tx("Task chat")}
        subtitle={tx("Job threads with assigned cleaners — live over websocket with mobile push")}
        actions={
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold ${
                socketStatus === "live"
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-500"
              }`}
            >
              {socketStatus === "live" ? <Wifi size={11} /> : <WifiOff size={11} />}
              {socketStatus === "live" ? tx("LIVE") : tx("OFFLINE")}
            </span>
            <button
              type="button"
              onClick={markAllRead}
              disabled={markingRead || totalUnread === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-navy-900 shadow-sm transition hover:border-amber-300 hover:bg-amber-50 disabled:opacity-40 dark:border-navy-800 dark:bg-navy-950 dark:text-white"
            >
              {markingRead ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={14} />}
              {tx("Mark all read")}
            </button>
            <OpsRefreshButton
              onClick={() => {
                loadInbox()
                if (activeTaskId) loadThread(activeTaskId)
              }}
              loading={loadingInbox || loadingThread}
            />
          </div>
        }
      />

      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      <div className="grid min-h-0 flex-1 overflow-hidden rounded-2xl border border-control-border bg-white shadow-sm dark:border-amber-900/40 dark:bg-control-darkCard lg:grid-cols-[340px_1fr]">
        <aside
          className={`flex min-h-0 flex-col border-control-border dark:border-navy-800 ${
            activeTaskId ? "hidden lg:flex lg:border-r" : "flex border-r-0 lg:border-r"
          }`}
        >
          <div className="border-b border-slate-100 px-4 py-3 dark:border-navy-800">
            <div className="mb-2.5 flex items-center justify-between">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">{tx("Inbox")}</p>
              {totalUnread > 0 && (
                <span className="rounded-full bg-rose-600 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                  {totalUnread}
                </span>
              )}
            </div>
            <div ref={filterMenuRef} className="relative">
              <div
                className={`flex h-11 items-center gap-2 rounded-2xl border px-3 shadow-sm transition ${
                  filter !== "all"
                    ? "border-amber-200 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/20"
                    : "border-slate-200 bg-slate-50 dark:border-navy-800 dark:bg-navy-950"
                } focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/25`}
              >
                <Search size={15} className="shrink-0 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tx("Search chats…")}
                  className="min-w-0 flex-1 bg-transparent py-2 text-sm text-navy-900 outline-none placeholder:text-slate-400 dark:text-white"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-white hover:text-navy-900"
                    aria-label={tx("Clear search")}
                  >
                    ×
                  </button>
                ) : null}
                <span className="h-5 w-px bg-slate-200 dark:bg-navy-800" />
                <button
                  type="button"
                  onClick={() => setFilterOpen((open) => !open)}
                  className={`relative inline-flex h-8 w-8 items-center justify-center rounded-xl transition ${
                    filter !== "all" || filterOpen
                      ? "bg-navy-900 text-amber-200"
                      : "bg-white text-navy-900 hover:bg-slate-100 dark:bg-navy-900 dark:text-amber-200"
                  }`}
                  aria-label={tx("Filter chats")}
                  aria-expanded={filterOpen}
                >
                  <SlidersHorizontal size={15} />
                  {filter !== "all" ? (
                    <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-400" />
                  ) : null}
                </button>
              </div>
              {filterOpen ? (
                <div className="absolute left-0 right-0 z-20 mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-navy-800 dark:bg-navy-950">
                  {([
                    ["all", tx("All chats")],
                    ["unread", tx("Unread")],
                    ["read", tx("Read")],
                    ["archived", tx("Archived")],
                  ] as Array<[InboxFilter, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setFilter(id)
                        setFilterOpen(false)
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${
                        filter === id
                          ? "bg-amber-50 text-navy-900 dark:bg-amber-950/30 dark:text-amber-100"
                          : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-navy-900"
                      }`}
                    >
                      <span>
                        {label}
                        {id === "unread" && totalUnread > 0 ? ` · ${totalUnread}` : ""}
                      </span>
                      {filter === id ? <Check size={15} className="text-navy-900 dark:text-amber-200" /> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {filter !== "all" ? (
              <div className="mt-2 flex items-center justify-between px-0.5">
                <p className="text-[11px] font-bold text-navy-900 dark:text-amber-100">
                  {filter === "unread" ? tx("Unread") : filter === "read" ? tx("Read") : tx("Archived")}
                </p>
                <button
                  type="button"
                  onClick={() => setFilter("all")}
                  className="text-[11px] font-bold text-amber-700 hover:text-amber-800"
                >
                  {tx("Clear")}
                </button>
              </div>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loadingInbox ? (
              <div className="flex items-center justify-center gap-2 py-16 text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span className="text-sm">{tx("Loading threads…")}</span>
              </div>
            ) : filteredInbox.length === 0 ? (
              <div className="px-4 py-10">
                <OpsEmpty
                  message={
                    filter === "archived"
                      ? tx("No archived chats")
                      : filter === "unread"
                        ? tx("No unread chats")
                        : search.trim()
                          ? tx("No chats match that search")
                          : tx("No active job threads yet — chats appear when tasks are assigned")
                  }
                />
              </div>
            ) : (
              <ul>
                {filteredInbox.map((task) => {
                  const active = activeTaskId === task.taskId
                  const enabled = isChatEnabled(task)
                  const assignees = task.assignees || []
                  const unread = enabled && (task.unreadCount || 0) > 0
                  return (
                    <li key={task.taskId} className="group relative">
                      <button
                        type="button"
                        disabled={!enabled && filter !== "archived"}
                        onClick={() => openThread(task)}
                        className={`flex w-full gap-3 border-b border-slate-50 px-4 py-3.5 pr-12 text-left transition-colors dark:border-navy-900 ${
                          !enabled && filter !== "archived"
                            ? "cursor-not-allowed opacity-55"
                            : active
                              ? "bg-amber-50/80 dark:bg-amber-950/20"
                              : unread
                                ? "bg-rose-50/40 hover:bg-rose-50/70 dark:bg-rose-950/10"
                                : "hover:bg-slate-50 dark:hover:bg-navy-950/50"
                        }`}
                      >
                        <AssigneeAvatarStack assignees={assignees} size="md" max={3} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className={`truncate text-sm text-navy-900 dark:text-white ${unread ? "font-extrabold" : "font-bold"}`}>
                              {task.title || `Task #${task.taskId}`}
                            </p>
                            {unread && (
                              <span className="shrink-0 rounded-full bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                {task.unreadCount}
                              </span>
                            )}
                          </div>
                          {!enabled ? (
                            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                              <UserX size={11} />{tx("Unassigned — chat disabled")}</p>
                          ) : (
                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                              {assignees.map((a) => a.name).join(", ")}
                            </p>
                          )}
                          {task.address ? (
                            <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-slate-400">
                              <MapPin size={11} className="shrink-0" />
                              {task.address}
                            </p>
                          ) : null}
                          <div className="mt-1.5 flex items-center gap-2">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusTone(
                                task.status
                              )}`}
                            >
                              {task.status || "open"}
                            </span>
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setArchiveRestore(filter === "archived")
                          setArchiveTarget(task)
                        }}
                        className="absolute right-2 top-3.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white hover:text-navy-900 dark:hover:bg-navy-900 dark:hover:text-white"
                        aria-label={filter === "archived" ? tx("Restore chat") : tx("Archive chat")}
                        title={filter === "archived" ? tx("Restore chat") : tx("Archive chat")}
                      >
                        {filter === "archived" ? <RotateCcw size={15} /> : <Archive size={15} />}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </aside>

        <section
          className={`relative flex min-h-0 flex-col ${
            activeTaskId ? "flex" : "hidden lg:flex"
          }`}
        >
          {!activeTaskId ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-navy-900 text-amber-300 shadow-lg">
                <MessageCircle size={28} />
              </div>
              <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">{tx("Select an assigned job")}</h2>
              <p className="max-w-sm text-sm text-slate-500">{tx("Only jobs with cleaners assigned can be opened. Unassigned threads stay visible but disabled.")}</p>
            </div>
          ) : (
            <>
              <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-navy-800">
                <button
                  type="button"
                  onClick={() => setActiveTaskId(null)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 lg:hidden dark:border-navy-800"
                  aria-label={tx("Back to inbox")}
                >
                  <ArrowLeft size={16} />
                </button>
                <AssigneeAvatarStack assignees={activeAssignees} size="lg" max={4} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-navy-900 dark:text-white">
                    {threadTitle}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    {activeAssignees.length
                      ? activeAssignees.map((a) => a.name).join(" · ")
                      : tx("No assignees")}
                    <span className="font-mono text-slate-400"> · TASK #{activeTaskId}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const task = inbox.find((t) => t.taskId === activeTaskId)
                    setArchiveRestore(false)
                    if (task) setArchiveTarget(task)
                    else setArchiveTarget({ taskId: activeTaskId, title: threadTitle })
                  }}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:border-amber-300 hover:bg-amber-50 hover:text-navy-900 dark:border-navy-800"
                  aria-label={tx("Archive chat")}
                  title={tx("Archive chat")}
                >
                  <Archive size={15} />
                </button>
              </header>

              <div className="relative min-h-0 flex-1 overflow-y-auto bg-[linear-gradient(180deg,#F8FAFC_0%,#FFFFFF_40%)] px-4 py-4 dark:bg-none dark:bg-navy-950/30">
                {loadingThread ? (
                  <div className="flex items-center justify-center gap-2 py-20 text-slate-400">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span className="text-sm">{tx("Loading messages…")}</span>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <p className="text-sm font-semibold text-slate-500">{tx("No messages yet")}</p>
                    <p className="mt-1 text-xs text-slate-400">{tx("Say hello — the team gets a push on mobile and a live update here.")}</p>
                  </div>
                ) : (
                  <div className="mx-auto flex max-w-3xl flex-col gap-3">
                    {messages.map((msg) => {
                      const mine = !!msg.isMe
                      const name = senderName(msg)
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${mine ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`flex max-w-[85%] gap-2 ${mine ? "flex-row-reverse" : "flex-row"}`}
                          >
                            {!mine && (
                              <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900 text-[10px] font-bold text-amber-300">
                                {initials(name)}
                              </div>
                            )}
                            <div>
                              {!mine && (
                                <p className="mb-1 px-1 text-[11px] font-semibold text-slate-500">
                                  {name}
                                </p>
                              )}
                              {msg.answeredBy?.name ? (
                                <p className="mb-1 rounded-lg bg-sky-50 px-2 py-1 text-[10px] font-semibold text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                                  Answered by {msg.answeredBy.name}
                                </p>
                              ) : null}
                              <div
                                className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm ${
                                  mine
                                    ? "rounded-br-md bg-navy-900 text-white"
                                    : "rounded-bl-md border border-slate-200 bg-white text-navy-900 dark:border-navy-800 dark:bg-navy-900 dark:text-slate-100"
                                } ${msg.pending ? "opacity-60" : ""}`}
                              >
                                {msg.kind === "voice" && msg.voice?.url ? (
                                  <audio controls src={msg.voice.url} className="max-w-full" />
                                ) : msg.kind === "file" && msg.file?.url ? (
                                  isImageFile(msg.file) ? (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewFile(msg.file!)}
                                      className="group relative block overflow-hidden rounded-xl"
                                    >
                                      <img
                                        src={msg.file.url}
                                        alt={msg.file.name}
                                        className="max-h-56 max-w-full rounded-xl object-cover"
                                      />
                                      <span className="absolute bottom-2 right-2 rounded-full bg-navy-950/70 px-2 py-1 text-[10px] font-bold text-white opacity-0 transition group-hover:opacity-100">
                                        {tx("View photo")}
                                      </span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewFile(msg.file!)}
                                      className={`flex min-w-[210px] items-center gap-3 rounded-xl px-1 py-0.5 text-left ${
                                        mine ? "text-white" : "text-navy-900"
                                      }`}
                                    >
                                      <span
                                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                          mine ? "bg-white/15 text-white" : "bg-slate-100 text-navy-900"
                                        }`}
                                      >
                                        <FileKindIcon kind={chatFileKind(msg.file)} />
                                      </span>
                                      <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-bold">{msg.file.name}</span>
                                        <span className={`block text-[11px] font-semibold ${mine ? "text-white/70" : "text-slate-500"}`}>
                                          {fileKindLabel(chatFileKind(msg.file))}
                                          {formatBytes(msg.file.size) ? ` · ${formatBytes(msg.file.size)}` : ""}
                                          {` · ${tx("Tap to open")}`}
                                        </span>
                                      </span>
                                    </button>
                                  )
                                ) : (
                                  <p className="whitespace-pre-wrap break-words">{msg.message}</p>
                                )}
                              </div>
                              <p
                                className={`mt-1 px-1 font-mono text-[10px] text-slate-400 ${
                                  mine ? "text-right" : "text-left"
                                }`}
                              >
                                {formatTime(msg.createdAt)}
                                {msg.pending ? " · sending" : ""}
                              </p>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                    <div ref={bottomRef} />
                  </div>
                )}
              </div>

              <footer className="border-t border-slate-100 bg-white p-3 dark:border-navy-800 dark:bg-control-darkCard">
                <div className="mx-auto flex max-w-3xl items-end gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ""
                      if (file) void sendFile(file)
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-navy-900 shadow-sm hover:bg-slate-50 disabled:opacity-40 dark:border-navy-800 dark:bg-navy-950 dark:text-white"
                    aria-label={tx("Attach file")}
                  >
                    <Paperclip size={18} />
                  </button>
                  <textarea
                    ref={inputRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onKeyDown}
                    rows={1}
                    placeholder={tx("Write a message… (Enter to send)")}
                    className="max-h-32 min-h-[44px] flex-1 resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none ring-amber-500/30 placeholder:text-slate-400 focus:border-amber-500 focus:ring-2 dark:border-navy-800 dark:bg-navy-950"
                  />
                  <button
                    type="button"
                    onClick={sendMessage}
                    disabled={sending || !draft.trim()}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-40"
                    aria-label={tx("Send")}
                  >
                    {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                  </button>
                </div>
              </footer>
            </>
          )}
        </section>
      </div>

      {previewFile ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/80 px-4 py-6"
          onClick={() => setPreviewFile(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-navy-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-navy-800">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold text-navy-900 dark:text-white">{previewFile.name}</p>
                <p className="text-[11px] font-semibold text-slate-500">
                  {isImageFile(previewFile) ? tx("Photo") : fileKindLabel(chatFileKind(previewFile))}
                  {formatBytes(previewFile.size) ? ` · ${formatBytes(previewFile.size)}` : ""}
                </p>
              </div>
              <a
                href={previewFile.url}
                download={previewFile.name}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-navy-800 dark:text-slate-300"
                aria-label={tx("Download")}
              >
                <Download size={16} />
              </a>
              <button
                type="button"
                onClick={() => setPreviewFile(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-navy-800 dark:text-slate-300"
                aria-label={tx("Close")}
              >
                <X size={16} />
              </button>
            </div>
            <div className="min-h-[60vh] flex-1 bg-slate-950">
              {isImageFile(previewFile) ? (
                <div className="flex h-[70vh] items-center justify-center p-4">
                  <img src={previewFile.url} alt={previewFile.name} className="max-h-full max-w-full object-contain" />
                </div>
              ) : filePreviewSrc(previewFile) ? (
                <iframe
                  title={previewFile.name}
                  src={filePreviewSrc(previewFile)}
                  className="h-[70vh] w-full bg-white"
                />
              ) : (
                <div className="flex h-[50vh] flex-col items-center justify-center gap-3 px-6 text-center">
                  <FileKindIcon kind={chatFileKind(previewFile)} className="text-white" />
                  <p className="text-sm font-semibold text-white">{tx("Preview is not available for this file.")}</p>
                  <a
                    href={previewFile.url}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-navy-950"
                  >
                    {tx("Download")}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {archiveTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/45 px-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-navy-800 dark:bg-control-darkCard">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-navy-900 text-amber-300">
              {archiveRestore ? <Inbox size={18} /> : <Archive size={18} />}
            </div>
            <h3 className="text-base font-extrabold text-navy-900 dark:text-white">
              {archiveRestore ? tx("Restore this chat?") : tx("Remove this chat from your inbox?")}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              {archiveRestore
                ? tx("This conversation will return to your inbox. Other people on the job keep their own copy.")
                : tx("This only archives the chat for you. Cleaners and managers on this job will still see the full conversation.")}
            </p>
            <p className="mt-3 truncate rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold text-navy-900 dark:bg-navy-950 dark:text-white">
              {archiveTarget.title || `Task #${archiveTarget.taskId}`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setArchiveTarget(null)
                  setArchiveRestore(false)
                }}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-navy-800 dark:text-slate-300"
              >
                {tx("Cancel")}
              </button>
              <button
                type="button"
                onClick={confirmArchive}
                disabled={archiveBusy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {archiveBusy ? <Loader2 size={14} className="animate-spin" /> : null}
                {archiveRestore ? tx("Restore") : tx("Archive for me")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
