import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import * as ts from "typescript";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

function nativeSelectTransform() {
  return {
    name: "native-select-transform",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      const filePath = id.split("?")[0];
      if (
        !filePath.endsWith(".tsx") ||
        filePath.endsWith(".test.tsx") ||
        filePath.endsWith(".spec.tsx") ||
        filePath.endsWith("/components/ui/native-select.tsx") ||
        filePath.endsWith("/components/ui/searchable-select.tsx") ||
        !filePath.includes("/src/")
      ) {
        return null;
      }

      const source = ts.createSourceFile(
        filePath,
        code,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      const tagNameEdits: Array<{ start: number; end: number }> = [];
      const visit = (node: ts.Node) => {
        if (
          (ts.isJsxOpeningElement(node) || ts.isJsxClosingElement(node)) &&
          ts.isIdentifier(node.tagName) &&
          node.tagName.text === "select"
        ) {
          tagNameEdits.push({
            start: node.tagName.getStart(source),
            end: node.tagName.getEnd(),
          });
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      if (tagNameEdits.length === 0) return null;

      let transformed = code;
      for (const edit of tagNameEdits.sort((a, b) => b.start - a.start)) {
        transformed = `${transformed.slice(0, edit.start)}__AppNativeSelect${transformed.slice(edit.end)}`;
      }

      let importPosition = 0;
      for (const statement of source.statements) {
        if (ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression)) {
          importPosition = statement.end;
        } else {
          break;
        }
      }
      const importText = `${importPosition > 0 ? "\n" : ""}import { NativeSelect as __AppNativeSelect } from "@/components/ui/native-select";\n`;
      transformed = `${transformed.slice(0, importPosition)}${importText}${transformed.slice(importPosition)}`;
      return transformed;
    },
  };
}

const rawPort = process.env.PORT;

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    "BASE_PATH environment variable is required but was not provided.",
  );
}

export default defineConfig({
  base: basePath,
  plugins: [
    nativeSelectTransform(),
    react(),
    tailwindcss({ optimize: false }),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
    },
    proxy: {
      "/api": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
