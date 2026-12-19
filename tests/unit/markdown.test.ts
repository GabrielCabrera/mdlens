import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isAllowedContentType, isWithinSizeLimit, MAX_DOCUMENT_BYTES } from "../../src/shared/detect.ts";
import {
  MAX_HIGHLIGHT_BLOCK_BYTES,
  MAX_MERMAID_BLOCKS,
  renderMarkdown,
} from "../../src/shared/markdown.ts";

describe("document detection", () => {
  it("accepts markdown and plain text content types", () => {
    assert.equal(isAllowedContentType("text/markdown; charset=utf-8"), true);
    assert.equal(isAllowedContentType("text/x-markdown"), true);
    assert.equal(isAllowedContentType("text/x-web-markdown"), true);
    assert.equal(isAllowedContentType("text/plain; charset=utf-8"), true);
    assert.equal(isAllowedContentType("text/html; charset=utf-8"), false);
    assert.equal(isAllowedContentType("application/json"), false);
  });

  it("enforces 2 MiB UTF-8 byte limit", () => {
    assert.equal(isWithinSizeLimit("hello"), true);
    assert.equal(isWithinSizeLimit("a".repeat(MAX_DOCUMENT_BYTES)), true);
    assert.equal(isWithinSizeLimit("a".repeat(MAX_DOCUMENT_BYTES + 1)), false);
    // Multi-byte UTF-8 characters exceed byte limit before string length limit.
    assert.equal(isWithinSizeLimit("é".repeat(MAX_DOCUMENT_BYTES / 2 + 1)), false);
  });
});

describe("markdown rendering and security", () => {
  it("escapes raw HTML tags (html: false)", () => {
    const { html } = renderMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
    assert.equal(html.includes("<script>"), false);
    assert.equal(html.includes("<img"), false);
    assert.equal(html.includes("&lt;script&gt;"), true);
  });

  it("blocks dangerous link schemes and never emits target=_blank", () => {
    const { html } = renderMarkdown(
      "[bad1](javascript:alert(1)) [bad2](data:text/html,hi) [bad3](//evil.com) [good](https://example.com)",
    );
    assert.equal(html.includes('href="javascript:'), false);
    assert.equal(html.includes('href="data:'), false);
    assert.equal(html.includes('href="//evil.com"'), false);
    assert.equal(html.includes("<a "), true);
    assert.equal((html.match(/<a /g) ?? []).length, 1);
    assert.equal(html.includes('target="_blank"'), false);
    assert.equal(html.includes('href="https://example.com" rel="noopener noreferrer"'), true);
  });

  it("disables fuzzy autolinking so filenames remain plain text", () => {
    const { html } = renderMarkdown("Edit README.md and build.sh, visit https://example.com.");
    assert.equal(html.includes('href="http://README.md"'), false);
    assert.equal(html.includes('href="http://build.sh"'), false);
    assert.equal(html.includes('href="https://example.com"'), true);
  });

  it("renders task lists as accessible spans with zero <input> elements", () => {
    const { html } = renderMarkdown("- [ ] todo\n- [x] done\n- [X] also done");
    assert.equal(html.includes("<input"), false);
    assert.equal(html.includes('role="checkbox" aria-checked="false"'), true);
    assert.equal((html.match(/aria-checked="true"/g) ?? []).length, 2);
  });

  it("converts external HTTP(S) images to links and keeps relative images", () => {
    const { html } = renderMarkdown(
      "![Local](./img/a.png)\n![Pixel](https://example.com/pixel.png)\n![Bad](data:image/svg+xml,<svg/>)",
    );
    assert.equal(html.includes('<img src="./img/a.png" alt="Local" loading="lazy">'), true);
    assert.equal(html.includes('class="mdlens-ext-img" href="https://example.com/pixel.png"'), true);
    assert.equal(html.includes('<img src="https://'), false);
    assert.equal(html.includes('<img src="data:'), false);
    assert.equal(html.includes("<svg"), false);
  });

  it("prefixes and deduplicates heading IDs", () => {
    const { html } = renderMarkdown("# Intro\n## Intro\n### Intro");
    assert.equal(html.includes('id="mdlens-h-intro"'), true);
    assert.equal(html.includes('id="mdlens-h-intro-1"'), true);
    assert.equal(html.includes('id="mdlens-h-intro-2"'), true);
  });

  it("highlights known languages and skips highlighting for blocks > 64 KiB", () => {
    const small = renderMarkdown("```ts\nconst answer: number = 42;\n```");
    assert.equal(small.html.includes('class="hljs language-ts"'), true);
    assert.equal(small.html.includes("data-mdlens-copy=\"code\""), true);

    const hugeCode = "const x = 1;\n".repeat(Math.ceil((MAX_HIGHLIGHT_BLOCK_BYTES + 100) / 13));
    const large = renderMarkdown(`\`\`\`js\n${hugeCode}\n\`\`\``);
    assert.equal(large.html.includes('class="hljs '), false);
  });

  it("extracts mermaid blocks up to MAX_MERMAID_BLOCKS limit", () => {
    const fences = Array.from({ length: MAX_MERMAID_BLOCKS + 2 }, (_, i) => `\`\`\`mermaid\ngraph TD\nA${i}-->B${i}\n\`\`\``);
    const { html, mermaidBlocks } = renderMarkdown(fences.join("\n\n"));
    assert.equal(mermaidBlocks.length, MAX_MERMAID_BLOCKS);
    assert.equal(html.includes("mdlens-mermaid-limit"), true);
  });
});
