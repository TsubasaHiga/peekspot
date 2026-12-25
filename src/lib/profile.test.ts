import { describe, expect, it } from "vitest"
import { BUNDLED_PROFILE } from "~lib/bundledProfile"
import {
  applyEdit,
  isExcludedPath,
  LIMITS,
  overriddenOfficialKeys,
  PROFILE_KEYS,
  parseLocalText,
  resolveProfile,
} from "~lib/profile"

const bundled = BUNDLED_PROFILE

describe("bundled profile", () => {
  it("passes its own validation with no errors", () => {
    // Bundled values have no layer below to fall back to, so an invalid one would be used as is.
    // Make sure they ship in a form that passes validation
    const r = resolveProfile({ bundled, remote: bundled })
    expect(r.errors).toEqual([])
    for (const key of PROFILE_KEYS) expect(r.sources[key]).toBe("remote")
  })
})

describe("resolveProfile", () => {
  it("uses bundled when no other layer exists", () => {
    const r = resolveProfile({ bundled })
    expect(r.profile.selectors.thumbnail).toEqual(bundled.selectors.thumbnail)
    expect(r.officialRevision).toBe(bundled.revision)
    expect(Object.values(r.sources).every((s) => s === "bundled")).toBe(true)
  })

  it("local overrides remote, remote overrides bundled, per key", () => {
    const remote = {
      schemaVersion: 1,
      revision: "r2",
      selectors: { thumbnail: ["ytd-thumbnail"] },
      timings: { failureThreshold: 5 },
    }
    const local = { selectors: { thumbnail: ["yt-thumbnail-view-model"] } }
    const r = resolveProfile({ bundled, remote, local })
    expect(r.profile.selectors.thumbnail).toEqual(["yt-thumbnail-view-model"])
    expect(r.sources["selectors.thumbnail"]).toBe("local")
    expect(r.profile.timings.failureThreshold).toBe(5)
    expect(r.sources["timings.failureThreshold"]).toBe("remote")
    expect(r.profile.selectors.preview).toEqual(bundled.selectors.preview)
    expect(r.officialRevision).toBe("r2")
    expect(r.profile.revision).toBe("r2")
  })

  it("marks the revision when local edits are present", () => {
    const r = resolveProfile({ bundled, local: { revision: "mine", strategy: "synthetic" } })
    expect(r.profile.revision).toBe(`${bundled.revision}+local`)
  })

  it("falls back to the lower layer only for the invalid key", () => {
    const local = {
      selectors: { thumbnail: "ytd-thumbnail", preview: ["ytd-video-preview"] },
      timings: { failureThreshold: 999 },
    }
    const r = resolveProfile({ bundled, local })
    expect(r.profile.selectors.thumbnail).toEqual(bundled.selectors.thumbnail)
    expect(r.sources["selectors.thumbnail"]).toBe("bundled")
    expect(r.profile.selectors.preview).toEqual(["ytd-video-preview"])
    expect(r.profile.timings.failureThreshold).toBe(bundled.timings.failureThreshold)
    expect(r.errors.map((e) => e.key).sort()).toEqual([
      "selectors.thumbnail",
      "timings.failureThreshold",
    ])
  })

  it("ignores a remote layer without the supported schemaVersion", () => {
    const r = resolveProfile({ bundled, remote: { selectors: { thumbnail: ["ytd-thumbnail"] } } })
    expect(r.sources["selectors.thumbnail"]).toBe("bundled")
    expect(r.errors[0]).toMatchObject({ layer: "remote", key: "schemaVersion" })
  })

  it("ignores a local layer from a newer schema", () => {
    const r = resolveProfile({ bundled, local: { schemaVersion: 2, strategy: "synthetic" } })
    expect(r.errors[0]).toMatchObject({ layer: "local", key: "schemaVersion" })
  })

  it("rejects selectors that would block the whole page", () => {
    for (const broad of ["body", "*", "ytd-app", "HTML"]) {
      const r = resolveProfile({ bundled, local: { selectors: { thumbnail: [broad] } } })
      expect(r.sources["selectors.thumbnail"], broad).toBe("bundled")
    }
  })

  it("rejects comma-joined selectors and syntax errors", () => {
    const comma = resolveProfile({ bundled, local: { selectors: { thumbnail: ["a, b"] } } })
    expect(comma.errors[0]?.message).toContain("commas")
    const bad = resolveProfile({ bundled, local: { selectors: { thumbnail: ["div[["] } } })
    expect(bad.errors[0]?.message).toContain("syntax")
  })

  it.each(["a:is(b", "a[b", '[x="a', "a\\", "a /*", '[x="*/ {} body {} /*"]'])(
    "rejects a selector that could swallow or add CSS: %s",
    (selector) => {
      const r = resolveProfile({
        bundled,
        local: { selectors: { hiddenUntilTriggered: [selector] } },
      })
      expect(r.errors).toHaveLength(1)
      expect(r.profile.selectors.hiddenUntilTriggered).toEqual(
        bundled.selectors.hiddenUntilTriggered,
      )
    },
  )

  it("caps the number of selectors", () => {
    const many = Array.from({ length: LIMITS.selectorsPerKey + 1 }, (_, i) => `x-${i}`)
    const r = resolveProfile({ bundled, local: { selectors: { exclude: many } } })
    expect(r.sources["selectors.exclude"]).toBe("bundled")
  })

  it("only accepts events and strategies the code implements", () => {
    const r = resolveProfile({
      bundled,
      local: { events: { block: ["click"], synthesize: ["mouseover"] }, strategy: "eval" },
    })
    expect(r.sources["events.block"]).toBe("bundled")
    expect(r.sources["events.synthesize"]).toBe("local")
    expect(r.sources.strategy).toBe("bundled")
  })

  it("validates notices (https only, message required)", () => {
    const ok = resolveProfile({
      bundled,
      local: {
        notice: {
          level: "known-issue",
          message: { en: "Working on it" },
          url: "https://example.com",
        },
      },
    })
    expect(ok.profile.notice).toEqual({
      level: "known-issue",
      message: { en: "Working on it" },
      url: "https://example.com",
    })
    const js = resolveProfile({
      bundled,
      local: { notice: { level: "info", message: { en: "x" }, url: "javascript:alert(1)" } },
    })
    expect(js.sources.notice).toBe("bundled")
  })

  it("does not mutate the bundled profile", () => {
    const before = JSON.stringify(bundled)
    resolveProfile({ bundled, local: { selectors: { thumbnail: ["ytd-thumbnail"] } } })
    expect(JSON.stringify(bundled)).toBe(before)
  })
})

