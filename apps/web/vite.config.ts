import { readFileSync } from "node:fs";
import { loadReleases } from "./releases";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const version = readFileSync(new URL("../../VERSION", import.meta.url), "utf8").trim();
const directory = new URL("../../releases/", import.meta.url);

export default defineConfig(({ command }) => ({
  define: {
    UTANTILL_RELEASES: JSON.stringify(loadReleases(directory, version, command === "serve")),
    EDITOR_RELEASES: JSON.stringify(loadReleases(new URL("editors/", directory), version, command === "serve")),
  },
  plugins: [react(), tailwindcss()],
  // Keep the React runtime cacheable across releases of the score and player.
  build: { rollupOptions: { output: { manualChunks: { react: ["react", "react-dom/client"] } } } },
  server: { host: "127.0.0.1", proxy: { "/api": "http://127.0.0.1:4174" } },
}));
