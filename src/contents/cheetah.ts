import type { PlasmoCSConfig } from "plasmo"
import { BUNDLED_PROFILE } from "~lib/bundledProfile"
import { type Adapter, createController } from "~lib/controller"
import { createDomQueries, dispatchSyntheticHover } from "~lib/domAdapter"
import { type HealthRecord, readHealth } from "~lib/health"
import { hotspotRect, type Rect } from "~lib/hotspot"
import { createMarker } from "~lib/marker"
import {
  isMessage,
  MSG_PING,
  MSG_PROBE,
  MSG_RESUME,
  PORT_POPUP,
  type ProbeResult,
} from "~lib/messages"
import {
  BLOCKABLE_EVENTS,
  type DomProfile,
  isExcludedPath,
  type ResolvedProfile,
  resolveProfile,
} from "~lib/profile"
import { readRemoteRecord } from "~lib/remoteProfile"
import { DEFAULT_SETTINGS, type Settings, sanitize } from "~lib/settings"
import { createSpotPreview } from "~lib/spotPreview"
import { HEALTH_KEY, LOCAL_PROFILE_KEY, REMOTE_PROFILE_KEY, SETTINGS_KEY } from "~lib/storageKeys"

export const config: PlasmoCSConfig = {
  // Plasmo analyzes this statically, so matches must be string literals
  matches: ["https://www.youtube.com/*"],
  // Run as early as possible to register on window's capture phase before YouTube's own listeners
  run_at: "document_start",
  all_frames: false,
}

let settings: Settings = DEFAULT_SETTINGS
let resolved: ResolvedProfile = resolveProfile({ bundled: BUNDLED_PROFILE })
let profile: DomProfile = resolved.profile
let remoteRaw: unknown
let localRaw: unknown
// Don't block until the settings are loaded (never act on defaults before that)
let loaded = false
let changedWhileLoading = false
let disposed = false

const queries = createDomQueries(() => profile)
const marker = createMarker()

const isOrphaned = (): boolean => {
  try {
    return !chrome.runtime?.id
  } catch {
    return true
  }
}

let lastHealthStatus: HealthRecord["status"] | null = null
const writeHealth = (record: HealthRecord) => {
  // Write only when the state changes, not on every success
  if (record.status === lastHealthStatus) return
  lastHealthStatus = record.status
  try {
    void chrome.storage.local.set({ [HEALTH_KEY]: record }).catch(() => undefined)
  } catch {
    // chrome.* can throw synchronously in an orphaned content script
  }
}

const adapter: Adapter<Element> = {
  now: () => performance.now(),
  setTimeout: (fn, ms) =>
    window.setTimeout(() => {
      if (disposed) return
      if (isOrphaned()) {
        dispose()
        return
      }
      try {
        fn()
      } catch {
        controller.halt()
      }
    }, ms),
  clearTimeout: (id) => window.clearTimeout(id),
  resolveThumbnail: queries.resolveThumbnail,
  isInPreview: queries.isInPreview,
  rectOf: queries.rectOf,
  isPreviewActiveFor: queries.isPreviewActiveFor,
  isPreviewOptional: queries.isPreviewOptional,
  isOnTop: queries.isOnTop,
  dispatchSynthetic: (el, x, y) => dispatchSyntheticHover(el, x, y, profile.events.synthesize),
  showControls: queries.showControls,
  hidePreview: queries.hidePreview,
  isExcludedPath: () => isExcludedPath(location.pathname, profile.excludePaths),
  marker,
  onHealth: (event) => {
    const revision = resolved.officialRevision
    if (event.kind === "success") {
      writeHealth({ status: "ok", failures: 0, at: Date.now(), revision })
    } else {
      writeHealth({
        status: event.failOpen ? "broken" : "suspect",
        failures: event.failures,
        at: Date.now(),
        revision,
      })
    }
  },
}

const controller = createController(adapter, { settings, profile })

const spotPreview = createSpotPreview(() => {
  const targets = new Map<Element, Rect>()
  if (!loaded || !settings.showMarker || !controller.isActive()) return targets
  for (const item of queries.visibleItems()) {
    // The controller draws the circle for the item under the pointer
    if (controller.isCurrent(item)) continue
    const rect = hotspotRect(queries.rectOf(item), settings.position, settings.sizePx)
    if (queries.isOnTop(item, rect.x + rect.width / 2, rect.y + rect.height / 2))
      targets.set(item, rect)
  }
  return targets
})

const popups = new Set<chrome.runtime.Port>()
const onConnect = (port: chrome.runtime.Port) => {
  if (disposed || port.name !== PORT_POPUP) return
  popups.add(port)
  spotPreview.start()
  port.onDisconnect.addListener(() => {
    popups.delete(port)
    if (popups.size === 0) spotPreview.stop()
  })
}

const onPointer = (e: Event) => {
  if (disposed) return
  if (isOrphaned()) {
    dispose()
    return
  }
  if (!loaded) return
  let block = false
  try {
    const m = e as MouseEvent
    block = controller.onPointer({
      type: e.type,
      isTrusted: e.isTrusted,
      target: e.target,
      buttons: m.buttons,
      clientX: m.clientX,
      clientY: m.clientY,
      screenX: m.screenX,
      screenY: m.screenY,
    })
  } catch {
    // Don't block after an exception (if something breaks, just fall back to standard YouTube)
    block = false
    controller.halt()
  }
  // Track the position even from events that are never blocked
  if (block && (profile.events.block as readonly string[]).includes(e.type))
    e.stopImmediatePropagation()
}

const onScroll = () => {
  if (!loaded || disposed) return
  try {
    controller.onScroll()
  } catch {
    // Doesn't affect blocking, so ignore it
  }
}

