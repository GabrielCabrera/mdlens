import hljs from "highlight.js/lib/common";
import MarkdownIt from "markdown-it";
import type { MermaidBlockInfo, RenderedMarkdownResult } from "./types.ts";
import { classifyImageSrc, extractFilename, isSafeLinkHref } from "./url-policy.ts";

export const MAX_MERMAID_BLOCKS = 50;
export const MAX_MERMAID_SOURCE_BYTES = 50 * 1024;
export const MAX_HIGHLIGHT_BLOCK_BYTES = 64 * 1024;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugify(text: string): string {
  const cleaned = text
    .toLowerCase()
    .trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || "section";
}

function isExternalHttpUrl(href: string): boolean {
  const lower = href.trim().toLowerCase();
  return lower.startsWith("https://") || lower.startsWith("http://");
}

function renderCodeBlock(langLabel: string, highlightedHtml: string, isHljs: boolean): string {
  const langClass = isHljs ? "hljs " : "";
  const safeLabel = escapeHtml(langLabel || "text");
  return (
    `<div class="mdlens-code-wrap">` +
    `<div class="mdlens-code-bar">` +
    `<span class="mdlens-code-lang">${safeLabel}</span>` +
    `<button type="button" class="mdlens-copy-btn" data-mdlens-copy="code">Copy</button>` +
    `</div>` +
    `<pre><code class="${langClass}${langLabel ? `language-${escapeHtml(langLabel)}` : ""}">${highlightedHtml}</code></pre>` +
    `</div>\n`
  );
}

export function renderMarkdown(markdownBody: string): RenderedMarkdownResult {
  const mermaidBlocks: MermaidBlockInfo[] = [];
  const usedSlugs = new Map<string, number>();

  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: false,
  });

  // Disable fuzzy autolinking so filenames like README.md or build.sh stay plain text.
  md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
  md.validateLink = isSafeLinkHref;

  // Task lists rendered as accessible spans (no <input> form controls).
  md.core.ruler.after("inline", "mdlens_task_lists", (state) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i += 1) {
      const inlineToken = tokens[i];
      const paraOpen = tokens[i - 1];
      const listItemOpen = tokens[i - 2];
      if (
        !inlineToken ||
        !paraOpen ||
        !listItemOpen ||
        inlineToken.type !== "inline" ||
        paraOpen.type !== "paragraph_open" ||
        listItemOpen.type !== "list_item_open" ||
        !inlineToken.children ||
        inlineToken.children.length === 0
      ) {
        continue;
      }
      const firstChild = inlineToken.children[0];
      if (!firstChild || firstChild.type !== "text") continue;
      const match = /^\[([ xX])\]\s+/.exec(firstChild.content);
      if (!match) continue;

      const checked = match[1]?.toLowerCase() === "x";
      firstChild.content = firstChild.content.slice(match[0].length);

      const checkboxToken = new state.Token("html_inline", "", 0);
      checkboxToken.content = `<span class="mdlens-checkbox" role="checkbox" aria-checked="${checked ? "true" : "false"}"></span>`;
      inlineToken.children.unshift(checkboxToken);

      listItemOpen.attrJoin("class", "mdlens-task-item");
    }
  });

  // Prefix heading IDs with mdlens-h- and deduplicate to avoid UI ID collisions.
  const defaultHeadingOpen =
    md.renderer.rules.heading_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
    const titleToken = tokens[idx + 1];
    if (titleToken && titleToken.type === "inline") {
      const baseSlug = slugify(titleToken.content);
      const count = usedSlugs.get(baseSlug) ?? 0;
      usedSlugs.set(baseSlug, count + 1);
      const uniqueSlug = count === 0 ? baseSlug : `${baseSlug}-${count}`;
      tokens[idx]?.attrSet("id", `mdlens-h-${uniqueSlug}`);
    }
    return defaultHeadingOpen(tokens, idx, options, env, self);
  };

  // Enforce no target="_blank" (blocked by CSP sandbox on raw.githubusercontent.com)
  // and add rel="noopener noreferrer" for external HTTP(S) links.
  const defaultLinkOpen =
    md.renderer.rules.link_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token) {
      if (token.attrs) {
        token.attrs = token.attrs.filter(([name]) => name !== "target");
      }
      const href = String(token.attrGet("href") ?? "");
      if (isExternalHttpUrl(href)) {
        token.attrSet("rel", "noopener noreferrer");
      }
    }
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  // External image policy: convert HTTP(S) images to clickable links by default (zero remote fetches).
  md.renderer.rules.image = (tokens, idx) => {
    const token = tokens[idx];
    const src = String(token?.attrGet("src") ?? "");
    const alt = token?.content?.trim() ?? "";
    const kind = classifyImageSrc(src);

    if (kind === "relative") {
      return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy">`;
    }
    if (kind === "external") {
      let label = alt;
      if (!label) {
        try {
          label = extractFilename(new URL(src).pathname);
        } catch {
          label = "external image";
        }
      }
      return `<a class="mdlens-ext-img" href="${escapeHtml(src)}" rel="noopener noreferrer">Image: ${escapeHtml(label)} &#8599;</a>`;
    }
    return `<span class="mdlens-blocked-img">[Image: ${escapeHtml(alt || "blocked")}]</span>`;
  };

  // Code fences: reserve mermaid blocks for lazy runner; highlight explicit common langs only.
  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    const rawInfo = token?.info?.trim() ?? "";
    const lang = rawInfo.split(/\s+/)[0]?.toLowerCase() ?? "";
    const code = token?.content ?? "";

    if (lang === "mermaid") {
      const source = code.trim();
      const sourceBytes = new TextEncoder().encode(source).byteLength;
      if (mermaidBlocks.length < MAX_MERMAID_BLOCKS && sourceBytes <= MAX_MERMAID_SOURCE_BYTES) {
        const id = `mdlens-diagram-${mermaidBlocks.length}`;
        mermaidBlocks.push({ id, source });
        return (
          `<div class="mdlens-mermaid-slot" data-mdlens-mermaid-id="${id}">` +
          `<pre class="mdlens-mermaid-pending"><code>${escapeHtml(source)}</code></pre>` +
          `</div>\n`
        );
      }
      const reason =
        mermaidBlocks.length >= MAX_MERMAID_BLOCKS
          ? `Mermaid diagram limit (${MAX_MERMAID_BLOCKS}) exceeded`
          : `Mermaid diagram exceeds ${MAX_MERMAID_SOURCE_BYTES / 1024} KiB limit`;
      return (
        `<div class="mdlens-mermaid-limit">${escapeHtml(reason)}</div>\n` +
        renderCodeBlock("mermaid", escapeHtml(code), false)
      );
    }

    if (
      lang &&
      code.length <= MAX_HIGHLIGHT_BLOCK_BYTES &&
      new TextEncoder().encode(code).byteLength <= MAX_HIGHLIGHT_BLOCK_BYTES &&
      hljs.getLanguage(lang)
    ) {
      const highlighted = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
      return renderCodeBlock(lang, highlighted, true);
    }

    return renderCodeBlock(lang, escapeHtml(code), false);
  };

  md.renderer.rules.code_block = (tokens, idx) => {
    const code = tokens[idx]?.content ?? "";
    return renderCodeBlock("", escapeHtml(code), false);
  };

  const html = md.render(markdownBody);
  return { html, mermaidBlocks };
}
