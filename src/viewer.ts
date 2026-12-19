import viewerCss from "./styles/viewer.css";
import { copyText } from "./shared/clipboard.ts";
import { isAllowedContentType, isWithinSizeLimit } from "./shared/detect.ts";
import { extractFrontmatter } from "./shared/frontmatter.ts";
import { renderMarkdown } from "./shared/markdown.ts";
import { MDLENS_RUNTIME_KEY } from "./shared/types.ts";
import type {
  MdLensRuntime,
  MermaidBlockSpec,
  MermaidRenderSummary,
  ViewerMountResult,
} from "./shared/types.ts";
import { extractFilename } from "./shared/url-policy.ts";

function getResolvedTheme(): "light" | "dark" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function flashButtonState(btn: HTMLButtonElement, defaultLabel: string, ok: boolean): void {
  btn.dataset.state = ok ? "copied" : "failed";
  btn.textContent = ok ? "Copied" : "Failed";
  const prevTimer = Number(btn.dataset.timerId || "0");
  if (prevTimer) window.clearTimeout(prevTimer);
  const timerId = window.setTimeout(() => {
    delete btn.dataset.state;
    delete btn.dataset.timerId;
    btn.textContent = defaultLabel;
  }, 1500);
  btn.dataset.timerId = String(timerId);
}

