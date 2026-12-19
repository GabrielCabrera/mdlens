# Privacy Policy — mdlens

**Last updated:** 2026-12-19

`mdlens` is a minimalist, open-source Chrome extension designed to render Markdown and Mermaid documents strictly on-demand inside your browser.

## Data Collection

- **Zero data collected.** `mdlens` does not collect, store, transmit, sell, or share any personal information, browsing history, document content, or usage analytics.
- **Zero telemetry.** There are no analytics SDKs, crash reporters, ads, or remote logging endpoints.
- **Zero remote requests.** All parsing, syntax highlighting, and diagram rendering run 100% locally inside your browser. External HTTP(S) images in Markdown documents are not fetched automatically — they are replaced with a clickable link so documents cannot leak your IP address or trigger tracking pixels.

## Permissions

`mdlens` requests only the minimum Manifest V3 permissions required to work on demand:

- `activeTab`: Grants temporary access to the currently active tab **only** when you click the toolbar icon or press `Alt+Shift+M`. `mdlens` has no `<all_urls>` or persistent host permissions.
- `scripting`: Injects the bundled local viewer and (only when a document contains Mermaid fences) the local Mermaid renderer into the active tab.

For local `file://` documents, Chrome requires users to opt in manually via *"Allow access to file URLs"* in `chrome://extensions`.

## Local Storage

`mdlens` does not use `chrome.storage`, cookies, `localStorage`, or IndexedDB.

## Contact

Because `mdlens` is open source under the MIT License, you can inspect the full source code and report privacy or security concerns in the [GitHub issue tracker](https://github.com/GabrielCabrera/mdlens/issues).
