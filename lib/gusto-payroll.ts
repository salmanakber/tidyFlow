import prisma from "@/lib/prisma"
import { isIntegrationConnected, getIntegrationSecrets, mergeIntegrationSecrets } from "@/lib/company-integrations"
import { ensureGustoAccessToken, readGustoCompanyUuid } from "@/lib/gusto"
import { resolveGustoApiBase } from "@/lib/integration-oauth"

const GUSTO_VERSION = "2026-12-01"

type GustoEmployee = {
  uuid?: string
  email?: string
  first_name?: string
  last_name?: string
}

type GustoPayroll = {
  uuid?: string
  payroll_uuid?: string
  start_date?: string
  end_date?: string
  processed?: boolean
  off_cycle?: boolean
  version?: string
  employee_compensations?: GustoCompensation[]
}

type GustoCompensation = {
  employee_uuid?: string
  excluded?: boolean
  hourly_compensations?: Array<{ name?: string; hours?: string; job_uuid?: string }>
  fixed_compensations?: Array<{ name?: string; amount?: string; job_uuid?: string }>
}

function ymd(value: Date) {
  return value.toISOString().slice(0, 10)
}

function money(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) ? n.toFixed(2) : "0.00"
}

function hours(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) ? n.toFixed(3) : "0.000"
}

async function gustoBases() {
  const primary = await resolveGustoApiBase()
  return [...new Set([primary, "https://api.gusto.com", "https://api.gusto-demo.com"])]
}

async function gustoRequest<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  let last = "Gusto request failed"
  for (const base of await gustoBases()) {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Gusto-API-Version": GUSTO_VERSION,
        ...(init?.headers || {}),
      },
      signal: AbortSignal.timeout(20000),
    })
    const text = await res.text()
    let json: any = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = null
    }
    if (res.ok) return (json ?? {}) as T
    const message =
      json?.message ||
      json?.error ||
      (Array.isArray(json?.errors) ? json.errors.map((e: any) => e.message || e).join(" ") : "") ||
      `Gusto ${res.status}`
    last = String(message)
    if (res.status !== 401 && res.status !== 404) break
  }
  throw new Error(last)
}

async function gustoCompanyUuid(companyId: number, accessToken: string) {
  const secrets = await getIntegrationSecrets(companyId, "gusto")
  if (secrets?.companyUuid) return secrets.companyUuid
  const info = await readGustoCompanyUuid(accessToken)
  if (info.companyUuid) {
    await mergeIntegrationSecrets({
      companyId,
      provider: "gusto",
      secrets: { companyUuid: info.companyUuid },
      publicConfig: { companyUuid: info.companyUuid, demo: info.demo },
    })
    return info.companyUuid
  }
  throw new Error("Gusto company was not found. Reconnect Gusto from Integrations.")
}

function matchEmployee(employees: GustoEmployee[], email?: string | null, firstName?: string | null, lastName?: string | null) {
  const needle = String(email || "").trim().toLowerCase()
  if (needle) {
    const byEmail = employees.find((row) => String(row.email || "").trim().toLowerCase() === needle)
    if (byEmail?.uuid) return byEmail
  }
  const first = String(firstName || "").trim().toLowerCase()
  const last = String(lastName || "").trim().toLowerCase()
  if (first && last) {
    return employees.find(
      (row) =>
        String(row.first_name || "").trim().toLowerCase() === first &&
        String(row.last_name || "").trim().toLowerCase() === last
    )
  }
  return undefined
}

function applyCompensation(comp: GustoCompensation, record: {
  payrollType: string
  hoursWorked: unknown
  overtimeHours: unknown
  totalAmount: unknown
  netSalary: unknown
  grossSalary: unknown
}) {
  const next: GustoCompensation = { ...comp, excluded: false }
  const hourly = Array.isArray(comp.hourly_compensations) ? comp.hourly_compensations : []
  const fixed = Array.isArray(comp.fixed_compensations) ? comp.fixed_compensations : []
  const regular = hourly.find((row) => /regular hours/i.test(String(row.name || ""))) || hourly[0]
  const overtime = hourly.find((row) => /^overtime$/i.test(String(row.name || "")))

  if (record.payrollType === "hourly" && regular?.job_uuid) {
    next.hourly_compensations = hourly.map((row) => {
      if (row.job_uuid !== regular.job_uuid) return row
      if (row === regular || /regular hours/i.test(String(row.name || ""))) {
        return { ...row, hours: hours(record.hoursWorked) }
      }
      if (overtime && row === overtime) {
        return { ...row, hours: hours(record.overtimeHours) }
      }
      return row
    })
    return next
  }

  const amount = money(record.netSalary || record.grossSalary || record.totalAmount)
  if (fixed.length) {
    const target = fixed.find((row) => /bonus|correction|paycheck|salary/i.test(String(row.name || ""))) || fixed[0]
    next.fixed_compensations = fixed.map((row) =>
      row === target ? { ...row, amount } : row
    )
    return next
  }

  if (regular?.job_uuid) {
    next.hourly_compensations = hourly.map((row) =>
      row === regular ? { ...row, hours: hours(record.hoursWorked || 0) } : row
    )
  }
  return next
}

