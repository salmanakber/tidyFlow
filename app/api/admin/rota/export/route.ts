import { type NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { mondayDateFromIso } from "@/lib/rota-week"

function resolveCompanyId(
  role: UserRole,
  tokenCompanyId: number | null | undefined,
  companyIdParam: string | number | null | undefined
): number | null {
  if (role === UserRole.SUPER_ADMIN || role === UserRole.OWNER || role === UserRole.DEVELOPER) {
    if (companyIdParam != null && companyIdParam !== "") return Number(companyIdParam)
    return tokenCompanyId || null
  }
  return tokenCompanyId || null
}

function icsEscape(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n")
}

function toIcsDate(d: Date) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
}

// GET /api/admin/rota/export?weekStart&format=ics|print&companyId
export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const { tokenUser } = auth
  const role = tokenUser.role as UserRole
  if (
    role !== UserRole.SUPER_ADMIN &&
    role !== UserRole.OWNER &&
    role !== UserRole.DEVELOPER &&
    role !== UserRole.COMPANY_ADMIN &&
    role !== UserRole.MANAGER
  ) {
    return NextResponse.json({ success: false, message: "Not authorized" }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const weekStartParam = searchParams.get("weekStart")
  const format = (searchParams.get("format") || "ics").toLowerCase()
  if (!weekStartParam) {
    return NextResponse.json({ success: false, message: "weekStart required" }, { status: 400 })
  }

  const companyId = resolveCompanyId(role, tokenUser.companyId, searchParams.get("companyId"))
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company ID required" }, { status: 400 })
  }

  const weekStart = mondayDateFromIso(weekStartParam)
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekEnd.getDate() + 6)
  weekEnd.setHours(23, 59, 59, 999)

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true },
  })

  const tasks = await prisma.task.findMany({
    where: {
      companyId,
      scheduledDate: { gte: weekStart, lte: weekEnd },
    },
    include: {
      property: { select: { address: true } },
      assignedUser: { select: { firstName: true, lastName: true, email: true } },
      taskAssignments: {
        include: {
          user: { select: { firstName: true, lastName: true, email: true } },
        },
      },
    },
    orderBy: { scheduledDate: "asc" },
  })

  const assigneeLabel = (t: (typeof tasks)[0]) => {
    const names = t.taskAssignments.length
      ? t.taskAssignments.map((a) => {
          const n = [a.user.firstName, a.user.lastName].filter(Boolean).join(" ")
          return n || a.user.email
        })
      : t.assignedUser
        ? [
            [t.assignedUser.firstName, t.assignedUser.lastName].filter(Boolean).join(" ") ||
              t.assignedUser.email,
          ]
        : ["Unassigned"]
    return names.join(", ")
  }

  if (format === "print") {
    const rows = tasks
      .map((t) => {
        const when = t.scheduledDate
          ? t.scheduledDate.toLocaleString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })
          : "—"
        return `<tr>
          <td>${when}</td>
          <td>#${t.id} ${escapeHtml(t.title)}</td>
          <td>${escapeHtml(t.property?.address || "—")}</td>
          <td>${escapeHtml(assigneeLabel(t))}</td>
          <td>${escapeHtml(t.status)}</td>
        </tr>`
      })
      .join("\n")

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>Rota ${weekStartParam}</title>
<style>
  body{font-family:ui-sans-serif,system-ui,sans-serif;padding:24px;color:#0f172a}
  h1{font-size:20px;margin:0 0 4px}
  p{color:#64748b;margin:0 0 16px;font-size:13px}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th,td{border:1px solid #e2e8f0;padding:8px;text-align:left}
  th{background:#0f172a;color:#fff}
  @media print{button{display:none}}
</style></head>
<body>
<button onclick="window.print()" style="margin-bottom:12px;padding:8px 12px;cursor:pointer">Print</button>
<h1>${escapeHtml(company?.name || "Company")} — Week rota</h1>
<p>Week of ${weekStart.toISOString().split("T")[0]} · ${tasks.length} jobs</p>
<table>
<thead><tr><th>When</th><th>Job</th><th>Property</th><th>Assignees</th><th>Status</th></tr></thead>
<tbody>${rows || '<tr><td colspan="5">No jobs</td></tr>'}</tbody>
</table>
<script>window.onload=function(){setTimeout(function(){window.print()},400)}</script>
</body></html>`

    return new NextResponse(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
      },
    })
  }

  // ICS
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MayaOps//Enterprise Rota//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${icsEscape((company?.name || "Rota") + " week " + weekStartParam)}`,
  ]

  for (const t of tasks) {
    if (!t.scheduledDate) continue
    const start = new Date(t.scheduledDate)
    const end = new Date(start.getTime() + (t.estimatedDurationMinutes || 120) * 60_000)
    const summary = `#${t.id} ${t.title}`
    const location = t.property?.address || ""
    const description = `Assignees: ${assigneeLabel(t)}\\nStatus: ${t.status}`
    lines.push(
      "BEGIN:VEVENT",
      `UID:rota-task-${t.id}@mayaops`,
      `DTSTAMP:${toIcsDate(new Date())}`,
      `DTSTART:${toIcsDate(start)}`,
      `DTEND:${toIcsDate(end)}`,
      `SUMMARY:${icsEscape(summary)}`,
      `LOCATION:${icsEscape(location)}`,
      `DESCRIPTION:${icsEscape(description)}`,
      "END:VEVENT"
    )
  }
  lines.push("END:VCALENDAR")

  const ics = lines.join("\r\n")
  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="rota-${weekStartParam}.ics"`,
    },
  })
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
