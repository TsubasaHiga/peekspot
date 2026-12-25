// Self-check record. Written by the content script, read by the background (badge) and popup
export interface HealthRecord {
  status: "ok" | "suspect" | "broken"
  failures: number
  at: number
  // The official revision it happened on (included in reports)
  revision: string
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null

export const readHealth = (raw: unknown): HealthRecord | null => {
  if (!isRecord(raw)) return null
  const { status, failures, at, revision } = raw
  if (status !== "ok" && status !== "suspect" && status !== "broken") return null
  if (typeof failures !== "number" || typeof at !== "number" || typeof revision !== "string")
    return null
  return { status, failures, at, revision }
}
