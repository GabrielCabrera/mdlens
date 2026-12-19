import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mermaid from "mermaid";
import { hasExternalSvgUrlRef, SVG_ALLOWED_URI_REGEXP } from "../../src/shared/svg-sanitize.ts";

describe("SVG URL reference validation", () => {
  it("flags external url() references and allows internal #fragment refs", () => {
    assert.equal(hasExternalSvgUrlRef("url(https://evil.com/x.svg)"), true);
    assert.equal(hasExternalSvgUrlRef('url("http://evil.com/grad")'), true);
    assert.equal(hasExternalSvgUrlRef("url('data:image/svg+xml,<svg/>')"), true);
    assert.equal(hasExternalSvgUrlRef("url(//evil.com/p.png)"), true);
    assert.equal(hasExternalSvgUrlRef("url(\"https://evil.com/a'b\")"), true);
    assert.equal(hasExternalSvgUrlRef('url("https://evil.com/a)b")'), true);
    assert.equal(hasExternalSvgUrlRef("url(#grad1)"), false);
    assert.equal(hasExternalSvgUrlRef("url('#marker-arrow')"), false);
    assert.equal(hasExternalSvgUrlRef("url(#grad_1) url('#m-2')"), false);
    assert.equal(hasExternalSvgUrlRef("#f0f1fe"), false);
    assert.equal(hasExternalSvgUrlRef("none"), false);
  });

  it("preserves non-URI SVG attributes under SVG_ALLOWED_URI_REGEXP", () => {
    assert.equal(SVG_ALLOWED_URI_REGEXP.test("0 0 183 387"), true);
    assert.equal(SVG_ALLOWED_URI_REGEXP.test("100%"), true);
    assert.equal(SVG_ALLOWED_URI_REGEXP.test("img"), true);
    assert.equal(SVG_ALLOWED_URI_REGEXP.test("javascript:alert(1)"), false);
    assert.equal(SVG_ALLOWED_URI_REGEXP.test("data:text/html,x"), false);
  });
});

describe("mermaid 13 static SVG output", () => {
  it("emits pure SVG with viewBox, hex fills, zero <style>, and zero <foreignObject>", async () => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      output: { cssVariables: false },
      theme: "default",
    });
    const res = await mermaid.render("unit-flow", "flowchart TD\n  A[Start] --> B[End]");
    assert.equal(res.svg.includes("viewBox="), true);
    assert.equal(res.svg.includes("<style"), false);
    assert.equal(res.svg.includes("foreignObject"), false);
    assert.equal(/fill="#[0-9a-f]{3,8}"/i.test(res.svg), true);
    assert.ok(res.width > 0 && res.height > 0);
  });
});
