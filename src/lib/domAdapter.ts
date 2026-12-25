// The only place that touches YouTube's DOM. Every selector comes from the DOM profile,
// never from here (when the DOM changes, fix the profile, not the code).
//
// Principles:
// - Don't block if no thumbnail is found or something throws (just fall back to standard YouTube)
// - Don't rely on YouTube's internal properties (such as Polymer's .data) or internal APIs

import { overlaps, type Rect } from "~lib/hotspot"
import type { DomProfile, SynthEvent } from "~lib/profile"

const join = (selectors: readonly string[]) => selectors.join(", ")

const closestSafe = (el: Element, selector: string): Element | null => {
  if (!selector) return null
  try {
    return el.closest(selector)
  } catch {
    return null
  }
}

const toRect = (r: DOMRect | DOMRectReadOnly): Rect => ({
  x: r.left,
  y: r.top,
  width: r.width,
  height: r.height,
})

// An "item" is the unit where YouTube detects a hover (hoverRoot, or the thumbnail itself if none).
// The state machine works per item, and the hotspot is placed within the item's thumbnail rect
export const createDomQueries = (getProfile: () => DomProfile, doc: Document = document) => {
  const thumbSel = () => join(getProfile().selectors.thumbnail)
  const rootSel = () => join(getProfile().selectors.hoverRoot)
  const previewSel = () => join(getProfile().selectors.preview)
  const excludeSel = () => join(getProfile().selectors.exclude)

  const thumbnailIn = (item: Element): Element | null => {
    const sel = thumbSel()
    try {
      return item.matches(sel) ? item : item.querySelector(sel)
    } catch {
      return null
    }
  }

  const itemOf = (el: Element): Element | null => {
    const item = closestSafe(el, rootSel()) ?? closestSafe(el, thumbSel())
    if (!item) return null
    // An edited selector that matches body would block hovering on the whole page
    if (item.contains(doc.body)) return null
    if (closestSafe(item, excludeSel())) return null
    // Skip items whose thumbnail is missing or hidden (text-only cards, courses, and so on)
    const thumb = thumbnailIn(item)
    return thumb && thumb.getBoundingClientRect().width > 0 ? item : null
  }

  const isInPreview = (target: EventTarget | null): boolean =>
    target instanceof Element && closestSafe(target, previewSel()) !== null

  const previewElement = (): Element | null => {
    for (const s of getProfile().selectors.preview) {
      try {
        const el = doc.querySelector(s)
        if (el) return el
      } catch {
        // Validation already rejects invalid selectors. This is just in case
      }
    }
    return null
  }

  // When a preview covers the item, find the item beneath it by position
  const resolveThumbnail = (target: EventTarget | null, x?: number, y?: number): Element | null => {
    if (!(target instanceof Element)) return null
    const direct = itemOf(target)
    if (direct) return direct
    if (!isInPreview(target) || x === undefined || y === undefined) return null
    const stack = typeof doc.elementsFromPoint === "function" ? doc.elementsFromPoint(x, y) : []
    for (const el of stack) {
      if (isInPreview(el)) continue
      const item = itemOf(el)
      if (item) return item
    }
    return null
  }

  // An item's rect is its thumbnail's rect (used for the hotspot and for preview overlap)
  const rectOf = (item: Element): Rect =>
    toRect((thumbnailIn(item) ?? item).getBoundingClientRect())

  const isPreviewActiveFor = (item: Element): boolean => {
    const thumb = rectOf(item)
    return [...doc.querySelectorAll(previewSel())].some((el) =>
      overlaps(toRect(el.getBoundingClientRect()), thumb),
    )
  }

  const isPreviewOptional = (item: Element): boolean =>
    closestSafe(item, join(getProfile().selectors.previewOptional)) !== null

  // Bubbling would reach YouTube's page-wide hover handling and could start the preview too
  const showControls = (item: Element, x: number, y: number) => {
    const { controls } = getProfile()
    for (const type of ["mouseover", "mouseenter"] as const) {
      const sel = join(controls[type])
      if (!sel) continue
      for (const el of item.matches(sel) ? [item] : item.querySelectorAll(sel))
        el.dispatchEvent(makeEvent(type, x, y, false))
    }
  }

  let hiding: HTMLStyleElement | null = null
  const hidePreview = (hidden: boolean) => {
    if (!hidden) {
      hiding?.remove()
      return
    }
    hiding ??= doc.createElement("style")
    // Applies only inside cards, so pasting a selector that matches the whole page can't blank it
    const { hoverRoot, thumbnail, hiddenUntilTriggered } = getProfile().selectors
    const card = `:is(${join([...hoverRoot, ...thumbnail])})`
    hiding.textContent = hiddenUntilTriggered
      .map((s) => `${card} ${s} { display: none !important }`)
      .join("\n")
    if (!hiding.isConnected) doc.documentElement.append(hiding)
  }

  // Items visible on screen
  const visibleItems = (): Set<Element> => {
    const items = new Set<Element>()
    const sel = thumbSel()
    if (!sel) return items
    const { innerWidth, innerHeight } = doc.defaultView ?? window
    for (const thumb of doc.querySelectorAll(sel)) {
      const r = thumb.getBoundingClientRect()
      if (r.width === 0 || r.bottom <= 0 || r.top >= innerHeight) continue
      if (r.right <= 0 || r.left >= innerWidth) continue
      const item = itemOf(thumb)
      if (item) items.add(item)
    }
    return items
  }

  // Whether the item is on top at that point (false under the header, a dialog, or a preview)
  const isOnTop = (item: Element, x: number, y: number): boolean =>
    item.contains(doc.elementFromPoint(x, y))

  return {
    visibleItems,
    isOnTop,
    itemOf,
    thumbnailIn,
    resolveThumbnail,
    isInPreview,
    previewElement,
    rectOf,
    isPreviewActiveFor,
    isPreviewOptional,
    showControls,
    hidePreview,
  }
}

const ENTER_EVENTS = new Set<SynthEvent>(["pointerenter", "mouseenter"])

// Don't pass view: window differs between the content script's isolated world and the page, so the
// type check can throw. YouTube doesn't use view (confirmed on the live site)
const makeEvent = (type: SynthEvent, x: number, y: number, bubbles: boolean): Event => {
  const init = { cancelable: true, composed: true, clientX: x, clientY: y, bubbles }
  return type.startsWith("pointer") && typeof PointerEvent === "function"
    ? new PointerEvent(type, { ...init, pointerType: "mouse", isPrimary: true })
    : new MouseEvent(type.replace("pointer", "mouse"), init)
}

// Sends events in the same order as a real hover. enter events don't bubble, so they go one by one
// from the target up to its ancestors. YouTube also checks that the pointer is really there
// (confirmed on the live site), so the target is the element under the pointer, within the item
export const dispatchSyntheticHover = (
  thumb: Element,
  x: number,
  y: number,
  events: readonly SynthEvent[],
  doc: Document = document,
) => {
  let target: Element = thumb
  try {
    const under = typeof doc.elementFromPoint === "function" ? doc.elementFromPoint(x, y) : null
    if (under && thumb.contains(under)) target = under
  } catch {
    // If nothing is found at that point, send to the thumbnail itself
  }
  for (const type of events) {
    if (ENTER_EVENTS.has(type)) {
      for (let el: Element | null = target; el && el !== doc.documentElement; el = el.parentElement)
        el.dispatchEvent(makeEvent(type, x, y, false))
    } else {
      target.dispatchEvent(makeEvent(type, x, y, true))
    }
  }
}
