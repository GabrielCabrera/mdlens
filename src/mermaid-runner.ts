import mermaid from "mermaid";
import { sanitizeMermaidSvg } from "./shared/svg-sanitize.ts";
import { MDLENS_RUNTIME_KEY } from "./shared/types.ts";
import type { MdLensRuntime, MermaidRenderSummary } from "./shared/types.ts";

const globalStore = globalThis as Record<symbol, MdLensRuntime | undefined>;

let renderGeneration = 0;
let renderQueue: Promise<MermaidRenderSummary> = Promise.resolve({ rendered: 0, failed: 0 });

function runSequentialRender(): Promise<MermaidRenderSummary> {
  const myGeneration = ++renderGeneration;
  const next = renderQueue.then(async (): Promise<MermaidRenderSummary> => {
    const runtime = globalStore[MDLENS_RUNTIME_KEY];
    if (!runtime || myGeneration !== renderGeneration) {
      return { rendered: 0, failed: 0 };
    }

    const theme = runtime.getResolvedTheme();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      maxTextSize: 50000,
      maxEdges: 500,
      linkSchemes: ["http", "https", "mailto"],
      output: { cssVariables: false },
      theme: theme === "dark" ? "dark" : "default",
    });

    let rendered = 0;
    let failed = 0;

    for (const block of runtime.mermaidBlocks) {
      if (myGeneration !== renderGeneration) {
        return { rendered, failed };
      }
      try {
        const result = await mermaid.render(
          `${block.id}-${myGeneration}`,
          block.source,
          runtime.measureContainer,
        );
        const cleanSvg = sanitizeMermaidSvg(result.svg, window);
        const maxWidthPx = Math.max(1, Math.round(result.width || 800));

        block.slotEl.textContent = "";
        const innerHost = document.createElement("div");
        const innerShadow = innerHost.attachShadow({ mode: "open" });

        // Size SVG via adoptedStyleSheets so zero inline style attributes are required.
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(
          `:host{display:block;}svg{max-width:${maxWidthPx}px;width:100%;height:auto;display:block;margin:0 auto;}`,
        );
        innerShadow.adoptedStyleSheets = [sheet];
        innerShadow.innerHTML = cleanSvg;
        block.slotEl.appendChild(innerHost);
        rendered += 1;
      } catch (err) {
        failed += 1;
        block.slotEl.textContent = "";
        const errEl = document.createElement("div");
        errEl.className = "mdlens-mermaid-error";
        errEl.textContent = `Mermaid error: ${err instanceof Error ? err.message : String(err)}`;
        const pre = document.createElement("pre");
        pre.className = "mdlens-mermaid-source";
        const code = document.createElement("code");
        code.textContent = block.source;
        pre.appendChild(code);
        block.slotEl.append(errEl, pre);
      } finally {
        runtime.measureContainer.textContent = "";
      }
    }

    return { rendered, failed };
  });

  renderQueue = next.catch(() => ({ rendered: 0, failed: 0 }));
  return next;
}

globalStore[MDLENS_RUNTIME_KEY]?.registerMermaidRenderer(runSequentialRender);
