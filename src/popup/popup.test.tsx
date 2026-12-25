import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEVELOPER_URL, RELEASES_URL, REPORT_URL } from "~lib/externalLinks"
import { MSG_RESUME } from "~lib/messages"
import { DEFAULT_SETTINGS } from "~lib/settings"
import { HEALTH_KEY, POPUP_VIEW_KEY, SETTINGS_KEY, UPDATED_KEY } from "~lib/storageKeys"
import IndexPopup from "~popup/index"

const saved = async () =>
  (await chrome.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY] as Record<string, unknown> | undefined

const open = async () => {
  render(<IndexPopup />)
  await waitFor(() =>
    expect(screen.getByRole("switch", { name: "Enabled" })).toHaveProperty("disabled", false),
  )
}
const slider = () => screen.getByRole("slider", { name: "Hover time" }) as HTMLInputElement
const setTime = (ms: number) => fireEvent.change(slider(), { target: { value: String(ms) } })
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }))

describe("popup", () => {
  beforeEach(() => localStorage.clear())

  it("saves the position, time and size", async () => {
    await open()
    click("Bottom right")
    click("Slower")
    click("More settings")
    click("Large")
    await waitFor(async () =>
      expect(await saved()).toMatchObject({ position: "bottom-right", dwellMs: 1200, sizePx: 80 }),
    )
  })

  it("shows the logo as the heading", async () => {
    await open()
    expect(screen.getByRole("heading", { level: 1, name: "PeekSpot" })).toBeTruthy()
  })

  it("adjusts the time with the slider", async () => {
    await open()
    fireEvent.change(screen.getByRole("slider", { name: "Hover time" }), {
      target: { value: "900" },
    })
    expect(screen.getByText("0.9")).toBeTruthy()
    await waitFor(async () => expect((await saved())?.dwellMs).toBe(900))
  })

  it("adjusts the time with the wheel, one step per notch", async () => {
    await open()
    const slider = screen.getByRole("slider", { name: "Hover time" })
    fireEvent.wheel(slider, { deltaY: 120 })
    expect(screen.getByText("0.8")).toBeTruthy()
    fireEvent.wheel(slider, { deltaY: 120 })
    expect(screen.getByText("0.9")).toBeTruthy()
    fireEvent.wheel(slider, { deltaY: -120 })
    expect(screen.getByText("0.8")).toBeTruthy()
    await waitFor(async () => expect((await saved())?.dwellMs).toBe(800))
  })

  it("reopens on the screen that was showing when it closed", async () => {
    await open()
    click("More settings")
    cleanup()
    render(<IndexPopup />)
    expect(screen.getByRole("heading", { name: "More settings" })).toBeTruthy()
    click("Not working?")
    cleanup()
    render(<IndexPopup />)
    expect(screen.getByRole("heading", { name: "Not working?" })).toBeTruthy()
    click("Back to settings")
    click("Back")
    cleanup()
    await open()
    expect(screen.getByRole("slider", { name: "Hover time" })).toBeTruthy()
  })

  it("stays connected to the active tab while it is open", async () => {
    vi.mocked(chrome.tabs.query).mockResolvedValueOnce([{ id: 7 }] as never)
    await open()
    await waitFor(() =>
      expect(chrome.tabs.connect).toHaveBeenCalledWith(7, { name: "cheetah:popup" }),
    )
    const port = vi.mocked(chrome.tabs.connect).mock.results[0]?.value as chrome.runtime.Port
    expect(port.disconnect).not.toHaveBeenCalled()
    cleanup()
    expect(port.disconnect).toHaveBeenCalledOnce()
  })

  it("offers a reset only after something changed, and keeps the on/off state", async () => {
    await open()
    click("More settings")
    expect(screen.queryByRole("button", { name: "Reset to defaults" })).toBeNull()
    fireEvent.click(screen.getByRole("checkbox", { name: "Show the circle on YouTube" }))
    click("Reset to defaults")
    await waitFor(async () => expect(await saved()).toEqual(DEFAULT_SETTINGS))
    expect(screen.queryByRole("button", { name: "Reset to defaults" })).toBeNull()
  })

  it("moves focus to the new screen", async () => {
    await open()
    click("More settings")
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "More settings" }))
    click("Back")
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "PeekSpot" }))
  })

  it("goes back to the stored value when two saves in a row fail", async () => {
    await open()
    vi.mocked(chrome.storage.sync.set)
      .mockRejectedValueOnce(new Error("quota"))
      .mockRejectedValueOnce(new Error("quota"))
    click("Slower")
    click("Faster")
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Recommended", pressed: true })).toBeTruthy(),
    )
  })

  it("offers a retry when only the active tab has stopped", async () => {
    vi.mocked(chrome.tabs.query).mockResolvedValue([{ id: 7 }] as never)
    vi.mocked(chrome.tabs.sendMessage).mockResolvedValueOnce({ failOpen: true } as never)
    await open()
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("slider", { name: "Hover time" })).toBeTruthy()
    vi.mocked(chrome.tabs.query).mockResolvedValue([] as never)
  })

  it("turns off and disables the settings, but can be turned on again", async () => {
    await open()
    const toggle = screen.getByRole("switch", { name: "Enabled" })
    fireEvent.click(toggle)
    await waitFor(async () => expect((await saved())?.enabled).toBe(false))
    expect(slider().matches(":disabled")).toBe(true)
    expect(toggle.matches(":disabled")).toBe(false)
    fireEvent.click(toggle)
    await waitFor(async () => expect((await saved())?.enabled).toBe(true))
    expect(slider().matches(":disabled")).toBe(false)
  })

  it("never writes before the stored settings are read", async () => {
    vi.mocked(chrome.storage.sync.get).mockRejectedValueOnce(new Error("unavailable") as never)
    render(<IndexPopup />)
    await Promise.resolve()
    fireEvent.click(screen.getByRole("switch", { name: "Enabled" }))
    setTime(1500)
    click("Slower")
    cleanup()
    expect(chrome.storage.sync.set).not.toHaveBeenCalled()
  })

  it("keeps stored values it does not know when a setting changes", async () => {
    await chrome.storage.sync.set({ [SETTINGS_KEY]: { future: 1, dwellMs: 1000 } })
    await open()
    click("Center")
    await waitFor(async () =>
      expect(await saved()).toEqual({ future: 1, dwellMs: 1000, position: "center" }),
    )
  })

  it("saves a pending time at once when the popup closes, even behind an unfinished save", async () => {
    await open()
    vi.mocked(chrome.storage.sync.set).mockImplementationOnce(() => new Promise<void>(() => {}))
    click("Slower")
    await waitFor(() => expect(chrome.storage.sync.set).toHaveBeenCalledTimes(1))
    setTime(900)
    window.dispatchEvent(new Event("pagehide"))
    expect(chrome.storage.sync.set).toHaveBeenLastCalledWith({
      [SETTINGS_KEY]: expect.objectContaining({ dwellMs: 900 }),
    })
  })

  it("follows a change from another device without losing a pending edit", async () => {
    await open()
    setTime(900)
    await chrome.storage.sync.set({ [SETTINGS_KEY]: { dwellMs: 1500, position: "center" } })
    expect(await screen.findByRole("button", { name: "Center", pressed: true })).toBeTruthy()
    expect(slider().value).toBe("900")
    await waitFor(async () =>
      expect(await saved()).toMatchObject({ dwellMs: 900, position: "center" }),
    )
  })

  it("drags the dial by distance and stops at the limits", async () => {
    await open()
    const el = slider()
    el.setPointerCapture = vi.fn()
    fireEvent.pointerDown(el, { button: 0, clientX: 100 })
    fireEvent.pointerMove(el, { clientX: 80 })
    expect(el.value).toBe("900")
    fireEvent.pointerMove(el, { clientX: -900 })
    expect(el.value).toBe("2000")
    fireEvent.pointerMove(el, { clientX: 900 })
    expect(el.value).toBe("300")
    fireEvent.pointerUp(el)
    fireEvent.pointerMove(el, { clientX: 100 })
    expect(el.value).toBe("300")
    await waitFor(async () => expect((await saved())?.dwellMs).toBe(300))
  })

  it("leaves pinch zoom to the browser, and adds up small wheel movements", async () => {
    await open()
    expect(fireEvent.wheel(slider(), { deltaY: 120, ctrlKey: true })).toBe(true)
    expect(slider().value).toBe("700")
    expect(fireEvent.wheel(slider(), { deltaY: 4 })).toBe(false)
    expect(slider().value).toBe("800")
    for (let i = 0; i < 4; i++) fireEvent.wheel(slider(), { deltaY: 4 })
    expect(slider().value).toBe("800")
    fireEvent.wheel(slider(), { deltaY: 4 })
    expect(slider().value).toBe("900")
  })

  it("shows the version, and links to the releases and the developer", async () => {
    await open()
    click("More settings")
    click("What’s new, v0.1.0 (opens in a new tab)")
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: RELEASES_URL })
    expect(screen.getByRole("link", { name: "Made by Higa Tsubasa" }).getAttribute("href")).toBe(
      DEVELOPER_URL,
    )
  })

  it("copies report details without the page address, and links to the report form", async () => {
    const writeText = vi.fn(async (_: string) => undefined)
    vi.stubGlobal("navigator", { ...navigator, userAgent: "UA", clipboard: { writeText } })
    const tab = { id: 7, url: "https://www.youtube.com/watch?v=secret", title: "Secret title" }
    vi.mocked(chrome.tabs.query).mockResolvedValue([tab] as never)
    vi.mocked(chrome.tabs.sendMessage).mockResolvedValue({
      state: "idle",
      previewFound: true,
      failures: 1,
      failOpen: false,
      hits: [{ key: "selectors.preview", selector: "#p", count: 2 }],
    } as never)
    try {
      await open()
      click("More settings")
      click("Not working?")
      click("Copy report details")
      expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy()
      const text = writeText.mock.calls[0]?.[0] ?? ""
      expect(text).toContain("PeekSpot v0.1.0")
      expect(text).toContain("local edits: no")
      expect(text).toContain("selectors.preview #p → 2")
      expect(text).not.toMatch(/secret/i)

      writeText.mockRejectedValueOnce(new Error("denied"))
      click("Copied")
      expect(await screen.findByRole("button", { name: "Couldn’t copy" })).toBeTruthy()
      click("Report a problem (opens in a new tab)")
      expect(chrome.tabs.create).toHaveBeenCalledWith({ url: REPORT_URL })
    } finally {
      vi.unstubAllGlobals()
      vi.mocked(chrome.tabs.query).mockResolvedValue([] as never)
      vi.mocked(chrome.tabs.sendMessage).mockRejectedValue(new Error("no receiver"))
    }
  })

  describe("on a YouTube tab", () => {
    const openOn = async (tab: object, answers: boolean) => {
      vi.mocked(chrome.tabs.query).mockResolvedValue([tab] as never)
      if (answers) vi.mocked(chrome.tabs.sendMessage).mockResolvedValue(true as never)
      await open()
    }
    afterEach(() => {
      vi.mocked(chrome.tabs.query).mockResolvedValue([] as never)
      vi.mocked(chrome.tabs.sendMessage).mockRejectedValue(new Error("no receiver"))
    })
    const youtube = { id: 7, url: "https://www.youtube.com/", status: "complete" }

    it("offers a reload when the tab was open before the extension", async () => {
      await openOn(youtube, false)
      fireEvent.click(await screen.findByRole("button", { name: "Reload" }))
      expect(chrome.tabs.reload).toHaveBeenCalledWith(7)
      expect(screen.queryByRole("button", { name: "Reload" })).toBeNull()
    })

    it("announces an update once, together with the reload", async () => {
      await chrome.storage.local.set({ [UPDATED_KEY]: true })
      localStorage.setItem(POPUP_VIEW_KEY, "more")
      vi.mocked(chrome.tabs.query).mockResolvedValue([youtube] as never)
      render(<IndexPopup />)
      expect(await screen.findByRole("button", { name: "Reload" })).toBeTruthy()
      expect(screen.getByRole("link", { name: "See what’s new" }).getAttribute("href")).toBe(
        RELEASES_URL,
      )
      expect(await chrome.storage.local.get(UPDATED_KEY)).toEqual({})
      cleanup()
      localStorage.clear()
      await openOn(youtube, true)
      await new Promise((resolve) => setTimeout(resolve))
      expect(screen.queryByText("See what’s new")).toBeNull()
    })

    it.each<[string, object, boolean]>([
      ["the tab answers", youtube, true],
      ["the page is still loading", { ...youtube, status: "loading" }, false],
      ["it is another site", { id: 7, status: "complete" }, false],
    ])("does not when %s", async (_, tab, answers) => {
      await openOn(tab, answers)
      await new Promise((resolve) => setTimeout(resolve))
      expect(screen.queryByRole("button", { name: "Reload" })).toBeNull()
    })
  })

  it("keeps the settings visible after a single failure", async () => {
    await chrome.storage.local.set({
      [HEALTH_KEY]: { status: "suspect", failures: 1, at: 1, revision: "r" },
    })
    await open()
    await Promise.resolve()
    expect(screen.queryByText("Couldn’t play the preview")).toBeNull()
    expect(slider()).toBeTruthy()
  })

  describe("when previews stopped working", () => {
    beforeEach(() =>
      chrome.storage.local.set({
        [HEALTH_KEY]: { status: "broken", failures: 3, at: 1, revision: "r" },
      }),
    )

    it("gets back to the settings even when no YouTube tab answers", async () => {
      await open()
      expect(await screen.findByText("Couldn’t play the preview")).toBeTruthy()
      click("Try again")
      expect(await screen.findByRole("slider", { name: "Hover time" })).toBeTruthy()
    })

    it("resumes every open YouTube tab", async () => {
      vi.mocked(chrome.tabs.query).mockResolvedValue([{ id: 1 }, { id: 2 }] as never)
      await open()
      await screen.findByText("Couldn’t play the preview")
      click("Try again")
      const resumed = () =>
        vi
          .mocked(chrome.tabs.sendMessage)
          .mock.calls.filter(([, message]) => (message as { type: string }).type === MSG_RESUME)
          .map(([id]) => id)
      await waitFor(() => expect(resumed()).toEqual([1, 2]))
      vi.mocked(chrome.tabs.query).mockResolvedValue([] as never)
    })
  })
})
