interface Entry {
  message: string
  placeholders?: Record<string, { content: string }>
}

// Same substitution as chrome.i18n.getMessage: $name$ → placeholders.name.content ($1 etc.) → substitutions.
// The chrome mock in tests uses this function too
export const applySubstitutions = (entry: Entry, substitutions?: string | string[]): string => {
  const subs = substitutions === undefined ? [] : [substitutions].flat()
  const byIndex = (s: string) => s.replace(/\$(\d)/g, (_, i: string) => subs[Number(i) - 1] ?? "")
  return entry.message.replace(/\$([A-Za-z0-9_]+)\$/g, (m, name: string) => {
    const content = entry.placeholders?.[name.toLowerCase()]?.content
    return content === undefined ? m : byIndex(content)
  })
}

// Returns an empty string for a missing key. locales.test.ts checks that keys exist
export const t = (key: string, substitutions?: string | string[]): string =>
  chrome.i18n.getMessage(key, substitutions)

export const extensionName = (): string => t("ext_short_name")
