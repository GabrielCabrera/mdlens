export const MDLENS_RUNTIME_KEY = Symbol.for("mdlens.runtime");

export type ViewerUnsupportedReason = "content-type" | "no-pre" | "too-large";

export type ViewerMountResult =
  | { status: "mounted"; active: true; hasMermaid: boolean }
  | { status: "toggled"; active: boolean; hasMermaid: false }
  | { status: "busy" }
  | { status: "unsupported"; reason: ViewerUnsupportedReason };

export type MermaidStatus = "idle" | "loading" | "ready" | "error";

export type ImagePolicyKind = "relative" | "external" | "blocked";

export interface FrontmatterResult {
  frontmatter: string | null;
  body: string;
}

export interface MermaidBlockInfo {
  id: string;
  source: string;
}

export interface MermaidBlockSpec extends MermaidBlockInfo {
  slotEl: HTMLElement;
}

export interface MermaidRenderSummary {
  rendered: number;
  failed: number;
}

export interface RenderedMarkdownResult {
  html: string;
  mermaidBlocks: MermaidBlockInfo[];
}

export interface MdLensRuntime {
  active: boolean;
  busy: boolean;
  mermaidStatus: MermaidStatus;
  mermaidThemeDirty: boolean;
  mermaidBlocks: MermaidBlockSpec[];
  measureContainer: HTMLElement;
  getResolvedTheme(): "light" | "dark";
  copyText(text: string): Promise<boolean>;
  mount(): ViewerMountResult;
  toggle(): ViewerMountResult;
  registerMermaidRenderer(fn: () => Promise<MermaidRenderSummary>): void;
  renderMermaid(): Promise<MermaidRenderSummary>;
  onThemeChange?(theme: "light" | "dark"): void;
}
