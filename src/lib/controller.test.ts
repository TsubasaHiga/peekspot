import { beforeEach, describe, expect, it, vi } from "vitest"
import { BUNDLED_PROFILE } from "~lib/bundledProfile"
import { type Adapter, createController, type PointerInput } from "~lib/controller"
import type { Rect } from "~lib/hotspot"
import { DEFAULT_SETTINGS, type Settings } from "~lib/settings"

// A fake adapter that represents thumbnails as id strings instead of DOM elements
interface Fake {
  id: string
  rect: Rect
}

const THUMB_A: Fake = { id: "a", rect: { x: 100, y: 100, width: 400, height: 225 } }
const THUMB_B: Fake = { id: "b", rect: { x: 600, y: 100, width: 400, height: 225 } }

const setup = (settings: Partial<Settings> = {}) => {
  let now = 0
  const timers = new Map<number, { at: number; fn: () => void }>()
  let nextId = 1
  const state = { previewActive: false, previewOptional: false, excludedPath: false, onTop: true }
  const dispatched: { id: string; x: number; y: number }[] = []
  const health: unknown[] = []
  const marker = { show: vi.fn(), hide: vi.fn() }
  const controls: string[] = []
  const hidePreview = vi.fn()
  const adapter: Adapter<Fake> = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = nextId++
      timers.set(id, { at: now + ms, fn })
      return id
    },
    clearTimeout: (id) => {
      timers.delete(id)
    },
    resolveThumbnail: (target) => {
      const id = target as unknown as string | null
      return id === "a" ? THUMB_A : id === "b" ? THUMB_B : null
    },
    isInPreview: (target) => (target as unknown as string | null) === "preview",
    rectOf: (el) => el.rect,
    isPreviewActiveFor: () => state.previewActive,
    isPreviewOptional: () => state.previewOptional,
    isOnTop: () => state.onTop,
    dispatchSynthetic: (el, x, y) => dispatched.push({ id: el.id, x, y }),
    showControls: (el) => controls.push(el.id),
    hidePreview,
    isExcludedPath: () => state.excludedPath,
    marker,
    onHealth: (e) => health.push(e),
  }
  const advance = (ms: number) => {
    const until = now + ms
    for (;;) {
      const due = [...timers.entries()]
        .filter(([, t]) => t.at <= until)
        .sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      timers.delete(due[0])
      now = due[1].at
      due[1].fn()
    }
    now = until
  }
  const c = createController(adapter, {
    settings: { ...DEFAULT_SETTINGS, dwellMs: 2000, ...settings },
    profile: BUNDLED_PROFILE,
  })
  const move = (target: string | null, x: number, y: number, extra: Partial<PointerInput> = {}) =>
    c.onPointer({
      type: "mousemove",
      isTrusted: true,
      target: target as unknown as EventTarget,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      ...extra,
    })
  return { c, move, advance, state, dispatched, health, marker, controls, hidePreview }
}

// The default is a 56px circle at the top left. THUMB_A's top left is (100,100)
const IN_HOTSPOT = [110, 110] as const
const OUTSIDE_HOTSPOT = [300, 200] as const

