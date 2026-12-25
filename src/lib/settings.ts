// User preferences. Stored in storage.sync, separately from the DOM profile,
// so importing a profile never changes them
export const SETTINGS_KEY = "cheetah:settings"

export const POSITIONS = ["top-left", "top-right", "bottom-left", "bottom-right", "center"] as const
export type Position = (typeof POSITIONS)[number]

export interface Settings {
  enabled: boolean
  // How long to rest on the hotspot (ms)
  dwellMs: number
  position: Position
  // Hotspot size (px). Shrinks on small thumbnails (hotspot.ts)
  sizePx: number
  // Show the hotspot circle when hovering a thumbnail
  showMarker: boolean
  // After a scroll, do nothing until the mouse actually moves
  suppressAfterScroll: boolean
}

export const DWELL_RANGE = { min: 300, max: 2000, step: 100 } as const
export const SIZE_RANGE = { min: 32, max: 120, step: 4 } as const

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  dwellMs: 700,
  position: "top-left",
  sizePx: 56,
  showMarker: true,
  suppressAfterScroll: true,
}

const clampStep = (
  v: unknown,
  range: { min: number; max: number; step: number },
  fallback: number,
): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback
  const stepped = Math.round(v / range.step) * range.step
  return Math.min(range.max, Math.max(range.min, stepped))
}

const isPosition = (v: unknown): v is Position =>
  typeof v === "string" && (POSITIONS as readonly string[]).includes(v)

const asRecord = (raw: unknown): Record<string, unknown> =>
  typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}

const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback)

// Stored values may be from an older version or corrupted, so always pass them through here
export const sanitize = (raw: unknown): Settings => {
  const r = asRecord(raw)
  return {
    enabled: bool(r.enabled, DEFAULT_SETTINGS.enabled),
    dwellMs: clampStep(r.dwellMs, DWELL_RANGE, DEFAULT_SETTINGS.dwellMs),
    position: isPosition(r.position) ? r.position : DEFAULT_SETTINGS.position,
    sizePx: clampStep(r.sizePx, SIZE_RANGE, DEFAULT_SETTINGS.sizePx),
    showMarker: bool(r.showMarker, DEFAULT_SETTINGS.showMarker),
    suppressAfterScroll: bool(r.suppressAfterScroll, DEFAULT_SETTINGS.suppressAfterScroll),
  }
}

// Saving puts only the fields the user changed on top of the raw stored value.
// Writing back the sanitized result would let an old version drop newer fields and sync that everywhere
export const mergeForSave = (raw: unknown, patch: Partial<Settings>): Record<string, unknown> => {
  const stored = asRecord(raw)
  const base = Object.keys(stored).length > 0 ? stored : sanitize(raw)
  return { ...base, ...patch }
}
