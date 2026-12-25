import type { Position } from "~lib/settings"

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

// On small thumbnails (such as related videos), shrink to half the short side so it doesn't cover everything
const MAX_RATIO = 0.5
const MIN_SIZE = 16

export const hotspotSize = (thumb: Rect, sizePx: number): number => {
  const limit = Math.floor(Math.min(thumb.width, thumb.height) * MAX_RATIO)
  return Math.max(MIN_SIZE, Math.min(sizePx, limit))
}

export const hotspotRect = (thumb: Rect, position: Position, sizePx: number): Rect => {
  const size = hotspotSize(thumb, sizePx)
  const left = thumb.x
  const right = thumb.x + thumb.width - size
  const top = thumb.y
  const bottom = thumb.y + thumb.height - size
  const cx = thumb.x + (thumb.width - size) / 2
  const cy = thumb.y + (thumb.height - size) / 2
  const [x, y] =
    position === "top-left"
      ? [left, top]
      : position === "top-right"
        ? [right, top]
        : position === "bottom-left"
          ? [left, bottom]
          : position === "bottom-right"
            ? [right, bottom]
            : [cx, cy]
  return { x, y, width: size, height: size }
}

export const contains = (r: Rect, px: number, py: number): boolean =>
  px >= r.x && px < r.x + r.width && py >= r.y && py < r.y + r.height

// Whether the preview is over the thumbnail (its center being inside counts as overlapping)
export const overlaps = (preview: Rect, thumb: Rect, slack = 8): boolean => {
  if (preview.width <= 0 || preview.height <= 0) return false
  const cx = preview.x + preview.width / 2
  const cy = preview.y + preview.height / 2
  return contains(
    {
      x: thumb.x - slack,
      y: thumb.y - slack,
      width: thumb.width + slack * 2,
      height: thumb.height + slack * 2,
    },
    cx,
    cy,
  )
}
