import { fetch as tFetch } from "@tauri-apps/plugin-http";
import { DEFAULTS, effectiveBase, effectiveModel, type Settings } from "./settings";
import type { ChatMsg, Run, Release, Job } from "./types";

export class RateLimitError extends Error {
  resetAt: number;
  constructor(resetAt: number) {
    super("GitHub rate limit exhausted");
    this.resetAt = resetAt;
  }
}

const etagCache = new Map<string, { etag: string | null; data: unknown }>();

function ghHeaders(s: Settings): Record<string, string> {
  const h: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (s.ghToken) h.Authorization = `Bearer ${s.ghToken}`;
  return h;
}

async function ghGet<T>(s: Settings, url: string): Promise<T> {
  const headers = ghHeaders(s);
  const cached = etagCache.get(url);
  if (cached?.etag) headers["If-None-Match"] = cached.etag;
  const res = await tFetch(url, { headers });
  if (res.status === 304 && cached) return cached.data as T;
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get("x-ratelimit-remaining");
    const reset = Number(res.headers.get("x-ratelimit-reset") || 0);
    if (remaining === "0" && reset > 0) throw new RateLimitError(reset * 1000);
    throw new Error(`GitHub ${res.status}`);
  }
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const data = await res.json();
  etagCache.set(url, { etag: res.headers.get("etag"), data });
  return data as T;
}

export async function qwenChat(s: Settings, messages: ChatMsg[]): Promise<string> {
  const base = effectiveBase(s);
  const model = effectiveModel(s);
  const body: Record<string, unknown> = { model, messages };
  const planLike = /token-plan|coding-intl|coding\.dashscope/.test(base) || model === "auto";
  if (!planLike) body.temperature = 0.3;
  const res = await tFetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.apiKey}` },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Qwen ${res.status}: ${t.slice(0, 240)}`);
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

export async function ghRuns(s: Settings): Promise<Run[]> {
  const d = await ghGet<{ workflow_runs?: Run[] }>(s, `https://api.github.com/repos/${s.repo}/actions/runs?per_page=15`);
  return d.workflow_runs ?? [];
}

export async function ghJobs(s: Settings, runId: number): Promise<Job[]> {
  const d = await ghGet<{ jobs?: Job[] }>(s, `https://api.github.com/repos/${s.repo}/actions/runs/${runId}/jobs?per_page=30`);
  return d.jobs ?? [];
}

export async function ghDispatch(s: Settings): Promise<void> {
  const res = await tFetch(`https://api.github.com/repos/${s.repo}/actions/workflows/release.yml/dispatches`, {
    method: "POST",
    headers: { ...ghHeaders(s), "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "main" })
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
}

export async function ghLatestRelease(s: Settings): Promise<Release> {
  return ghGet<Release>(s, `https://api.github.com/repos/${s.repo}/releases/latest`);
}

export async function ghFailedStep(s: Settings, runId: number): Promise<string> {
  try {
    const jobs = await ghJobs(s, runId);
    for (const job of jobs) {
      if (job.conclusion === "failure") {
        const step = job.steps.find(st => st.conclusion === "failure");
        return step ? `${job.name} → ${step.name}` : job.name;
      }
    }
  } catch { /* fallthrough */ }
  return "неизвестный шаг";
}

export interface FailedJob { id: number; name: string; step: string; }
export interface Annotation { path: string; start_line: number; end_line: number; annotation_level: string; message: string; title: string | null; }

export async function ghFailedJob(s: Settings, runId: number): Promise<FailedJob | null> {
  const jobs = await ghJobs(s, runId);
  for (const j of jobs) {
    if (j.conclusion === "failure") {
      const st = j.steps.find(x => x.conclusion === "failure");
      return { id: j.id, name: j.name, step: st ? st.name : j.name };
    }
  }
  return null;
}

export async function ghJobLogs(s: Settings, jobId: number): Promise<string | null> {
  const res = await tFetch(`https://api.github.com/repos/${s.repo}/actions/jobs/${jobId}/logs`, { headers: ghHeaders(s) });
  if (!res.ok) return null;
  return await res.text();
}

export async function ghAnnotations(s: Settings, jobId: number): Promise<Annotation[]> {
  const res = await tFetch(`https://api.github.com/repos/${s.repo}/check-runs/${jobId}/annotations`, { headers: ghHeaders(s) });
  if (!res.ok) return [];
  return (await res.json()) as Annotation[];
}

export function extractErrors(log: string): string {
  const lines = log.split("\n");
  const hits: number[] = [];
  lines.forEach((l, i) => {
    if (/error\[|error:|ERROR|FAILED|fatal:|panicked|##\[error\]/i.test(l)) hits.push(i);
  });
  const keep = new Set<number>();
  for (const i of hits) {
    for (let d = -3; d <= 3; d++) {
      if (i + d >= 0 && i + d < lines.length) keep.add(i + d);
    }
  }
  const out = keep.size === 0 ? lines.slice(-120) : [...keep].sort((a, b) => a - b).map(i => lines[i]);
  let text = out.join("\n");
  if (text.length > 12000) text = text.slice(text.length - 12000);
  return text;
}

export function cmpVersion(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(".").map(Number);
  const pb = b.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function relTime(iso: string): string {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} с назад`;
  if (s < 3600) return `${Math.floor(s / 60)} мин назад`;
  if (s < 86400) return `${Math.floor(s / 3600)} ч назад`;
  return `${Math.floor(s / 86400)} д назад`;
}

export function fmtDur(a: string | null, b: string | null): string {
  if (!a || !b) return "—";
  const s = Math.max(0, Math.floor((new Date(b).getTime() - new Date(a).getTime()) / 1000));
  return s < 60 ? `${s} с` : `${Math.floor(s / 60)} м ${s % 60} с`;
}

export interface RepoInfo { full_name: string; private: boolean; description: string | null; updated_at: string; stargazers_count: number; }

export async function ghMyRepos(token: string, repo: string): Promise<RepoInfo[]> {
  const s: Settings = { ...DEFAULTS, ghToken: token, repo };
  const out: RepoInfo[] = [];
  if (token) {
    for (let page = 1; page <= 3; page++) {
      const d = await ghGet<RepoInfo[]>(s, "https://api.github.com/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator&page=" + page);
      out.push(...d);
      if (d.length < 100) break;
    }
    return out;
  }
  const owner = repo.split("/")[0] || "elistratovalexey";
  for (let page = 1; page <= 2; page++) {
    const d = await ghGet<RepoInfo[]>(s, "https://api.github.com/users/" + owner + "/repos?per_page=100&sort=updated&page=" + page);
    out.push(...d);
    if (d.length < 100) break;
  }
  return out;
}
