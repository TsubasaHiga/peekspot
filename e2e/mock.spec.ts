import type { Page } from "@playwright/test"
import { PORT_POPUP } from "../src/lib/messages"
import { HEALTH_KEY, LOCAL_PROFILE_KEY } from "../src/lib/storageKeys"
import { test as base, expect, moveTo } from "./fixtures"
import { mockPage } from "./mockPage"

declare global {
  interface Window {
    starts: number
    ends: number
    moves: number
    noPreview?: boolean
    saved?: number
    port?: chrome.runtime.Port
  }
}

// Right beside the first card. Coming from farther away can start a standard preview on a card in between
const OUTSIDE = [5, 130] as const
const CIRCLE = [60, 60] as const
const MIDDLE = [200, 130] as const
const TITLE = [200, 235] as const

const test = base.extend<{ open: (path?: string) => Promise<Page> }>({
  open: async ({ ext }, use) => {
    await ext.context.route("https://www.youtube.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: mockPage(route.request().url()) }),
    )
    await use(async (path = "/") => {
      const page = await ext.context.newPage()
      await page.goto(`https://www.youtube.com${path}`)
      await page.waitForTimeout(500)
      await moveTo(page, ...OUTSIDE)
      return page
    })
  },
})

const counts = (page: Page) => page.evaluate(() => [window.starts, window.ends])
const wait = (page: Page, ms: number) => page.waitForTimeout(ms)

test("plays only after resting on the circle", async ({ open }) => {
  const page = await open()
  await moveTo(page, ...MIDDLE)
  await wait(page, 1500)
  await moveTo(page, ...TITLE)
  await wait(page, 1500)
  expect(await counts(page)).toEqual([0, 0])
  await moveTo(page, ...CIRCLE)
  await wait(page, 300)
  expect(await counts(page)).toEqual([0, 0])
  await wait(page, 900)
  expect(await counts(page)).toEqual([1, 0])
  await moveTo(page, 150, 150)
  await wait(page, 3500)
  expect(await counts(page), "keeps playing anywhere on the thumbnail").toEqual([1, 0])
  await moveTo(page, ...OUTSIDE)
  await expect.poll(() => counts(page)).toEqual([1, 1])
})

test("moving to another card ends the preview without starting one", async ({ open }) => {
  const page = await open()
  await moveTo(page, ...CIRCLE)
  await wait(page, 1200)
  await moveTo(page, 500, 150)
  await wait(page, 1200)
  expect(await counts(page)).toEqual([1, 1])
})

test("a circle that scrolls under the pointer does nothing until the mouse moves", async ({
  open,
  save,
}) => {
  const page = await open()
  // Long enough that playback can't start before the next step, even on a slow machine
  await save({ dwellMs: 2000 })
  await wait(page, 300)
  await moveTo(page, 60, 330)
  await page.mouse.wheel(0, 50)
  await wait(page, 2800)
  expect(await counts(page)).toEqual([0, 0])
  await moveTo(page, 70, 300)
  await expect.poll(() => counts(page)).toEqual([1, 0])
})

test("a click cancels the countdown", async ({ open, save }) => {
  const page = await open()
  await save({ dwellMs: 2000 })
  await wait(page, 300)
  await moveTo(page, ...CIRCLE)
  await page.mouse.down()
  await page.mouse.up()
  await wait(page, 2800)
  expect(await counts(page)).toEqual([0, 0])
})

test("a drag reaches YouTube", async ({ open }) => {
  const page = await open()
  await page.mouse.down()
  await page.evaluate(() => {
    window.moves = 0
  })
  await moveTo(page, ...MIDDLE)
  expect(await page.evaluate(() => window.moves)).toBeGreaterThan(0)
  await page.mouse.up()
})

