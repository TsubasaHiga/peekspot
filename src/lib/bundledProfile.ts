import type { DomProfile } from "~lib/profile"
import stable from "../../profiles/stable.json"

// Bundled defaults: the official profile as of this store release. The source is profiles/stable.json,
// and reading that same file keeps the two from drifting apart.
// bundledProfile.test.ts checks that it is valid and signed
export const BUNDLED_PROFILE = stable as unknown as DomProfile
