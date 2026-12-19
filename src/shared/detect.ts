export const ALLOWED_CONTENT_TYPES = new Set([
  "text/markdown",
  "text/x-markdown",
  "text/x-web-markdown",
  "text/plain",
]);

export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;

export function isAllowedContentType(contentType: string): boolean {
  const normalized = (contentType || "").toLowerCase().split(";")[0]?.trim() ?? "";
  return ALLOWED_CONTENT_TYPES.has(normalized);
}

export function isWithinSizeLimit(rawText: string, maxBytes = MAX_DOCUMENT_BYTES): boolean {
  if (rawText.length > maxBytes) return false;
  return new TextEncoder().encode(rawText).byteLength <= maxBytes;
}
