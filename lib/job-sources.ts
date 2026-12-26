import { getCompanySheetConnection } from "@/lib/google-sheets"

export type JobSourceFields = {
  uniqueIdentifier?: string | null
  googleCalendarEventId?: string | null
  sheetLinked?: boolean
  sheetUrl?: string | null
  airbnbLinked?: boolean
  vacationCalendarLinked?: boolean
  guestyLinked?: boolean
  calendarSource?: "airbnb" | "vacation_rental" | "guesty" | null
}

export function jobSourceFromIdentifier(uniqueIdentifier?: string | null) {
  const id = String(uniqueIdentifier || "")
  if (id.startsWith("airbnb:")) return "airbnb" as const
  if (id.startsWith("vrcal:")) return "vacation_rental" as const
  if (id.startsWith("guesty:")) return "guesty" as const
  return null
}

export async function attachJobSources<T extends { uniqueIdentifier?: string | null; googleCalendarEventId?: string | null; companyId?: number }>(
  companyId: number,
  tasks: T[]
): Promise<Array<T & JobSourceFields>> {
  const sheet = await getCompanySheetConnection(companyId).catch(() => null)
  const sheetUrl = sheet?.spreadsheetUrl || null
  return tasks.map((task) => {
    const calendarSource = jobSourceFromIdentifier(task.uniqueIdentifier)
    const sheetLinked = Boolean(task.uniqueIdentifier && sheetUrl && !calendarSource)
    return {
      ...task,
      sheetLinked,
      sheetUrl: sheetLinked ? sheetUrl : null,
      airbnbLinked: calendarSource === "airbnb",
      vacationCalendarLinked: calendarSource === "vacation_rental",
      guestyLinked: calendarSource === "guesty",
      calendarSource,
    }
  })
}
