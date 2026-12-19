"use client"

export default function MeetingPerson({
  id,
  name,
  role,
  avatarUrl,
  palette,
  gender,
  speaking,
  host,
  size = "tile",
}: {
  id: string
  name: string
  role?: string
  avatarUrl?: string | null
  palette?: [string, string, string]
  gender?: "male" | "female"
  speaking?: boolean
  host?: boolean
  size?: "tile" | "stage"
}) {
  const colors = palette || ["#0EA880", "#34D399", "#38BDF8"]
  const male = gender === "male"
  const clipId = `face-${id.replace(/[^a-zA-Z0-9_-]/g, "")}-${size}`
  const skin = host ? "#F6D7B0" : "#F3D2B3"
  const hair = host ? "#3F2A1D" : male ? "#1F2937" : "#7C2D12"
  const shirt = host ? "#F59E0B" : colors[0]
  const accent = host ? "#FBBF24" : colors[1]

  return (
    <div className={`tfw-person ${speaking ? "speaking" : ""} ${size === "stage" ? "stage" : ""} ${host ? "host" : ""}`}>
      <div className="tfw-person-ring">
        <svg viewBox="0 0 180 210" className="tfw-person-body" aria-hidden>
          <ellipse cx="90" cy="196" rx="52" ry="8" fill="#0007" />
          <g className="tfw-person-figure">
            <path
              d={male ? "M42 196 C46 132 58 116 90 116 C122 116 134 132 138 196 Z" : "M48 196 C52 136 62 120 90 120 C118 120 128 136 132 196 Z"}
              fill={shirt}
            />
            <path d="M64 124 C70 110 80 104 90 104 C100 104 110 110 116 124" fill={accent} />
            <rect x="82" y="96" width="16" height="16" rx="6" fill={skin} />
            <circle cx="90" cy="72" r="36" fill={skin} />
            {avatarUrl ? (
              <>
                <clipPath id={clipId}>
                  <circle cx="90" cy="72" r="34" />
                </clipPath>
                <image href={avatarUrl} x="56" y="38" width="68" height="68" clipPath={`url(#${clipId})`} preserveAspectRatio="xMidYMid slice" />
              </>
            ) : (
              <>
                <path
                  d={male ? "M56 62 Q90 34 124 62 Q118 48 90 46 Q62 48 56 62" : "M54 66 Q90 28 126 66 Q112 46 90 42 Q68 46 54 66"}
                  fill={hair}
                />
                <circle cx="78" cy="72" r="3.4" fill="#1F2937" />
                <circle cx="102" cy="72" r="3.4" fill="#1F2937" />
                <ellipse className="tfw-person-mouth" cx="90" cy="90" rx="7" ry="2.4" fill="#9A3412" />
              </>
            )}
          </g>
        </svg>
      </div>
      <div className="tfw-person-meta">
        <b>{name}</b>
        <span>{speaking ? "Speaking" : role || (host ? "Host" : "")}</span>
      </div>
    </div>
  )
}
