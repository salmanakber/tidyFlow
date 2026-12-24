"use client"

import { useEffect, useState } from "react"

export default function AgentPortrait({
  name,
  avatarUrl,
  palette,
  className = "",
}: {
  name: string
  avatarUrl?: string | null
  palette?: [string, string, string] | string[]
  className?: string
}) {
  const colors = palette && palette.length >= 3 ? palette : ["#0EA880", "#34D399", "#38BDF8"]
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [avatarUrl])
  if (avatarUrl && !failed) {
    return <img src={avatarUrl} alt="" className={`h-full w-full object-cover ${className}`} onError={() => setFailed(true)} />
  }
  return (
    <div
      className={`grid h-full w-full place-items-center font-extrabold text-white ${className}`}
      style={{ background: `linear-gradient(135deg, ${colors[2]}, ${colors[0]})` }}
    >
      {(name || "?").slice(0, 1).toUpperCase()}
    </div>
  )
}
