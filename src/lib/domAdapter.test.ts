import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BUNDLED_PROFILE } from "~lib/bundledProfile"
import { createDomQueries, dispatchSyntheticHover } from "~lib/domAdapter"
import type { DomProfile } from "~lib/profile"

// Reduced fixtures of the structure seen on the real YouTube on 2026-12-23.
// Home uses the new UI (yt-lockup-view-model), search the old one (ytd-thumbnail)
const FIXTURE = `
  <ytd-rich-item-renderer>
    <yt-lockup-view-model id="home">
      <div class="ytLockupViewModelHost">
        <a class="ytLockupViewModelContentImage" href="/watch?v=x">
          <yt-thumbnail-view-model id="home-thumb">
            <div class="ytThumbnailViewModelImage"><img id="home-img" /></div>
          </yt-thumbnail-view-model>
        </a>
        <div id="home-title">Title</div>
      </div>
    </yt-lockup-view-model>
  </ytd-rich-item-renderer>
  <ytd-video-renderer id="search">
    <div id="dismissible">
      <ytd-thumbnail id="search-thumb"><a id="thumbnail"><yt-image><img id="search-img" /></yt-image></a></ytd-thumbnail>
    </div>
  </ytd-video-renderer>
  <ytd-browse page-subtype="home">
    <ytm-shorts-lockup-view-model id="home-short">
      <yt-thumbnail-view-model><img id="home-short-img" /></yt-thumbnail-view-model>
    </ytm-shorts-lockup-view-model>
  </ytd-browse>
  <ytd-browse page-subtype="subscriptions">
    <ytm-shorts-lockup-view-model id="subs-short">
      <yt-thumbnail-view-model><img id="subs-short-img" /></yt-thumbnail-view-model>
    </ytm-shorts-lockup-view-model>
  </ytd-browse>
  <ytd-search>
    <ytm-shorts-lockup-view-model id="search-short">
      <yt-thumbnail-view-model><img id="search-short-img" /></yt-thumbnail-view-model>
    </ytm-shorts-lockup-view-model>
  </ytd-search>
  <ytd-browse page-subtype="channels">
    <ytm-shorts-lockup-view-model id="channel-short">
      <yt-thumbnail-view-model><img id="channel-short-img" /></yt-thumbnail-view-model>
    </ytm-shorts-lockup-view-model>
  </ytd-browse>
  <ytd-video-preview id="video-preview"><video></video></ytd-video-preview>
`

