import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");
const distDir = path.join(rootDir, "dist");

describe("dist build & manifest security gate", () => {
  it("manifest enforces minimal MV3 permissions, version parity, and ships all assets", async () => {
    const pkg = JSON.parse(await fs.readFile(path.join(rootDir, "package.json"), "utf8"));
    const manifest = JSON.parse(await fs.readFile(path.join(distDir, "manifest.json"), "utf8"));
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.version, pkg.version);
    assert.deepEqual(manifest.permissions, ["activeTab", "scripting"]);
    assert.equal(manifest.host_permissions, undefined);
    assert.equal(manifest.content_scripts, undefined);
    assert.equal(manifest.web_accessible_resources, undefined);
    assert.equal(manifest.commands?._execute_action?.suggested_key?.mac, "Alt+Shift+M");

    for (const size of ["16", "32", "48", "128"]) {
      const iconRel = manifest.icons?.[size];
      assert.ok(iconRel, `Missing icon ${size}`);
      const stat = await fs.stat(path.join(distDir, iconRel));
      assert.ok(stat.size > 0, `Empty icon ${iconRel}`);
    }

    for (const doc of ["LICENSE", "THIRD_PARTY_NOTICES.md"]) {
      const stat = await fs.stat(path.join(distDir, doc));
      assert.ok(stat.size > 0, `Missing or empty dist/${doc}`);
    }
  });

  it("production bundles contain zero dynamic import(), eval(), new Function(), or E2E hooks", async () => {
    for (const file of ["background.js", "viewer.js", "mermaid-runner.js"]) {
      const src = await fs.readFile(path.join(distDir, file), "utf8");
      assert.equal(/\bimport\s*\(/.test(src), false, `Found dynamic import() in ${file}`);
      assert.equal(/\beval\s*\(/.test(src), false, `Found eval() in ${file}`);
      assert.equal(/\bnew\s+Function\s*\(/.test(src), false, `Found new Function() in ${file}`);
    }

    const bgSrc = await fs.readFile(path.join(distDir, "background.js"), "utf8");
    assert.equal(
      bgSrc.includes("__mdlensHandleAction"),
      false,
      "Production dist/background.js must not expose __mdlensHandleAction",
    );
  });
});
