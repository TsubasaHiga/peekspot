/// <reference types="node" />
import { webcrypto } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { REPORT_URL, SHARED_SETTINGS_URL, shareSettingsUrl } from "~lib/externalLinks"
import { readHealth } from "~lib/health"
import { contains, hotspotRect, hotspotSize, overlaps } from "~lib/hotspot"
import { fetchRemoteProfile } from "~lib/remoteProfile"
import { DEFAULT_SETTINGS, mergeForSave, sanitize } from "~lib/settings"
import { verifySignedProfile } from "~lib/signature"

describe("hotspot", () => {
  const thumb = { x: 100, y: 50, width: 400, height: 225 }
  it("places the hotspot at each position", () => {
    expect(hotspotRect(thumb, "top-left", 56)).toEqual({ x: 100, y: 50, width: 56, height: 56 })
    expect(hotspotRect(thumb, "bottom-right", 56)).toEqual({
      x: 444,
      y: 219,
      width: 56,
      height: 56,
    })
    expect(hotspotRect(thumb, "center", 56)).toEqual({ x: 272, y: 134.5, width: 56, height: 56 })
  })
  it("shrinks on small thumbnails", () => {
    expect(hotspotSize({ x: 0, y: 0, width: 168, height: 94 }, 56)).toBe(47)
    expect(hotspotSize({ x: 0, y: 0, width: 20, height: 20 }, 56)).toBe(16)
  })
  it("contains / overlaps", () => {
    expect(contains({ x: 0, y: 0, width: 10, height: 10 }, 9, 9)).toBe(true)
    expect(contains({ x: 0, y: 0, width: 10, height: 10 }, 10, 5)).toBe(false)
    expect(overlaps({ x: 100, y: 50, width: 400, height: 220 }, thumb)).toBe(true)
    expect(overlaps({ x: 0, y: 0, width: 0, height: 0 }, thumb)).toBe(false)
    expect(overlaps({ x: 900, y: 50, width: 400, height: 220 }, thumb)).toBe(false)
  })
})

describe("settings", () => {
  it("sanitizes broken values", () => {
    expect(sanitize(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(sanitize({ dwellMs: 123456, sizePx: -1, position: "nope", enabled: "yes" })).toEqual({
      ...DEFAULT_SETTINGS,
      dwellMs: 2000,
      sizePx: 32,
    })
    expect(sanitize({ dwellMs: 1234 }).dwellMs).toBe(1200)
  })
  it("keeps unknown keys when saving", () => {
    expect(mergeForSave({ future: 1, dwellMs: 1000 }, { sizePx: 64 })).toEqual({
      future: 1,
      dwellMs: 1000,
      sizePx: 64,
    })
  })
})

describe("health", () => {
  it("reads only valid records", () => {
    expect(readHealth({ status: "broken", failures: 3, at: 1, revision: "r" })).not.toBeNull()
    expect(readHealth({ status: "weird" })).toBeNull()
  })
})

const subtle = webcrypto.subtle as unknown as SubtleCrypto
const makeSigned = async (payloadObj: unknown) => {
  const pair = (await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair
  const payload = JSON.stringify(payloadObj)
  const sig = await subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    pair.privateKey,
    new TextEncoder().encode(payload),
  )
  const pub = await subtle.exportKey("jwk", pair.publicKey)
  return { signed: { payload, signature: Buffer.from(sig).toString("base64") }, pub }
}

describe("signature", () => {
  it("accepts a valid signature and rejects tampering", async () => {
    const { signed, pub } = await makeSigned({ schemaVersion: 1, revision: "r1" })
    expect(await verifySignedProfile(signed, pub, subtle)).toMatchObject({ ok: true })
    const tampered = { ...signed, payload: signed.payload.replace("r1", "r2") }
    expect(await verifySignedProfile(tampered, pub, subtle)).toMatchObject({ ok: false })
    expect(await verifySignedProfile({ schemaVersion: 1 }, pub, subtle)).toMatchObject({
      ok: false,
    })
  })
})

describe("fetchRemoteProfile", () => {
  it("does nothing while no URL is configured", async () => {
    expect(await fetchRemoteProfile(null, { url: "" })).toBeNull()
  })

  it("stores a verified profile and keeps the previous one on failure", async () => {
    const { signed, pub } = await makeSigned({ schemaVersion: 1, revision: "r9" })
    const ok = await fetchRemoteProfile(null, {
      url: "https://example.com/p.json",
      publicJwk: pub,
      now: () => 42,
      fetchImpl: async () =>
        new Response(JSON.stringify(signed), { status: 200, headers: { ETag: '"e1"' } }),
    })
    expect(ok).toMatchObject({ revision: "r9", etag: '"e1"', fetchedAt: 42, lastError: null })
    const failed = await fetchRemoteProfile(ok, {
      url: "https://example.com/p.json",
      publicJwk: pub,
      fetchImpl: async () => new Response("nope", { status: 500 }),
    })
    expect(failed).toMatchObject({ revision: "r9", lastError: "HTTP 500" })
  })
})

describe("GitHub links", () => {
  const edits = (preview: string) => JSON.stringify({ selectors: { preview: [preview] } }, null, 2)
  const form = (url: string) => {
    const name = new URL(url).searchParams.get("template") ?? ""
    return readFileSync(join(__dirname, "../../.github/ISSUE_TEMPLATE", name), "utf8")
  }

  it("carries the edits as they are", () => {
    const text = edits("a[href*='&x=1#y']")
    expect(new URL(shareSettingsUrl(text)).searchParams.get("settings")).toBe(text)
  })

  it("opens an empty form when the URL would be too long for GitHub", () => {
    const url = shareSettingsUrl(edits("x".repeat(6000)))
    expect(url.length).toBeLessThanOrEqual(6000)
    expect(new URL(url).searchParams.has("settings")).toBe(false)
  })

  it("matches the issue forms", () => {
    expect(form(REPORT_URL)).toContain("Copy report details")
    const shared = form(shareSettingsUrl("{}"))
    expect(shared).toMatch(/^\s+id: settings$/m)
    const label = new URL(SHARED_SETTINGS_URL).searchParams.get("q")?.match(/label:(\S+)/)?.[1]
    expect(shared).toContain(`labels: ["${label}"]`)
  })
})
