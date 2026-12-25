// State machine for the hotspot and dwell trigger. Never touches the DOM: everything goes through Adapter.
// DOM-specific parts (what counts as a thumbnail, whether a preview is showing, how to send synthetic
// events) stay in domAdapter.ts. Time and DOM are injected so this can be tested without jsdom.
//
// States:
//   idle        outside any thumbnail
//   armed       on a thumbnail, outside the hotspot (shows the circle)
//   dwelling    inside the hotspot, counting the dwell time (shows progress)
//   previewing  leaving the preview to YouTube (nothing is blocked)
//   suppressed  right after scrolling. Waits until the mouse actually moves

import { contains, hotspotRect, type Rect } from "~lib/hotspot"
import type { DomProfile } from "~lib/profile"
import type { Settings } from "~lib/settings"

export type State = "idle" | "armed" | "dwelling" | "previewing" | "suppressed"

export interface PointerInput {
  type: string
  isTrusted: boolean
  target: EventTarget | null
  // Mouse buttons being held down (MouseEvent.buttons)
  buttons?: number
  clientX?: number
  clientY?: number
  screenX?: number
  screenY?: number
}

export interface MarkerView {
  // If dwellingSince is a number, the ring fills once over dwellMs starting at that time
  show(rect: Rect, dwelling: { since: number; durationMs: number } | null): void
  hide(): void
}

export interface Adapter<E> {
  now(): number
  setTimeout(fn: () => void, ms: number): number
  clearTimeout(id: number): void
  // Finds the thumbnail to handle from the event target (and position). null if excluded
  resolveThumbnail(target: EventTarget | null, x?: number, y?: number): E | null
  isInPreview(target: EventTarget | null): boolean
  rectOf(el: E): Rect
  isPreviewActiveFor(el: E): boolean
  // Whether standard YouTube itself may show no preview here
  isPreviewOptional(el: E): boolean
  // Whether the item is visible at that point, not covered by the header or anything else
  isOnTop(el: E, x: number, y: number): boolean
  dispatchSynthetic(el: E, x: number, y: number): void
  // Shows only buttons such as "Watch later". hidePreview hides the preview that comes with them
  showControls(el: E, x: number, y: number): void
  hidePreview(hidden: boolean): void
  isExcludedPath(): boolean
  marker: MarkerView
  onHealth(
    event: { kind: "success" } | { kind: "failure"; failures: number; failOpen: boolean },
  ): void
}

// enter events also arrive once per ancestor, which would look like leaving the item.
// An over event always comes first and settles the state, so enter only answers whether to block
const ENTER_EVENTS = new Set(["pointerenter", "mouseenter"])

// Self-check: after triggering, look for a preview at this interval for up to selfCheckTimeoutMs
const SELF_CHECK_POLL_MS = 250

