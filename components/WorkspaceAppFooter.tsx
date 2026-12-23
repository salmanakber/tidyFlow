"use client"

import type { ReactNode } from "react"
import { getAndroidPlayStoreUrl, getIosAppStoreUrl } from "@/lib/app-store-links"
import { getMacDmgUrl, getWindowsExeUrl } from "@/lib/desktop-deep-link"
import { tx, useTx } from "@/i18n/useTx"

function AppleGlyph() {
  return (
    <svg width="16" height="19" viewBox="0 0 18 22" fill="currentColor" aria-hidden>
      <path d="M14.7 11.6c0-2.5 2-3.7 2.1-3.8-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.6.9-.8 0-1.9-.9-3.2-.8-1.6 0-3.1 1-3.9 2.5-1.7 2.9-.4 7.2 1.2 9.6.8 1.1 1.7 2.4 3 2.4 1.2 0 1.6-.8 3.1-.8s1.8.8 3.2.8c1.3 0 2.1-1.1 2.9-2.3.9-1.3 1.3-2.6 1.3-2.6s-2.5-1-2.6-3.9zM12.4 3.8c.7-.8 1.1-2 1-3.1-1 .1-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.5 2.9-1.4z" />
    </svg>
  )
}

function PlayGlyph() {
  return (
    <svg width="15" height="17" viewBox="0 0 18 20" aria-hidden>
      <path fill="#34A853" d="M.8 1.2v17.6L10.2 10 .8 1.2z" />
      <path fill="#FBBC04" d="M13.1 7.1 3.3.4.8 1.2 10.2 10l2.9-2.9z" />
      <path fill="#4285F4" d="M.8 18.8 10.2 10l2.9 2.9-7.1 6.7-5.2-.8z" />
      <path fill="#EA4335" d="M17.2 8.8c.5.4.8 1 .8 1.7s-.3 1.3-.8 1.7l-4.1 2.4-2.9-2.9 2.9-2.9 4.1 0z" />
    </svg>
  )
}

function MacGlyph() {
  return (
    <svg width="18" height="16" viewBox="0 0 24 20" fill="currentColor" aria-hidden>
      <path d="M4 3.5h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-5.2l1.1 2.2H18a.75.75 0 0 1 0 1.5H6a.75.75 0 0 1 0-1.5h2.1L9.2 15.5H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Zm0 1.5a.5.5 0 0 0-.5.5v7c0 .28.22.5.5.5h16a.5.5 0 0 0 .5-.5v-7a.5.5 0 0 0-.5-.5H4Z" />
    </svg>
  )
}

function WindowsGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M3 5.5 11 4.3v7.2H3V5.5Zm9-.9 9-1.3v9.4h-9V4.6ZM3 13.5h8V20.7L3 19.5v-6Zm9 0h9v8.6l-9-1.3v-7.3Z" />
    </svg>
  )
}

function StoreChip({
  href,
  kicker,
  title,
  icon,
}: {
  href: string
  kicker: string
  title: string
  icon: ReactNode
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="group inline-flex items-center gap-2.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2.5 text-white backdrop-blur transition hover:border-amber-400/40 hover:bg-white/12"
    >
      {icon}
      <span className="text-left leading-tight">
        <span className="block text-[9px] font-medium text-white/55">{kicker}</span>
        <span className="block text-[13px] font-bold tracking-tight">{title}</span>
      </span>
    </a>
  )
}

/**
 * Footer strip for authenticated workspace shells — mobile + desktop downloads.
 */
export default function WorkspaceAppFooter() {
  const tx = useTx()
  const ios = getIosAppStoreUrl()
  const android = getAndroidPlayStoreUrl()
  const mac = getMacDmgUrl()
  const win = getWindowsExeUrl()

  return (
    <footer className="mt-8 border-t border-navy-900/8 pt-5 pb-2 dark:border-navy-800">
      <div className="relative overflow-hidden rounded-2xl border border-navy-900/10 bg-gradient-to-br from-navy-950 via-[#0f2740] to-navy-900 px-4 py-4 sm:px-5 sm:py-5">
        <div
          className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full opacity-40 blur-2xl"
          style={{ background: "radial-gradient(circle, rgba(217,119,6,0.45), transparent 70%)" }}
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/logot-transparent.png"
              alt=""
              className="mt-0.5 h-10 w-10 shrink-0 rounded-xl object-contain ring-1 ring-white/15"
            />
            <div className="min-w-0">
              <p className="text-[10px] font-bold tracking-[0.16em] text-amber-400 uppercase">
                {tx("Get TidyFlow")}
              </p>
              <p className="mt-0.5 text-sm font-semibold text-white">
                {tx("Mobile apps + desktop for Mac & Windows")}
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-white/50">
                {tx("Same login as this dashboard")}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 sm:justify-end">
            <StoreChip href={ios} kicker={tx("Download on the")} title={tx("App Store")} icon={<AppleGlyph />} />
            <StoreChip href={android} kicker={tx("Get it on")} title={tx("Google Play")} icon={<PlayGlyph />} />
            <StoreChip href={mac} kicker={tx("Desktop for")} title={tx("Mac")} icon={<MacGlyph />} />
            <StoreChip href={win} kicker={tx("Desktop for")} title={tx("Windows")} icon={<WindowsGlyph />} />
          </div>
        </div>
      </div>
    </footer>
  )
}
