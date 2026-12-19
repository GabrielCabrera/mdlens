import { cp, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const isDev = args.includes("--dev");
const isWatch = args.includes("--watch");
const isE2e = args.includes("--e2e");

const outFlagIdx = args.indexOf("--out");
const outDir =
  outFlagIdx !== -1 && args[outFlagIdx + 1]
    ? path.resolve(args[outFlagIdx + 1])
    : path.join(rootDir, "dist");

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

/** @type {import("esbuild").BuildOptions} */
const common = {
  bundle: true,
  sourcemap: isDev,
  minify: !isDev,
  target: ["chrome120"],
  legalComments: "none",
  loader: { ".css": "text" },
  define: {
    __MDLENS_E2E__: JSON.stringify(isE2e),
  },
};

/** @type {import("esbuild").BuildOptions[]} */
const targets = [
  {
    ...common,
    entryPoints: [path.join(rootDir, "src/background.ts")],
    outfile: path.join(outDir, "background.js"),
    format: "esm",
    platform: "browser",
  },
  {
    ...common,
    entryPoints: [path.join(rootDir, "src/viewer.ts")],
    outfile: path.join(outDir, "viewer.js"),
    format: "iife",
    platform: "browser",
  },
  {
    ...common,
    entryPoints: [path.join(rootDir, "src/mermaid-runner.ts")],
    outfile: path.join(outDir, "mermaid-runner.js"),
    format: "iife",
    splitting: false,
    platform: "browser",
  },
];

async function copyStaticAssets() {
  await cp(path.join(rootDir, "manifest.json"), path.join(outDir, "manifest.json"));
  await cp(path.join(rootDir, "icons"), path.join(outDir, "icons"), { recursive: true });
  await cp(path.join(rootDir, "LICENSE"), path.join(outDir, "LICENSE"));
  await cp(
    path.join(rootDir, "THIRD_PARTY_NOTICES.md"),
    path.join(outDir, "THIRD_PARTY_NOTICES.md"),
  );
}

if (isWatch) {
  await copyStaticAssets();
  const contexts = await Promise.all(targets.map((opts) => esbuild.context(opts)));
  await Promise.all(contexts.map((ctx) => ctx.watch()));
  console.log("Watching mdlens bundles...");
} else {
  await Promise.all(targets.map((opts) => esbuild.build(opts)));
  await copyStaticAssets();
  for (const name of ["background.js", "viewer.js", "mermaid-runner.js"]) {
    const info = await stat(path.join(outDir, name));
    console.log(`Built ${path.relative(rootDir, path.join(outDir, name))} (${info.size.toLocaleString()} bytes)`);
  }
}
