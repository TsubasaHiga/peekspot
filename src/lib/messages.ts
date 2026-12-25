// Messages between the popup and content script. All types are defined here
export const MSG_PING = "cheetah:ping"
export const MSG_PROBE = "cheetah:probe"
export const MSG_RESUME = "cheetah:resume"
// A port that stays connected while the popup is open and disconnects when it closes
export const PORT_POPUP = "cheetah:popup"

export interface ProbeResult {
  thumbnails: number
  previewFound: boolean
  excludedPath: boolean
  state: string
  failures: number
  failOpen: boolean
  revision: string
  // How many elements each selector matched (a clue for editing the profile)
  hits: { key: string; selector: string; count: number }[]
}

export const isMessage = (m: unknown, type: string): boolean =>
  typeof m === "object" && m !== null && (m as { type?: unknown }).type === type
