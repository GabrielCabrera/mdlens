import type { FrontmatterResult } from "./types.ts";

export const MAX_FRONTMATTER_BYTES = 64 * 1024;

const OPENING_DELIMITER = "---\n";
const CLOSING_RE = /\n(?:---|\.\.\.)(?:\n|$)/;
const YAML_KEY_VALUE_RE = /^[A-Za-z0-9_.-]+\s*:/m;

export function normalizeForParse(rawText: string): string {
  return rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
}

export function extractFrontmatter(rawText: string): FrontmatterResult {
  const normalized = normalizeForParse(rawText);
  if (!normalized.startsWith(OPENING_DELIMITER)) {
    return { frontmatter: null, body: normalized };
  }

  const afterOpen = normalized.slice(OPENING_DELIMITER.length);
  const searchWindow = afterOpen.slice(0, MAX_FRONTMATTER_BYTES);
  const match = CLOSING_RE.exec(searchWindow);
  if (!match) {
    return { frontmatter: null, body: normalized };
  }

  const candidate = afterOpen.slice(0, match.index);
  if (!candidate.trim() || !YAML_KEY_VALUE_RE.test(candidate)) {
    return { frontmatter: null, body: normalized };
  }

  const byteLen = new TextEncoder().encode(candidate).byteLength;
  if (byteLen > MAX_FRONTMATTER_BYTES) {
    return { frontmatter: null, body: normalized };
  }

  const bodyStart = OPENING_DELIMITER.length + match.index + match[0].length;
  return {
    frontmatter: candidate.trimEnd(),
    body: normalized.slice(bodyStart),
  };
}
