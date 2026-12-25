// DOM profile: declarative data holding only the values needed to match YouTube's DOM.
// It says where to look, what to let through, and which strategy to use. How things work stays in code.
//
// Store policy (MV3) means remotely fetched data can't contain logic. No expressions, scripts, regular
// expressions, or nested conditions: strategies and events are only picked from options the code offers.

export const PROFILE_SCHEMA_VERSION = 1

// Never block leaving (out / leave). YouTube couldn't end the preview without it
export const BLOCKABLE_EVENTS = [
  "pointerover",
  "pointerenter",
  "mouseover",
  "mouseenter",
  "pointermove",
  "mousemove",
] as const
export type BlockableEvent = (typeof BLOCKABLE_EVENTS)[number]

// Events synthesized on trigger, in array order (enter events go one by one from the target to ancestors)
export const SYNTH_EVENTS = [
  "pointerover",
  "pointerenter",
  "mouseover",
  "mouseenter",
  "pointermove",
  "mousemove",
] as const
export type SynthEvent = (typeof SYNTH_EVENTS)[number]

// How to trigger. v1 has synthetic events only. New strategies are added in code, then listed here
export const STRATEGIES = ["synthetic"] as const
export type Strategy = (typeof STRATEGIES)[number]

export const NOTICE_LEVELS = ["info", "known-issue"] as const
export type NoticeLevel = (typeof NOTICE_LEVELS)[number]

export interface Notice {
  level: NoticeLevel
  message: { en: string }
  url?: string
}

export interface DomProfile {
  schemaVersion: typeof PROFILE_SCHEMA_VERSION
  revision: string
  selectors: {
    // The thumbnail. The hotspot is placed relative to its rect
    thumbnail: string[]
    // Where YouTube detects a hover (the whole card in the new UI, where hovering the title starts a
    // preview too). Hovers inside are blocked together. If none matches, the thumbnail itself is used
    hoverRoot: string[]
    // Elements that appear as a preview (the shared video, and animated images inside thumbnails)
    preview: string[]
    // Areas where standard YouTube may show no preview. A missing one isn't counted as a failure
    previewOptional: string[]
    // Previews that appear together with the buttons. Hidden until triggered from the circle
    hiddenUntilTriggered: string[]
    // Thumbnails in here are left alone (the main player, Shorts, and so on)
    exclude: string[]
  }
  events: {
    block: BlockableEvent[]
    synthesize: SynthEvent[]
  }
  // Per-event targets that show only buttons such as "Watch later" when the pointer enters a card.
  // Kept separate because sending mouseenter to a new-UI card would start the preview too
  controls: {
    mouseover: string[]
    mouseenter: string[]
  }
  strategy: Strategy
  timings: {
    selfCheckTimeoutMs: number
    failureThreshold: number
    scrollMoveThresholdPx: number
  }
  // Pages where the extension does nothing, by path prefix
  excludePaths: string[]
  notice: Notice | null
}

// The unit (key) that layers can override. Merging works per key
export const PROFILE_KEYS = [
  "selectors.thumbnail",
  "selectors.hoverRoot",
  "selectors.preview",
  "selectors.previewOptional",
  "selectors.hiddenUntilTriggered",
  "selectors.exclude",
  "events.block",
  "events.synthesize",
  "controls.mouseover",
  "controls.mouseenter",
  "strategy",
  "timings.selfCheckTimeoutMs",
  "timings.failureThreshold",
  "timings.scrollMoveThresholdPx",
  "excludePaths",
  "notice",
] as const
export type ProfileKey = (typeof PROFILE_KEYS)[number]

export const LAYERS = ["bundled", "remote", "local"] as const
export type Layer = (typeof LAYERS)[number]

export interface ProfileError {
  layer: Layer
  key: ProfileKey | "schemaVersion" | "root"
  message: string
}

export interface ResolvedProfile {
  profile: DomProfile
  sources: Record<ProfileKey, Layer>
  errors: ProfileError[]
  // The official revision in effect (the bundled one if there is no remote)
  officialRevision: string
}

export const LIMITS = {
  selectorsPerKey: 20,
  selectorLength: 200,
  pathsPerKey: 20,
  pathLength: 100,
  noticeLength: 300,
  urlLength: 300,
  revisionLength: 40,
} as const

export const TIMING_RANGES = {
  selfCheckTimeoutMs: { min: 500, max: 10000 },
  failureThreshold: { min: 1, max: 10 },
  scrollMoveThresholdPx: { min: 1, max: 50 },
} as const

// Selectors too broad for a thumbnail (they would block hovering on the whole page)
const FORBIDDEN_THUMBNAIL = new Set([
  "*",
  "html",
  "body",
  ":root",
  "ytd-app",
  "#content",
  "#page-manager",
  "ytd-page-manager",
  "a",
  "div",
  "img",
])

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

