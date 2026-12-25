/// <reference types="node" />
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import {
  type BrowserContext,
  test as base,
  chromium,
  type Page,
  type Worker,
} from "@playwright/test"
import { SETTINGS_KEY, type Settings } from "../src/lib/settings"

const EXTENSION = resolve(__dirname, "../build/chrome-mv3-prod")

// An empty list is the Chromium bundled with Playwright. The others run only if installed
export const BROWSERS = {
  chromium: [],
  chrome: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ],
  edge: [
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/microsoft-edge",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ],
  brave: [
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/usr/bin/brave-browser",
    "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  ],
} satisfies Record<string, string[]>

export interface Options {
  target: keyof typeof BROWSERS
}

interface Extension {
  context: BrowserContext
  worker: Worker
  id: string
  // Like a store update: replace only the extension and leave open tabs as they are
  update: () => Promise<unknown>
}

export const test = base.extend<
  { ext: Extension; save: (settings: Partial<Settings>) => Promise<void> },
  Options
>({
  target: ["chromium", { option: true, scope: "worker" }],
  // Use a new browser profile per test so settings and self-check records don't carry over
  ext: async ({ target }, use) => {
    const paths: string[] = BROWSERS[target]
    const executablePath = paths.find((p) => existsSync(p))
    test.skip(paths.length > 0 && !executablePath, `${target} is not installed`)
    const context = await chromium.launchPersistentContext("", {
      ...(executablePath ? { executablePath } : { channel: "chromium" }),
      headless: true,
      locale: "en-US",
      viewport: { width: 1400, height: 900 },
      ignoreDefaultArgs: ["--disable-extensions"],
      args: [
        "--enable-unsafe-extension-debugging",
        "--lang=en-US",
        "--autoplay-policy=no-user-gesture-required",
      ],
    })
    // Branded Chrome ignores --load-extension, so load it over CDP
    const cdp = await context.browser()?.newBrowserCDPSession()
    if (!cdp) throw new Error("no browser session")
    // Playwright's types don't include this command yet
    const send = cdp.send.bind(cdp) as unknown as (
      method: string,
      params: object,
    ) => Promise<{ id: string }>
    const load = () => send("Extensions.loadUnpacked", { path: EXTENSION })
    const { id } = await load()
    const own = (w: Worker) => w.url().startsWith(`chrome-extension://${id}/`)
    const worker =
      context.serviceWorkers().find(own) ??
      (await context.waitForEvent("serviceworker", { predicate: own }))
    await use({ context, worker, id, update: load })
    await context.close()
  },
  save: async ({ ext }, use) => {
    await use(async (settings) => {
      await ext.worker.evaluate(([key, v]) => chrome.storage.sync.set({ [key]: v }), [
        SETTINGS_KEY,
        settings,
      ] as const)
    })
  },
})

export { expect } from "@playwright/test"

// Pass through the points in between. A single jump skips the boundary events a real mouse causes
export const moveTo = (page: Page, x: number, y: number) => page.mouse.move(x, y, { steps: 5 })
