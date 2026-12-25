import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { HealthRecord } from "~lib/health"
import { MARKER_ATTR } from "~lib/marker"
import { MSG_PROBE } from "~lib/messages"
import { HEALTH_KEY, SETTINGS_KEY } from "~lib/storageKeys"
import { sendRuntimeMessage } from "~test/setup"

type Listener = (e: unknown) => void
const TEST_ID = "test-extension-id"
const setId = (id: string | undefined) => Object.assign(chrome.runtime, { id })

// Events fired in jsdom are never isTrusted, so call the registered listeners directly
let listeners: Map<string, Listener>
const hover = (x: number, y: number) => {
  const stop = vi.fn()
  listeners.get("mousemove")?.({
    type: "mousemove",
    isTrusted: true,
    target: document.querySelector("img"),
    buttons: 0,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    stopImmediatePropagation: stop,
  })
  return stop.mock.calls.length > 0
}
const circle = () => document.querySelector<HTMLElement>(`[${MARKER_ATTR}]`)
const hiding = () => document.querySelector("html > style")
const storedHealth = async () =>
  (await chrome.storage.local.get(HEALTH_KEY))[HEALTH_KEY] as HealthRecord | undefined
const flush = () => vi.advanceTimersByTimeAsync(0)

const start = async () => {
  vi.resetModules()
  await import("~contents/cheetah")
}

describe("content script", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    listeners = new Map()
    vi.spyOn(window, "addEventListener").mockImplementation((type, l) => {
      listeners.set(type, l as Listener)
    })
    Object.assign(chrome.runtime, {
      onConnect: { addListener: vi.fn(), removeListener: vi.fn() },
    })
    document.body.innerHTML = `<yt-lockup-view-model><yt-thumbnail-view-model><img /></yt-thumbnail-view-model></yt-lockup-view-model>`
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, 0, 320, 180),
    )
    document.elementFromPoint = () => document.querySelector("img")
  })

  afterEach(() => {
    // Clean up the content script from the previous test
    setId(undefined)
    hover(0, 0)
    setId(TEST_ID)
    vi.restoreAllMocks()
    vi.useRealTimers()
    Reflect.deleteProperty(document, "elementFromPoint")
  })

  it("cleans up and stops blocking once the extension is gone", async () => {
    const removed = vi.spyOn(window, "removeEventListener")
    await start()
    await flush()
    expect(hover(200, 100)).toBe(true)
    expect(circle()).not.toBeNull()
    expect(hiding()).not.toBeNull()
    setId(undefined)
    expect(hover(201, 100)).toBe(false)
    expect(circle()).toBeNull()
    expect(hiding()).toBeNull()
    expect(removed.mock.calls.map(([type]) => type)).toContain("mousemove")
  })

  it("does not block until the settings are read, and tries again after a failure", async () => {
    await chrome.storage.sync.set({ [SETTINGS_KEY]: { position: "bottom-right" } })
    vi.mocked(chrome.storage.sync.get).mockRejectedValueOnce(new Error("not ready") as never)
    await start()
    await flush()
    expect(hover(200, 100)).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(hover(200, 100)).toBe(true)
    expect(circle()?.style.left).toBe("264px")
  })

  it("keeps a change that arrives while the settings are being read", async () => {
    let finish = (_: Record<string, unknown>) => {}
    vi.mocked(chrome.storage.sync.get).mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)) as never,
    )
    await start()
    await chrome.storage.sync.set({ [SETTINGS_KEY]: { enabled: false } })
    await flush()
    finish({})
    await flush()
    expect(hover(200, 100)).toBe(false)
    await chrome.storage.sync.set({ [SETTINGS_KEY]: { enabled: true } })
    await flush()
    expect(hover(200, 100)).toBe(true)
  })

  it("returns to standard YouTube when the DOM code throws", async () => {
    await start()
    await flush()
    hover(200, 100)
    expect(hiding()).not.toBeNull()
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(() => {
      throw new Error("changed")
    })
    expect(hover(200, 100)).toBe(false)
    expect(hiding()).toBeNull()
    expect(await storedHealth()).toMatchObject({ status: "broken" })
  })

  it("returns to standard YouTube and records it when a timer throws", async () => {
    await start()
    await flush()
    expect(hover(10, 10)).toBe(true)
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(() => {
      throw new Error("changed")
    })
    await vi.advanceTimersByTimeAsync(700)
    expect(await storedHealth()).toMatchObject({ status: "broken" })
    expect(await sendRuntimeMessage({ type: MSG_PROBE })).toMatchObject({ failOpen: true })
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(
      () => new DOMRect(0, 0, 320, 180),
    )
    expect(hover(200, 100)).toBe(false)
  })

  it("clears a failure recorded by another tab after a preview plays here", async () => {
    await start()
    await flush()
    const preview = document.createElement("ytd-video-preview")
    document.body.append(preview)
    const play = async () => {
      hover(200, 100)
      hover(10, 10)
      await vi.advanceTimersByTimeAsync(1000)
      listeners.get("pointerout")?.({ isTrusted: true, relatedTarget: null })
    }
    await play()
    expect(await storedHealth()).toMatchObject({ status: "ok" })
    await chrome.storage.local.set({
      [HEALTH_KEY]: { status: "broken", failures: 3, at: 1, revision: "r" },
    })
    await flush()
    await play()
    expect(await storedHealth()).toMatchObject({ status: "ok" })
  })
})
