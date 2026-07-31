import { defineConfig } from "vitest/config";
import solid from "vite-plugin-solid";

// Vitest runs the pure workbench logic (fuzzy matcher, command registry) in a
// plain Node environment - those modules touch no DOM or Solid reactivity. DOM
// tests opt in per-file with `// @vitest-environment jsdom`.
//
// `resolve.conditions` forces `solid-js` / `solid-js/web` to resolve to their
// client builds; without the "browser" condition Vitest picks Solid's SSR entry
// and `render()` throws "Client-only API called on the server side".
export default defineConfig({
  // The Solid plugin compiles JSX in `.tsx` component tests with Solid's
  // transform (not React's); without it, rendering a component throws
  // "React is not defined". Pure `.test.ts` files have no JSX and are untouched.
  plugins: [solid()],
  resolve: {
    conditions: ["browser", "development"],
  },
  test: {
    environment: "node",
    // `.tsx` tests are Solid component tests (they render JSX) and opt into the
    // jsdom environment per file; pure logic stays in `.test.ts` under node.
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
