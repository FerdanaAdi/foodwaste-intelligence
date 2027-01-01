import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  cacheDir: '.cache/product-tests',
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    // Bound parallel jsdom workers to avoid resource contention without disabling isolation.
    maxWorkers: 2,
    globals: true,
    environment: "jsdom",
    environmentOptions: { jsdom: { url: 'https://127.0.0.1:5173' } },
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    css: false,
  },
});
