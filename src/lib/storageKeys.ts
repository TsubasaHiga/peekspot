// All storage keys. Don't write these strings anywhere else
export { SETTINGS_KEY } from "~lib/settings"

// storage.local: latest official profile (remote) and its fetch status
export const REMOTE_PROFILE_KEY = "cheetah:profile:remote"
// storage.local: local edits (the user's own overrides). { text, value }
export const LOCAL_PROFILE_KEY = "cheetah:profile:local"
// storage.local: self-check result. The popup and badge subscribe to it
export const HEALTH_KEY = "cheetah:health"
// storage.local: set while the update notice is unseen. Cleared when the popup opens
export const UPDATED_KEY = "cheetah:updated"
// localStorage: the last screen shown in the popup
export const POPUP_VIEW_KEY = "cheetah:popup:view"
