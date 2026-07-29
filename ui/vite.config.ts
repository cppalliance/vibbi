import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

// Fixed dev-server port so tauri.conf.json `devUrl` stays stable, and Vite is
// kept from swallowing Rust build output.
export default defineConfig({
  plugins: [solid()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    target: "chrome105",
  },
});
