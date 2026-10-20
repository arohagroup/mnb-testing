import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const artifactRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: artifactRoot,
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: {
      "@": path.join(artifactRoot, "src"),
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/pages/finance/**/*.test.tsx"],
    setupFiles: ["src/test/setup.ts"],
  },
});