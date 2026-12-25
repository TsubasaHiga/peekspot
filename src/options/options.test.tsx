import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { BUNDLED_PROFILE } from "~lib/bundledProfile"
import { HEALTH_KEY, LOCAL_PROFILE_KEY } from "~lib/storageKeys"
import OptionsPage from "~options/index"

const field = () => screen.getByRole("textbox", { name: "Current settings" }) as HTMLTextAreaElement
const saveText = async (text: string) => {
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", false),
  )
  fireEvent.change(field(), { target: { value: text } })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
}
const stored = async () =>
  (await chrome.storage.local.get(LOCAL_PROFILE_KEY))[LOCAL_PROFILE_KEY] as
    | { value: unknown }
    | undefined

describe("customize page", () => {
  it("starts with the settings in effect", () => {
    render(<OptionsPage />)
    expect(JSON.parse(field().value).selectors).toEqual(BUNDLED_PROFILE.selectors)
    expect(screen.queryByText("Did your change help? Share it")).toBeNull()
  })

  it("saves only the difference, then offers to share and reset it", async () => {
    render(<OptionsPage />)
    const next = JSON.parse(field().value)
    next.selectors.preview = ["#new-preview"]
    await saveText(JSON.stringify(next))
    const link = await screen.findByRole("link", { name: "Share on GitHub" })
    expect((await stored())?.value).toEqual({ selectors: { preview: ["#new-preview"] } })
    const url = new URL(link.getAttribute("href") ?? "")
    expect(JSON.parse(url.searchParams.get("settings") ?? "")).toEqual({
      selectors: { preview: ["#new-preview"] },
    })
    expect(url.searchParams.has("labels")).toBe(false)

    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }))
    await waitFor(async () => expect(await stored()).toBeUndefined())
    await waitFor(() =>
      expect(JSON.parse(field().value).selectors).toEqual(BUNDLED_PROFILE.selectors),
    )
  })

  it("clears the failure record so the fixed settings get a fresh try", async () => {
    await chrome.storage.local.set({ [HEALTH_KEY]: { status: "broken" } })
    render(<OptionsPage />)
    await saveText('{"selectors":{"preview":["#new-preview"]}}')
    await waitFor(async () => expect(await stored()).toBeDefined())
    await waitFor(async () => expect(await chrome.storage.local.get(HEALTH_KEY)).toEqual({}))
  })

  it("warns when an update changed something that was edited", async () => {
    const value = { selectors: { preview: ["#mine"] } }
    const base = { selectors: { preview: ["#old-official"] } }
    await chrome.storage.local.set({ [LOCAL_PROFILE_KEY]: { text: "", value, savedAt: 1, base } })
    render(<OptionsPage />)
    expect(await screen.findByText(/have been updated for: selectors\.preview/)).toBeTruthy()
  })

  it("explains what is wrong and saves nothing", async () => {
    render(<OptionsPage />)
    await saveText("{oops")
    expect(await screen.findByText(/missing comma or bracket/)).toBeTruthy()
    await saveText('{"selectors":{"thumbnial":["x"]}}')
    expect(await screen.findByText("selectors.thumbnial: unknown name")).toBeTruthy()
    expect(await stored()).toBeUndefined()
  })

  it("keeps the draft and says so when saving fails", async () => {
    render(<OptionsPage />)
    vi.mocked(chrome.storage.local.set).mockRejectedValueOnce(new Error("quota"))
    const text = '{"selectors":{"preview":["#new-preview"]}}'
    await saveText(text)
    expect(await screen.findByText("Couldn’t save. Try again.")).toBeTruthy()
    expect(field().value).toBe(text)
    expect(await stored()).toBeUndefined()
  })

  it("cannot save before the stored edits are read, so they are never overwritten", async () => {
    vi.mocked(chrome.storage.local.get).mockRejectedValue(new Error("unavailable") as never)
    try {
      render(<OptionsPage />)
      await Promise.resolve()
      expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true)
      expect(field().readOnly).toBe(true)
    } finally {
      vi.mocked(chrome.storage.local.get).mockReset()
    }
  })

  it("keeps what is typed while a save is running", async () => {
    render(<OptionsPage />)
    let finish = () => {}
    vi.mocked(chrome.storage.local.set).mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve)),
    )
    await saveText('{"timings":{"failureThreshold":5}}')
    const later = '{"timings":{"failureThreshold":6}}'
    fireEvent.change(field(), { target: { value: later } })
    finish()
    expect(await screen.findByText("Saved. Check it on YouTube.")).toBeTruthy()
    expect(field().value).toBe(later)
  })
})
