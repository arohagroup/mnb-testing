import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const artifactRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: artifactRoot,
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      "@": path.join(artifactRoot, "src"),
    },
  },
  test: {
    environment: "jsdom",
    include: [
      "src/components/**/*.test.tsx",
      "src/pages/**/*.test.tsx",
      "src/lib/**/*.test.ts",
      "../api-server/tests/sales-report-cutoff.test.ts",
      "../api-server/tests/hr-rules.test.ts",
      "../api-server/tests/hr-workforce-overview.test.ts",
      "../api-server/tests/hr-employee-validation.test.ts",
      "../api-server/tests/journal-integrity.test.ts",
      "../api-server/tests/finance-voucher-type.test.ts",
    ],
    setupFiles: ["src/test/setup.ts"],
  },
});