// A pointerout with no relatedTarget means the pointer left the window
const onPointerOut = (e: PointerEvent) => {
  if (loaded && !disposed && e.isTrusted && e.relatedTarget === null) controller.onLeaveWindow()
}

const onNavigate = () => {
  if (!disposed) controller.onNavigate()
}

const onPointerDown = (e: PointerEvent) => {
  if (loaded && !disposed && e.isTrusted) controller.onInterrupt()
}

const onVisibility = () => {
  if (loaded && !disposed && document.hidden) controller.onInterrupt()
}

const applyProfile = () => {
  resolved = resolveProfile({ bundled: BUNDLED_PROFILE, remote: remoteRaw, local: localRaw })
  profile = resolved.profile
  controller.updateProfile(profile)
}

const probe = (): ProbeResult => {
  const hits: ProbeResult["hits"] = []
  for (const key of ["thumbnail", "hoverRoot", "preview", "exclude"] as const) {
    for (const selector of profile.selectors[key]) {
      let count = 0
      try {
        count = document.querySelectorAll(selector).length
      } catch {
        count = -1
      }
      hits.push({ key, selector, count })
    }
  }
  const snap = controller.snapshot()
  return {
    thumbnails: hits
      .filter((h) => h.key === "thumbnail")
      .reduce((n, h) => n + Math.max(0, h.count), 0),
    previewFound: queries.previewElement() !== null,
    excludedPath: isExcludedPath(location.pathname, profile.excludePaths),
    state: snap.state,
    failures: snap.failures,
    failOpen: snap.failOpen,
    revision: profile.revision,
    hits,
  }
}

const onMessage = (message: unknown, _sender: unknown, respond: (value: unknown) => void) => {
  if (isMessage(message, MSG_PING)) respond(true)
  else if (isMessage(message, MSG_PROBE)) respond(probe())
  else if (isMessage(message, MSG_RESUME)) {
    controller.resume()
    lastHealthStatus = null
    writeHealth({ status: "ok", failures: 0, at: Date.now(), revision: resolved.officialRevision })
    respond(true)
  }
}

const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
  if (disposed) return
  changedWhileLoading = !loaded
  if (area === "sync" && SETTINGS_KEY in changes) {
    const { dwellMs } = settings
    settings = sanitize(changes[SETTINGS_KEY]?.newValue)
    controller.updateSettings(settings)
    if (settings.dwellMs !== dwellMs) spotPreview.playRing(settings.dwellMs)
  }
  // Follow changes made by other tabs (otherwise the next success isn't written and "!" stays)
  if (area === "local" && HEALTH_KEY in changes)
    lastHealthStatus = readHealth(changes[HEALTH_KEY]?.newValue)?.status ?? null
  if (area === "local" && (REMOTE_PROFILE_KEY in changes || LOCAL_PROFILE_KEY in changes)) {
    if (REMOTE_PROFILE_KEY in changes)
      remoteRaw = readRemoteRecord(changes[REMOTE_PROFILE_KEY]?.newValue)?.profile
    if (LOCAL_PROFILE_KEY in changes)
      localRaw = (changes[LOCAL_PROFILE_KEY]?.newValue as { value?: unknown } | undefined)?.value
    applyProfile()
  }
}

// Subscribe before loading so that changes made while loading aren't missed
for (const type of BLOCKABLE_EVENTS) window.addEventListener(type, onPointer, true)
window.addEventListener("pointerout", onPointerOut, true)
window.addEventListener("pointerdown", onPointerDown, true)
document.addEventListener("visibilitychange", onVisibility)
document.addEventListener("scroll", onScroll, { capture: true, passive: true })
document.addEventListener("yt-navigate-finish", onNavigate)
chrome.runtime.onMessage.addListener(onMessage)
chrome.runtime.onConnect.addListener(onConnect)
chrome.storage.onChanged.addListener(onStorage)

const LOAD_RETRY_MS = 1000
const load = async (): Promise<void> => {
  changedWhileLoading = false
  try {
    const [sync, local] = await Promise.all([
      chrome.storage.sync.get(SETTINGS_KEY),
      chrome.storage.local.get([REMOTE_PROFILE_KEY, LOCAL_PROFILE_KEY]),
    ])
    if (disposed) return
    // Changed while loading, so the loaded value may be stale
    if (changedWhileLoading) return load()
    settings = sanitize(sync[SETTINGS_KEY])
    remoteRaw = readRemoteRecord(local[REMOTE_PROFILE_KEY])?.profile
    localRaw = (local[LOCAL_PROFILE_KEY] as { value?: unknown } | undefined)?.value
    applyProfile()
    controller.updateSettings(settings)
    loaded = true
  } catch {
    // Loading can fail, for example when the extension updates right after injection. Retry instead of stopping silently
    if (!disposed && !isOrphaned()) window.setTimeout(() => void load(), LOAD_RETRY_MS)
  }
}
void load()

// When orphaned by an update or reload, clean up the DOM first (chrome.* can throw once invalidated)
function dispose() {
  if (disposed) return
  disposed = true
  for (const type of BLOCKABLE_EVENTS) window.removeEventListener(type, onPointer, true)
  window.removeEventListener("pointerout", onPointerOut, true)
  window.removeEventListener("pointerdown", onPointerDown, true)
  document.removeEventListener("visibilitychange", onVisibility)
  document.removeEventListener("scroll", onScroll, { capture: true })
  document.removeEventListener("yt-navigate-finish", onNavigate)
  controller.reset()
  marker.dispose()
  spotPreview.stop()
  try {
    chrome.runtime.onMessage.removeListener(onMessage)
    chrome.runtime.onConnect.removeListener(onConnect)
  } catch {
    // Can throw once invalidated
  }
  try {
    chrome.storage.onChanged.removeListener(onStorage)
  } catch {
    // Same as above
  }
}
