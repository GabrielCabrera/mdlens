import type { MdLensRuntime, MermaidRenderSummary, ViewerMountResult } from "./shared/types.ts";
import { isAllowedTabUrl } from "./shared/url-policy.ts";

const DEFAULT_TITLE = "Toggle mdlens Markdown preview (Alt+Shift+M)";
const ACTIVE_TITLE = "mdlens active — click or Alt+Shift+M to view raw";
const BADGE_FLASH_MS = 2500;

const inFlightTabs = new Set<number>();
const badgeTimers = new Map<number, ReturnType<typeof setTimeout>>();

function clearBadgeTimer(tabId: number): void {
  const prev = badgeTimers.get(tabId);
  if (prev) {
    clearTimeout(prev);
    badgeTimers.delete(tabId);
  }
}

async function setPersistentState(tabId: number, active: boolean): Promise<void> {
  clearBadgeTimer(tabId);
  try {
    await chrome.action.setBadgeText({ tabId, text: active ? "ON" : "" });
    if (active) {
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#2563eb" });
    }
    await chrome.action.setTitle({ tabId, title: active ? ACTIVE_TITLE : DEFAULT_TITLE });
  } catch {
    // Tab may have closed.
  }
}

async function flashBadge(tabId: number, text: string, color: string, title: string): Promise<void> {
  clearBadgeTimer(tabId);
  try {
    await chrome.action.setBadgeText({ tabId, text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color });
    await chrome.action.setTitle({ tabId, title });
  } catch {
    return;
  }
  const timer = setTimeout(async () => {
    badgeTimers.delete(tabId);
    try {
      await chrome.action.setBadgeText({ tabId, text: "" });
    } catch {
      // Tab may have closed before timer fired.
    }
  }, BADGE_FLASH_MS);
  badgeTimers.set(tabId, timer);
}

export async function handleActionForTab(
  tabId: number,
  url: string | undefined,
): Promise<ViewerMountResult | MermaidRenderSummary | { status: string; reason?: string }> {
  if (inFlightTabs.has(tabId)) {
    return { status: "busy" };
  }

  const urlCheck = isAllowedTabUrl(url);
  if (!urlCheck.ok) {
    await flashBadge(tabId, "×", "#64748b", "mdlens cannot run on this browser or store page");
    return { status: "restricted", reason: urlCheck.reason };
  }

  if (urlCheck.protocol === "file:") {
    const allowed = await chrome.extension.isAllowedFileSchemeAccess();
    if (!allowed) {
      await flashBadge(
        tabId,
        "!",
        "#d97706",
        'Enable "Allow access to file URLs" for mdlens in chrome://extensions',
      );
      return { status: "file-denied" };
    }
  }

  inFlightTabs.add(tabId);
  try {
    const probeResults = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const rt = (globalThis as Record<symbol, MdLensRuntime | undefined>)[
          Symbol.for("mdlens.runtime")
        ];
        return typeof rt?.toggle === "function" ? rt.toggle() : null;
      },
    });
    const probe = probeResults[0]?.result as ViewerMountResult | null | undefined;
    if (probe !== null && probe !== undefined) {
      if (probe.status === "toggled") {
        await setPersistentState(tabId, probe.active);
      }
      return probe;
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["viewer.js"],
    });
    const mountResults = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const rt = (globalThis as Record<symbol, MdLensRuntime | undefined>)[
          Symbol.for("mdlens.runtime")
        ];
        return typeof rt?.mount === "function"
          ? rt.mount()
          : ({ status: "unsupported", reason: "no-pre" } as ViewerMountResult);
      },
    });
    const mounted = mountResults[0]?.result as ViewerMountResult | undefined;
    if (!mounted) {
      await flashBadge(tabId, "!", "#dc2626", "mdlens failed to mount on this page");
      return { status: "error" };
    }

    if (mounted.status === "unsupported") {
      if (mounted.reason === "too-large") {
        await flashBadge(tabId, "!", "#d97706", "Document exceeds the 2 MiB mdlens size limit");
      } else {
        await flashBadge(tabId, "–", "#64748b", "Not a plain-text or Markdown document");
      }
      return mounted;
    }

    if (mounted.status === "mounted") {
      await setPersistentState(tabId, true);
      if (mounted.hasMermaid) {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ["mermaid-runner.js"],
        });
        await chrome.scripting.executeScript({
          target: { tabId },
          func: () => {
            const rt = (globalThis as Record<symbol, MdLensRuntime | undefined>)[
              Symbol.for("mdlens.runtime")
            ];
            return typeof rt?.renderMermaid === "function"
              ? rt.renderMermaid()
              : Promise.resolve({ rendered: 0, failed: 0 });
          },
        });
      }
    }
    return mounted;
  } catch (err) {
    await flashBadge(tabId, "!", "#dc2626", "mdlens failed to render this page");
    return { status: "error", reason: err instanceof Error ? err.message : String(err) };
  } finally {
    inFlightTabs.delete(tabId);
  }
}

chrome.action.onClicked.addListener((tab) => {
  if (tab.id !== undefined) {
    void handleActionForTab(tab.id, tab.url);
  }
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id || sender.tab?.id === undefined) return;
  if (
    msg &&
    typeof msg === "object" &&
    (msg as { type?: unknown }).type === "mdlens:state" &&
    typeof (msg as { active?: unknown }).active === "boolean"
  ) {
    void setPersistentState(sender.tab.id, (msg as { active: boolean }).active);
  }
});

// Eliminated by esbuild dead-code elimination in production builds (__MDLENS_E2E__ === false).
if (__MDLENS_E2E__) {
  (globalThis as unknown as { __mdlensHandleAction?: typeof handleActionForTab }).__mdlensHandleAction =
    handleActionForTab;
}
