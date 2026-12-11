import { fetch as tFetch } from "@tauri-apps/plugin-http";
import { effectiveBase, effectiveModel, type Settings } from "./settings";
import type { ChatMsg, Run, Release, Job } from "./types";

export async function qwenChat(s: Settings, messages: ChatMsg[]): Promise<string> {
  const res = await tFetch(`${effectiveBase(s)}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.apiKey}` },
    body: JSON.stringify({ model: effectiveModel(s), messages, temperature: 0.3 })
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Qwen ${res.status}: ${t.slice(0, 240)}`);
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

function ghHeaders(s: Settings): Record<string, string> {
  const h: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (s.ghToken) h.Authorization = `Bearer ${s.ghToken}`;
  return h;
}

export async function ghRuns(s: Settings): Promise<Run[]> {
  const res = await tFetch(`https://api.github.com/repos/${s.repo}/actions/runs?per_page=15`, { headers: ghHeaders(s) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const d = await res.json();
  return (d.workflow_runs ?? []) as Run[];
}

export async function ghJobs(s: Settings, runId: number): Promise<Job[]> {
  const res = await tFetch(`https://api.github.com/repos/${s.repo}/actions/runs/${runId}/jobs?per_page=30`, { headers: ghHeaders(s) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const d = await res.json();
  return (d.jobs ?? []) as Job[];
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
  const res = await tFetch(`https://api.github.com/repos/${s.repo}/releases/latest`, { headers: ghHeaders(s) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return (await res.json()) as Release;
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
