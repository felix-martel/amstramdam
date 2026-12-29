import { resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [vue()],
  base: "/static/dist/",
  build: {
    outDir: resolve(import.meta.dirname, "amstramdam/static/dist"),
    emptyOutDir: true,
    manifest: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        lobby: resolve(import.meta.dirname, "front/entries/lobby.ts"),
        main: resolve(import.meta.dirname, "front/entries/main.ts"),
        editor: resolve(import.meta.dirname, "front/entries/editor.ts"),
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
