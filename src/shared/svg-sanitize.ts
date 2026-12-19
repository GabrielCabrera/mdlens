import DOMPurify from "dompurify";
import { isSafeLinkHref } from "./url-policy.ts";

// Keep DOMPurify's permissive non-URI matching so SVG attributes like viewBox, width, and role
// are preserved, while afterSanitizeAttributes strictly validates all URI and paint references.
export const SVG_ALLOWED_URI_REGEXP = /^(?:(?:https?|mailto):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

const SVG_PAINT_URL_ATTRS = [
  "fill",
  "stroke",
  "filter",
  "clip-path",
  "mask",
  "marker-start",
  "marker-mid",
  "marker-end",
] as const;

const LOCAL_SVG_URL_RE = /url\(\s*(['"]?)#[A-Za-z0-9_.:-]+\1\s*\)/gi;

export function hasExternalSvgUrlRef(value: string): boolean {
  if (!/url\s*\(/i.test(value)) return false;
  const stripped = value.replace(LOCAL_SVG_URL_RE, "");
  return /url\s*\(/i.test(stripped);
}

export function sanitizeMermaidSvg(svg: string, win: typeof window): string {
  const purifier = DOMPurify(win);
  purifier.addHook("afterSanitizeAttributes", (node) => {
    const tag = node.nodeName.toLowerCase();

    if (tag === "a") {
      const existingHref = node.getAttribute("href");
      const xlinkHref = node.getAttribute("xlink:href");
      if (!existingHref && xlinkHref) {
        node.setAttribute("href", xlinkHref);
      }
      node.removeAttribute("xlink:href");

      const href = node.getAttribute("href");
      if (href && !isSafeLinkHref(href)) {
        node.removeAttribute("href");
      }
      // Never emit target="_blank" under sandboxed CSP.
      node.removeAttribute("target");
      const safeHref = node.getAttribute("href") ?? "";
      if (/^https?:\/\//i.test(safeHref)) {
        node.setAttribute("rel", "noopener noreferrer");
      }
    } else {
      const href = node.getAttribute("href");
      if (href && !href.startsWith("#")) {
        node.removeAttribute("href");
      }
      const xlinkHref = node.getAttribute("xlink:href");
      if (xlinkHref && !xlinkHref.startsWith("#")) {
        node.removeAttribute("xlink:href");
      }
    }

    for (const attr of SVG_PAINT_URL_ATTRS) {
      const val = node.getAttribute(attr);
      if (val && hasExternalSvgUrlRef(val)) {
        node.removeAttribute(attr);
      }
    }
  });

  try {
    return purifier.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: [
        "script",
        "foreignObject",
        "image",
        "feImage",
        "style",
        "animatecolor",
        "animatemotion",
        "animatetransform",
      ],
      // Strip inline style attributes so SVGs remain 100% compliant with default-src 'none'.
      FORBID_ATTR: ["style"],
      ALLOWED_URI_REGEXP: SVG_ALLOWED_URI_REGEXP,
    });
  } finally {
    purifier.removeAllHooks();
  }
}
