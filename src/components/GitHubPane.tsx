import { useCallback, useEffect, useState } from "react";
import { Github, RefreshCw, ExternalLink, Bug, CheckCircle2, XCircle, Clock, Loader2 } from "lucide-react";
import type { Settings } from "../lib/settings";
import type { Run, ToastKind } from "../lib/types";
import { ghRuns, relTime } from "../lib/api";
import { invoke } from "@tauri-apps/api/core";

interface Props {
  settings: Settings;
  onToast: (kind: ToastKind, text: string) => void;
  onDiagnose: (run: Run) => void;
}

function statusMeta(r: Run) {
  if (r.status !== "completed") return { cls: "badge-run", icon: <Loader2 size={12} className="animate-spin" />, label: r.status === "queued" ? "в очереди" : "собирается" };
  if (r.conclusion === "success") return { cls: "badge-ok", icon: <CheckCircle2 size={12} />, label: "успех" };
  if (r.conclusion === "failure") return { cls: "badge-fail", icon: <XCircle size={12} />, label: "ошибка" };
  return { cls: "badge-warn", icon: <Clock size={12} />, label: r.conclusion ?? "—" };
}

export default function GitHubPane({ settings, onToast, onDiagnose }: Props) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [synced, setSynced] = useState<string>("");

  const load = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    try {
      const r = await ghRuns(settings);
      setRuns(r); setErr(null);
      setSynced(new Date().toLocaleTimeString("ru-RU"));
      return true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return false;
    } finally { setLoading(false); }
  }, [settings]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), Math.max(15, settings.pollSec) * 1000);
    return () => clearInterval(t);
  }, [load, settings.pollSec]);

  const manualRefresh = () => {
    void load().then(ok =>
      onToast(ok ? "success" : "error", ok ? "Список сборок обновлён" : "GitHub недоступен — проверьте сеть или токен")
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pane-head">
        <span className="flex items-center gap-2"><Github size={15} className="text-[var(--blue)]" /> GitHub Actions</span>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-[var(--muted)]">{synced && `обновлено ${synced}`}</span>
          <button className="mini-btn" onClick={manualRefresh}><RefreshCw size={11} className={loading ? "animate-spin" : ""} /> Обновить</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
        {err && (
          <div className="rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 p-3 text-[12px] text-[var(--red)]">
            GitHub недоступен: {err}. Проверьте сеть или лимит запросов (добавьте GH-токен в настройках).
          </div>
        )}
        {!err && runs.length === 0 && !loading && (
          <div className="text-[12px] text-[var(--muted)] p-3">Запусков пока нет — сделайте пуш в main.</div>
        )}
        {runs.map(r => {
          const m = statusMeta(r);
          return (
            <div key={r.id} className={`run-card ${r.conclusion === "failure" ? "run-fail" : r.conclusion === "success" ? "run-ok" : "run-live"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-[var(--text)]">#{r.run_number} · {r.display_title || r.name}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[10px] font-mono text-[var(--muted)]">
                    <span className="text-[var(--cyan)]">{r.head_branch}</span>
                    <span>{r.head_sha.slice(0, 7)}</span>
                    <span>{relTime(r.created_at)}</span>
                  </div>
                </div>
                <span className={`badge ${m.cls}`}>{m.icon} {m.label}</span>
              </div>
              <div className="mt-2 flex gap-1.5">
                <button className="mini-btn" onClick={() => void invoke("open_external", { url: r.html_url })}><ExternalLink size={11} /> Открыть</button>
                {r.conclusion === "failure" && (
                  <button className="mini-btn mini-btn-diag" onClick={() => onDiagnose(r)}><Bug size={11} /> Диагностика с Qwen</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
