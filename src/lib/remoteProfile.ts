// Fetches the official profile. Uses only GET requests with no body and sends no user data
// (the CDN sees the IP address, which the privacy policy must mention).
//
// The host is undecided. While the URL is empty, nothing is fetched and the extension uses
// only the bundled defaults and local edits.
// Enabling it also needs the alarms permission for periodic checks (the store rejects unused permissions)
import { PROFILE_PUBLIC_JWK } from "~lib/profileKey"
import { verifySignedProfile } from "~lib/signature"

export const PROFILE_URL = ""

export interface RemoteRecord {
  profile: unknown
  revision: string | null
  etag: string | null
  fetchedAt: number
  lastError: string | null
}

const revisionOf = (p: unknown): string | null => {
  const r = (p as { revision?: unknown } | null)?.revision
  return typeof r === "string" ? r : null
}

export const fetchRemoteProfile = async (
  previous: RemoteRecord | null,
  {
    url = PROFILE_URL,
    fetchImpl = fetch,
    now = Date.now,
    publicJwk = PROFILE_PUBLIC_JWK,
  }: {
    url?: string
    fetchImpl?: typeof fetch
    now?: () => number
    publicJwk?: JsonWebKey | null
  } = {},
): Promise<RemoteRecord | null> => {
  if (!url || !publicJwk) return null
  const keep = (lastError: string): RemoteRecord => ({
    profile: previous?.profile ?? null,
    revision: previous?.revision ?? null,
    etag: previous?.etag ?? null,
    fetchedAt: previous?.fetchedAt ?? 0,
    lastError,
  })
  let res: Response
  try {
    res = await fetchImpl(url, {
      cache: "no-cache",
      credentials: "omit",
      headers: previous?.etag ? { "If-None-Match": previous.etag } : {},
    })
  } catch (e) {
    return keep(`Fetch failed: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (res.status === 304 && previous) return { ...previous, fetchedAt: now(), lastError: null }
  if (!res.ok) return keep(`HTTP ${res.status}`)
  let body: unknown
  try {
    body = await res.json()
  } catch {
    return keep("Not JSON")
  }
  const verified = await verifySignedProfile(body, publicJwk)
  if (!verified.ok) return keep(verified.reason)
  return {
    profile: verified.profile,
    revision: revisionOf(verified.profile),
    etag: res.headers.get("ETag"),
    fetchedAt: now(),
    lastError: null,
  }
}

export const readRemoteRecord = (raw: unknown): RemoteRecord | null => {
  if (typeof raw !== "object" || raw === null) return null
  const r = raw as Partial<RemoteRecord>
  return {
    profile: r.profile ?? null,
    revision: typeof r.revision === "string" ? r.revision : null,
    etag: typeof r.etag === "string" ? r.etag : null,
    fetchedAt: typeof r.fetchedAt === "number" ? r.fetchedAt : 0,
    lastError: typeof r.lastError === "string" ? r.lastError : null,
  }
}
