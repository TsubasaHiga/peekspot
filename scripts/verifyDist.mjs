// Checks the release files (build/chrome-mv3-prod and the zip). A build that succeeds isn't always fit to ship.
//
// A dev build's manifest has a localhost CSP and web_accessible_resources for HMR, but it looks and
// works fine, so shipping one is easy to miss. Plasmo may also add permissions on its own when it
// detects their use. Expected values come from the manifest section of package.json.
//
// Usage: pnpm verify:dist (also runs at the end of pnpm package)

import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"

const DIST = join("build", "chrome-mv3-prod")
const ZIP = join("build", "chrome-mv3-prod.zip")
const FORBIDDEN_NAMES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"])
const FORBIDDEN_STRINGS = ["localhost", "__plasmo_hmr_proxy__"]
export const CONTENT_MATCHES = ["https://www.youtube.com/*"]

/** @param {string} dir @returns {string[]} */
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    return e.isDirectory() ? walk(p) : [p]
  })

/** @param {unknown} a @param {unknown} b */
const sameSet = (a, b) =>
  Array.isArray(a) &&
  Array.isArray(b) &&
  a.length === b.length &&
  [...a].sort().join("\n") === [...b].sort().join("\n")

/**
 * Returns the problems found as an array. The array is created per call, because keeping it in the
 * module would mix in results from the previous call.
 * The paths are parameters so that tests can point to other files.
 * @param {string} dist @param {string} zip
 */
