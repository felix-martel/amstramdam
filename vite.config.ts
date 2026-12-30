import { resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [vue()],
  base: "/",
  publicDir: "public",
  build: {
    outDir: resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        lobby: resolve(import.meta.dirname, "index.html"),
        main: resolve(import.meta.dirname, "game.html"),
        editor: resolve(import.meta.dirname, "editor.html"),
      },
    },
  },
  server: {
    origin: "http://localhost:5173",
    cors: true,
  },
  test: {
    environment: "jsdom",
    include: ["front/__tests__/**/*.test.ts", "server/__tests__/**/*.test.ts"],
  },
});