describe("overriddenOfficialKeys", () => {
  const local = { selectors: { thumbnail: ["mine"], preview: ["ytd-video-preview"] } }

  it("lists edited keys whose official value changed since the edit", () => {
    const updated = { ...bundled, selectors: { ...bundled.selectors, thumbnail: ["new-thumb"] } }
    expect(overriddenOfficialKeys({ bundled: updated, local, base: bundled })).toEqual([
      "selectors.thumbnail",
    ])
    expect(overriddenOfficialKeys({ bundled, remote: updated, local, base: bundled })).toEqual([
      "selectors.thumbnail",
    ])
    expect(overriddenOfficialKeys({ bundled, local, base: bundled })).toEqual([])
  })

  it("stays quiet for edits saved without a base", () => {
    expect(overriddenOfficialKeys({ bundled, local })).toEqual([])
  })
})

describe("applyEdit", () => {
  it("rejects dotted names and unclosed selectors", () => {
    expect(applyEdit({ bundled }, { "timings.failureThreshold": 5 })).toMatchObject({ ok: false })
    expect(
      applyEdit({ bundled }, { selectors: { thumbnail: ["ytd-thumbnail[hidden"] } }),
    ).toMatchObject({ ok: false })
  })

  const local = { timings: { failureThreshold: 5 } }

  it("keeps the current values for what a pasted snippet leaves out", () => {
    const r = applyEdit({ bundled, local }, { selectors: { preview: ["#p"] } })
    expect(r).toEqual({
      ok: true,
      edits: { selectors: { preview: ["#p"] }, timings: { failureThreshold: 5 } },
    })
  })

  it("drops edits that match the official value", () => {
    const back = { timings: { failureThreshold: bundled.timings.failureThreshold } }
    expect(applyEdit({ bundled, local }, back)).toEqual({ ok: true, edits: null })
  })

  it("compares against the remote profile, not the bundled one", () => {
    const remote = { schemaVersion: 1, revision: "r2", timings: { failureThreshold: 7 } }
    expect(applyEdit({ bundled, remote }, { timings: { failureThreshold: 7 } })).toEqual({
      ok: true,
      edits: null,
    })
  })

  it("accepts a whole official profile but never stores its notice", () => {
    const notice = { level: "info", message: { en: "x" } }
    expect(applyEdit({ bundled }, { ...bundled, notice })).toEqual({ ok: true, edits: null })
  })

  it("rejects unknown names and invalid values", () => {
    expect(applyEdit({ bundled }, { selectors: "x" })).toMatchObject({ ok: false })
    expect(applyEdit({ bundled }, { selectors: { thumbnail: ["body"] } })).toMatchObject({
      ok: false,
    })
  })
})

describe("helpers", () => {
  it("matches excluded paths by prefix", () => {
    expect(isExcludedPath("/shorts/abc", ["/shorts/"])).toBe(true)
    expect(isExcludedPath("/watch", ["/shorts/"])).toBe(false)
  })

  it("parses local text", () => {
    expect(parseLocalText("")).toEqual({ ok: true, value: null })
    expect(parseLocalText("[]").ok).toBe(false)
    expect(parseLocalText("{oops").ok).toBe(false)
    expect(parseLocalText('{"strategy":"synthetic"}')).toEqual({
      ok: true,
      value: { strategy: "synthetic" },
    })
  })
})