function initRuntime(): MdLensRuntime {
  let hostEl: HTMLElement | null = null;
  let shadowRoot: ShadowRoot | null = null;
  let preEl: HTMLPreElement | null = null;
  let wrapControlEl: HTMLElement | null = null;
  let savedPreHidden: boolean | "until-found" = false;
  let savedWrapHidden: boolean | "until-found" = false;
  let savedBodyStyle = "";
  let savedScrollY = 0;
  let mermaidRendererFn: (() => Promise<MermaidRenderSummary>) | null = null;
  let themeListenerBound = false;

  const measureFallback = document.createElement("div");

  function applyPreviewBodyStyles(): void {
    document.body.style.margin = "0";
    document.body.style.padding = "0";
  }

  function restoreBodyStyles(): void {
    if (savedBodyStyle) {
      document.body.setAttribute("style", savedBodyStyle);
    } else {
      document.body.removeAttribute("style");
    }
  }

  function bindThemeListener(): void {
    if (themeListenerBound) return;
    themeListenerBound = true;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", () => {
      const theme = mq.matches ? "dark" : "light";
      if (!mermaidRendererFn || runtime.mermaidBlocks.length === 0) return;
      if (!runtime.active) {
        runtime.mermaidThemeDirty = true;
        return;
      }
      runtime.mermaidThemeDirty = false;
      runtime.onThemeChange?.(theme);
    });
  }

  const runtime: MdLensRuntime = {
    active: false,
    busy: false,
    mermaidStatus: "idle",
    mermaidThemeDirty: false,
    mermaidBlocks: [],
    measureContainer: measureFallback,
    getResolvedTheme,
    copyText,

    mount(): ViewerMountResult {
      if (runtime.busy) return { status: "busy" };
      if (hostEl) return runtime.toggle();
      runtime.busy = true;
      try {
        if (!isAllowedContentType(document.contentType)) {
          return { status: "unsupported", reason: "content-type" };
        }
        const pre = document.body?.querySelector(":scope > pre");
        if (!(pre instanceof HTMLPreElement)) {
          return { status: "unsupported", reason: "no-pre" };
        }
        // Preserve untouched original text for Copy Raw.
        const rawText = pre.textContent ?? "";
        if (!isWithinSizeLimit(rawText)) {
          return { status: "unsupported", reason: "too-large" };
        }

        preEl = pre;
        wrapControlEl = document.body.querySelector(":scope > .line-wrap-control");
        savedPreHidden = preEl.hidden;
        savedWrapHidden = wrapControlEl?.hidden ?? false;
        savedBodyStyle = document.body.getAttribute("style") ?? "";
        savedScrollY = window.scrollY;

        preEl.hidden = true;
        if (wrapControlEl) wrapControlEl.hidden = true;
        applyPreviewBodyStyles();

        hostEl = document.createElement("div");
        hostEl.id = "mdlens-root";
        shadowRoot = hostEl.attachShadow({ mode: "open" });

        const sheet = new CSSStyleSheet();
        sheet.replaceSync(viewerCss);
        shadowRoot.adoptedStyleSheets = [sheet];

        const shell = document.createElement("div");
        shell.className = "mdlens-shell";

        // Compact non-sticky header
        const header = document.createElement("header");
        header.className = "mdlens-header";

        const headerLeft = document.createElement("div");
        headerLeft.className = "mdlens-header-left";
        const brand = document.createElement("span");
        brand.className = "mdlens-brand";
        brand.textContent = "mdlens";
        const sep = document.createElement("span");
        sep.className = "mdlens-sep";
        sep.textContent = "/";
        const filenameEl = document.createElement("span");
        filenameEl.className = "mdlens-filename";
        filenameEl.textContent = extractFilename(window.location.pathname);
        headerLeft.append(brand, sep, filenameEl);

        const actions = document.createElement("div");
        actions.className = "mdlens-header-actions";
        const copyRawBtn = document.createElement("button");
        copyRawBtn.type = "button";
        copyRawBtn.className = "mdlens-btn";
        copyRawBtn.dataset.mdlensAction = "copy-raw";
        copyRawBtn.textContent = "Copy Raw";
        copyRawBtn.addEventListener("click", () => {
          void copyText(rawText).then((ok) => flashButtonState(copyRawBtn, "Copy Raw", ok));
        });

        const rawBtn = document.createElement("button");
        rawBtn.type = "button";
        rawBtn.className = "mdlens-btn";
        rawBtn.dataset.mdlensAction = "toggle-raw";
        rawBtn.textContent = "Raw";
        rawBtn.addEventListener("click", () => {
          runtime.toggle();
          void chrome.runtime.sendMessage({ type: "mdlens:state", active: runtime.active }).catch(() => {});
        });
        actions.append(copyRawBtn, rawBtn);
        header.append(headerLeft, actions);
        shell.appendChild(header);

        const { frontmatter, body } = extractFrontmatter(rawText);
        if (frontmatter !== null) {
          const details = document.createElement("details");
          details.className = "mdlens-frontmatter";
          const summary = document.createElement("summary");
          summary.textContent = "Frontmatter";
          const fmPre = document.createElement("pre");
          const fmCode = document.createElement("code");
          fmCode.textContent = frontmatter;
          fmPre.appendChild(fmCode);
          details.append(summary, fmPre);
          shell.appendChild(details);
        }

        const rendered = renderMarkdown(body);
        const article = document.createElement("article");
        article.className = "mdlens-article";
        article.innerHTML = rendered.html;
        shell.appendChild(article);

        // Delegate anchor scrolling and per-code-block copy inside Shadow DOM.
        shadowRoot.addEventListener("click", (event) => {
          const target = event.target;
          if (!(target instanceof Element)) return;

          const copyBtn = target.closest<HTMLButtonElement>('[data-mdlens-copy="code"]');
          if (copyBtn) {
            const codeEl = copyBtn.closest(".mdlens-code-wrap")?.querySelector("pre > code");
            if (codeEl) {
              void copyText(codeEl.textContent ?? "").then((ok) =>
                flashButtonState(copyBtn, "Copy", ok),
              );
            }
            return;
          }

          const anchor = target.closest("a[href^='#']");
          if (anchor && shadowRoot) {
            const rawHash = anchor.getAttribute("href")?.slice(1) ?? "";
            if (!rawHash) return;
            let decoded = rawHash;
            try {
              decoded = decodeURIComponent(rawHash);
            } catch {
              // Keep rawHash if percent-encoding is malformed.
            }
            const dest =
              shadowRoot.getElementById(decoded) ?? shadowRoot.getElementById(`mdlens-h-${decoded}`);
            if (dest) {
              event.preventDefault();
              const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              dest.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
            }
          }
        });

        const blocks: MermaidBlockSpec[] = [];
        for (const info of rendered.mermaidBlocks) {
          const slotEl = article.querySelector<HTMLElement>(
            `[data-mdlens-mermaid-id="${info.id}"]`,
          );
          if (slotEl) {
            blocks.push({ id: info.id, source: info.source, slotEl });
          }
        }

        const measureContainer = document.createElement("div");
        measureContainer.className = "mdlens-measure";
        runtime.measureContainer = measureContainer;
        runtime.mermaidBlocks = blocks;

        shadowRoot.append(shell, measureContainer);
        document.body.appendChild(hostEl);
        bindThemeListener();

        runtime.active = true;
        return { status: "mounted", active: true, hasMermaid: blocks.length > 0 };
      } finally {
        runtime.busy = false;
      }
    },

    toggle(): ViewerMountResult {
      if (runtime.busy) return { status: "busy" };
      if (!hostEl || !preEl) return runtime.mount();
      if (runtime.active) {
        savedScrollY = window.scrollY;
        hostEl.hidden = true;
        preEl.hidden = savedPreHidden;
        if (wrapControlEl) wrapControlEl.hidden = savedWrapHidden;
        restoreBodyStyles();
        runtime.active = false;
        window.scrollTo(0, savedScrollY);
      } else {
        savedScrollY = window.scrollY;
        preEl.hidden = true;
        if (wrapControlEl) wrapControlEl.hidden = true;
        applyPreviewBodyStyles();
        hostEl.hidden = false;
        runtime.active = true;
        window.scrollTo(0, savedScrollY);
        if (runtime.mermaidThemeDirty && mermaidRendererFn) {
          runtime.mermaidThemeDirty = false;
          void mermaidRendererFn();
        }
      }
      return { status: "toggled", active: runtime.active, hasMermaid: false };
    },

    registerMermaidRenderer(fn: () => Promise<MermaidRenderSummary>): void {
      mermaidRendererFn = fn;
      runtime.mermaidStatus = "ready";
      runtime.onThemeChange = () => {
        void fn();
      };
    },

    async renderMermaid(): Promise<MermaidRenderSummary> {
      if (!mermaidRendererFn) return { rendered: 0, failed: 0 };
      return mermaidRendererFn();
    },
  };

  return runtime;
}

const globalStore = globalThis as Record<symbol, MdLensRuntime | undefined>;
if (!globalStore[MDLENS_RUNTIME_KEY]) {
  globalStore[MDLENS_RUNTIME_KEY] = initRuntime();
}
