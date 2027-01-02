import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The site is built into dist/ by Vercel (`npm run build`).
// The api/ folder stays as Vercel functions, next to the built site.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // "@/..." means src/... (the shadcn command and uiarc components expect it)
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  // av1-test.html is a separate page, to try playing AV1 videos on phones
  build: { rollupOptions: { input: ["index.html", "av1-test.html"] } },
  server: {
    port: 5173,
    // `npm run dev`: /api goes to the live site, so you see the real cards.
    // Careful: forms sent from here (Submit, Upload, _archive) are real too.
    proxy: {
      "/api": { target: "https://ylibrary.vercel.app", changeOrigin: true },
    },
  },
});