export const createController = <E>(
  adapter: Adapter<E>,
  initial: { settings: Settings; profile: DomProfile },
) => {
  let settings = initial.settings
  let profile = initial.profile
  let state: State = "idle"
  let current: E | null = null
  let dwellTimer: number | null = null
  let checkTimer: number | null = null
  let lastClient: { x: number; y: number } | null = null
  let lastScreen: { x: number; y: number } | null = null
  // Pointer position when suppression began. Real movement from here ends it
  let scrollAnchor: { x: number; y: number } | null = null
  let failures = 0
  // After repeated self-check failures, stop blocking and return to standard YouTube (fail open)
  let failOpen = false

  const clearDwell = () => {
    if (dwellTimer !== null) adapter.clearTimeout(dwellTimer)
    dwellTimer = null
  }
  const clearCheck = () => {
    if (checkTimer !== null) adapter.clearTimeout(checkTimer)
    checkTimer = null
  }

  const toIdle = () => {
    clearDwell()
    state = "idle"
    current = null
    adapter.marker.hide()
    adapter.hidePreview(false)
  }

  const active = () => settings.enabled && !failOpen && !adapter.isExcludedPath()

  const hotspotFor = (el: E): Rect =>
    hotspotRect(adapter.rectOf(el), settings.position, settings.sizePx)

  const showMarker = (el: E) => {
    if (!settings.showMarker) return
    const spot = hotspotFor(el)
    if (!adapter.isOnTop(el, spot.x + spot.width / 2, spot.y + spot.height / 2)) {
      adapter.marker.hide()
      return
    }
    adapter.marker.show(
      spot,
      state === "dwelling" ? { since: dwellStartedAt, durationMs: settings.dwellMs } : null,
    )
  }

  let dwellStartedAt = 0

  const startSelfCheck = (el: E) => {
    clearCheck()
    const deadline = adapter.now() + profile.timings.selfCheckTimeoutMs
    const poll = () => {
      checkTimer = null
      // Don't count it if the user left or did something else before the check finished
      if (state !== "previewing" || current !== el) return
      if (adapter.isPreviewActiveFor(el)) {
        failures = 0
        adapter.onHealth({ kind: "success" })
        return
      }
      if (adapter.now() < deadline) {
        checkTimer = adapter.setTimeout(poll, SELF_CHECK_POLL_MS)
        return
      }
      if (adapter.isPreviewOptional(el)) return
      failures += 1
      if (failures >= profile.timings.failureThreshold) failOpen = true
      adapter.onHealth({ kind: "failure", failures, failOpen })
      if (failOpen) toIdle()
    }
    checkTimer = adapter.setTimeout(poll, SELF_CHECK_POLL_MS)
  }

  const fire = () => {
    dwellTimer = null
    if (state !== "dwelling" || current === null || lastClient === null) return
    const el = current
    // Check once more right before triggering that scrolling or similar hasn't shifted the position
    if (!contains(hotspotFor(el), lastClient.x, lastClient.y)) {
      state = "armed"
      showMarker(el)
      return
    }
    state = "previewing"
    scrollAnchor = null
    adapter.marker.hide()
    adapter.hidePreview(false)
    adapter.dispatchSynthetic(el, lastClient.x, lastClient.y)
    startSelfCheck(el)
  }

  const startDwell = (el: E) => {
    clearDwell()
    state = "dwelling"
    dwellStartedAt = adapter.now()
    dwellTimer = adapter.setTimeout(fire, settings.dwellMs)
    showMarker(el)
  }

  // Do nothing until the mouse actually moves
  const suppress = () => {
    clearDwell()
    adapter.marker.hide()
    state = "suppressed"
    current = null
    // Don't start from lastScreen. It isn't updated in other tabs or on excluded pages, so it may be stale
    scrollAnchor = null
  }

  const movedSinceScroll = (): boolean => {
    if (lastScreen === null) return false
    if (scrollAnchor === null) {
      // Start from the first position received
      scrollAnchor = { ...lastScreen }
      return false
    }
    const dx = lastScreen.x - scrollAnchor.x
    const dy = lastScreen.y - scrollAnchor.y
    return Math.hypot(dx, dy) >= profile.timings.scrollMoveThresholdPx
  }

  // Returns whether to keep this event from reaching YouTube
  const onPointer = (e: PointerInput): boolean => {
    // Let our own synthetic events (and those of other scripts) through
    if (!e.isTrusted) return false
    if (!active()) {
      if (state !== "idle") toIdle()
      return false
    }
    // Blocking moves during a drag (seek bar, reordering a playlist) would freeze YouTube's own controls
    if (e.buttons && state !== "previewing") {
      if (state !== "suppressed") toIdle()
      return false
    }
    if (ENTER_EVENTS.has(e.type)) {
      if (state === "previewing") return false
      return adapter.resolveThumbnail(e.target, e.clientX, e.clientY) !== null
    }
    const hasCoords = e.clientX !== undefined && e.clientY !== undefined
    if (hasCoords) {
      lastClient = { x: e.clientX as number, y: e.clientY as number }
      if (e.screenX !== undefined && e.screenY !== undefined)
        lastScreen = { x: e.screenX, y: e.screenY }
    }
    const inPreview = adapter.isInPreview(e.target)
    const el = adapter.resolveThumbnail(e.target, lastClient?.x, lastClient?.y)

    if (state === "previewing") {
      // While previewing, leave everything to YouTube as long as the pointer stays on the thumbnail or its preview
      if (inPreview || (el !== null && el === current)) return false
      clearCheck()
      toIdle()
      // If scrolling during a preview merely brought another item under the pointer, wait for movement
      if (scrollAnchor !== null) state = "suppressed"
      if (e.buttons) return false
    }

    if (state === "suppressed") {
      if (!movedSinceScroll()) return el !== null
      scrollAnchor = null
      toIdle()
    }

    if (el === null) {
      if (state !== "idle") toIdle()
      return false
    }

    if (el !== current) {
      clearDwell()
      current = el
      state = "armed"
      if (lastClient) {
        adapter.hidePreview(true)
        adapter.showControls(el, lastClient.x, lastClient.y)
      }
    }

    if (hasCoords && lastClient) {
      const inside = contains(hotspotFor(el), lastClient.x, lastClient.y)
      if (inside && state === "armed") startDwell(el)
      else if (!inside && state === "dwelling") {
        clearDwell()
        state = "armed"
      }
      showMarker(el)
    }
    return true
  }

  const onScroll = () => {
    if (state === "previewing") {
      if (settings.suppressAfterScroll && lastScreen) scrollAnchor = { ...lastScreen }
      return
    }
    if (!settings.suppressAfterScroll || !active()) {
      clearDwell()
      adapter.marker.hide()
      if (state === "dwelling") state = "armed"
      return
    }
    suppress()
  }

  // On a click or tab switch. Counting on would trigger during navigation or in a background tab
  const onInterrupt = () => {
    if (state === "previewing") clearCheck()
    else if (active()) suppress()
  }

  // The pointer left the browser. Counting on would trigger while it's away
  const onLeaveWindow = () => {
    clearCheck()
    toIdle()
  }

  // SPA navigation. Don't trigger if a circle lands under a pointer that hasn't moved
  const onNavigate = () => {
    clearCheck()
    if (active()) suppress()
    else toIdle()
  }

  // Unexpected exception. Stop blocking and return to standard YouTube
  const halt = () => {
    failOpen = true
    reset()
    adapter.onHealth({ kind: "failure", failures, failOpen })
  }

  const reset = () => {
    clearCheck()
    toIdle()
    scrollAnchor = null
  }

  return {
    onPointer,
    onScroll,
    onLeaveWindow,
    onInterrupt,
    onNavigate,
    halt,
    reset,
    updateSettings(next: Settings) {
      settings = next
      if (!active()) {
        reset()
        return
      }
      if (current === null || (state !== "armed" && state !== "dwelling")) return
      // Settings changed while on a thumbnail. Redraw the circle and restart the dwell time
      clearDwell()
      state = "armed"
      adapter.marker.hide()
      if (lastClient && contains(hotspotFor(current), lastClient.x, lastClient.y))
        startDwell(current)
      else showMarker(current)
    },
    updateProfile(next: DomProfile) {
      // When the profile's contents change, resume blocking so that edited settings can be tried
      if (JSON.stringify(next) !== JSON.stringify(profile)) {
        failOpen = false
        failures = 0
      }
      profile = next
      reset()
    },
    // When the user resumes from the popup
    resume() {
      failOpen = false
      failures = 0
    },
    isActive: active,
    isCurrent: (el: E): boolean => el === current,
    snapshot: () => ({ state, failures, failOpen }),
  }
}

export type Controller = ReturnType<typeof createController>