describe("createDomQueries", () => {
  let profile: DomProfile
  beforeEach(() => {
    document.body.innerHTML = FIXTURE
    profile = structuredClone(BUNDLED_PROFILE)
    // jsdom has no layout, so every rect would be 0
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 320, 180),
    )
  })
  afterEach(() => vi.restoreAllMocks())

  const q = () => createDomQueries(() => profile)
  const $ = (id: string) => document.getElementById(id) as Element

  it("resolves the card YouTube listens on, on both the new and the old UI", () => {
    expect(q().resolveThumbnail($("home-img"))).toBe($("home"))
    expect(q().resolveThumbnail($("search-img"))).toBe($("search"))
    expect(q().thumbnailIn($("search"))).toBe($("search-thumb"))
  })

  it("falls back to the thumbnail itself when no hover root matches", () => {
    profile.selectors.hoverRoot = []
    expect(q().resolveThumbnail($("search-img"))).toBe($("search-thumb"))
  })

  it("treats the title as part of the card on the new UI (YouTube previews from there too)", () => {
    expect(q().resolveThumbnail($("home-title"))).toBe($("home"))
  })

  it("measures the hotspot from the thumbnail inside the card", () => {
    expect(q().thumbnailIn($("home"))).toBe($("home-thumb"))
  })

  // Standard YouTube doesn't play Shorts on hover on channel pages and similar (confirmed on 2026-12-24)
  it("handles Shorts only where YouTube previews them", () => {
    expect(q().resolveThumbnail($("home-short-img"))).toBe($("home-short"))
    expect(q().resolveThumbnail($("subs-short-img"))).toBe($("subs-short"))
    expect(q().resolveThumbnail($("search-short-img"))).toBe($("search-short"))
    expect(q().resolveThumbnail($("channel-short-img"))).toBeNull()
  })

  it("shows the card buttons without a page-wide hover, and hides the preview on request", () => {
    const onHost = vi.fn()
    const onBody = vi.fn()
    const onHostEnter = vi.fn()
    document.querySelector(".ytLockupViewModelHost")?.addEventListener("mouseover", onHost)
    document.querySelector(".ytLockupViewModelHost")?.addEventListener("mouseenter", onHostEnter)
    document.body.addEventListener("mouseover", onBody)
    const queries = q()
    queries.showControls($("home"), 1, 1)
    expect(onHost).toHaveBeenCalledTimes(1)
    expect(onHostEnter).not.toHaveBeenCalled()
    expect(onBody).not.toHaveBeenCalled()
    document.body.removeEventListener("mouseover", onBody)

    const onOldCard = vi.fn()
    $("search").addEventListener("mouseenter", onOldCard)
    queries.showControls($("search"), 1, 1)
    expect(onOldCard).toHaveBeenCalledTimes(1)

    const overlay = document.createElement("animated-thumbnail-overlay-view-model")
    $("home-thumb").append(overlay)
    queries.hidePreview(true)
    expect(getComputedStyle(overlay).display).toBe("none")
    queries.hidePreview(false)
    expect(getComputedStyle(overlay).display).not.toBe("none")
  })

  it("never hides the page, even with a selector that matches all of it", () => {
    profile.selectors.hiddenUntilTriggered = ["body:not([x])", "html:not([x])"]
    const queries = q()
    queries.hidePreview(true)
    expect(getComputedStyle(document.body).display).not.toBe("none")
    expect(getComputedStyle(document.documentElement).display).not.toBe("none")
    queries.hidePreview(false)
  })

  it("never treats the whole page as one card", () => {
    profile.selectors.hoverRoot = ["body:is(body)"]
    expect(q().resolveThumbnail($("home-img"))).toBeNull()
  })

  it("ignores cards whose thumbnail is hidden", () => {
    $("home-thumb").getBoundingClientRect = () => new DOMRect(0, 0, 0, 0)
    expect(q().resolveThumbnail($("home-img"))).toBeNull()
  })

  it("recognizes the preview element", () => {
    expect(q().isInPreview(document.querySelector("video"))).toBe(true)
    expect(q().previewElement()).toBe($("video-preview"))
  })

  it("finds the card under the preview that covers it", () => {
    document.elementsFromPoint = () => [$("video-preview"), $("home-img")]
    try {
      expect(q().resolveThumbnail($("video-preview"), 10, 10)).toBe($("home"))
      expect(q().resolveThumbnail($("video-preview"))).toBeNull()
    } finally {
      Reflect.deleteProperty(document, "elementsFromPoint")
    }
  })

  it("counts an animated thumbnail inside the card as a preview", () => {
    const rect = (el: Element, x: number) => {
      el.getBoundingClientRect = () => new DOMRect(x, 0, 320, 180)
    }
    rect($("home-thumb"), 0)
    rect($("search-thumb"), 600)
    rect($("video-preview"), -1000)
    expect(q().isPreviewActiveFor($("home"))).toBe(false)
    const animated = document.createElement("animated-thumbnail-overlay-view-model")
    rect(animated, 0)
    $("home-thumb").append(animated)
    expect(q().isPreviewActiveFor($("home"))).toBe(true)
    expect(q().isPreviewActiveFor($("search"))).toBe(false)
  })

  it("knows where YouTube may show no preview", () => {
    expect(q().isPreviewOptional($("channel-short"))).toBe(true)
    expect(q().isPreviewOptional($("home"))).toBe(false)
  })

  it("follows the profile when YouTube renames an element", () => {
    profile.selectors.thumbnail = ["ytd-thumbnail"]
    profile.selectors.hoverRoot = []
    expect(q().resolveThumbnail($("home-img"))).toBeNull()
    expect(q().resolveThumbnail($("search-img"))).toBe($("search-thumb"))
  })

  it("does not throw on a broken selector (fails open)", () => {
    profile.selectors.thumbnail = ["div[["]
    expect(q().resolveThumbnail($("home-img"))).toBeNull()
  })
})

describe("dispatchSyntheticHover", () => {
  it("sends enter events up to the thumbnail's ancestors and over/move to the target", () => {
    document.body.innerHTML = FIXTURE
    const thumb = document.getElementById("home-thumb") as Element
    const seen: string[] = []
    for (const type of ["pointerover", "mouseover", "mouseenter", "mousemove"]) {
      thumb.addEventListener(type, (e) => {
        if (!e.isTrusted) seen.push(type)
      })
    }
    dispatchSyntheticHover(thumb, 10, 10, BUNDLED_PROFILE.events.synthesize)
    expect(seen).toContain("mouseover")
    expect(seen).toContain("mouseenter")
    expect(seen).toContain("mousemove")
  })
})
