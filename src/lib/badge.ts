const COLORS = { "!": "#d93025", NEW: "#1a73e8" }

// With a tabId, the badge replaces the global one while that tab is active
export const setBadge = async (text: keyof typeof COLORS | "", tabId?: number): Promise<void> => {
  // Awaiting these one by one would let an earlier call overwrite a later one
  await Promise.all([
    text && chrome.action.setBadgeBackgroundColor({ tabId, color: COLORS[text] }),
    text && chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" }),
    chrome.action.setBadgeText({ tabId, text }),
  ])
}