type Check<T> = { ok: true; value: T } | { ok: false; message: string }

const isValidSelector = (selector: string): boolean => {
  try {
    document.createDocumentFragment().querySelector(selector)
    return true
  } catch {
    return false
  }
}

// Skips the syntax check without a document (service worker). The content script and options page always run it
const selectorSyntaxError = (selector: string): string | null => {
  if (typeof document === "undefined") return null
  // An unclosed selector passes on its own, but swallows the ones after it when joined.
  // Adding a newline exposes open quotes, and adding ")" exposes open parentheses
  const closed = isValidSelector(`${selector}\n, *`) && !isValidSelector(`${selector})`)
  return closed ? null : `invalid selector syntax: ${selector}`
}

const checkSelectors = (
  v: unknown,
  { allowEmpty, forbidBroad }: { allowEmpty: boolean; forbidBroad: boolean },
): Check<string[]> => {
  if (!Array.isArray(v)) return { ok: false, message: "must be a list of strings" }
  if (!allowEmpty && v.length === 0) return { ok: false, message: "can’t be empty" }
  if (v.length > LIMITS.selectorsPerKey)
    return { ok: false, message: `has more than ${LIMITS.selectorsPerKey} items` }
  const out: string[] = []
  for (const s of v) {
    if (typeof s !== "string" || s.trim() === "")
      return { ok: false, message: "contains an empty string" }
    if (s.length > LIMITS.selectorLength)
      return {
        ok: false,
        message: `has a selector longer than ${LIMITS.selectorLength} characters`,
      }
    // One selector per entry: joining several with commas would bypass the count limit and the breadth check
    if (s.includes(","))
      return { ok: false, message: `use one selector per item, without commas: ${s}` }
    // These go into a CSS rule, so keep comments and braces from adding other rules
    if (/\/\*|[{}]/.test(s))
      return { ok: false, message: `comments and braces aren’t allowed: ${s}` }
    const trimmed = s.trim()
    if (forbidBroad && FORBIDDEN_THUMBNAIL.has(trimmed.toLowerCase()))
      return { ok: false, message: `selector is too broad: ${trimmed}` }
    const syntax = selectorSyntaxError(trimmed)
    if (syntax) return { ok: false, message: syntax }
    out.push(trimmed)
  }
  return { ok: true, value: out }
}

const checkEnumList = <T extends string>(v: unknown, allowed: readonly T[]): Check<T[]> => {
  if (!Array.isArray(v) || v.length === 0)
    return { ok: false, message: "must be a list with at least one item" }
  const out: T[] = []
  for (const s of v) {
    if (typeof s !== "string" || !(allowed as readonly string[]).includes(s))
      return {
        ok: false,
        message: `unknown value: ${String(s)} (choose from ${allowed.join(", ")})`,
      }
    if (!out.includes(s as T)) out.push(s as T)
  }
  return { ok: true, value: out }
}

const checkInt = (v: unknown, range: { min: number; max: number }): Check<number> => {
  if (typeof v !== "number" || !Number.isInteger(v))
    return { ok: false, message: "must be a whole number" }
  if (v < range.min || v > range.max)
    return { ok: false, message: `must be between ${range.min} and ${range.max}` }
  return { ok: true, value: v }
}

const checkPaths = (v: unknown): Check<string[]> => {
  if (!Array.isArray(v)) return { ok: false, message: "must be a list of strings" }
  if (v.length > LIMITS.pathsPerKey)
    return { ok: false, message: `has more than ${LIMITS.pathsPerKey} items` }
  for (const p of v) {
    if (typeof p !== "string" || !p.startsWith("/") || p.length > LIMITS.pathLength)
      return {
        ok: false,
        message: `paths must start with "/" and be up to ${LIMITS.pathLength} characters`,
      }
  }
  return { ok: true, value: [...(v as string[])] }
}

const isHttpsUrl = (v: unknown): v is string => {
  if (typeof v !== "string" || v.length > LIMITS.urlLength) return false
  try {
    return new URL(v).protocol === "https:"
  } catch {
    return false
  }
}

const checkNotice = (v: unknown): Check<Notice | null> => {
  if (v === null) return { ok: true, value: null }
  if (!isRecord(v)) return { ok: false, message: "must be an object or null" }
  if (!(NOTICE_LEVELS as readonly unknown[]).includes(v.level))
    return { ok: false, message: `level must be one of ${NOTICE_LEVELS.join(", ")}` }
  if (!isRecord(v.message)) return { ok: false, message: "message must be an object" }
  const text = v.message.en
  if (typeof text !== "string" || text === "" || text.length > LIMITS.noticeLength)
    return { ok: false, message: `message.en must be 1 to ${LIMITS.noticeLength} characters` }
  if (v.url !== undefined && !isHttpsUrl(v.url))
    return { ok: false, message: "url must be an https URL" }
  return {
    ok: true,
    value: {
      level: v.level as NoticeLevel,
      message: { en: text },
      ...(v.url ? { url: v.url as string } : {}),
    },
  }
}

