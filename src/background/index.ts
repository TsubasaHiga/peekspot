// MV3 service workers stop when idle. Keep no state, and register listeners synchronously at the top level
import { setBadge } from "~lib/badge"
import { readHealth } from "~lib/health"
import { t } from "~lib/i18n"
import { fetchRemoteProfile, PROFILE_URL, readRemoteRecord } from "~lib/remoteProfile"
import { HEALTH_KEY, REMOTE_PROFILE_KEY, UPDATED_KEY } from "~lib/storageKeys"
import { markStaleTabs } from "~lib/tabs"

const refreshProfile = async () => {
  if (!PROFILE_URL) return
  const stored = await chrome.storage.local.get(REMOTE_PROFILE_KEY)
  const next = await fetchRemoteProfile(readRemoteRecord(stored[REMOTE_PROFILE_KEY]))
  if (next) await chrome.storage.local.set({ [REMOTE_PROFILE_KEY]: next })
}

const applyBadge = async () => {
  const stored = await chrome.storage.local.get([HEALTH_KEY, UPDATED_KEY])
  const broken = readHealth(stored[HEALTH_KEY])?.status === "broken"
  await setBadge(broken ? "!" : stored[UPDATED_KEY] ? "NEW" : "")
}

const onUpdate = async () => {
  // The update may have fixed a problem from the previous version, so don't carry it over
  await chrome.storage.local.remove(HEALTH_KEY)
  await chrome.storage.local.set({ [UPDATED_KEY]: true })
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  const updated = reason === "update"
  void markStaleTabs(t(updated ? "updated_title" : "reload_text")).catch(() => undefined)
  void refreshProfile().catch(() => undefined)
  void (updated ? onUpdate() : Promise.resolve()).then(applyBadge).catch(() => undefined)
})

chrome.runtime.onStartup.addListener(() => {
  // Reopened tabs start fresh, so drop the failure recorded in the last session
  void chrome.storage.local
    .remove(HEALTH_KEY)
    .then(applyBadge)
    .catch(() => undefined)
  void refreshProfile().catch(() => undefined)
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (HEALTH_KEY in changes || UPDATED_KEY in changes))
    void applyBadge().catch(() => undefined)
})
