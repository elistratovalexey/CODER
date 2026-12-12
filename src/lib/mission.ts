import { invoke } from "@tauri-apps/api/core";

export interface MissionStep {
  title: string;
  kind: "bash" | "patch" | "verify";
  code: string;
  status: "pending" | "running" | "done" | "failed";
  output: string;
  repairs: number;
}
export interface Checkpoint { sha: string; label: string; at: number; }

const F = String.fromCharCode(96, 96, 96);
const NL = String.fromCharCode(10);

export function extractJsonBlock(reply: string): string | null {
  const start = reply.indexOf(F + "json");
  if (start < 0) return null;
  const bodyStart = reply.indexOf(NL, start);
  if (bodyStart < 0) return null;
  const end = reply.indexOf(F, bodyStart);
  if (end < 0) return null;
  return reply.slice(bodyStart + 1, end);
}

export function extractBashBlock(reply: string): string | null {
  const start = reply.indexOf(F + "bash");
  if (start < 0) return null;
  const bodyStart = reply.indexOf(NL, start);
  if (bodyStart < 0) return null;
  const end = reply.indexOf(F, bodyStart);
  if (end < 0) return null;
  return reply.slice(bodyStart + 1, end);
}

export function parsePlan(reply: string): MissionStep[] {
  const raw = extractJsonBlock(reply);
  if (raw) {
    try {
      const d = JSON.parse(raw) as { steps?: { title?: string; kind?: string; code?: string }[] };
      if (Array.isArray(d.steps) && d.steps.length > 0) {
        return d.steps.slice(0, 12).map(s => ({
          title: String(s.title ?? "шаг"),
          kind: s.kind === "patch" || s.kind === "verify" ? s.kind : "bash",
          code: String(s.code ?? ""),
          status: "pending" as const,
          output: "",
          repairs: 0
        }));
      }
    } catch { /* fallthrough */ }
  }
  const bash = extractBashBlock(reply);
  if (bash) return [{ title: "Исправление", kind: "bash", code: bash, status: "pending", output: "", repairs: 0 }];
  return [];
}

export async function buildRepoMap(cwd: string): Promise<string> {
  const files = await invoke<string[]>("list_files", { cwd: cwd || null });
  const dirs = new Map<string, number>();
  files.forEach(f => {
    const d = f.split("/")[0] || ".";
    dirs.set(d, (dirs.get(d) ?? 0) + 1);
  });
  const tree = [...dirs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([d, n]) => d + "/ (" + n + ")").join(NL);
  const keys = ["package.json", "src-tauri/Cargo.toml", "tsconfig.json", "README.md"].filter(k => files.includes(k));
  const contents = await invoke<{ path: string; content: string }[]>("read_files", { cwd: cwd || null, paths: keys });
  const body = contents.map(c => "--- " + c.path + " ---" + NL + c.content.slice(0, 4000)).join(NL + NL);
  return "ФАЙЛОВ: " + files.length + NL + "ВЕРХНИЕ ДИРЕКТОРИИ:" + NL + tree + NL + NL + "КЛЮЧЕВЫЕ ФАЙЛЫ:" + NL + body;
}

export async function detectVerify(cwd: string): Promise<string> {
  try {
    const files = await invoke<string[]>("list_files", { cwd: cwd || null });
    if (files.includes("package.json")) {
      const pkg = await invoke<{ path: string; content: string }[]>("read_files", { cwd: cwd || null, paths: ["package.json"] });
      try {
        const j = JSON.parse(pkg[0]?.content ?? "{}") as { scripts?: Record<string, string> };
        if (j.scripts?.test) return "npm test";
      } catch { /* ignore */ }
      return "npm run build";
    }
    if (files.includes("src-tauri/Cargo.toml") || files.includes("Cargo.toml")) return "cargo check";
  } catch { /* ignore */ }
  return "npm run build";
}

export async function detectTests(cwd: string): Promise<string> {
  try {
    const files = await invoke<string[]>("list_files", { cwd: cwd || null });
    if (files.includes("package.json")) {
      const pkg = await invoke<{ path: string; content: string }[]>("read_files", { cwd: cwd || null, paths: ["package.json"] });
      try {
        const j = JSON.parse(pkg[0]?.content ?? "{}") as { scripts?: Record<string, string> };
        if (j.scripts?.test) return "npm test";
      } catch { /* ignore */ }
    }
    if (files.includes("src-tauri/Cargo.toml") || files.includes("Cargo.toml")) return "cargo test";
  } catch { /* ignore */ }
  return "npm test --if-present";
}
