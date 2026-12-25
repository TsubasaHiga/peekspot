import { beforeEach, describe, expect, it, vi } from "vitest"
import { HEALTH_KEY, UPDATED_KEY } from "~lib/storageKeys"

type Fire = (...args: unknown[]) => void
const listeners: Record<"installed" | "startup", Fire> = {
  installed: () => undefined,
  startup: () => undefined,
}
const slot = (name: keyof typeof listeners) => ({
  addListener: (l: Fire) => {
    listeners[name] = l
  },
})

const broken = { status: "broken", failures: 3, at: 1, revision: "r" }
const storedHealth = async () => (await chrome.storage.local.get(HEALTH_KEY))[HEALTH_KEY]

describe("background", () => {
  beforeEach(async () => {
    Object.assign(chrome.runtime, { onInstalled: slot("installed"), onStartup: slot("startup") })
    vi.resetModules()
    await import("~background/index")
  })

  it("shows the badge while previews are broken, and clears it afterwards", async () => {
    await chrome.storage.local.set({ [HEALTH_KEY]: broken })
    await vi.waitFor(() =>
      expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: "!" }),
    )
    await chrome.storage.local.remove(HEALTH_KEY)
    await vi.waitFor(() =>
      expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: "" }),
    )
  })

  it("ignores changes to other keys", async () => {
    await chrome.storage.local.set({ other: 1 })
    await Promise.resolve()
    expect(chrome.action.setBadgeText).not.toHaveBeenCalled()
  })

  it("announces an update until the popup has been opened", async () => {
    listeners.installed({ reason: "update" })
    const last = (text: string) =>
      vi.waitFor(() =>
        expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ tabId: undefined, text }),
      )
    await last("NEW")
    await chrome.storage.local.set({ [HEALTH_KEY]: broken })
    await last("!")
    listeners.startup()
    await last("NEW")
    await chrome.storage.local.remove(UPDATED_KEY)
    await last("")
  })

  it.each([
    ["after an update", "NEW", () => listeners.installed({ reason: "update" })],
    ["when the browser starts", "", () => listeners.startup()],
  ])("gives previews a fresh try %s", async (_, text, fire) => {
    await chrome.storage.local.set({ [HEALTH_KEY]: broken })
    fire()
    await vi.waitFor(async () => expect(await storedHealth()).toBeUndefined())
    await vi.waitFor(() => expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text }))
  })

  it("marks only the YouTube tabs that need a reload after an update", async () => {
    const tab = { url: "https://www.youtube.com/", status: "complete" }
    vi.mocked(chrome.tabs.query).mockResolvedValueOnce([
      { ...tab, id: 1 },
      { ...tab, id: 2 },
      { ...tab, id: 3, status: "unloaded" },
    ] as never)
    vi.mocked(chrome.tabs.sendMessage).mockImplementation((async (id: number) => {
      if (id === 2) return true
      throw new Error("no receiver")
    }) as never)
    listeners.installed({ reason: "update" })
    await vi.waitFor(() =>
      expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ tabId: 1, text: "NEW" }),
    )
    const marked = vi.mocked(chrome.action.setBadgeText).mock.calls.map(([d]) => d.tabId)
    expect(marked.filter((id) => id !== undefined)).toEqual([1])
  })

  it("keeps the record when only the browser was updated", async () => {
    await chrome.storage.local.set({ [HEALTH_KEY]: broken })
    listeners.installed({ reason: "chrome_update" })
    await vi.waitFor(() =>
      expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: "!" }),
    )
    expect(await storedHealth()).toEqual(broken)
  })
})
