import { readdirSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const version = readFileSync(new URL("../../VERSION", import.meta.url), "utf8").trim();

function readReleases(folder: string) {
  const directory = new URL(`../../${folder}/`, import.meta.url);
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(new URL(name, directory), "utf8")));
}

export default defineConfig({
  define: {
    UTANTILL_VERSION: JSON.stringify(version),
    UTANTILL_RELEASES: JSON.stringify(readReleases("releases")),
    EDITOR_RELEASES: JSON.stringify(readReleases("releases-editors")),
  },
  plugins: [react(), tailwindcss()],
  // Keep the React runtime cacheable across releases of the score and player.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }],
        },
      },
    },
  },
  // The API accepts writes from this port only (auth/routes.ts), so never move to another.
  server: { host: "127.0.0.1", port: 5173, strictPort: true, proxy: { "/api": "http://127.0.0.1:4174" } },
});
