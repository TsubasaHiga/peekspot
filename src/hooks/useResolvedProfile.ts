import { useMemo } from "react"
import { BUNDLED_PROFILE } from "~lib/bundledProfile"
import { overriddenOfficialKeys, resolveProfile } from "~lib/profile"
import { readRemoteRecord } from "~lib/remoteProfile"
import { LOCAL_PROFILE_KEY, REMOTE_PROFILE_KEY } from "~lib/storageKeys"
import { useLocalValue } from "~popup/hooks/useLocalValue"

export interface LocalProfileRecord {
  text: string
  value: unknown
  savedAt: number
  // The official values at the time of the edit
  base?: unknown
}

export const readLocalRecord = (raw: unknown): LocalProfileRecord | null => {
  if (typeof raw !== "object" || raw === null) return null
  const r = raw as Partial<LocalProfileRecord>
  return typeof r.text === "string"
    ? {
        text: r.text,
        value: r.value ?? null,
        savedAt: typeof r.savedAt === "number" ? r.savedAt : 0,
        base: r.base,
      }
    : null
}

// The popup, options page, and content script all merge profiles by the same rules
export const useResolvedProfile = () => {
  const remoteRaw = useLocalValue(REMOTE_PROFILE_KEY)
  const localRaw = useLocalValue(LOCAL_PROFILE_KEY)
  return useMemo(() => {
    const remote = readRemoteRecord(remoteRaw)
    const local = readLocalRecord(localRaw)
    const layers = { bundled: BUNDLED_PROFILE, remote: remote?.profile, local: local?.value }
    return {
      resolved: resolveProfile(layers),
      overridden: overriddenOfficialKeys({ ...layers, base: local?.base }),
      remote,
      local,
      isLoading: remoteRaw === undefined || localRaw === undefined,
    }
  }, [remoteRaw, localRaw])
}
