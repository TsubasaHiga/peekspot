import { defineConfig } from "vitest/config"

export default defineConfig({
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: [
      { find: /^~(.*)$/, replacement: `${new URL("./src/", import.meta.url).pathname}$1` },
      { find: /^url:/, replacement: "" },
    ],
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    allowOnly: false,
  },
})
