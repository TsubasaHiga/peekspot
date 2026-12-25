/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import en from "../../assets/_locales/en/messages.json"

type Catalog = Record<string, { message: string; placeholders?: Record<string, unknown> }>

const listTs = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name)
    if (d.isDirectory()) return d.name === "vendor" ? [] : listTs(p)
    return /\.(ts|tsx)$/.test(d.name) && !/\.test\./.test(d.name) ? [p] : []
  })

describe("_locales", () => {
  it("has no empty message, and every $ is a declared $name$ placeholder", () => {
    // Chrome rejects the whole catalog over adjacent ($2$3) or undeclared placeholders
    for (const [k, v] of Object.entries(en as Catalog)) {
      expect(v.message.length, k).toBeGreaterThan(0)
      const declared = Object.keys(v.placeholders ?? {}).map((n) => n.toLowerCase())
      const used = [...v.message.matchAll(/\$([A-Za-z0-9_]+)\$/g)].map((m) => m[1]?.toLowerCase())
      for (const name of used) expect(declared, `${k}: $${name}$`).toContain(name)
      expect(v.message.replace(/\$[A-Za-z0-9_]+\$/g, ""), k).not.toContain("$")
    }
  })

  // The store dashboard rejects strings over the limit. Catch that here rather than at upload
  // (the description has little room to spare)
  it("keeps the store facing strings inside their limits", () => {
    const LIMITS = { ext_name: 75, ext_short_name: 12, ext_description: 132 }
    for (const [key, limit] of Object.entries(LIMITS)) {
      // Count code points so that a surrogate pair isn't counted as 2
      const length = [...((en as Catalog)[key]?.message ?? "")].length
      expect(length, `${key}: ${length}/${limit}`).toBeLessThanOrEqual(limit)
    }
  })

  it("every message key used in src exists in the catalog", () => {
    const src = listTs(join(__dirname, ".."))
      .map((p) => readFileSync(p, "utf8"))
      .join("\n")
    // Also covers direct calls to chrome.i18n.getMessage that skip t().
    // Otherwise a deleted key would leave a label empty while the tests stay green
    const used = [
      ...[...src.matchAll(/\bt\("([a-z_]+)"[,)]/g)].map((m) => m[1]),
      ...[...src.matchAll(/getMessage\("([a-z_]+)"[,)]/g)].map((m) => m[1]),
    ]
    expect(used.length).toBeGreaterThan(0)
    for (const k of used) expect(en as Catalog, k).toHaveProperty(k as string)
  })
})