test("settings and local detection apply to open pages", async ({ open, save, ext }) => {
  const page = await open()
  await save({ position: "bottom-right", dwellMs: 1500 })
  await wait(page, 300)
  await moveTo(page, ...CIRCLE)
  await wait(page, 1200)
  expect(await counts(page), "the old spot").toEqual([0, 0])
  await moveTo(page, 335, 195)
  await wait(page, 1000)
  expect(await counts(page), "the new delay").toEqual([0, 0])
  await expect.poll(() => counts(page)).toEqual([1, 0])
  await moveTo(page, ...OUTSIDE)
  await ext.worker.evaluate(
    (key) => chrome.storage.local.set({ [key]: { text: "", value: { excludePaths: ["/"] } } }),
    LOCAL_PROFILE_KEY,
  )
  await wait(page, 300)
  await moveTo(page, ...MIDDLE)
  await expect.poll(() => counts(page), "an excluded page").toEqual([2, 1])
})

test("turning it off gives YouTube its hover back", async ({ open, save }) => {
  const page = await open()
  await save({ enabled: false })
  await wait(page, 300)
  await moveTo(page, ...MIDDLE)
  await expect.poll(() => counts(page)).toEqual([1, 0])
})

test("three failed previews hand control back to YouTube", async ({ open, ext }) => {
  const page = await open()
  await page.evaluate(() => {
    window.noPreview = true
  })
  for (const x of [60, 400, 740]) {
    await moveTo(page, ...OUTSIDE)
    await moveTo(page, x, 60)
    await wait(page, 4200)
  }
  expect(await ext.worker.evaluate(() => chrome.action.getBadgeText({}))).toBe("!")
  expect(await ext.worker.evaluate((k) => chrome.storage.local.get(k), HEALTH_KEY)).toMatchObject({
    [HEALTH_KEY]: { status: "broken" },
  })
  await page.evaluate(() => {
    window.noPreview = false
  })
  await moveTo(page, ...OUTSIDE)
  await moveTo(page, ...MIDDLE)
  await expect.poll(() => counts(page)).toEqual([1, 0])
})

test("an update shows NEW until it is seen and open tabs are reloaded", async ({ open, ext }) => {
  const page = await open()
  await ext.update()
  const viewer = await ext.context.newPage()
  await viewer.goto(`chrome-extension://${ext.id}/options.html`)
  const badge = () =>
    viewer.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: "https://www.youtube.com/*" })
      return [
        await chrome.action.getBadgeText({ tabId: tab?.id ?? 0 }),
        await chrome.action.getBadgeText({}),
      ]
    })
  await expect.poll(badge, "this tab and the others").toEqual(["NEW", "NEW"])
  // Same state as opening the popup over a YouTube tab
  const popup = await ext.context.newPage()
  await popup.setViewportSize({ width: 320, height: 600 })
  await popup.addInitScript(() => {
    const query = chrome.tabs.query.bind(chrome.tabs)
    chrome.tabs.query = (() => query({ url: "https://www.youtube.com/*" })) as typeof query
  })
  await popup.goto(`chrome-extension://${ext.id}/popup.html`)
  await expect(popup.getByRole("link", { name: "See what’s new" })).toBeVisible()
  await expect(popup.getByRole("button", { name: "Reload" })).toBeVisible()
  expect(await popup.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(600)
  await expect.poll(badge, "after opening the popup").toEqual(["NEW", ""])
  await page.evaluate(() => history.pushState({}, "", "/watch?v=x"))
  await wait(page, 500)
  expect((await badge())[0], "after moving within YouTube").toBe("NEW")
  await popup.getByRole("button", { name: "Reload" }).click()
  await expect.poll(async () => (await badge())[0]).toBe("")
  await moveTo(page, ...OUTSIDE)
  await wait(page, 500)
  await moveTo(page, ...CIRCLE)
  await expect.poll(() => counts(page)).toEqual([1, 0])
})

