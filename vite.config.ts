import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  // Art scene chunks bundle three.js (~950 kB) and load only on /art/* pages.
  build: { chunkSizeWarningLimit: 1200 },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@lib": path.resolve(__dirname, "./library"),
    },
  },
});
