import type { ImagePolicyKind } from "./types.ts";

export interface TabUrlCheck {
  ok: boolean;
  protocol?: "http:" | "https:" | "file:";
  reason?: "restricted";
}

export function isAllowedTabUrl(rawUrl: string | undefined): TabUrlCheck {
  if (!rawUrl) return { ok: false, reason: "restricted" };
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "restricted" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:" && parsed.protocol !== "file:") {
    return { ok: false, reason: "restricted" };
  }
  if (
    parsed.hostname === "chromewebstore.google.com" ||
    (parsed.hostname === "chrome.google.com" && parsed.pathname.startsWith("/webstore"))
  ) {
    return { ok: false, reason: "restricted" };
  }
  return { ok: true, protocol: parsed.protocol };
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function hasSchemeBeforeDelimiter(value: string): boolean {
  const colonIdx = value.indexOf(":");
  if (colonIdx === -1) return false;
  const slashIdx = value.indexOf("/");
  const backslashIdx = value.indexOf("\\");
  const queryIdx = value.indexOf("?");
  const hashIdx = value.indexOf("#");
  const candidates = [slashIdx, backslashIdx, queryIdx, hashIdx].filter((i) => i !== -1);
  if (candidates.length === 0) return true;
  return colonIdx < Math.min(...candidates);
}

function isProtocolRelativeOrBackslash(value: string): boolean {
  // Chromium normalizes backslashes to forward slashes in special URL schemes (WHATWG URL).
  return /^[\\/]{2}/.test(value) || value.startsWith("\\");
}

export function isSafeLinkHref(rawHref: string): boolean {
  const href = rawHref.trim();
  if (!href || hasControlChars(href)) return false;
  if (isProtocolRelativeOrBackslash(href)) return false;
  if (href.startsWith("#")) return true;

  const lower = href.toLowerCase();
  if (lower.startsWith("https://") || lower.startsWith("http://") || lower.startsWith("mailto:")) {
    return true;
  }
  // Reject any other explicit URI scheme (javascript:, vbscript:, data:, file:, etc.).
  if (hasSchemeBeforeDelimiter(href)) {
    return false;
  }
  return true;
}

export function classifyImageSrc(rawSrc: string): ImagePolicyKind {
  const src = rawSrc.trim();
  if (!src || hasControlChars(src)) return "blocked";
  if (isProtocolRelativeOrBackslash(src)) return "blocked";

  const lower = src.toLowerCase();
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    return "external";
  }
  if (hasSchemeBeforeDelimiter(src)) {
    return "blocked";
  }
  return "relative";
}

export function extractFilename(pathname: string): string {
  if (!pathname) return "document.md";
  const segments = pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1];
  if (!last) return "document.md";
  try {
    const decoded = decodeURIComponent(last).trim();
    return decoded || "document.md";
  } catch {
    return last.trim() || "document.md";
  }
}
