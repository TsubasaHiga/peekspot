// Checks that the production build and DOM profile still match the real YouTube (signed out).
// Watches the standard behavior with the extension off, then compares the same card with it on.
import type { ElementHandle, Page } from "@playwright/test"
import profile from "../profiles/stable.json"
import { expect, moveTo, test } from "./fixtures"

const { selectors } = profile
const OUTDATED = "YouTube may have changed. Check profiles/stable.json"

const PAGES = {
  search: "/results?search_query=cooking+pasta+recipe",
  channel: "/@TED/videos",
  hashtag: "/hashtag/cooking",
  home: "/",
}

// Home is empty without any watch history
const WATCH_FIRST = ["dQw4w9WgXcQ", "jNQXAC9IVRw", "9bZkp7q19f0"]

const visit = async (page: Page, path: string) => {
  const res = await page.goto(`https://www.youtube.com${path}`, { waitUntil: "domcontentloaded" })
  expect(res?.ok(), `could not open ${path}`).toBe(true)
}

// Large images linking to videos or Shorts that aren't inside a card the profile knows
const uncoveredThumbnails = (page: Page) =>
  page.evaluate(({ hoverRoot, exclude }) => {
    const images = [
      ...document.querySelectorAll("a:is([href^='/watch'], [href^='/shorts/']) img"),
    ].filter((e) => e.getBoundingClientRect().width > 150 && !e.closest(exclude.join()))
    return {
      total: images.length,
      uncovered: images
        .filter((e) => !e.closest(hoverRoot.join()))
        .map((e) => {
          const tags: string[] = []
          for (let p = e.parentElement; p && tags.length < 8; p = p.parentElement)
            if (p.localName.includes("-")) tags.push(p.localName)
          return tags.join(" < ")
        }),
    }
  }, selectors)

const cards = async (page: Page) => {
  const list: ElementHandle<Element>[] = []
  for (const h of await page.$$(selectors.hoverRoot.join())) {
    const box = await (await h.$(selectors.thumbnail.join()))?.boundingBox()
    const skip = await h.evaluate((e, s) => !!e.closest(s), selectors.exclude.join())
    if (box && box.width > 150 && !skip) list.push(h)
    // The first one may be an ad
    if (list.length === 5) break
  }
  return list.slice(1)
}

const look = (card: ElementHandle<Element>) =>
  card.evaluate((el, { thumbnail, preview }) => {
    const visible = (e: Element) =>
      e.getBoundingClientRect().width > 0 &&
      e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    const thumb = el.querySelector(thumbnail.join())?.getBoundingClientRect()
    return {
      preview: [...document.querySelectorAll(preview.join())].some((e) => {
        const r = e.getBoundingClientRect()
        return (
          !!thumb &&
          r.width > 0 &&
          r.left < thumb.right &&
          r.right > thumb.left &&
          r.top < thumb.bottom &&
          r.bottom > thumb.top
        )
      }),
      buttons: [...el.querySelectorAll(`:is(${thumbnail.join()}) button[aria-label]`)]
        .filter(visible)
        .map((e) => e.getAttribute("aria-label")),
    }
  }, selectors)

for (const [name, path] of Object.entries(PAGES)) {
  test(`${name}: previews play only from the circle`, async ({ ext, save }) => {
    const page = await ext.context.newPage()
    if (name === "home")
      for (const id of WATCH_FIRST) {
        await visit(page, `/watch?v=${id}`)
        await page.waitForTimeout(4000)
      }
    await save({ enabled: false })
    await visit(page, path)
    await expect
      .poll(async () => (await uncoveredThumbnails(page)).total, {
        message: `no video thumbnails on ${path}. YouTube may be blocking this network`,
        timeout: 15_000,
      })
      .toBeGreaterThan(3)
    await page.waitForTimeout(2000)
    expect((await uncoveredThumbnails(page)).uncovered, `new card type. ${OUTDATED}`).toEqual([])

    const away = () => moveTo(page, 3, 890)
    const thumbBox = async (card: ElementHandle<Element>) => {
      const box = await (await card.$(selectors.thumbnail.join()))?.boundingBox()
      if (!box) throw new Error(`thumbnail disappeared. ${OUTDATED}`)
      return box
    }
    const hoverMiddle = async (card: ElementHandle<Element>) => {
      const box = await thumbBox(card)
      await moveTo(page, box.x + box.width / 2, box.y + box.height * 0.6)
    }

    // Some videos have no preview even on standard YouTube, so look for one that does
    let card: ElementHandle<Element> | undefined
    let native: Awaited<ReturnType<typeof look>> | undefined
    for (const c of await cards(page)) {
      await c.scrollIntoViewIfNeeded()
      await away()
      await hoverMiddle(c)
      await page.waitForTimeout(2500)
      const seen = await look(c)
      if (seen.preview) {
        card = c
        native = seen
        break
      }
    }
    if (!card) throw new Error(`no preview even without PeekSpot (selectors.preview). ${OUTDATED}`)

    await away()
    await expect.poll(async () => (await look(card)).preview).toBe(false)
    await save({})
    await page.waitForTimeout(500)
    await hoverMiddle(card)
    await page.waitForTimeout(2500)
    expect(await look(card), `outside the circle. ${OUTDATED}`).toEqual({
      preview: false,
      buttons: native?.buttons,
    })
    const box = await thumbBox(card)
    // If the profile misses part of the card, hovering the title starts a standard preview
    const title = await (await card.$("h3"))?.boundingBox()
    if (!title) throw new Error(`no title on the card. ${OUTDATED}`)
    await moveTo(page, title.x + 20, title.y + 10)
    await page.waitForTimeout(2000)
    expect((await look(card)).preview, `on the title. ${OUTDATED}`).toBe(false)
    await moveTo(page, box.x + 28, box.y + 28)
    await expect
      .poll(async () => (await look(card)).preview, {
        message: `resting on the circle. ${OUTDATED}`,
        timeout: 5000,
      })
      .toBe(true)
    await away()
    await expect
      .poll(async () => (await look(card)).preview, { message: `leaving the card. ${OUTDATED}` })
      .toBe(false)
  })
}
