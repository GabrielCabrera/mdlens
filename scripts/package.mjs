import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const PACKAGE_ENTRIES = [
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "background.js",
  "icons",
  "manifest.json",
  "mermaid-runner.js",
  "viewer.js",
];

const pkg = JSON.parse(await fs.readFile(path.join(rootDir, "package.json"), "utf8"));
const version = String(pkg.version ?? "");
if (!SEMVER_RE.test(version)) {
  console.error(`Invalid semver version in package.json: ${version}`);
  process.exit(1);
}

const manifestPath = path.join(distDir, "manifest.json");
let manifest;
try {
  manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
} catch {
  console.error("dist/manifest.json not found. Run `pnpm run build` first.");
  process.exit(1);
}

if (manifest.version !== version) {
  console.error(
    `Version mismatch: package.json (${version}) != dist/manifest.json (${manifest.version})`,
  );
  process.exit(1);
}

for (const entry of PACKAGE_ENTRIES) {
  try {
    await fs.access(path.join(distDir, entry));
  } catch {
    console.error(`Missing required package entry in dist/: ${entry}`);
    process.exit(1);
  }
}

const outZip = path.join(rootDir, `mdlens-v${version}.zip`);
await fs.rm(outZip, { force: true });

// Explicit allowlist + "--" prevents packaging stray files (.DS_Store) or option injection.
execFileSync("zip", ["-r", "-X", outZip, "--", ...PACKAGE_ENTRIES], {
  cwd: distDir,
  stdio: "inherit",
});

const stat = await fs.stat(outZip);
console.log(`Packaged mdlens-v${version}.zip (${stat.size.toLocaleString()} bytes)`);
