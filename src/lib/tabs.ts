import { setBadge } from "~lib/badge"
import { MSG_PING, MSG_PROBE, MSG_RESUME, PORT_POPUP, type ProbeResult } from "~lib/messages"
import { HEALTH_KEY } from "~lib/storageKeys"

const YOUTUBE = "https://www.youtube.com/"

const send = async (tab: chrome.tabs.Tab | undefined, message: unknown): Promise<unknown> => {
  if (tab?.id === undefined) return undefined
  try {
    return await chrome.tabs.sendMessage(tab.id, message)
  } catch {
    // Tabs without the content script (such as those opened before an update)
    return undefined
  }
}

export const openTab = (url: string) => void chrome.tabs.create({ url })

export const probeActiveTab = async (): Promise<ProbeResult | undefined> => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  return (await send(tab, { type: MSG_PROBE })) as ProbeResult | undefined
}

// A YouTube tab opened before the extension was installed or updated. It needs a reload to work
const isStaleTab = async (tab: chrome.tabs.Tab): Promise<boolean> =>
  // url is readable only for YouTube tabs, which host_permissions covers
  tab.status === "complete" &&
  tab.url?.startsWith(YOUTUBE) === true &&
  !(await send(tab, { type: MSG_PING }))

export const findStaleTab = async (): Promise<number | undefined> => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  return tab && (await isStaleTab(tab)) ? tab.id : undefined
}

// Chrome clears a tab's own badge when that tab reloads
export const markStaleTabs = async (title: string): Promise<void> => {
  const tabs = await chrome.tabs.query({ url: `${YOUTUBE}*` })
  await Promise.allSettled(
    tabs.map(async (tab) => {
      const tabId = tab.id
      if (tabId === undefined || !(await isStaleTab(tab))) return
      await chrome.action.setTitle({ tabId, title })
      await setBadge("NEW", tabId)
    }),
  )
}

// Keeps telling the active tab that the popup is open (on YouTube, the circles stay visible).
// Closing it disconnects the port, which removes the circles
export const connectActiveTab = (): (() => void) => {
  let port: chrome.runtime.Port | undefined
  let closed = false
  void chrome.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => {
      if (closed || tab?.id === undefined) return
      port = chrome.tabs.connect(tab.id, { name: PORT_POPUP })
      // lastError is set when the tab has no receiver. Leaving it unread logs an error for the extension
      port.onDisconnect.addListener(() => void chrome.runtime.lastError)
    })
    .catch(() => undefined)
  return () => {
    closed = true
    port?.disconnect()
  }
}

// One failure record covers all tabs, so resume every open YouTube tab.
// Clear it even if no tab responds (otherwise the user can't leave the help screen)
export const resumeAll = async (): Promise<void> => {
  await chrome.storage.local.remove(HEALTH_KEY)
  const tabs = await chrome.tabs.query({ url: `${YOUTUBE}*` })
  await Promise.all(tabs.map((tab) => send(tab, { type: MSG_RESUME })))
}
