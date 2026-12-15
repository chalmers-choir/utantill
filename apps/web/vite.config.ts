import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Keep the React runtime cacheable across releases of the score and player.
  build: { rollupOptions: { output: { manualChunks: { react: ["react", "react-dom/client"] } } } },
  server: { host: "127.0.0.1", proxy: { "/api": "http://127.0.0.1:4174" } },
});
