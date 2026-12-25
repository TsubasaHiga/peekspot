// The hotspot circle and progress ring. One per page, moved to match its target.
// pointer-events: none keeps it from interfering with YouTube's clicks and hovers

import type { MarkerView } from "~lib/controller"
import type { Rect } from "~lib/hotspot"

export const MARKER_ATTR = "data-cheetah-marker"
const SVG_NS = "http://www.w3.org/2000/svg"
const RADIUS = 40
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export const createMarker = (doc: Document = document): MarkerView & { dispose(): void } => {
  let root: HTMLDivElement | null = null
  let ring: SVGCircleElement | null = null
  let dwellingSince: number | null = null

  const ensure = () => {
    if (root?.isConnected) return
    root = doc.createElement("div")
    root.setAttribute(MARKER_ATTR, "")
    root.setAttribute("aria-hidden", "true")
    Object.assign(root.style, {
      position: "fixed",
      left: "0px",
      top: "0px",
      width: "0px",
      height: "0px",
      pointerEvents: "none",
      zIndex: "2147483000",
      display: "none",
      boxSizing: "border-box",
    } satisfies Partial<CSSStyleDeclaration>)
    const svg = doc.createElementNS(SVG_NS, "svg")
    svg.setAttribute("viewBox", "0 0 100 100")
    svg.setAttribute("width", "100%")
    svg.setAttribute("height", "100%")
    const base = doc.createElementNS(SVG_NS, "circle")
    for (const [k, v] of Object.entries({
      cx: "50",
      cy: "50",
      r: String(RADIUS),
      fill: "rgba(0,0,0,0.18)",
      stroke: "rgba(255,255,255,0.75)",
      "stroke-width": "4",
    }))
      base.setAttribute(k, v)
    ring = doc.createElementNS(SVG_NS, "circle")
    for (const [k, v] of Object.entries({
      cx: "50",
      cy: "50",
      r: String(RADIUS),
      fill: "none",
      stroke: "#ffffff",
      "stroke-width": "8",
      "stroke-linecap": "round",
      transform: "rotate(-90 50 50)",
      "stroke-dasharray": String(CIRCUMFERENCE),
      "stroke-dashoffset": String(CIRCUMFERENCE),
    }))
      ring.setAttribute(k, v)
    svg.append(base, ring)
    root.append(svg)
    root.style.filter = "drop-shadow(0 1px 2px rgba(0,0,0,0.45))"
    ;(doc.documentElement ?? doc.body).append(root)
  }

  const setProgress = (durationMs: number | null) => {
    if (!ring) return
    if (durationMs === null) {
      ring.style.transition = "none"
      ring.setAttribute("stroke-dashoffset", String(CIRCUMFERENCE))
      return
    }
    // Reset to empty before filling (a transition to the same value doesn't run)
    ring.style.transition = "none"
    ring.setAttribute("stroke-dashoffset", String(CIRCUMFERENCE))
    void ring.getBoundingClientRect()
    ring.style.transition = `stroke-dashoffset ${durationMs}ms linear`
    ring.setAttribute("stroke-dashoffset", "0")
  }

  return {
    show(rect: Rect, dwelling) {
      ensure()
      if (!root) return
      Object.assign(root.style, {
        display: "block",
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      })
      const since = dwelling?.since ?? null
      if (since !== dwellingSince) {
        dwellingSince = since
        setProgress(dwelling ? dwelling.durationMs : null)
      }
    },
    hide() {
      dwellingSince = null
      if (root) root.style.display = "none"
      setProgress(null)
    },
    dispose() {
      root?.remove()
      root = null
      ring = null
    },
  }
}
