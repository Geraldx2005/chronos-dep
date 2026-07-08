// vite.config.js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    global: "globalThis", // ✅ Needed by ExcelJS
  },
  optimizeDeps: {
    // Vite's dep scanner doesn't crawl into `new Worker(new URL(...))`
    // entries, so these are only discovered the first time a worker actually
    // imports them — triggering a disruptive full-page reload mid-session.
    // Listing them here gets them pre-bundled on cold start instead.
    include: ["buffer", "pdf-lib", "qrcode", "@react-pdf/renderer"],
  },
});
