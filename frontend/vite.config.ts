import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// The built app goes into inventory/web, which Flask serves at "/".
// `npm run dev` proxies /api to the Flask server (PORT 5000 by default).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: { outDir: "../inventory/web", emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { proxy: { "/api": process.env.API_URL || "http://127.0.0.1:5000" } },
});
