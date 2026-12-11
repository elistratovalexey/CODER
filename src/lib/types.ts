export interface ChatMsg { role: "user" | "assistant" | "system"; content: string; }
export interface Run {
  id: number; run_number: number; display_title: string; name: string;
  head_branch: string; head_sha: string; status: string; conclusion: string | null;
  created_at: string; html_url: string;
}
export interface ReleaseAsset { name: string; browser_download_url: string; size: number; }
export interface Release { tag_name: string; body: string; html_url: string; assets: ReleaseAsset[]; published_at: string; }
export type ToastKind = "info" | "success" | "warn" | "error";
export interface Toast { id: number; kind: ToastKind; text: string; }
