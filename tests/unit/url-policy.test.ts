import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyImageSrc,
  extractFilename,
  isAllowedTabUrl,
  isSafeLinkHref,
} from "../../src/shared/url-policy.ts";

describe("isAllowedTabUrl", () => {
  it("allows http, https, and file URLs with normalized protocol", () => {
    assert.deepEqual(isAllowedTabUrl("https://raw.githubusercontent.com/a/b/main/README.md"), {
      ok: true,
      protocol: "https:",
    });
    assert.deepEqual(isAllowedTabUrl("http://127.0.0.1:8080/doc.md"), {
      ok: true,
      protocol: "http:",
    });
    assert.deepEqual(isAllowedTabUrl("file:///Users/test/notes.md"), {
      ok: true,
      protocol: "file:",
    });
    assert.deepEqual(isAllowedTabUrl("FILE:///Users/test/notes.md"), {
      ok: true,
      protocol: "file:",
    });
  });

  it("blocks restricted browser schemes and Chrome Web Store", () => {
    assert.equal(isAllowedTabUrl(undefined).ok, false);
    assert.equal(isAllowedTabUrl("chrome://extensions").ok, false);
    assert.equal(isAllowedTabUrl("chrome-extension://abc/page.html").ok, false);
    assert.equal(isAllowedTabUrl("edge://settings").ok, false);
    assert.equal(isAllowedTabUrl("about:blank").ok, false);
    assert.equal(isAllowedTabUrl("view-source:https://example.com").ok, false);
    assert.equal(isAllowedTabUrl("data:text/plain,hello").ok, false);
    assert.equal(isAllowedTabUrl("https://chromewebstore.google.com/detail/foo").ok, false);
    assert.equal(isAllowedTabUrl("https://chrome.google.com/webstore/detail/foo").ok, false);
  });
});

describe("isSafeLinkHref", () => {
  it("allows safe web, mailto, anchor, and relative links", () => {
    assert.equal(isSafeLinkHref("https://example.com/path?a=1"), true);
    assert.equal(isSafeLinkHref("http://example.com"), true);
    assert.equal(isSafeLinkHref("mailto:dev@example.com"), true);
    assert.equal(isSafeLinkHref("#section-two"), true);
    assert.equal(isSafeLinkHref("./docs/guide.md"), true);
    assert.equal(isSafeLinkHref("../README.md#intro"), true);
    assert.equal(isSafeLinkHref("sub/page.md?foo=bar:baz"), true);
  });

  it("blocks dangerous schemes and protocol-relative URLs", () => {
    assert.equal(isSafeLinkHref("javascript:alert(1)"), false);
    assert.equal(isSafeLinkHref("  JaVaScRiPt:alert(1)"), false);
    assert.equal(isSafeLinkHref("vbscript:msgbox(1)"), false);
    assert.equal(isSafeLinkHref("data:text/html,<script>alert(1)</script>"), false);
    assert.equal(isSafeLinkHref("file:///etc/passwd"), false);
    assert.equal(isSafeLinkHref("//evil.example/payload"), false);
    assert.equal(isSafeLinkHref("/\\evil.example/payload"), false);
    assert.equal(isSafeLinkHref("\\/evil.example/payload"), false);
    assert.equal(isSafeLinkHref("\\\\evil.example/payload"), false);
    assert.equal(isSafeLinkHref("\\evil.example/payload"), false);
    assert.equal(isSafeLinkHref("java\u0000script:alert(1)"), false);
    assert.equal(isSafeLinkHref(""), false);
  });
});

describe("classifyImageSrc (zero remote fetches by default)", () => {
  it("allows relative local images, marks http(s) external, blocks everything else", () => {
    assert.equal(classifyImageSrc("./images/arch.png"), "relative");
    assert.equal(classifyImageSrc("diagram.svg"), "relative");
    assert.equal(classifyImageSrc("https://example.com/pixel.png"), "external");
    assert.equal(classifyImageSrc("http://127.0.0.1/probe.png"), "external");
    assert.equal(classifyImageSrc("//cdn.example.com/img.png"), "blocked");
    assert.equal(classifyImageSrc("/\\evil.example/px.png"), "blocked");
    assert.equal(classifyImageSrc("\\/evil.example/px.png"), "blocked");
    assert.equal(classifyImageSrc("\\\\evil.example/px.png"), "blocked");
    assert.equal(classifyImageSrc("\\evil.example/px.png"), "blocked");
    assert.equal(classifyImageSrc("data:image/svg+xml,<svg/>"), "blocked");
    assert.equal(classifyImageSrc("javascript:alert(1)"), "blocked");
    assert.equal(classifyImageSrc(""), "blocked");
  });
});

describe("extractFilename", () => {
  it("decodes safe pathnames without leaking query or malformed encoding", () => {
    assert.equal(extractFilename("/owner/repo/main/README.md"), "README.md");
    assert.equal(extractFilename("/docs/my%20notes.md"), "my notes.md");
    assert.equal(extractFilename("/docs/%E0%A4%A.md"), "%E0%A4%A.md");
    assert.equal(extractFilename("/"), "document.md");
    assert.equal(extractFilename(""), "document.md");
  });
});
