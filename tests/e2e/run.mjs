import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");

const FULL_FIXTURE_MD = `---
title: "mdlens E2E Fixture"
tags:
  - e2e
  - security
---

# Section One

Jump to [Section Two](#section-two).

Reference plain filenames like README.md and build.sh without broken autolinks.

- [x] Completed task
- [ ] Pending task

| Feature | Status |
| :--- | :--- |
| Zero host permissions | OK |
| Mermaid 13 | OK |

![External pixel](https://example.com/pixel.png)
![Local diagram](./local.png)

\`\`\`ts
const greeting: string = "hello mdlens";
console.log(greeting);
\`\`\`

\`\`\`mermaid
flowchart TD
  A[Start] --> B{OK?}
  B -->|Yes| C[Done]
  B -->|No| D[Retry]
\`\`\`

\`\`\`mermaid
sequenceDiagram
  participant U as User
  participant E as mdlens
  U->>E: Click icon
  E-->>U: Render preview
\`\`\`

\`\`\`mermaid
stateDiagram-v2
  [*] --> Raw
  Raw --> Preview: Alt+Shift+M
  Preview --> Raw: Alt+Shift+M
\`\`\`

\`\`\`mermaid
this is definitely broken mermaid syntax %%%
\`\`\`

${"Filler paragraph to create real scroll distance for anchor testing.\n\n".repeat(40)}

## Section Two

Anchor target reached.
`;

const STRICT_CSP_MD = `# Strict CSP Test

\`\`\`mermaid
flowchart TD
  A[Input] --> B[Output]
\`\`\`

\`\`\`mermaid
sequenceDiagram
  A->>B: Ping
  B-->>A: Pong
\`\`\`

\`\`\`mermaid
stateDiagram-v2
  [*] --> Active
  Active --> [*]
\`\`\`
`;

const TOO_LARGE_MD = "a".repeat(2 * 1024 * 1024 + 1024);

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === "/github-raw.md") {
        res.writeHead(200, {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        });
        res.end(FULL_FIXTURE_MD);
        return;
      }
      if (req.url === "/strict-csp.md") {
        res.writeHead(200, {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Security-Policy": "default-src 'none'",
        });
        res.end(STRICT_CSP_MD);
        return;
      }
      if (req.url === "/normal.html") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        // Include a DOM clobbering element matching the old global name.
        res.end('<!doctype html><html><body><div id="__mdlens__"></div><h1>Regular HTML page</h1></body></html>');
        return;
      }
      if (req.url === "/too-large.md") {
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(TOO_LARGE_MD);
        return;
      }
      if (req.url === "/local.png") {
        // 1x1 transparent PNG
        const png = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          "base64",
        );
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(png);
        return;
      }
      res.writeHead(404);
      res.end("not found");
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function prepareTempExtension() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mdlens-e2e-ext-"));
  // Build an isolated E2E copy with --e2e so dist/ stays free of test hooks.
  execFileSync(process.execPath, [path.join(rootDir, "scripts/build.mjs"), "--e2e", "--out", tmpDir], {
    cwd: rootDir,
    stdio: "pipe",
  });
  const manifestPath = path.join(tmpDir, "manifest.json");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  // Test-only copy gets localhost host permission so Playwright can invoke the handler
  // without a native browser toolbar click. dist/manifest.json remains zero host permissions.
  manifest.host_permissions = ["http://127.0.0.1/*"];
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return tmpDir;
}

async function invokeAction(sw, targetUrl) {
  return sw.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((t) => t.url === url);
    if (!tab || tab.id === undefined) throw new Error(`Tab not found for ${url}`);
    return globalThis.__mdlensHandleAction(tab.id, tab.url);
  }, targetUrl);
}

function attachListeners(page, label) {
  const errors = [];
  const cspViolations = [];
  page.on("console", (msg) => {
    const text = msg.text();
    if (/content security policy/i.test(text)) cspViolations.push(`[${label}] ${text}`);
    if (msg.type() === "error") {
      // Ignore expected host CSP block on relative ./local.png under default-src 'none'.
      errors.push(`[${label}] ${text}`);
    }
  });
  page.on("pageerror", (err) => errors.push(`[${label}] pageerror: ${String(err)}`));
  return { errors, cspViolations };
}

