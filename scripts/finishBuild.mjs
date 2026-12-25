// Runs after plasmo build. Adds the licenses of bundled packages such as React, and deletes the previous zip
// (so that a stale zip isn't mistaken for the release when a check fails)

import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

const DIST = "build/chrome-mv3-prod"
const require = createRequire(import.meta.url)
const reactDom = require.resolve("react-dom/package.json")
const bundled = {
  react: require.resolve("react/package.json"),
  "react-dom": reactDom,
  scheduler: createRequire(reactDom).resolve("scheduler/package.json"),
}

rmSync(`${DIST}.zip`, { force: true })
copyFileSync("LICENSE", join(DIST, "LICENSE.txt"))
writeFileSync(
  join(DIST, "THIRD_PARTY_NOTICES.txt"),
  Object.entries(bundled)
    .map(([name, pkg]) => `${name}\n\n${readFileSync(join(dirname(pkg), "LICENSE"), "utf8")}`)
    .join("\n----\n\n"),
)
