export const REPO_URL = "https://github.com/TsubasaHiga/peekspot"
export const RELEASES_URL = `${REPO_URL}/releases`
export const DEVELOPER_URL = "https://x.com/_cofus"

// Don't add labels=. People without permission to add labels would get a 404 (the form adds them)
export const REPORT_URL = `${REPO_URL}/issues/new?template=problem.yml`
export const SHARED_SETTINGS_URL = `${REPO_URL}/issues?q=${encodeURIComponent("is:issue label:shared-settings")}`

// GitHub rejects URLs that are too long with a 414
const MAX_URL_LENGTH = 6000

// A draft issue with only the changed parts. settings is an id in .github/ISSUE_TEMPLATE/shared-settings.yml
export const shareSettingsUrl = (edits: string): string => {
  const base = `${REPO_URL}/issues/new?template=shared-settings.yml`
  const url = `${base}&settings=${encodeURIComponent(edits)}`
  return url.length <= MAX_URL_LENGTH ? url : base
}
