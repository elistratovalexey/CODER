export interface ChatMsg { role: "user" | "assistant" | "system"; content: string; }
export interface Run {
  id: number; run_number: number; display_title: string; name: string;
  head_branch: string; head_sha: string; status: string; conclusion: string | null;
  created_at: string; html_url: string;
}
export interface Step { name: string; status: string; conclusion: string | null; started_at: string | null; completed_at: string | null; number: number; }
export interface Job { id: number; name: string; status: string; conclusion: string | null; steps: Step[]; html_url: string; }
export interface ReleaseAsset { name: string; browser_download_url: string; size: number; }
export interface Release { tag_name: string; body: string; html_url: string; assets: ReleaseAsset[]; published_at: string; }
export type ToastKind = "info" | "success" | "warn" | "error";
export interface ToastAction { label: string; run: () => void; }
export interface Toast { id: number; kind: ToastKind; text: string; action?: ToastAction; }
export type ToastFn = (kind: ToastKind, text: string, action?: ToastAction) => void;

export interface ContextFile { path: string; content: string; truncated: boolean; }