test("card buttons work outside the circle while the preview stays hidden", async ({ open }) => {
  const page = await open("/@channel/videos")
  const button = page.locator("#c0 button")
  const preview = page.locator("#c0 animated-thumbnail-overlay-view-model")
  await moveTo(page, ...MIDDLE)
  await expect(button).toBeVisible()
  await expect(preview).toBeHidden()
  await moveTo(page, 341, 59)
  await page.mouse.down()
  await page.mouse.up()
  expect(await page.evaluate(() => window.saved)).toBe(1)
  await moveTo(page, ...OUTSIDE)
  await moveTo(page, ...CIRCLE)
  await expect(preview).toBeVisible()
  await expect(button).toBeVisible()
  await moveTo(page, ...OUTSIDE)
  await expect(button).toHaveCount(0)
})

test("older cards show their buttons without starting a preview", async ({ open }) => {
  const page = await open("/hashtag/old")
  await moveTo(page, ...TITLE)
  await expect(page.locator("#c0 button")).toBeVisible()
  await moveTo(page, ...MIDDLE)
  await wait(page, 1200)
  expect(await counts(page)).toEqual([0, 0])
  await moveTo(page, ...CIRCLE)
  await expect.poll(() => counts(page)).toEqual([1, 0])
})

test("Shorts use the circle in search and are left alone on channels", async ({ open }) => {
  const search = await open("/results")
  await moveTo(search, 200, 300)
  await wait(search, 1200)
  expect(await counts(search)).toEqual([0, 0])
  await moveTo(search, ...CIRCLE)
  await expect.poll(() => counts(search)).toEqual([1, 0])
  await search.close()
  const channel = await open("/@channel/shorts")
  await moveTo(channel, 200, 300)
  await expect.poll(() => counts(channel)).toEqual([1, 0])
})

test("circles show on the page while the popup is open", async ({ open, save, ext }) => {
  const page = await open()
  const circles = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-cheetah-marker]")]
        .filter((e) => e.style.display !== "none")
        .map((e) => [e.offsetLeft, e.offsetTop, e.offsetWidth].map(Math.round).join()),
    )
  expect(await circles()).toEqual([])
  // Open the same port the popup keeps open
  await ext.worker.evaluate(async (name) => {
    const [tab] = await chrome.tabs.query({ url: "https://www.youtube.com/*" })
    ;(globalThis as unknown as Window).port = chrome.tabs.connect(tab?.id ?? 0, { name })
  }, PORT_POPUP)
  await expect.poll(async () => (await circles()).length).toBe(9)
  expect((await circles())[0]).toBe("40,40,56")
  await save({ position: "bottom-right", sizePx: 80 })
  await expect.poll(async () => (await circles())[0]).toBe("280,140,80")
  await page.evaluate(() => {
    const header = document.createElement("div")
    header.style.cssText = "position:fixed;top:0;left:0;right:0;height:230px;z-index:9"
    document.body.append(header)
  })
  await expect.poll(async () => (await circles()).length, "hidden under a header").toBe(6)
  await save({ showMarker: false })
  await expect.poll(circles).toEqual([])
  await save({})
  await expect.poll(async () => (await circles()).length).toBe(6)
  await ext.worker.evaluate(() => (globalThis as unknown as Window).port?.disconnect())
  await expect.poll(circles).toEqual([])
})

for (const [name, width, height] of [
  ["popup", 320, 600],
  ["options", 1000, 900],
] as const) {
  test(`${name} fits and has no errors`, async ({ ext }) => {
    const page = await ext.context.newPage()
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    await page.setViewportSize({ width, height })
    await page.goto(`chrome-extension://${ext.id}/${name}.html`)
    await expect(page.getByRole("heading").first()).toBeVisible()
    const [overflow, full] = await page.evaluate(() => [
      document.documentElement.scrollWidth - innerWidth,
      document.documentElement.scrollHeight,
    ])
    expect(errors).toEqual([])
    expect(overflow).toBeLessThanOrEqual(0)
    // Chrome limits popups to 600px in height
    if (name === "popup") expect(full).toBeLessThanOrEqual(600)
  })
}
