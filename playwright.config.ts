import { defineConfig } from "@playwright/test"
import { BROWSERS, type Options } from "./e2e/fixtures"

// Loads the production build in build/chrome-mv3-prod as is. Run pnpm build first
export default defineConfig<object, Options>({
  testDir: "e2e",
  outputDir: "e2e/out",
  forbidOnly: true,
  fullyParallel: true,
  // GitHub's runners time out while starting six browsers at once
  workers: process.env.CI ? 2 : 6,
  timeout: process.env.CI ? 60_000 : 30_000,
  reporter: "list",
  projects: [
    ...Object.keys(BROWSERS).map((target) => ({
      name: target,
      testMatch: "mock.spec.ts",
      use: { target: target as Options["target"] },
    })),
    // The real YouTube. A one-off loading failure doesn't fail the run, repeated ones do
    { name: "youtube", testMatch: "youtube.spec.ts", retries: 2, timeout: 60_000 },
  ],
})