const CHECKS: Record<ProfileKey, (v: unknown) => Check<unknown>> = {
  "selectors.thumbnail": (v) => checkSelectors(v, { allowEmpty: false, forbidBroad: true }),
  "selectors.hoverRoot": (v) => checkSelectors(v, { allowEmpty: true, forbidBroad: true }),
  "selectors.preview": (v) => checkSelectors(v, { allowEmpty: false, forbidBroad: true }),
  "selectors.previewOptional": (v) => checkSelectors(v, { allowEmpty: true, forbidBroad: true }),
  "selectors.hiddenUntilTriggered": (v) =>
    checkSelectors(v, { allowEmpty: true, forbidBroad: true }),
  "selectors.exclude": (v) => checkSelectors(v, { allowEmpty: true, forbidBroad: false }),
  "events.block": (v) => checkEnumList(v, BLOCKABLE_EVENTS),
  "events.synthesize": (v) => checkEnumList(v, SYNTH_EVENTS),
  "controls.mouseover": (v) => checkSelectors(v, { allowEmpty: true, forbidBroad: true }),
  "controls.mouseenter": (v) => checkSelectors(v, { allowEmpty: true, forbidBroad: true }),
  strategy: (v) =>
    typeof v === "string" && (STRATEGIES as readonly string[]).includes(v)
      ? { ok: true, value: v }
      : { ok: false, message: `must be one of ${STRATEGIES.join(", ")}` },
  "timings.selfCheckTimeoutMs": (v) => checkInt(v, TIMING_RANGES.selfCheckTimeoutMs),
  "timings.failureThreshold": (v) => checkInt(v, TIMING_RANGES.failureThreshold),
  "timings.scrollMoveThresholdPx": (v) => checkInt(v, TIMING_RANGES.scrollMoveThresholdPx),
  excludePaths: checkPaths,
  notice: checkNotice,
}

// Reads a value by an "a.b" path. Returns { present: false } if it doesn't exist
const readKey = (obj: unknown, key: ProfileKey): { present: boolean; value?: unknown } => {
  let cur: unknown = obj
  for (const part of key.split(".")) {
    if (!isRecord(cur) || !(part in cur)) return { present: false }
    cur = cur[part]
  }
  return { present: true, value: cur }
}

const writeKey = (obj: Record<string, unknown>, key: ProfileKey, value: unknown) => {
  const parts = key.split(".")
  let cur = obj
  for (const part of parts.slice(0, -1)) {
    if (!isRecord(cur[part])) cur[part] = {}
    cur = cur[part] as Record<string, unknown>
  }
  cur[parts[parts.length - 1] as string] = value
}

const readRevision = (layer: unknown): string | null => {
  if (!isRecord(layer)) return null
  const r = layer.revision
  return typeof r === "string" && r.length > 0 && r.length <= LIMITS.revisionLength ? r : null
}

// Whether to accept a layer. schemaVersion is required for remote, optional for local (current if omitted)
const acceptLayer = (
  layer: Layer,
  raw: unknown,
  errors: ProfileError[],
  { requireSchema }: { requireSchema: boolean },
): Record<string, unknown> | null => {
  if (raw === undefined || raw === null) return null
  if (!isRecord(raw)) {
    errors.push({ layer, key: "root", message: "must be a JSON object" })
    return null
  }
  const v = raw.schemaVersion
  if (v === undefined && !requireSchema) return raw
  if (v !== PROFILE_SCHEMA_VERSION) {
    errors.push({
      layer,
      key: "schemaVersion",
      message: `version ${String(v)} isn’t supported (this version reads ${PROFILE_SCHEMA_VERSION})`,
    })
    return null
  }
  return raw
}

export const validateKey = (key: ProfileKey, value: unknown): Check<unknown> => CHECKS[key](value)

