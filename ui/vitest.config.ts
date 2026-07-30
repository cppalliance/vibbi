import { defineConfig } from "vitest/config";

// Vitest runs the pure workbench logic (fuzzy matcher, command registry) in a
// plain Node environment - those modules touch no DOM or Solid reactivity. DOM
// tests opt in per-file with `// @vitest-environment jsdom`.
//
// `resolve.conditions` forces `solid-js` / `solid-js/web` to resolve to their
// client builds; without the "browser" condition Vitest picks Solid's SSR entry
// and `render()` throws "Client-only API called on the server side".
export default defineConfig({
  resolve: {
    conditions: ["browser", "development"],
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
