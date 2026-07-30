import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { visualizer } from "rollup-plugin-visualizer";

// Fixed dev-server port so tauri.conf.json `devUrl` stays stable, and Vite is
// kept from swallowing Rust build output.
//
// The bundle visualizer is opt-in via ANALYZE=1 so its stats.html (a source-tree
// disclosure) is never emitted into dist and packaged into a shipped build.
const analyze = process.env["ANALYZE"] === "1";

export default defineConfig({
  plugins: [
    solid(),
    ...(analyze
      ? [
          visualizer({
            filename: "dist/stats.html",
            template: "treemap",
            gzipSize: true,
            brotliSize: true,
          }),
        ]
      : []),
  ],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    target: "chrome105",
  },
});
