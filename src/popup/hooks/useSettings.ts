import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { mergeForSave, SETTINGS_KEY, type Settings, sanitize } from "~lib/settings"

const WRITE_DEBOUNCE_MS = 300

// - Don't write before loading (saving on top of defaults would erase the settings)
// - Save only the changed fields on top of the raw stored value (mergeForSave)
// - Debounce sliders, save toggles at once, and write serially (storage.sync allows 120 writes/min)
export const useSettings = () => {
  const [raw, setRaw] = useState<unknown>(undefined)
  const [loaded, setLoaded] = useState(false)
  const saved = useRef<unknown>(undefined)
  const pending = useRef<Partial<Settings> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const writing = useRef(0)

  useEffect(() => {
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "sync" || !(SETTINGS_KEY in changes)) return
      // Don't let in-between values that arrive during a series of saves undo newer changes
      if (writing.current > 1) return
      saved.current = changes[SETTINGS_KEY]?.newValue
      setRaw(mergeForSave(saved.current, pending.current ?? {}))
    }
    chrome.storage.onChanged.addListener(onChanged)
    chrome.storage.sync
      .get(SETTINGS_KEY)
      .then((v) => {
        saved.current = v[SETTINGS_KEY]
        if (!pending.current) setRaw(saved.current)
        setLoaded(true)
      })
      .catch(() => undefined)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  }, [])

  const settings = useMemo(() => sanitize(raw), [raw])

  const flush = useCallback((closing = false) => {
    clearTimeout(timer.current)
    if (!pending.current) return
    const next = mergeForSave(saved.current, pending.current)
    pending.current = null
    saved.current = next
    // When closing, there's no time to wait for the previous save (the page goes away)
    if (closing) {
      void chrome.storage.sync.set({ [SETTINGS_KEY]: next }).catch(() => undefined)
      return
    }
    writing.current += 1
    queue.current = queue.current
      .then(() => chrome.storage.sync.set({ [SETTINGS_KEY]: next }))
      .catch(async () => {
        // The previous save may have failed too, so revert to what is actually stored
        const stored = await chrome.storage.sync.get(SETTINGS_KEY)
        if (saved.current !== next) return
        saved.current = stored[SETTINGS_KEY]
        setRaw(mergeForSave(saved.current, pending.current ?? {}))
      })
      .catch(() => undefined)
      .finally(() => {
        writing.current -= 1
      })
  }, [])

  useEffect(() => {
    const onHide = () => flush(true)
    window.addEventListener("pagehide", onHide)
    return () => {
      window.removeEventListener("pagehide", onHide)
      flush()
    }
  }, [flush])

  const update = (patch: Partial<Settings>, { immediate = false } = {}) => {
    if (!loaded) return
    pending.current = { ...pending.current, ...patch }
    setRaw(mergeForSave(saved.current, pending.current))
    clearTimeout(timer.current)
    if (immediate) flush()
    else timer.current = setTimeout(flush, WRITE_DEBOUNCE_MS)
  }

  return { settings, update, isLoading: !loaded }
}