export async function syncPayrollRecordToGusto(companyId: number, payrollRecordId: number) {
  const connected = await isIntegrationConnected(companyId, "gusto")
  if (!connected) return { synced: false, skipped: true, message: "Gusto is not connected" }

  const record = await prisma.payrollRecord.findFirst({
    where: { id: payrollRecordId, companyId },
    include: { user: { select: { email: true, firstName: true, lastName: true } } },
  })
  if (!record) throw new Error("Payroll record not found")

  const accessToken = await ensureGustoAccessToken(companyId)
  if (!accessToken) throw new Error("Gusto access expired. Reconnect Gusto from Integrations.")

  const companyUuid = await gustoCompanyUuid(companyId, accessToken)
  const employees = await gustoRequest<GustoEmployee[]>(
    accessToken,
    `/v1/companies/${companyUuid}/employees`
  )
  const employee = matchEmployee(
    Array.isArray(employees) ? employees : [],
    record.user.email,
    record.user.firstName,
    record.user.lastName
  )
  if (!employee?.uuid) {
    throw new Error(
      `${record.user.firstName || "This person"} is not in Gusto. Add them in Gusto with the same email, then sync again.`
    )
  }

  const start = ymd(record.periodStart)
  const end = ymd(record.periodEnd)
  let payrolls: GustoPayroll[] = []
  try {
    const listed = await gustoRequest<GustoPayroll[] | { payrolls?: GustoPayroll[] }>(
      accessToken,
      `/v1/companies/${companyUuid}/payrolls?processing_statuses=unprocessed`
    )
    payrolls = Array.isArray(listed) ? listed : listed.payrolls || []
  } catch (error) {
    console.warn("Could not list unprocessed Gusto payrolls:", error)
  }
  let payroll =
    payrolls.find((row) => row.start_date === start && row.end_date === end && !row.processed) ||
    payrolls.find((row) => !row.processed && row.off_cycle && row.start_date === start)

  if (!payroll?.uuid && !payroll?.payroll_uuid) {
    const today = ymd(new Date())
    payroll = await gustoRequest<GustoPayroll>(accessToken, `/v1/companies/${companyUuid}/payrolls`, {
      method: "POST",
      body: JSON.stringify({
        off_cycle: true,
        off_cycle_reason: "Adhoc",
        start_date: start,
        end_date: end,
        check_date: today < end ? end : today,
        employee_uuids: [employee.uuid],
      }),
    })
  }

  const payrollUuid = String(payroll.uuid || payroll.payroll_uuid || "")
  if (!payrollUuid) throw new Error("Gusto did not return a payroll id")

  const prepared = await gustoRequest<GustoPayroll>(
    accessToken,
    `/v1/companies/${companyUuid}/payrolls/${payrollUuid}/prepare`,
    { method: "PUT" }
  )

  const compensations = Array.isArray(prepared.employee_compensations)
    ? prepared.employee_compensations
    : []
  const current = compensations.find((row) => row.employee_uuid === employee.uuid)
  if (!current) {
    throw new Error("Gusto created the payroll, but this employee is not on it yet. Open the payroll in Gusto and add them.")
  }

  await gustoRequest(accessToken, `/v1/companies/${companyUuid}/payrolls/${payrollUuid}`, {
    method: "PUT",
    body: JSON.stringify({
      version: prepared.version,
      employee_compensations: [applyCompensation(current, record)],
    }),
  })

  await prisma.payrollRecord.update({
    where: { id: record.id },
    data: { paymentExportRef: `gusto:${payrollUuid}` },
  })

  return {
    synced: true,
    payrollUuid,
    message: "Payroll sent to Gusto",
  }
}

export async function maybeAutoSyncPayrollToGusto(companyId: number, payrollRecordId: number) {
  try {
    return await syncPayrollRecordToGusto(companyId, payrollRecordId)
  } catch (error) {
    console.error("Gusto payroll sync failed:", error)
    return {
      synced: false,
      message: error instanceof Error ? error.message : "Gusto payroll sync failed",
    }
  }
}
