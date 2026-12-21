import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "web",
  plugins: [react()],
  worker: { format: "es" },
  build: { outDir: "../dist/web", emptyOutDir: true, chunkSizeWarningLimit: 20000 },
  server: {
    port: 5173,
    host: true,
    proxy: { "/api": { target: "http://127.0.0.1:8780", changeOrigin: false } },
  },
});
