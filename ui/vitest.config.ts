import { defineConfig } from "vitest/config";

// Vitest runs the pure workbench logic (fuzzy matcher, command registry) in a
// plain Node environment - these modules touch no DOM or Solid reactivity, so
// no jsdom or the Solid plugin is needed.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
