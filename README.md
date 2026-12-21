# mdlens

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/djalhplkdhdcbpadocbokeapcpjfgnia?label=Chrome%20Web%20Store&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/mdlens/djalhplkdhdcbpadocbokeapcpjfgnia)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Minimalist, on-demand Markdown and Mermaid viewer for Chrome (Manifest V3). **Zero host permissions, zero telemetry, zero remote requests.**

## Features

- **Strictly on-demand:** Click the toolbar icon or press `Alt+Shift+M` to toggle **Preview ↔ Raw** in place without modifying the original `<pre>` document.
- **Minimal permissions:** Requests only `activeTab` and `scripting` — no `<all_urls>`, no `host_permissions`, no `web_accessible_resources`, and no `storage`.
- **Clean typography & automatic theme:** Light and dark mode follow your system `prefers-color-scheme` inside an isolated Shadow DOM using `adoptedStyleSheets` (works even under `Content-Security-Policy: default-src 'none'`).
- **GFM Markdown & code highlighting:** Tables, strikethrough, task lists (accessible spans, no `<input>`), strict link validation, disabled fuzzy autolinking (filenames like `README.md` stay plain text), raw YAML frontmatter inside a collapsible `<details>` block, and syntax highlighting via `highlight.js/lib/common` with per-block copy buttons.
- **Lazy Mermaid 13 diagrams:** The Mermaid runner is injected **only** when a document contains ```` ```mermaid ```` fences. Diagrams render as static SVGs (`cssVariables: false`) sanitized with DOMPurify inside nested ShadowRoots, with graceful error fallback.
- **Zero network calls by default:** External `http(s)://` images are converted into clickable links instead of being fetched automatically, preventing tracking pixels and matching `raw.githubusercontent.com`'s strict CSP. Relative local images remain supported.
- **Works on sandboxed raw hosts:** Tested against `raw.githubusercontent.com` headers (`default-src 'none'; style-src 'unsafe-inline'; sandbox`), with Light DOM clipboard fallback and programmatic `#anchor` scrolling inside Shadow DOM.

## Install

### Chrome Web Store (Recommended)

Install directly from the **[Chrome Web Store](https://chromewebstore.google.com/detail/mdlens/djalhplkdhdcbpadocbokeapcpjfgnia)** for automatic updates.

*(Optional, for local `file://` files)* Open `chrome://extensions`, click **Details** on `mdlens`, and enable **Allow access to file URLs**.

### From Source (Unpacked)

1. Build from source (requires Node 22 and pnpm 10; see `mise.toml`):
   ```bash
   pnpm install --frozen-lockfile
   pnpm run build
   ```
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` directory.
4. *(Optional, for local `file://` files)* Open **Details** for `mdlens` and enable **Allow access to file URLs**.

## Usage

- Open a raw Markdown or plain-text page (e.g. `raw.githubusercontent.com`, `llms.txt`, `Content-Type: text/markdown`, or a local `.md` file).
- Click the **mdlens** icon or press `Alt+Shift+M` to render the preview.
- Click **Raw** (or press `Alt+Shift+M` again) to restore the original raw view and scroll position.
- Documents larger than `2 MiB` (UTF-8) or non-text HTML pages are safely rejected with a brief toolbar badge.

## Security Model

- Raw HTML inside Markdown is escaped (`html: false`).
- Links reject dangerous schemes (`javascript:`, `vbscript:`, `data:`, `file:`, protocol-relative `//`) and never emit `target="_blank"`.
- Mermaid enforces `securityLevel: "strict"`, `maxTextSize: 50000`, `maxEdges: 500`, max `50` diagrams per document, strips inline `style` attributes, removes `script`, `foreignObject`, `image`, and `feImage`, restricts `<use>` to local `#` fragments, and isolates each diagram in its own nested ShadowRoot.
- See [PRIVACY.md](PRIVACY.md) for the full privacy policy.

## Development & Tests

```bash
pnpm run typecheck    # TypeScript strict check
pnpm run build        # Build dist/ with esbuild
pnpm run test:unit    # Node 22 native test runner (unit + dist security gate)
pnpm run test:e2e     # Real Chromium MV3 E2E suite via Playwright
pnpm test             # Full pipeline
pnpm run package      # Create reproducible mdlens-v<version>.zip
```

## Roadmap (Deferred from v0.1.0)

- Collapsible TOC sidebar
- Manual theme override
- Print stylesheet (`@media print`)
- GitHub-style alerts (`> [!NOTE]`, `> [!WARNING]`)

## License

MIT — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
