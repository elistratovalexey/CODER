import { useCallback, useEffect, useRef, useState } from "react";
import { Github, RefreshCw, ExternalLink, Bug, CheckCircle2, XCircle, Clock, Loader2, Search, ArrowUpDown, Play, X, Rocket, FileWarning } from "lucide-react";
import type { Settings } from "../lib/settings";
import type { Run, Job, ToastFn } from "../lib/types";
import { ghRuns, ghJobs, ghDispatch, relTime, RateLimitError } from "../lib/api";
import { invoke } from "@tauri-apps/api/core";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { listen } from "@tauri-apps/api/event";

interface Props {
  settings: Settings;
  onToast: ToastFn;
  onDiagnose: (run: Run) => void;
  apEnabled: boolean;
  apIter: number;
  onToggleAp: () => void;
  onCollectErrors: (run: Run) => void;
}

type StatusFilter = "all" | "success" | "failure" | "running";
const VIEW_KEY = "uc-gh-view";

function loadView(): { q: string; filter: StatusFilter; desc: boolean } {
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    if (raw) return { q: "", filter: "all", desc: true, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { q: "", filter: "all", desc: true };
}

async function notifyCI(n: number, concl: string) {
  try {
    let ok = await isPermissionGranted();
    if (!ok) ok = (await requestPermission()) === "granted";
    if (ok) {
      sendNotification({
        title: `CI #${n}: ${concl === "success" ? "успех" : "ошибка"}`,
        body: concl === "success" ? "Сборка зелёная" : "Сборка упала — откройте диагностику с Qwen"
      });
    }
  } catch { /* notifications unavailable */ }
}

function statusMeta(r: Run) {
  if (r.status !== "completed") return { cls: "badge-run", icon: <Loader2 size={12} className="animate-spin" />, label: r.status === "queued" ? "в очереди" : "собирается" };
  if (r.conclusion === "success") return { cls: "badge-ok", icon: <CheckCircle2 size={12} />, label: "успех" };
  if (r.conclusion === "failure") return { cls: "badge-fail", icon: <XCircle size={12} />, label: "ошибка" };
  return { cls: "badge-warn", icon: <Clock size={12} />, label: r.conclusion ?? "—" };
}

function liveDur(st: Job["steps"][number], now: number): string {
  if (!st.started_at) return "—";
  const start = new Date(st.started_at).getTime();
  const end = st.completed_at ? new Date(st.completed_at).getTime() : now;
  const sec = Math.max(0, Math.floor((end - start) / 1000));
  return sec < 60 ? sec + " с" : Math.floor(sec / 60) + " м " + (sec % 60) + " с";
}

function stepIcon(st: { status: string; conclusion: string | null }) {
  if (st.status !== "completed") return <Loader2 size={12} className="animate-spin text-[var(--amber)]" />;
  if (st.conclusion === "success") return <CheckCircle2 size={12} className="text-[var(--green)]" />;
  if (st.conclusion === "failure") return <XCircle size={12} className="text-[var(--red)]" />;
  return <Clock size={12} className="text-[var(--muted)]" />;
}

export default function GitHubPane({ settings, onToast, onDiagnose, apEnabled, apIter, onToggleAp, onCollectErrors }: Props) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [synced, setSynced] = useState("");
  const [view, setView] = useState(loadView);
  const [selected, setSelected] = useState<Run | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsUpdatedAt, setJobsUpdatedAt] = useState("");
  const [now, setNow] = useState(Date.now());
  const jobsRef = useRef<Job[]>([]);
  const [rateResetAt, setRateResetAt] = useState(0);
  const prevConclusion = useRef<string | null>(null);

  useEffect(() => {
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch { /* ignore */ }
  }, [view]);

  const load = useCallback(async (): Promise<boolean> => {
    if (rateResetAt && Date.now() < rateResetAt) {
      setErr(`Лимит GitHub исчерпан. Сброс в ${new Date(rateResetAt).toLocaleTimeString("ru-RU")}. Добавьте GH-токен в настройках — лимит вырастет до 5000 запросов/час.`);
      return false;
    }
    setLoading(true);
    try {
      const r = await ghRuns(settings);
      setRuns(r); setErr(null); setRateResetAt(0);
      const concl = r[0]?.conclusion ?? null;
      const prev = prevConclusion.current;
      prevConclusion.current = concl;
      if (prev !== null && concl !== prev && (concl === "success" || concl === "failure")) {
        void notifyCI(r[0].run_number, concl);
      }
      setSynced(new Date().toLocaleTimeString("ru-RU"));
      return true;
    } catch (e) {
      if (e instanceof RateLimitError) {
        setRateResetAt(e.resetAt);
        setErr(`Лимит GitHub исчерпан (60 запросов/час без токена). Сброс в ${new Date(e.resetAt).toLocaleTimeString("ru-RU")}. Добавьте GH-токен в настройках.`);
      } else {
        setErr(e instanceof Error ? e.message : String(e));
      }
      return false;
    } finally { setLoading(false); }
  }, [settings, rateResetAt]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), Math.max(15, settings.pollSec) * 1000);
    const un = listen("ci://refresh", () => { setTimeout(() => void load(), 2500); });
    return () => { clearInterval(t); void un.then(f => f()); };
  }, [load, settings.pollSec]);

  useEffect(() => { jobsRef.current = jobs; }, [jobs]);

  useEffect(() => {
    if (!selected) return;
    const fresh = runs.find(r => r.id === selected.id);
    if (fresh && fresh !== selected) setSelected(fresh);
  }, [runs, selected]);

  const refreshJobs = () => {
    if (!selected) return;
    setJobsLoading(true);
    ghJobs(settings, selected.id)
      .then(j => { setJobs(j); setJobsUpdatedAt(new Date().toLocaleTimeString("ru-RU")); })
      .catch(() => setJobs([]))
      .finally(() => setJobsLoading(false));
  };

  useEffect(() => {
    if (!selected) return;
    let stop = false;
    const loadJobs = () => {
      ghJobs(settings, selected.id)
        .then(j => { if (!stop) { setJobs(j); setJobsUpdatedAt(new Date().toLocaleTimeString("ru-RU")); } })
        .catch(() => { if (!stop) setJobs([]); })
        .finally(() => { if (!stop) setJobsLoading(false); });
    };
    setJobsLoading(true);
    loadJobs();
    const t = setInterval(() => {
      const active = selected.status !== "completed" || jobsRef.current.some(j => j.status !== "completed");
      if (active) loadJobs();
    }, 8000);
    return () => { stop = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, selected?.status, settings]);

  useEffect(() => {
    if (!selected) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const manualRefresh = () => {
    if (rateResetAt && Date.now() < rateResetAt) {
      onToast("warn", `Лимит GitHub сбросится в ${new Date(rateResetAt).toLocaleTimeString("ru-RU")}; добавьте GH-токен`);
      return;
    }
    void load().then(ok => onToast(ok ? "success" : "error", ok ? "Список сборок обновлён" : "GitHub недоступен — проверьте сеть или токен"));
  };

  const dispatch = async () => {
    if (!settings.ghToken) { onToast("warn", "Для запуска сборки нужен GitHub-токен в настройках"); return; }
    try {
      await ghDispatch(settings);
      onToast("success", "Сборка запущена — статус появится через несколько секунд");
      setTimeout(() => void load(), 4000);
    } catch (e) {
      onToast("error", `Запуск не удался: ${e instanceof Error ? e.message : e}`);
    }
  };

  const filtered = runs
    .filter(r => view.filter === "all" ? true : view.filter === "running" ? r.status !== "completed" : r.conclusion === view.filter)
    .filter(r => !view.q.trim() || `${r.display_title} ${r.name} ${r.head_branch} ${r.head_sha}`.toLowerCase().includes(view.q.trim().toLowerCase()))
    .sort((a, b) => view.desc ? b.id - a.id : a.id - b.id);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pane-head">
        <span className="flex items-center gap-2"><Github size={15} className="text-[var(--blue)]" /> GitHub Actions</span>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-mono text-[var(--muted)]">{synced && `обновлено ${synced}`}</span>
          <button className={`mini-btn ${apEnabled ? "mini-btn-diag" : "mini-btn-run"}`} onClick={onToggleAp}><Rocket size={11} /> Автопилот{apEnabled ? ` · ${apIter}` : ""}</button>
          <button className="mini-btn mini-btn-run" onClick={() => void dispatch()}><Play size={11} /> Запустить сборку</button>
          <button className="mini-btn" onClick={manualRefresh}><RefreshCw size={11} className={loading ? "animate-spin" : ""} /></button>
        </div>
      </div>

      <div className="filterbar">
        <div className="relative flex-1 min-w-[120px]">
          <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
          <input className="field field-xs pl-7" placeholder="поиск: коммит, ветка, sha…" value={view.q} onChange={e => setView(v => ({ ...v, q: e.target.value }))} />
        </div>
        <select className="field field-xs w-auto" value={view.filter} onChange={e => setView(v => ({ ...v, filter: e.target.value as StatusFilter }))}>
          <option value="all">все</option>
          <option value="success">успех</option>
          <option value="failure">ошибки</option>
          <option value="running">в работе</option>
        </select>
        <button className="mini-btn" title="Порядок сортировки" onClick={() => setView(v => ({ ...v, desc: !v.desc }))}>
          <ArrowUpDown size={11} /> {view.desc ? "новые" : "старые"}
        </button>
        <span className="text-[10px] font-mono text-[var(--muted)]">{filtered.length}/{runs.length}</span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
        {err && (
          <div className="rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 p-3 text-[12px] text-[var(--red)]">
            GitHub недоступен: {err}. Проверьте сеть или лимит запросов (добавьте GH-токен в настройках).
          </div>
        )}
        {!err && filtered.length === 0 && !loading && (
          <div className="text-[12px] text-[var(--muted)] p-3">Ничего не найдено — измените фильтр или сделайте пуш в main.</div>
        )}
        {filtered.map(r => {
          const m = statusMeta(r);
          return (
            <div key={r.id} className={`run-card cursor-pointer ${r.conclusion === "failure" ? "run-fail" : r.conclusion === "success" ? "run-ok" : "run-live"}`} onClick={() => setSelected(r)}>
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
              <div className="mt-2 flex gap-1.5" onClick={e => e.stopPropagation()}>
                <button className="mini-btn" onClick={() => void invoke("open_external", { url: r.html_url })}><ExternalLink size={11} /> Открыть</button>
                <button className="mini-btn" onClick={() => setSelected(r)}><Search size={11} /> Шаги</button>
                {r.conclusion === "failure" && (
                  <button className="mini-btn mini-btn-diag" onClick={() => onDiagnose(r)}><Bug size={11} /> Диагностика с Qwen</button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {selected && (
        <>
          <div className="scrim scrim-open" onClick={() => setSelected(null)} />
          <aside className="drawer drawer-open" style={{ width: 440 }}>
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] p-4">
              <span className="font-bold text-[var(--text)] text-[13px] truncate">#{selected.run_number} · {selected.display_title || selected.name}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {selected.status !== "completed" && <span className="badge badge-run"><Loader2 size={11} className="animate-spin" /> live</span>}
                <span className="text-[10px] font-mono text-[var(--muted)]">{jobsUpdatedAt && "обновлено " + jobsUpdatedAt}</span>
                <button className="mini-btn" title="Обновить шаги" onClick={refreshJobs}><RefreshCw size={11} className={jobsLoading ? "animate-spin" : ""} /></button>
                <button className="mini-btn" onClick={() => setSelected(null)}><X size={13} /></button>
              </div>
            </div>
            <div className="shrink-0 border-b border-[var(--line)] p-4 space-y-2">
              <div className="flex gap-1.5 flex-wrap">
                <span className={`badge ${statusMeta(selected).cls}`}>{statusMeta(selected).icon} {statusMeta(selected).label}</span>
                <span className="chip-static font-mono">{selected.head_branch}</span>
                <span className="chip-static font-mono">{selected.head_sha.slice(0, 7)}</span>
              </div>
              {jobs.length > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-mono text-[var(--muted)]">
                    <span>шаги: {jobs.flatMap(j => j.steps ?? []).filter(st => st.status === "completed").length}/{jobs.flatMap(j => j.steps ?? []).length}</span>
                    <span>{Math.round((jobs.flatMap(j => j.steps ?? []).filter(st => st.status === "completed").length / Math.max(1, jobs.flatMap(j => j.steps ?? []).length)) * 100)}%</span>
                  </div>
                  <div className="job-progress">
                    <div
                      className="job-progress-fill"
                      style={{ width: Math.round((jobs.flatMap(j => j.steps ?? []).filter(st => st.status === "completed").length / Math.max(1, jobs.flatMap(j => j.steps ?? []).length)) * 100) + "%" }}
                    />
                  </div>
                </div>
              )}
              </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {jobsLoading && <div className="flex items-center gap-2 text-[12px] text-[var(--muted)]"><Loader2 size={14} className="animate-spin" /> Загружаю шаги…</div>}
              {!jobsLoading && jobs.length === 0 && <div className="text-[12px] text-[var(--muted)]">Шаги недоступны (нужен токен или запуск ещё не начался).</div>}
              {jobs.map(j => (
                <div key={j.id} className="job-row">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[var(--text)] truncate">{j.name}</span>
                    <span className={`badge ${j.conclusion === "success" ? "badge-ok" : j.conclusion === "failure" ? "badge-fail" : "badge-run"}`}>{j.conclusion ?? j.status}</span>
                  </div>
                  <div className="mt-2 space-y-1">
                    {(j.steps ?? []).map(st => (
                      <div key={st.number} className="step-row">
                        {stepIcon(st)}
                        <span className="flex-1 truncate text-[11px] text-[var(--muted)]">{st.name}</span>
                        <span className="text-[10px] font-mono text-[var(--muted)]">{liveDur(st, now)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-2 border-t border-[var(--line)] p-4">
              <button className="btn flex-1" onClick={() => onCollectErrors(selected)}><FileWarning size={14} /> Собрать ошибки</button>
              <button className="btn flex-1" onClick={() => void invoke("open_external", { url: selected.html_url })}><ExternalLink size={14} /> В браузере</button>
              {selected.conclusion === "failure" && (
                <button className="btn btn-primary flex-1" onClick={() => { onDiagnose(selected); setSelected(null); }}><Bug size={14} /> Диагностика</button>
              )}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
