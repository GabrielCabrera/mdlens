import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractFrontmatter, MAX_FRONTMATTER_BYTES, normalizeForParse } from "../../src/shared/frontmatter.ts";

describe("frontmatter extraction", () => {
  it("normalizes leading UTF-8 BOM and CRLF", () => {
    const out = normalizeForParse("\uFEFFline1\r\nline2\r\n");
    assert.equal(out, "line1\nline2\n");
  });

  it("extracts valid YAML frontmatter with BOM and CRLF", () => {
    const input = "\uFEFF---\r\ntitle: \"Hello: World\"\r\ntags:\r\n  - a\r\n  - b\r\n---\r\n# Body\r\n";
    const { frontmatter, body } = extractFrontmatter(input);
    assert.equal(frontmatter, 'title: "Hello: World"\ntags:\n  - a\n  - b');
    assert.equal(body, "# Body\n");
  });

  it("supports ... closing delimiter", () => {
    const input = "---\nauthor: Alice\n...\nParagraph";
    const { frontmatter, body } = extractFrontmatter(input);
    assert.equal(frontmatter, "author: Alice");
    assert.equal(body, "Paragraph");
  });

  it("does not swallow leading horizontal rule", () => {
    const input = "---\n\nJust a heading after hr\n---\nMore text";
    const { frontmatter, body } = extractFrontmatter(input);
    assert.equal(frontmatter, null);
    assert.equal(body, input);
  });

  it("returns null when no closing delimiter exists", () => {
    const input = "---\ntitle: Unclosed\n# Heading";
    const { frontmatter, body } = extractFrontmatter(input);
    assert.equal(frontmatter, null);
    assert.equal(body, input);
  });

  it("rejects frontmatter larger than 64 KiB", () => {
    const bigValue = "a".repeat(MAX_FRONTMATTER_BYTES + 100);
    const input = `---\nkey: ${bigValue}\n---\n# Body`;
    const { frontmatter, body } = extractFrontmatter(input);
    assert.equal(frontmatter, null);
    assert.equal(body, input);
  });
});
