import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { output } from "./database.mjs";
export async function loadEngine() {
  const require = createRequire(new URL("../../../artifacts/api-server/package.json", import.meta.url));
  const { build } = require("esbuild");
  await build({ entryPoints: ["scripts/src/demo/engine-entry.mjs"], bundle: true, platform: "node",
    format: "esm", outfile: `${output}/engine.mjs`, external: ["pg-native"],
    banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
    logLevel: "silent" });
  return import(pathToFileURL(resolve(`${output}/engine.mjs`)).href);
}
