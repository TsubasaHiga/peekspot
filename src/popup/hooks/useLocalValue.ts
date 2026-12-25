import { useEffect, useState } from "react"

// Reads one storage.local key and subscribes to changes (read-only).
// undefined = not loaded yet, null = nothing stored
export const useLocalValue = (key: string): unknown => {
  const [value, setValue] = useState<unknown>(undefined)
  useEffect(() => {
    let alive = true
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && key in changes) setValue(changes[key]?.newValue ?? null)
    }
    chrome.storage.onChanged.addListener(onChanged)
    chrome.storage.local
      .get(key)
      .then((v) => {
        if (alive) setValue(v[key] ?? null)
      })
      .catch(() => undefined)
    return () => {
      alive = false
      chrome.storage.onChanged.removeListener(onChanged)
    }
  }, [key])
  return value
}
