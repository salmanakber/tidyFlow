import { tx } from "@/i18n/useTx"

type BriefingLike = {
  narrative?: string | null
  summary?: Record<string, unknown> | null
} | null

type AttentionLike = {
  kind?: string | null
  title?: string | null
  body?: string | null
  entityId?: number | null
}

function langCode(language?: string | null) {
  return String(language || "")
    .toLowerCase()
    .split("-")[0]
}

function num(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/** Rebuild cached English briefings from stats when the UI is not English. */
export function localizeBriefingNarrative(briefing: BriefingLike, language?: string | null): string {
  const narrative = String(briefing?.narrative || "")
  const summary = briefing?.summary
  const lang = langCode(language)
  if (!summary || !lang || lang === "en") return narrative
  if (summary.jobsToday == null && summary.completed == null && summary.late == null) return narrative
  return [
    tx("Today has {{jobs}} jobs: {{done}} done, {{progress}} in progress.", {
      jobs: num(summary.jobsToday),
      done: num(summary.completed),
      progress: num(summary.inProgress),
    }),
    tx("{{late}} look late and {{unassigned}} are still unassigned.", {
      late: num(summary.late),
      unassigned: num(summary.unassigned),
    }),
    tx("{{photos}} finished jobs are missing photos, {{issues}} issues are open, and {{supplies}} supplies are low.", {
      photos: num(summary.missingPhotos),
      issues: num(summary.openIssues),
      supplies: num(summary.lowSupplies),
    }),
  ].join(" ")
}

function match(re: RegExp, text: string) {
  const m = text.match(re)
  return m ? m.slice(1) : null
}

/** Translate known stored attention templates. Unknown AI copy falls back to tx(). */
export function localizeAttentionCopy(item: AttentionLike): { title: string; body: string } {
  const title = String(item.title || "")
  const body = String(item.body || "")
  const kind = String(item.kind || "")

  if (kind === "overdue_invoice" || /^Invoice .+ is overdue$/.test(title)) {
    const number = match(/^Invoice (.+) is overdue$/, title)?.[0] || ""
    const owed = match(/^(.+) still owes (.+) on invoice (.+)\.$/, body)
    return {
      title: number ? tx("Invoice {{number}} is overdue", { number }) : tx(title),
      body: owed
        ? tx("{{name}} still owes {{amount}} on invoice {{number}}.", {
            name: owed[0],
            amount: owed[1],
            number: owed[2],
          })
        : tx(body),
    }
  }

  if (kind === "staffing_gap" || title === "Today looks short-staffed") {
    const counts = match(/^(\d+) jobs are scheduled today and (\d+) cleaners are active\.$/, body)
    return {
      title: tx("Today looks short-staffed"),
      body: counts
        ? tx("{{jobs}} jobs are scheduled today and {{cleaners}} cleaners are active.", {
            jobs: counts[0],
            cleaners: counts[1],
          })
        : tx(body),
    }
  }

  if (kind === "insight_pressure" || title === "Several high-priority items are still open") {
    const count = match(/^(\d+) high-priority attention items are open across the company\.$/, body)?.[0]
    return {
      title: tx("Several high-priority items are still open"),
      body: count
        ? tx("{{count}} high-priority attention items are open across the company.", { count })
        : tx(body),
    }
  }

  if (kind === "late_clock_in" || title.startsWith("Cleaner has not started ")) {
    const job = title.replace(/^Cleaner has not started /, "")
    const late = match(/^Job (\d+) started more than (\d+) minutes ago and nobody has clocked in\.$/, body)
    return {
      title: tx("Cleaner has not started {{title}}", { title: job }),
      body: late
        ? tx("Job {{id}} started more than {{minutes}} minutes ago and nobody has clocked in.", {
            id: late[0],
            minutes: late[1],
          })
        : tx(body),
    }
  }

  if (kind === "overdue_job" || / is past its end time$/.test(title)) {
    const job = title.replace(/ is past its end time$/, "")
    const overdue = match(/^Job (\d+) is still (.+) after the expected finish\.$/, body)
    return {
      title: tx("{{title}} is past its end time", { title: job }),
      body: overdue
        ? tx("Job {{id}} is still {{status}} after the expected finish.", {
            id: overdue[0],
            status: tx(overdue[1]),
          })
        : tx(body),
    }
  }

  if (kind === "missing_photos" || / has no completion photos$/.test(title)) {
    const job = title.replace(/ has no completion photos$/, "")
    const photos = match(/^Job (\d+) is (.+) with no photos attached\.$/, body)
    return {
      title: tx("{{title}} has no completion photos", { title: job }),
      body: photos
        ? tx("Job {{id}} is {{status}} with no photos attached.", {
            id: photos[0],
            status: tx(photos[1]),
          })
        : tx(body),
    }
  }

  if (kind === "unassigned_soon" || / is unassigned$/.test(title)) {
    const job = title.replace(/ is unassigned$/, "")
    const id = match(/^Job (\d+) has no cleaner\.$/, body)?.[0]
    return {
      title: tx("{{title}} is unassigned", { title: job }),
      body: id ? tx("Job {{id}} has no cleaner.", { id }) : tx(body),
    }
  }

  if (kind === "low_supply" || / is low$/.test(title)) {
    const name = title.replace(/ is low$/, "")
    const stock = match(/^(.+) is at (.+) \(min (.+)\)\.$/, body)
    return {
      title: tx("{{name}} is low", { name }),
      body: stock
        ? tx("{{name}} is at {{stock}} (min {{min}}).", {
            name: stock[0],
            stock: stock[1],
            min: stock[2],
          })
        : tx(body),
    }
  }

  if (kind === "new_complaint" || title === "Open complaint needs review") {
    const id = match(/^Issue (\d+) is still open\.$/, body)?.[0]
    return {
      title: tx("Open complaint needs review"),
      body: id ? tx("Issue {{id}} is still open.", { id }) : tx(body),
    }
  }

  if (kind === "pending_booking" || title.startsWith("New booking from ")) {
    const name = title.replace(/^New booking from /, "")
    const id = match(/^Live booking (\d+) is waiting for review\.$/, body)?.[0]
    return {
      title: tx("New booking from {{name}}", { name }),
      body: id ? tx("Live booking {{id}} is waiting for review.", { id }) : tx(body),
    }
  }

  if (title === "No cleaner is free for this job") {
    return {
      title: tx("No cleaner is free for this job"),
      body: tx(body || "No suitable cleaner is free, so the job was left unassigned."),
    }
  }

  return { title: tx(title), body: tx(body) }
}

export function localizeInsightCopy(title: string, message: string): { title: string; body: string } {
  const heading = String(title || "")
  const body = String(message || "")

  if (heading === "Training Opportunity" || /cleaner\(s\) below quality threshold/.test(body)) {
    const count = body.match(/^(\d+) cleaner\(s\) below quality threshold/)?.[1]
    return {
      title: tx("Training Opportunity"),
      body: count
        ? tx("{{count}} cleaner(s) below quality threshold. Consider training or reduced assignments.", { count })
        : tx(body),
    }
  }

  if (heading === "Top Performers Identified" || /cleaner\(s\) exceeding 85% quality score/.test(body)) {
    const count = body.match(/^(\d+) cleaner\(s\) exceeding 85% quality score/)?.[1]
    return {
      title: tx("Top Performers Identified"),
      body: count
        ? tx("{{count}} cleaner(s) exceeding 85% quality score. Consider assigning high-value clients.", { count })
        : tx(body),
    }
  }

  if (heading === "Client Satisfaction Risk" || /low ratings/.test(body)) {
    const match = body.match(/^(\d+) low ratings .* Average rating: ([0-9.]+)\/5\.$/)
    return {
      title: tx("Client Satisfaction Risk"),
      body: match
        ? tx("{{count}} low ratings (≤2 stars) in the last 30 days. Average rating: {{rating}}/5.", {
            count: match[1],
            rating: match[2],
          })
        : tx(body),
    }
  }

  if (heading === "Low Supply Alert" || / is at .+ \(min: /.test(body)) {
    const match = body.match(/^(.+) is at (.+) (.+) \(min: (.+)\)\.$/)
    return {
      title: tx("Low Supply Alert"),
      body: match
        ? tx("{{name}} is at {{stock}} {{unit}} (min: {{min}}).", {
            name: match[1],
            stock: match[2],
            unit: match[3],
            min: match[4],
          })
        : tx(body),
    }
  }

  if (heading === "Supply Forecast") {
    return { title: tx("Supply Forecast"), body: tx(body) }
  }

  if (heading === "Task Status Distribution") {
    return { title: tx("Task Status Distribution"), body: tx(body) }
  }

  return { title: tx(heading), body: tx(body) }
}

export function localizeSignal(signal: string) {
  const key = String(signal || "").toLowerCase()
  if (key === "live") return tx("Live")
  if (key === "stale") return tx("Stale")
  if (key === "offline") return tx("Offline")
  if (key === "unknown") return tx("Unknown")
  return tx(signal)
}
