import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const svgPath = path.join(rootDir, "assets/icon.svg");
const iconsDir = path.join(rootDir, "icons");
const sizes = [16, 32, 48, 128];

const svg = await fs.readFile(svgPath, "utf8");
await fs.mkdir(iconsDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const size of sizes) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<!doctype html><html><head><style>html,body{margin:0;padding:0;width:${size}px;height:${size}px;background:transparent;overflow:hidden;}svg{display:block;width:${size}px;height:${size}px;}</style></head><body>${svg}</body></html>`,
      { waitUntil: "load" },
    );
    const outPath = path.join(iconsDir, `icon-${size}.png`);
    await page.screenshot({ path: outPath, omitBackground: true });
    const stat = await fs.stat(outPath);
    console.log(`Generated icons/icon-${size}.png (${stat.size} bytes)`);
  }
} finally {
  await browser.close();
}