export const verifyDist = (dist = DIST, zip = ZIP) => {
  /** @type {string[]} */
  const failures = []
  /** @param {string} msg */
  const fail = (msg) => failures.push(msg)
  if (!existsSync(dist)) {
    fail(`${dist} not found. Run pnpm package first`)
    return failures
  }
  const pkg = JSON.parse(readFileSync("package.json", "utf8"))
  const manifest = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8"))

  // manifest
  if (manifest.manifest_version !== 3) fail("manifest_version is not 3")
  if (manifest.version !== pkg.version)
    fail(`manifest.version (${manifest.version}) doesn't match package.json (${pkg.version})`)
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version) || /^0\.0\.0$/.test(manifest.version))
    fail(`Invalid version: ${manifest.version} (submitting 0.0.0 would block later updates)`)
  for (const key of ["permissions", "host_permissions"]) {
    const expected = pkg.manifest?.[key]
    if (!Array.isArray(expected) || expected.length === 0) {
      fail(`manifest.${key} in package.json is empty, so there is nothing to compare with`)
    } else if (!sameSet(manifest[key], expected)) {
      fail(`${key} doesn't match package.json: ${JSON.stringify(manifest[key])}`)
    }
  }
  for (const key of ["content_security_policy", "web_accessible_resources", "key"]) {
    if (key in manifest) fail(`${key} is in the manifest (is this a dev build?)`)
  }
  if (manifest.default_locale !== pkg.manifest?.default_locale) fail("default_locale doesn't match")
  // The oldest supported browser. Without it, older versions of Chrome would get the extension too
  if (manifest.minimum_chrome_version !== pkg.manifest?.minimum_chrome_version)
    fail(
      `minimum_chrome_version doesn't match package.json: ${JSON.stringify(manifest.minimum_chrome_version)}`,
    )
  if (!/^__MSG_.*__$/.test(manifest.name)) fail("name is not __MSG_*__")
  const cs = manifest.content_scripts ?? []
  if (cs.length !== 1) fail(`Expected 1 content script entry, found ${cs.length}`)
  for (const entry of cs) {
    if (!sameSet(entry.matches, CONTENT_MATCHES))
      fail(`Unexpected content_scripts.matches: ${JSON.stringify(entry.matches)}`)
    // document_start is required to register on window's capture phase before YouTube's own listeners
    if (entry.run_at !== "document_start")
      fail(`run_at is not document_start: ${JSON.stringify(entry.run_at)}`)
    // An empty array would skip the loop below and pass an extension that loads but does nothing
    if (!Array.isArray(entry.js) || entry.js.length === 0)
      fail(`Content script has no js: ${JSON.stringify(entry.matches)}`)
    for (const js of entry.js ?? []) {
      if (!existsSync(join(dist, js))) fail(`Content script ${js} is missing`)
    }
  }
  if (!manifest.action?.default_popup || !existsSync(join(dist, manifest.action.default_popup))) {
    fail("The popup's html is missing")
  } else {
    // Even with the html in place, the popup opens blank if the js / css it references is missing
    const html = readFileSync(join(dist, manifest.action.default_popup), "utf8")
    const refs = [
      ...html.matchAll(/<script[^>]+src="([^"]+)"/g),
      ...html.matchAll(/<link[^>]+href="([^"]+)"/g),
    ].map((m) => String(m[1]))
    for (const ref of refs) {
      if (/^(https?:)?\/\//.test(ref)) continue
      const rel = ref.replace(/^\/+/, "").split(/[?#]/)[0] ?? ""
      if (rel && !existsSync(join(dist, rel))) fail(`${rel}, referenced by the popup, is missing`)
    }
  }
  const optionsPage = manifest.options_ui?.page ?? manifest.options_page
  if (!optionsPage || !existsSync(join(dist, optionsPage)))
    fail("The options page's html is missing")
  // The store requires a 128px icon. Don't pass a build with no icons at all
  if (!manifest.icons?.["128"]) fail("The manifest has no 128px icon")
  for (const icon of Object.values(manifest.icons ?? {})) {
    if (!existsSync(join(dist, String(icon)))) fail(`Icon ${icon} is missing`)
  }

  // Files
  const files = walk(dist)
  for (const f of files) {
    const rel = relative(dist, f)
    const name = rel.split("/").pop() ?? rel
    if (FORBIDDEN_NAMES.has(name)) fail(`${rel} must not be shipped (created by the OS)`)
    if (rel.endsWith(".map")) fail(`${rel} is a source map and must not be shipped`)
    if (statSync(f).size === 0)
      fail(`${rel} is 0 bytes (.plasmo/gen-assets conflict: stop pnpm dev and rebuild)`)
    if (/\.(js|html|json|css)$/.test(rel)) {
      const text = readFileSync(f, "utf8")
      for (const s of FORBIDDEN_STRINGS) {
        if (text.includes(s)) fail(`${rel} contains "${s}" (dev build)`)
      }
      // With .parcelrc and .terserrc (drop_console) working, no console calls remain in the production bundle
      if (rel.endsWith(".js") && /\bconsole\./.test(text))
        fail(`${rel} still has console.* calls (drop_console in .terserrc isn't working)`)
    }
  }

  // Locales: every source locale must be in the build with the same set of keys.
  // Don't count Finder's .DS_Store as a locale (the failure would be confusing)
  const srcLocales = readdirSync(join("assets", "_locales"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
  const keysOf = (/** @type {string} */ p) =>
    Object.keys(JSON.parse(readFileSync(p, "utf8")))
      .sort()
      .join(",")
  for (const locale of srcLocales) {
    const p = join(dist, "_locales", locale, "messages.json")
    if (!existsSync(p)) fail(`_locales/${locale}/messages.json is missing from the build`)
    else if (keysOf(p) !== keysOf(join("assets", "_locales", locale, "messages.json")))
      fail(`Keys in _locales/${locale} don't match the source`)
  }

  // Check that every __MSG_*__ in the manifest exists in the default_locale catalog. Otherwise Chrome
  // refuses to load the extension ("default locale message ... not found"). locales.test.ts only
  // looks at t("…") in the code, so it doesn't cover keys used by the manifest
  const defaultCatalog = join(dist, "_locales", String(manifest.default_locale), "messages.json")
  if (existsSync(defaultCatalog)) {
    const catalog = JSON.parse(readFileSync(defaultCatalog, "utf8"))
    for (const [field, value] of Object.entries(manifest)) {
      if (typeof value !== "string") continue
      const key = /^__MSG_(.+)__$/.exec(value)?.[1]
      if (key && !(key in catalog))
        fail(`${value} in manifest.${field} is missing from _locales/${manifest.default_locale}`)
    }
  }

  // Zip: same contents as the directory, with manifest.json at the root
  if (!existsSync(zip)) {
    fail(`${zip} not found (plasmo package hasn't run)`)
  } else {
    let listing = null
    try {
      listing = execFileSync("unzip", ["-Z1", zip], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      })
    } catch {
      // Comparing contents without a listing would add a misleading "contents don't match" failure
      fail(`Can't list ${zip} (not a valid zip)`)
    }
    const entries = (listing ?? "")
      .split("\n")
      .filter((l) => l && !l.endsWith("/"))
      .sort()
    const expected = files.map((f) => relative(dist, f)).sort()
    // Check for corruption first. Extracting from a broken zip would throw before it's reported
    let intact = true
    try {
      execFileSync("unzip", ["-tqq", zip], { stdio: "pipe" })
    } catch {
      intact = false
      fail(`${zip} is corrupted (unzip -t failed)`)
    }
    if (listing === null) {
      // Without a listing, the comparisons below mean nothing
    } else if (entries.join("\n") !== expected.join("\n")) {
      fail(
        `Contents of the zip don't match ${dist} (zip: ${entries.length} files, directory: ${expected.length} files)`,
      )
    } else if (intact) {
      // Don't pass a zip with the right names but old contents (such as one packaged without rebuilding)
      for (const rel of expected) {
        let archived
        try {
          archived = execFileSync("unzip", ["-p", zip, rel], {
            maxBuffer: 64 * 1024 * 1024,
            stdio: ["ignore", "pipe", "pipe"],
          })
        } catch {
          fail(`Can't extract ${rel} from the zip`)
          continue
        }
        if (!archived.equals(readFileSync(join(dist, rel))))
          fail(`${rel} in the zip doesn't match ${dist} (is the zip out of date?)`)
      }
    }
    if (listing !== null && !entries.includes("manifest.json"))
      fail("manifest.json is not at the root of the zip")
  }
  return failures
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "")) {
  const result = verifyDist()
  if (result.length > 0) {
    console.error(`✖ Problems found in the release files: ${result.length}`)
    for (const f of result) console.error(`  - ${f}`)
    process.exit(1)
  }
  console.log(`✔ ${DIST} and ${ZIP} are ready to ship`)
}