// Overrides key by key in this order: bundled < official (remote) < local edits.
// Only invalid keys fall back to the layer below (the whole layer isn't discarded)
export const resolveProfile = (layers: {
  bundled: DomProfile
  remote?: unknown
  local?: unknown
}): ResolvedProfile => {
  const errors: ProfileError[] = []
  const remote = acceptLayer("remote", layers.remote, errors, { requireSchema: true })
  const local = acceptLayer("local", layers.local, errors, { requireSchema: false })
  const out: Record<string, unknown> = structuredClone(layers.bundled) as unknown as Record<
    string,
    unknown
  >
  const sources = {} as Record<ProfileKey, Layer>
  for (const key of PROFILE_KEYS) {
    sources[key] = "bundled"
    for (const [layer, obj] of [
      ["remote", remote],
      ["local", local],
    ] as const) {
      if (!obj) continue
      const read = readKey(obj, key)
      if (!read.present) continue
      const checked = CHECKS[key](read.value)
      if (checked.ok) {
        writeKey(out, key, checked.value)
        sources[key] = layer
      } else {
        errors.push({ layer, key, message: checked.message })
      }
    }
  }
  const officialRevision = (remote && readRevision(remote)) ?? layers.bundled.revision
  const localRevision = local ? readRevision(local) : null
  out.revision = localRevision ? `${officialRevision}+local` : officialRevision
  out.schemaVersion = PROFILE_SCHEMA_VERSION
  return { profile: out as unknown as DomProfile, sources, errors, officialRevision }
}

export const officialProfile = (layers: { bundled: DomProfile; remote?: unknown }): DomProfile =>
  resolveProfile({ bundled: layers.bundled, remote: layers.remote }).profile

// Local edits whose official value changed after the edit. base holds the official values at edit time.
// Lets users notice that an old override is keeping an official fix from reaching them
export const overriddenOfficialKeys = (layers: {
  bundled: DomProfile
  remote?: unknown
  local?: unknown
  base?: unknown
}): ProfileKey[] => {
  const official = officialProfile(layers)
  return PROFILE_KEYS.filter((key) => {
    if (!readKey(layers.local, key).present) return false
    const base = readKey(layers.base, key)
    return (
      base.present && JSON.stringify(base.value) !== JSON.stringify(readKey(official, key).value)
    )
  })
}

// Keys editable in the Customize screen. notice is an announcement from the developer, so it's left out
export const EDITABLE_KEYS = PROFILE_KEYS.filter((key) => key !== "notice")

const pick = (profile: DomProfile, keys: readonly ProfileKey[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const key of keys) writeKey(out, key, readKey(profile, key).value)
  return out
}

export const editableValues = (profile: DomProfile): Record<string, unknown> =>
  pick(profile, EDITABLE_KEYS)

// Allow non-editable metadata so that a whole official profile or shared snippet can be pasted
const IGNORED_NAMES = new Set(["schemaVersion", "revision", "notice"])

const unknownNames = (value: Record<string, unknown>, prefix = ""): string[] =>
  Object.entries(value).flatMap(([name, v]) => {
    const path = prefix + name
    if (prefix === "" && IGNORED_NAMES.has(name)) return []
    // A literal "a.b" name would never be read and would be silently ignored
    if (name.includes(".")) return [path]
    if ((EDITABLE_KEYS as readonly string[]).includes(path)) return []
    const isGroup = EDITABLE_KEYS.some((key) => key.startsWith(`${path}.`))
    return isGroup && isRecord(v) ? unknownNames(v, `${path}.`) : [path]
  })

export type EditResult =
  // edits holds only keys that differ from the official values. null if there are none
  { ok: true; edits: Record<string, unknown> | null } | { ok: false; errors: string[] }

// Turns the editor text into local edits to save. Keys that aren't written keep their current value
export const applyEdit = (
  layers: { bundled: DomProfile; remote?: unknown; local?: unknown },
  input: Record<string, unknown>,
): EditResult => {
  const unknown = unknownNames(input)
  if (unknown.length > 0) return { ok: false, errors: unknown.map((n) => `${n}: unknown name`) }
  const { notice: _notice, ...values } = input
  const current = resolveProfile(layers).profile
  const next = resolveProfile({ bundled: current, local: values })
  if (next.errors.length > 0)
    return { ok: false, errors: next.errors.map((e) => `${e.key}: ${e.message}`) }
  const official = officialProfile(layers)
  const changed = EDITABLE_KEYS.filter(
    (key) =>
      JSON.stringify(readKey(next.profile, key).value) !==
      JSON.stringify(readKey(official, key).value),
  )
  return { ok: true, edits: changed.length > 0 ? pick(next.profile, changed) : null }
}

// Path prefix match
export const isExcludedPath = (pathname: string, excludePaths: readonly string[]): boolean =>
  excludePaths.some((p) => pathname.startsWith(p))

// Parses the local edit text. Returns the reason if it isn't valid JSON
export const parseLocalText = (
  text: string,
): { ok: true; value: Record<string, unknown> | null } | { ok: false; message: string } => {
  if (text.trim() === "") return { ok: true, value: null }
  try {
    const v: unknown = JSON.parse(text)
    if (!isRecord(v)) return { ok: false, message: "must be a JSON object ({ ... })" }
    return { ok: true, value: v }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}
