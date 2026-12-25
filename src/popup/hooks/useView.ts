import { useState } from "react"
import { POPUP_VIEW_KEY } from "~lib/storageKeys"

const VIEWS = ["main", "more", "help"] as const
export type View = (typeof VIEWS)[number]

// chrome.storage is async and would briefly show main on open, so use localStorage.
// With all cookies blocked, merely touching localStorage throws
const readView = (): View => {
  try {
    const stored = localStorage.getItem(POPUP_VIEW_KEY)
    return VIEWS.find((view) => view === stored) ?? "main"
  } catch {
    return "main"
  }
}

// The popup is destroyed when it closes, so remember the last screen
export const useView = () => {
  const [view, setView] = useState<View>(readView)
  const changeView = (next: View) => {
    setView(next)
    try {
      localStorage.setItem(POPUP_VIEW_KEY, next)
    } catch {
      // Switching screens still works even if this can't be saved
    }
  }
  return [view, changeView] as const
}
