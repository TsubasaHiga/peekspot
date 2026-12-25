// While the popup is open, shows a circle on every visible thumbnail.
// Changing a setting updates the position, size, and ring speed right away

import type { Rect } from "~lib/hotspot"
import { createMarker } from "~lib/marker"

// Removing a full ring immediately would hide the end of the animation
const RING_HOLD_MS = 300

type Circle = ReturnType<typeof createMarker>

export const createSpotPreview = (
  // Items to show a circle on, and their rects
  targets: () => Map<Element, Rect>,
  newCircle: () => Circle = createMarker,
) => {
  const circles = new Map<Element, Circle>()
  let frame: number | null = null
  let ring: { since: number; durationMs: number } | null = null

  const draw = () => {
    if (ring && performance.now() > ring.since + ring.durationMs + RING_HOLD_MS) ring = null
    const next = targets()
    for (const [el, circle] of circles) {
      if (next.has(el)) continue
      circle.dispose()
      circles.delete(el)
    }
    for (const [el, rect] of next) {
      let circle = circles.get(el)
      if (!circle) {
        circle = newCircle()
        circles.set(el, circle)
      }
      circle.show(rect, ring)
    }
  }

  const stop = () => {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    ring = null
    for (const circle of circles.values()) circle.dispose()
    circles.clear()
  }

  // Draws every frame while open, to keep up with scrolling, lazy loading, and navigation
  const loop = () => {
    try {
      draw()
      frame = requestAnimationFrame(loop)
    } catch {
      stop()
    }
  }

  return {
    start() {
      if (frame === null) loop()
    },
    stop,
    playRing(durationMs: number) {
      if (frame !== null) ring = { since: performance.now(), durationMs }
    },
  }
}