describe("controller", () => {
  let t: ReturnType<typeof setup>
  beforeEach(() => {
    t = setup()
  })

  it("blocks hover on a thumbnail outside the hotspot and never fires", () => {
    expect(t.move("a", ...OUTSIDE_HOTSPOT)).toBe(true)
    t.advance(5000)
    expect(t.dispatched).toEqual([])
    expect(t.c.snapshot().state).toBe("armed")
  })

  it("fires the synthetic hover after resting in the hotspot for dwellMs", () => {
    expect(t.move("a", ...IN_HOTSPOT)).toBe(true)
    expect(t.c.snapshot().state).toBe("dwelling")
    t.advance(1999)
    expect(t.dispatched).toEqual([])
    t.advance(1)
    expect(t.dispatched).toEqual([{ id: "a", x: 110, y: 110 }])
    expect(t.c.snapshot().state).toBe("previewing")
  })

  it("resets the timer when leaving the hotspot before dwellMs", () => {
    t.move("a", ...IN_HOTSPOT)
    t.advance(1500)
    t.move("a", ...OUTSIDE_HOTSPOT)
    t.advance(1000)
    t.move("a", ...IN_HOTSPOT)
    t.advance(1500)
    expect(t.dispatched).toEqual([])
    t.advance(500)
    expect(t.dispatched).toHaveLength(1)
  })

  it("passes events through while previewing on the same thumbnail or the preview", () => {
    t.move("a", ...IN_HOTSPOT)
    t.advance(2000)
    expect(t.move("a", ...OUTSIDE_HOTSPOT)).toBe(false)
    expect(t.move("preview", 300, 200)).toBe(false)
    expect(t.c.snapshot().state).toBe("previewing")
  })

  it("ends the preview when the pointer reaches another thumbnail", () => {
    t.move("a", ...IN_HOTSPOT)
    t.advance(2000)
    expect(t.move("b", 900, 250)).toBe(true)
    expect(t.c.snapshot().state).toBe("armed")
  })

  it("ignores enter events on ancestors, so a preview or a dwell is not restarted", () => {
    t.move("a", ...IN_HOTSPOT)
    t.advance(1000)
    expect(t.move(null, ...IN_HOTSPOT, { type: "mouseenter" })).toBe(false)
    expect(t.move("a", ...IN_HOTSPOT, { type: "mouseenter" })).toBe(true)
    t.advance(1000)
    expect(t.dispatched).toHaveLength(1)
    // When the preview covers the thumbnail, its parent gets an enter event too
    t.move(null, ...IN_HOTSPOT, { type: "pointerenter" })
    expect(t.c.snapshot().state).toBe("previewing")
  })

  it("does not fire after the pointer left the window", () => {
    t.move("a", ...IN_HOTSPOT)
    t.advance(1000)
    t.c.onLeaveWindow()
    t.advance(5000)
    expect(t.dispatched).toEqual([])
  })

  it("redraws the circle and restarts the dwell when settings change under the pointer", () => {
    t.move("a", ...IN_HOTSPOT)
    t.advance(500)
    t.c.updateSettings({ ...DEFAULT_SETTINGS, dwellMs: 1000, sizePx: 80 })
    expect(t.marker.show).toHaveBeenLastCalledWith(
      { x: 100, y: 100, width: 80, height: 80 },
      { since: 500, durationMs: 1000 },
    )
    t.advance(999)
    expect(t.dispatched).toEqual([])
    t.advance(1)
    expect(t.dispatched).toHaveLength(1)

    t.move("b", 900, 300)
    t.c.updateSettings({ ...DEFAULT_SETTINGS, showMarker: false })
    expect(t.marker.hide).toHaveBeenCalled()
    expect(t.c.snapshot().state).toBe("armed")
  })

  it("lets untrusted (synthetic) events through", () => {
    expect(t.move("a", ...IN_HOTSPOT, { isTrusted: false })).toBe(false)
  })

  it("does nothing outside thumbnails", () => {
    expect(t.move(null, 10, 10)).toBe(false)
    expect(t.c.snapshot().state).toBe("idle")
  })

  it("does not block on excluded pages or when disabled", () => {
    t.state.excludedPath = true
    expect(t.move("a", ...IN_HOTSPOT)).toBe(false)
    const off = setup({ enabled: false })
    expect(off.move("a", ...IN_HOTSPOT)).toBe(false)
  })

  it("shows the card buttons once per card and keeps the preview hidden until it fires", () => {
    t.move("a", ...OUTSIDE_HOTSPOT)
    t.move("a", ...IN_HOTSPOT)
    expect(t.controls).toEqual(["a"])
    expect(t.hidePreview).toHaveBeenLastCalledWith(true)
    t.advance(2000)
    expect(t.hidePreview).toHaveBeenLastCalledWith(false)
    t.move("b", 700, 200)
    expect(t.controls).toEqual(["a", "b"])
    expect(t.hidePreview).toHaveBeenLastCalledWith(true)
    t.c.halt()
    expect(t.hidePreview).toHaveBeenLastCalledWith(false)
  })

  it("lets a drag through and never fires during it", () => {
    t.move("a", ...IN_HOTSPOT)
    expect(t.move("a", ...IN_HOTSPOT, { buttons: 1 })).toBe(false)
    t.advance(5000)
    expect(t.dispatched).toEqual([])
    expect(t.move("a", ...IN_HOTSPOT)).toBe(true)
  })

  it("lets a drag from a playing preview onto another card through", () => {
    t.move("a", ...IN_HOTSPOT)
    t.advance(2000)
    expect(t.move("b", 610, 110, { buttons: 1 })).toBe(false)
    t.advance(5000)
    expect(t.dispatched).toHaveLength(1)
  })

  it("hides the circle where a header covers it", () => {
    t.state.onTop = false
    t.move("a", ...OUTSIDE_HOTSPOT)
    expect(t.marker.show).not.toHaveBeenCalled()
  })

  it.each(["onInterrupt", "onNavigate"] as const)("waits for real movement after %s", (event) => {
    t.move("a", ...IN_HOTSPOT)
    t.advance(1000)
    t.c[event]()
    t.move("b", ...IN_HOTSPOT)
    t.advance(5000)
    expect(t.dispatched).toEqual([])
    t.move("a", 120, 120)
    t.advance(2000)
    expect(t.dispatched).toHaveLength(1)
  })

  it.each<[string, (move: ReturnType<typeof setup>["move"], t: ReturnType<typeof setup>) => void]>([
    [
      "an excluded page",
      (move, { c, state }) => {
        state.excludedPath = true
        move("a", 500, 500)
        state.excludedPath = false
        c.onNavigate()
      },
    ],
    [
      "a drag",
      (move, { c }) => {
        move("a", 500, 500, { buttons: 1 })
        c.onScroll()
      },
    ],
    ["another tab", (_, { c }) => c.onInterrupt()],
  ])("does not fire under a still pointer after %s", (_, leave) => {
    t.move("a", ...OUTSIDE_HOTSPOT)
    leave(t.move, t)
    t.move("a", ...IN_HOTSPOT)
    t.move("a", ...IN_HOTSPOT)
    t.advance(5000)
    expect(t.dispatched).toEqual([])
    expect(t.c.snapshot().state).toBe("suppressed")
  })

  it("stops hiding previews when the pointer leaves the cards after a scroll", () => {
    t.move("a", ...OUTSIDE_HOTSPOT)
    t.c.onScroll()
    t.move(null, 10, 10)
    t.move(null, 30, 30)
    expect(t.c.snapshot().state).toBe("idle")
    expect(t.hidePreview).toHaveBeenLastCalledWith(false)
  })

  it("returns to standard YouTube at once when turned off under the pointer", () => {
    t.move("a", ...IN_HOTSPOT)
    t.marker.hide.mockClear()
    t.c.updateSettings({ ...DEFAULT_SETTINGS, enabled: false })
    expect(t.marker.hide).toHaveBeenCalled()
    expect(t.hidePreview).toHaveBeenLastCalledWith(false)
    t.advance(5000)
    expect(t.dispatched).toEqual([])
    expect(t.move("a", ...IN_HOTSPOT)).toBe(false)
  })

  it("does not fire when the thumbnail moved away during the dwell", () => {
    t.move("a", ...IN_HOTSPOT)
    t.advance(1000)
    const { x } = THUMB_A.rect
    THUMB_A.rect.x = x + 200
    t.advance(5000)
    THUMB_A.rect.x = x
    expect(t.dispatched).toEqual([])
    expect(t.c.snapshot().state).toBe("armed")
  })

  it("stops blocking after an unexpected error", () => {
    t.move("a", ...IN_HOTSPOT)
    t.c.halt()
    expect(t.move("a", ...IN_HOTSPOT)).toBe(false)
    expect(t.health.at(-1)).toMatchObject({ failOpen: true })
  })

  it("starts again when the detection settings change", () => {
    t.c.halt()
    t.c.updateProfile(structuredClone(BUNDLED_PROFILE))
    expect(t.move("a", ...IN_HOTSPOT)).toBe(false)
    t.c.updateProfile({ ...BUNDLED_PROFILE, revision: "edited" })
    expect(t.move("a", ...IN_HOTSPOT)).toBe(true)
  })

  describe("scroll suppression", () => {
    it("also applies to a scroll during a preview", () => {
      t.move("a", ...IN_HOTSPOT)
      t.advance(2000)
      t.c.onScroll()
      t.move("b", ...IN_HOTSPOT)
      t.advance(5000)
      expect(t.dispatched).toHaveLength(1)
      expect(t.c.snapshot().state).toBe("suppressed")
    })

    it("ignores a thumbnail that arrived under a still pointer", () => {
      t.move(null, 110, 110)
      t.c.onScroll()
      // The move event Chrome sends after a scroll, with unchanged coordinates
      expect(t.move("a", 110, 110)).toBe(true)
      t.advance(5000)
      expect(t.dispatched).toEqual([])
      expect(t.c.snapshot().state).toBe("suppressed")
    })

    it("resumes once the mouse actually moves", () => {
      t.move(null, 110, 110)
      t.c.onScroll()
      t.move("a", 110, 110)
      t.move("a", 112, 114)
      expect(t.c.snapshot().state).toBe("dwelling")
      t.advance(2000)
      expect(t.dispatched).toHaveLength(1)
    })

    it("cancels a running dwell on scroll", () => {
      t.move("a", ...IN_HOTSPOT)
      t.advance(1000)
      t.c.onScroll()
      t.advance(5000)
      expect(t.dispatched).toEqual([])
    })

    it("can be turned off", () => {
      const s = setup({ suppressAfterScroll: false })
      s.move(null, 110, 110)
      s.c.onScroll()
      s.move("a", 110, 110)
      expect(s.c.snapshot().state).toBe("dwelling")
    })
  })

  describe("self check", () => {
    it("reports success when the preview shows up", () => {
      t.move("a", ...IN_HOTSPOT)
      t.advance(2000)
      t.state.previewActive = true
      t.advance(300)
      expect(t.health).toEqual([{ kind: "success" }])
    })

    it("fails open after consecutive failures and stops blocking", () => {
      for (let i = 0; i < 3; i++) {
        t.move(null, 10, 10)
        t.move("a", ...IN_HOTSPOT)
        t.advance(2000)
        t.advance(BUNDLED_PROFILE.timings.selfCheckTimeoutMs + 300)
      }
      expect(t.health.at(-1)).toEqual({ kind: "failure", failures: 3, failOpen: true })
      expect(t.c.snapshot().failOpen).toBe(true)
      expect(t.move("a", ...IN_HOTSPOT)).toBe(false)
      t.c.resume()
      expect(t.move("b", 610, 110)).toBe(true)
    })

    it("does not count failures where YouTube may show no preview", () => {
      t.state.previewOptional = true
      for (let i = 0; i < 3; i++) {
        t.move(null, 10, 10)
        t.move("a", ...IN_HOTSPOT)
        t.advance(2000)
        t.advance(BUNDLED_PROFILE.timings.selfCheckTimeoutMs + 300)
      }
      expect(t.health).toEqual([])
      t.move(null, 10, 10)
      expect(t.move("b", 610, 110)).toBe(true)
    })

    it("does not count a failure when the user leaves before the check", () => {
      t.move("a", ...IN_HOTSPOT)
      t.advance(2000)
      t.move(null, 10, 10)
      t.advance(10000)
      expect(t.health).toEqual([])
    })
  })
})
