const SECRET_KEYS = [
  "accessCodeEnc",
  "accessNote",
  "access_code_enc",
  "access_note",
] as const

/** Strip encrypted property access fields from Prisma results and nested includes. */
export function stripPropertyAccessSecrets<T>(value: T, seen = new WeakSet<object>()): T {
  if (value == null || typeof value !== "object") return value
  if (value instanceof Date) return value
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(value)) return value

  const obj = value as object
  if (seen.has(obj)) return value
  seen.add(obj)

  if (Array.isArray(value)) {
    for (const item of value) stripPropertyAccessSecrets(item, seen)
    return value
  }

  const rec = value as Record<string, unknown>
  for (const key of SECRET_KEYS) {
    if (key in rec) delete rec[key]
  }
  for (const nested of Object.values(rec)) {
    if (nested && typeof nested === "object") stripPropertyAccessSecrets(nested, seen)
  }
  return value
}
