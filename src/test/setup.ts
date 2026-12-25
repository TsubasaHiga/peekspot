import { cleanup } from "@testing-library/react"
import { afterEach, vi } from "vitest"
import en from "../../assets/_locales/en/messages.json"
import { applySubstitutions } from "../lib/i18n"

type Listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void

// As in the real API, a change in any area reaches both chrome.storage.onChanged and that area's
// onChanged with the area name. remove / clear also notify with oldValue
const globalListeners = new Set<Listener>()

const createArea = (name: "sync" | "local") => {
  const data = new Map<string, unknown>()
  const listeners = new Set<Listener>()
  // The real API fires onChanged **after** the write is committed. Firing synchronously would run
  // subscribers before set resolves, an order that never happens in production, and would hide
  // bugs in code that waits for a save before moving on
  const emit = (changes: Record<string, chrome.storage.StorageChange>) => {
    if (Object.keys(changes).length === 0) return
    queueMicrotask(() => {
      for (const l of [...listeners, ...globalListeners]) l(changes, name)
    })
  }
  return {
    get: vi.fn(async (key?: string | string[] | null) => {
      const keys = key == null ? [...data.keys()] : Array.isArray(key) ? key : [key]
      return Object.fromEntries(keys.filter((k) => data.has(k)).map((k) => [k, data.get(k)]))
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      const changes: Record<string, chrome.storage.StorageChange> = {}
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data.get(k), newValue: v }
        data.set(k, structuredClone(v))
      }
      emit(changes)
    }),
    remove: vi.fn(async (key: string | string[]) => {
      const changes: Record<string, chrome.storage.StorageChange> = {}
      for (const k of [key].flat()) {
        if (!data.has(k)) continue
        changes[k] = { oldValue: data.get(k) }
        data.delete(k)
      }
      emit(changes)
    }),
    clear: vi.fn(async () => {
      const changes: Record<string, chrome.storage.StorageChange> = {}
      for (const [k, v] of data) changes[k] = { oldValue: v }
      data.clear()
      emit(changes)
    }),
    onChanged: {
      addListener: (l: Listener) => listeners.add(l),
      removeListener: (l: Listener) => listeners.delete(l),
    },
    _data: data,
    // Number of subscriptions, exposed to detect missing unsubscribes
    get _listenerCount() {
      return listeners.size
    },
    // Reset only the data between tests. The app must remove its own listeners, so clearing
    // them here would make missing unsubscribes undetectable
    _reset: () => {
      data.clear()
    },
    // Final cleanup so leftover listeners don't reach the next test. Kept separate from _reset
    _dropListeners: () => {
      listeners.clear()
    },
  }
}

const sync = createArea("sync")
const local = createArea("local")

type Catalog = Record<string, Parameters<typeof applySubstitutions>[0]>
const catalog = en as unknown as Catalog

type MessageListener = (message: unknown, sender: unknown, respond: (r: unknown) => void) => void
// The content script's runtime.onMessage listeners. Used to deliver the popup's ping directly
const messageListeners = new Set<MessageListener>()
export const sendRuntimeMessage = (message: unknown): Promise<unknown> =>
  new Promise((resolve) => {
    for (const l of messageListeners) l(message, {}, resolve)
    // undefined if nobody responds (the real API rejects, but both count as "no response")
    setTimeout(() => resolve(undefined), 0)
  })

let i18nCallCount = 0

// Same substitution rules as the real chrome.i18n (uses the app's own function)
const getMessage = (key: string, substitutions?: string | string[]): string => {
  i18nCallCount++
  const entry = catalog[key]
  return entry ? applySubstitutions(entry, substitutions) : ""
}

Object.assign(globalThis, {
  chrome: {
    storage: {
      sync,
      local,
      onChanged: {
        addListener: (l: Listener) => globalListeners.add(l),
        removeListener: (l: Listener) => globalListeners.delete(l),
      },
    },
    i18n: { getMessage },
    runtime: {
      id: "test-extension-id",
      getManifest: () => ({ version: "0.1.0", version_name: "0.1.0" }),
      openOptionsPage: vi.fn(async () => undefined),
      onMessage: {
        addListener: (l: MessageListener) => messageListeners.add(l),
        removeListener: (l: MessageListener) => messageListeners.delete(l),
      },
    },
    // By default there is no YouTube tab
    tabs: {
      query: vi.fn(async () => []),
      sendMessage: vi.fn(async () => {
        throw new Error("Could not establish connection. Receiving end does not exist.")
      }),
      connect: vi.fn(() => ({ onDisconnect: { addListener: vi.fn() }, disconnect: vi.fn() })),
      create: vi.fn(async () => undefined),
      reload: vi.fn(async () => undefined),
    },
    action: {
      setBadgeText: vi.fn(async () => undefined),
      setBadgeBackgroundColor: vi.fn(async () => undefined),
      setBadgeTextColor: vi.fn(async () => undefined),
      setTitle: vi.fn(async () => undefined),
    },
  },
})

// For detecting missing unsubscribes. Some code subscribes to the global
// chrome.storage.onChanged rather than to an area, so the total is counted here
export const storageListenerCount = () =>
  globalListeners.size + sync._listenerCount + local._listenerCount

export const chromeMock = { sync, local, i18nCalls: () => i18nCallCount }

// RTL's automatic cleanup needs globals: true, so call it explicitly. Also empty the storage
// mock (otherwise one test's settings and records become the next test's initial state)
afterEach(() => {
  cleanup()
  sync._reset()
  local._reset()
  // _dropListeners cleans up leftovers at the end. _reset doesn't remove them, so tests can
  // check for subscriptions that remain after the script is orphaned
  sync._dropListeners()
  local._dropListeners()
  globalListeners.clear()
  messageListeners.clear()
  vi.clearAllMocks()
})