async function main() {
  const { server, port } = await startServer();
  const extDir = await prepareTempExtension();
  const profileDir = await fs.mkdtemp(path.join(os.tmpdir(), "mdlens-e2e-profile-"));
  let context;

  try {
    context = await chromium.launchPersistentContext(profileDir, {
      headless: false,
      args: [
        `--disable-extensions-except=${extDir}`,
        `--load-extension=${extDir}`,
        "--no-sandbox",
        "--headless=new",
      ],
    });

    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 10000 });

    // 1. github-raw.md (CSP sandbox + style-src 'unsafe-inline')
    {
      const url = `http://127.0.0.1:${port}/github-raw.md`;
      const page = await context.newPage();
      const { errors, cspViolations } = attachListeners(page, "github-raw");
      await page.goto(url, { waitUntil: "domcontentloaded" });

      // Simulate Blink's native .line-wrap-control sibling to confirm reversible hiding.
      await page.evaluate(() => {
        const div = document.createElement("div");
        div.className = "line-wrap-control";
        div.textContent = "Line wrap";
        document.body.appendChild(div);
      });

      const mountRes = await invokeAction(sw, url);
      assert.deepEqual(mountRes, { status: "mounted", active: true, hasMermaid: true });

      const report = await page.evaluate(() => {
        const host = document.getElementById("mdlens-root");
        const sr = host.shadowRoot;
        const pre = document.body.querySelector(":scope > pre");
        const wrap = document.body.querySelector(":scope > .line-wrap-control");
        const article = sr.querySelector(".mdlens-article");
        const fmCode = sr.querySelector(".mdlens-frontmatter code");
        const extImgs = [...article.querySelectorAll("a.mdlens-ext-img")];
        const remoteImgTags = [...article.querySelectorAll('img[src^="http"]')];
        const checkboxes = [...article.querySelectorAll('.mdlens-checkbox[role="checkbox"]')];
        const inputTags = [...article.querySelectorAll("input")];
        const slots = [...sr.querySelectorAll(".mdlens-mermaid-slot")];
        const validDiagrams = slots.slice(0, 3).map((slot) => {
          const svg = slot.firstElementChild?.shadowRoot?.querySelector("svg");
          const rect = svg?.getBoundingClientRect();
          const anyShape = svg?.querySelector("rect[fill], path[fill]");
          const fill = anyShape ? getComputedStyle(anyShape).fill : null;
          return {
            hasSvg: Boolean(svg),
            hasViewBox: Boolean(svg?.getAttribute("viewBox")),
            hasInlineStyle: Boolean(svg?.getAttribute("style")),
            hasForeignObject: Boolean(svg?.querySelector("foreignObject")),
            width: Math.round(rect?.width ?? 0),
            height: Math.round(rect?.height ?? 0),
            fill,
          };
        });
        const brokenSlot = slots[3];
        const hasBrokenError = Boolean(brokenSlot?.querySelector(".mdlens-mermaid-error"));
        const hasBrokenSource = Boolean(brokenSlot?.querySelector(".mdlens-mermaid-source code"));

        return {
          preHidden: pre.hidden,
          wrapHidden: wrap.hidden,
          adoptedStyleSheetsCount: sr.adoptedStyleSheets.length,
          hasFrontmatter: Boolean(fmCode?.textContent?.includes("mdlens E2E Fixture")),
          extImgCount: extImgs.length,
          remoteImgTagCount: remoteImgTags.length,
          checkboxCount: checkboxes.length,
          inputCount: inputTags.length,
          validDiagrams,
          hasBrokenError,
          hasBrokenSource,
          hasFuzzyReadmeLink: Boolean(article.querySelector('a[href*="README.md"]')),
          hasTargetBlank: Boolean(article.querySelector('a[target="_blank"]')),
        };
      });

      assert.equal(report.preHidden, true);
      assert.equal(report.wrapHidden, true);
      assert.equal(report.adoptedStyleSheetsCount, 1);
      assert.equal(report.hasFrontmatter, true);
      assert.equal(report.extImgCount, 1);
      assert.equal(report.remoteImgTagCount, 0);
      assert.equal(report.checkboxCount, 2);
      assert.equal(report.inputCount, 0);
      assert.equal(report.hasFuzzyReadmeLink, false);
      assert.equal(report.hasTargetBlank, false);
      assert.equal(report.hasBrokenError, true);
      assert.equal(report.hasBrokenSource, true);

      for (const d of report.validDiagrams) {
        assert.equal(d.hasSvg, true);
        assert.equal(d.hasViewBox, true);
        assert.equal(d.hasInlineStyle, false);
        assert.equal(d.hasForeignObject, false);
        assert.ok(d.width > 50 && d.height > 50, `Unexpected SVG size: ${JSON.stringify(d)}`);
        assert.notEqual(d.fill, "rgb(0, 0, 0)", `SVG fill unexpectedly black: ${JSON.stringify(d)}`);
      }

      // Real user click: Copy Raw and Copy Code buttons inside Shadow DOM under CSP sandbox
      const copyRawBtn = page.locator('#mdlens-root button[data-mdlens-action="copy-raw"]');
      await copyRawBtn.click();
      await page.waitForTimeout(400);
      const copyRawState = await page.evaluate(() => {
        const btn = document.getElementById("mdlens-root")?.shadowRoot?.querySelector('[data-mdlens-action="copy-raw"]');
        return btn?.dataset.state ?? null;
      });
      assert.equal(copyRawState, "copied", "Expected Copy Raw button to succeed with user click under CSP sandbox");

      const copyCodeBtn = page.locator('#mdlens-root button[data-mdlens-copy="code"]').first();
      await copyCodeBtn.click();
      await page.waitForTimeout(400);
      const copyCodeState = await page.evaluate(() => {
        const btn = document.getElementById("mdlens-root")?.shadowRoot?.querySelector('[data-mdlens-copy="code"]');
        return btn?.dataset.state ?? null;
      });
      assert.equal(copyCodeState, "copied", "Expected Copy Code button to succeed with user click under CSP sandbox");

      // Real user click: #section-two anchor navigation inside Shadow DOM
      await page.evaluate(() => window.scrollTo(0, 0));
      const beforeScrollY = await page.evaluate(() => window.scrollY);
      const anchor = page.locator('#mdlens-root a[href="#section-two"]');
      await anchor.click();
      await page.waitForTimeout(800);
      const afterScrollY = await page.evaluate(() => window.scrollY);
      assert.ok(afterScrollY > beforeScrollY, `Expected scrollY to increase (${beforeScrollY} -> ${afterScrollY})`);

      // Toggle Raw -> verify restoration -> Toggle Preview
      const toggleRaw = await invokeAction(sw, url);
      assert.deepEqual(toggleRaw, { status: "toggled", active: false, hasMermaid: false });
      const rawState = await page.evaluate(() => ({
        hostHidden: document.getElementById("mdlens-root").hidden,
        preHidden: document.body.querySelector(":scope > pre").hidden,
        wrapHidden: document.body.querySelector(":scope > .line-wrap-control").hidden,
      }));
      assert.deepEqual(rawState, { hostHidden: true, preHidden: false, wrapHidden: false });

      const toggleBack = await invokeAction(sw, url);
      assert.deepEqual(toggleBack, { status: "toggled", active: true, hasMermaid: false });

      // In-page Raw button hides preview and restores original <pre>
      await page.locator('#mdlens-root button[data-mdlens-action="toggle-raw"]').click();
      await page.waitForTimeout(200);
      const rawViaBtn = await page.evaluate(() => ({
        hostHidden: document.getElementById("mdlens-root").hidden,
        preHidden: document.body.querySelector(":scope > pre").hidden,
      }));
      assert.deepEqual(rawViaBtn, { hostHidden: true, preHidden: false });

      // The only expected CSP violation is the relative ./local.png blocked by the host's default-src 'none'.
      const unexpectedCsp = cspViolations.filter((msg) => !msg.includes("/local.png"));
      const unexpectedErrors = errors.filter((msg) => !msg.includes("/local.png"));
      assert.deepEqual(unexpectedCsp, []);
      assert.deepEqual(unexpectedErrors, []);
      await page.close();
      console.log("PASS github-raw.md (sandbox CSP, frontmatter, GFM, images, copy, anchor, Mermaid 13, toggle)");
    }

    // 2. strict-csp.md (default-src 'none', zero unsafe-inline)
    {
      const url = `http://127.0.0.1:${port}/strict-csp.md`;
      const page = await context.newPage();
      const { errors, cspViolations } = attachListeners(page, "strict-csp");
      await page.goto(url, { waitUntil: "domcontentloaded" });

      const mountRes = await invokeAction(sw, url);
      assert.deepEqual(mountRes, { status: "mounted", active: true, hasMermaid: true });

      const diagrams = await page.evaluate(() => {
        const sr = document.getElementById("mdlens-root").shadowRoot;
        return [...sr.querySelectorAll(".mdlens-mermaid-slot")].map((slot) => {
          const svg = slot.firstElementChild?.shadowRoot?.querySelector("svg");
          const rect = svg?.getBoundingClientRect();
          const anyShape = svg?.querySelector("rect[fill], path[fill]");
          return {
            hasSvg: Boolean(svg),
            hasViewBox: Boolean(svg?.getAttribute("viewBox")),
            hasInlineStyle: Boolean(svg?.getAttribute("style")),
            width: Math.round(rect?.width ?? 0),
            height: Math.round(rect?.height ?? 0),
            fill: anyShape ? getComputedStyle(anyShape).fill : null,
          };
        });
      });

      assert.equal(diagrams.length, 3);
      for (const d of diagrams) {
        assert.equal(d.hasSvg, true);
        assert.equal(d.hasViewBox, true);
        assert.equal(d.hasInlineStyle, false);
        assert.ok(d.width > 50 && d.height > 50, `Unexpected strict CSP SVG size: ${JSON.stringify(d)}`);
        assert.notEqual(d.fill, "rgb(0, 0, 0)", `Strict CSP SVG fill unexpectedly black: ${JSON.stringify(d)}`);
      }
      // The only expected CSP violation is the relative ./local.png blocked by the host's default-src 'none'.
      const unexpectedCsp = cspViolations.filter((msg) => !msg.includes("/local.png"));
      const unexpectedErrors = errors.filter((msg) => !msg.includes("/local.png"));
      assert.deepEqual(unexpectedCsp, []);
      assert.deepEqual(unexpectedErrors, []);
      await page.close();
      console.log("PASS strict-csp.md (default-src 'none', adoptedStyleSheets, static Mermaid 13 SVG)");
    }

    // 3. normal.html (fail closed)
    {
      const url = `http://127.0.0.1:${port}/normal.html`;
      const page = await context.newPage();
      await page.goto(url, { waitUntil: "domcontentloaded" });
      const res = await invokeAction(sw, url);
      assert.deepEqual(res, { status: "unsupported", reason: "content-type" });
      const hasRoot = await page.evaluate(() => Boolean(document.getElementById("mdlens-root")));
      assert.equal(hasRoot, false);
      await page.close();
      console.log("PASS normal.html (fail-closed content-type rejection)");
    }

    // 4. too-large.md (> 2 MiB fail closed)
    {
      const url = `http://127.0.0.1:${port}/too-large.md`;
      const page = await context.newPage();
      await page.goto(url, { waitUntil: "domcontentloaded" });
      const res = await invokeAction(sw, url);
      assert.deepEqual(res, { status: "unsupported", reason: "too-large" });
      const hasRoot = await page.evaluate(() => Boolean(document.getElementById("mdlens-root")));
      assert.equal(hasRoot, false);
      await page.close();
      console.log("PASS too-large.md (fail-closed 2 MiB cap)");
    }

    console.log("ALL E2E TESTS PASSED");
  } finally {
    await context?.close().catch(() => {});
    server.close();
    await fs.rm(extDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(profileDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
