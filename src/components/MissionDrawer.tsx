import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Target, Play, Pause, Square, RotateCcw, X, Loader2, CheckCircle2, XCircle, Clock } from "lucide-react";
import type { Settings } from "../lib/settings";
import type { ToastFn } from "../lib/types";
import { qwenChat } from "../lib/api";
import { parsePlan, buildRepoMap, detectVerify, type MissionStep, type Checkpoint } from "../lib/mission";

interface Props {
  open: boolean;
  settings: Settings;
  onClose: () => void;
  onToast: ToastFn;
  onLog: (text: string, stream?: "stdout" | "stderr") => void;
  onNote: (text: string) => void;
  gate: (cmd: string, reason?: string) => Promise<boolean>;
}

const F = String.fromCharCode(96, 96, 96);
const NL = String.fromCharCode(10);
const CP_KEY = "uc-checkpoints";

function loadCps(): Checkpoint[] {
  try {
    const raw = localStorage.getItem(CP_KEY);
    if (raw) return JSON.parse(raw) as Checkpoint[];
  } catch { /* ignore */ }
  return [];
}

export default function MissionDrawer({ open, settings, onClose, onToast, onLog, onNote, gate }: Props) {
  const [goal, setGoal] = useState("");
  const [steps, setSteps] = useState<MissionStep[]>([]);
  const [phase, setPhase] = useState<"idle" | "planning" | "running" | "paused" | "done" | "failed">("idle");
  const [_idx, setIdx] = useState(0);
  const [cps, setCps] = useState<Checkpoint[]>(loadCps);
  const stopRef = useRef(false);
  const pauseRef = useRef(false);

  useEffect(() => {
    try { localStorage.setItem(CP_KEY, JSON.stringify(cps.slice(0, 20))); } catch { /* ignore */ }
  }, [cps]);

  if (!open) return null;

  const cwd = settings.cwd || null;
  const cap = async (label: string): Promise<string | null> => {
    const r = await invoke<{ code: number; output: string }>("run_capture", { cmd: "git rev-parse HEAD", cwd, timeoutSecs: 30 });
    if (r.code !== 0) return null;
    const sha = r.output.trim();
    setCps(c => [{ sha, label, at: Date.now() }, ...c].slice(0, 20));
    return sha;
  };
  const setStep = (i: number, patch: Partial<MissionStep>) => setSteps(s => s.map((st, k) => k === i ? { ...st, ...patch } : st));
  const waitPause = async () => {
    while (pauseRef.current && !stopRef.current) await new Promise(r => setTimeout(r, 300));
  };

  const plan = async () => {
    if (!goal.trim()) { onToast("warn", "Опишите цель миссии"); return; }
    setPhase("planning");
    setSteps([]);
    try {
      const map = settings.autoMap ? await buildRepoMap(settings.cwd).catch(() => "") : "";
      const reply = await qwenChat(settings, [
        { role: "system", content: "Ты архитектор кода. Верни ТОЛЬКО блок " + F + "json вида {\"steps\":[{\"title\":\"...\",\"kind\":\"bash|patch|verify\",\"code\":\"...\"}]} без пояснений. 3-8 шагов. kind=patch: code — unified diff (git apply). kind=bash: самодостаточные команды. kind=verify: code пустой (проверка сборки/тестов). Шаги атомарные и проверяемые. Никогда не используй sudo, rm -rf /, force-push." },
        { role: "user", content: "Цель: " + goal + (map ? NL + NL + "КАРТА РЕПОЗИТОРИЯ:" + NL + map : "") }
      ]);
      const parsed = parsePlan(reply);
      if (parsed.length === 0) { onToast("error", "Qwen не вернул план"); setPhase("idle"); return; }
      setSteps(parsed);
      setPhase("idle");
      onNote("**План миссии**" + NL + NL + parsed.map((s, i) => (i + 1) + ". [" + s.kind + "] " + s.title).join(NL));
      onToast("success", "План готов: " + parsed.length + " шагов");
    } catch (e) {
      onToast("error", "Планирование: " + String(e).slice(0, 120));
      setPhase("idle");
    }
  };

  const runVerify = async (verifyCmd: string): Promise<{ ok: boolean; output: string }> => {
    const r = await invoke<{ code: number; output: string }>("run_capture", { cmd: verifyCmd, cwd, timeoutSecs: 600 });
    onLog(r.output, r.code === 0 ? "stdout" : "stderr");
    return { ok: r.code === 0, output: r.output };
  };

  const start = async () => {
    if (steps.length === 0) { onToast("warn", "Сначала запланируйте миссию"); return; }
    if (settings.missionConfirm) {
      const preview = steps.map((s, i) => "#" + (i + 1) + " [" + s.kind + "] " + s.title + NL + s.code).join(NL + NL);
      const ok = await gate(preview, "Миссия: план из " + steps.length + " шагов будет выполнен с чекпоинтами");
      if (!ok) return;
    }
    stopRef.current = false;
    pauseRef.current = false;
    setPhase("running");
    await cap("миссия: " + goal.slice(0, 40));
    const verifyCmd = await detectVerify(settings.cwd);
    for (let i = 0; i < steps.length; i++) {
      await waitPause();
      if (stopRef.current) { setPhase("idle"); return; }
      setIdx(i);
      const st = steps[i];
      setStep(i, { status: "running" });
      onLog("$ mission step " + (i + 1) + ": " + st.title);
      let ok = false;
      let output = "";
      if (st.kind === "verify") {
        const v = await runVerify(verifyCmd);
        ok = v.ok; output = v.output;
      } else if (st.kind === "patch") {
        try {
          await invoke<string>("apply_patch", { patch: st.code, cwd });
          ok = true; output = "patch applied";
        } catch (e) { ok = false; output = String(e); }
        onLog(output, ok ? "stdout" : "stderr");
      } else {
        const r = await invoke<{ code: number; output: string }>("run_capture", { cmd: st.code, cwd, timeoutSecs: 600 });
        ok = r.code === 0; output = r.output;
        onLog(output, ok ? "stdout" : "stderr");
      }
      let repairs = 0;
      while (!ok && repairs < settings.missionRepairs && !stopRef.current) {
        repairs += 1;
        setStep(i, { repairs });
        onToast("warn", "Шаг " + (i + 1) + " упал — само-ремонт " + repairs + "/" + settings.missionRepairs);
        try {
          const fix = await qwenChat(settings, [
            { role: "system", content: "Ты инженер CI. Верни ОДИН блок " + F + "bash с set -e, который исправляет ошибку шага и перепроверяет его. Без sudo и force-push." },
            { role: "user", content: "Шаг: " + st.title + NL + "КОД:" + NL + st.code + NL + "ОШИБКА:" + NL + output.slice(-6000) + NL + "Проверка: " + verifyCmd }
          ]);
          const m = fix.indexOf(F + "bash");
          const bs = m >= 0 ? fix.indexOf(NL, m) : -1;
          const be = bs >= 0 ? fix.indexOf(F, bs) : -1;
          if (be < 0) break;
          const script = fix.slice(bs + 1, be);
          const fr = await invoke<{ code: number; output: string }>("run_capture", { cmd: script, cwd, timeoutSecs: 600 });
          onLog(fr.output, fr.code === 0 ? "stdout" : "stderr");
          const v = await runVerify(verifyCmd);
          ok = fr.code === 0 && v.ok;
          output = fr.output + NL + v.output;
        } catch { break; }
      }
      if (!ok) {
        setStep(i, { status: "failed", output: output.slice(-4000) });
        setPhase("failed");
        onToast("error", "Миссия остановлена на шаге " + (i + 1));
        onNote("**Миссия: шаг " + (i + 1) + " упал**" + NL + NL + output.slice(-2000));
        return;
      }
      setStep(i, { status: "done", output: output.slice(-4000), repairs });
      await invoke<{ code: number; output: string }>("run_capture", { cmd: "git add -A && (git commit -m " + JSON.stringify("chore(mission): " + st.title) + " || true)", cwd, timeoutSecs: 120 });
      await cap("шаг " + (i + 1) + ": " + st.title.slice(0, 40));
    }
    if (settings.missionMode === "pr") {
      const branch = "mission/" + Date.now();
      const r = await invoke<{ code: number; output: string }>("run_capture", { cmd: "git checkout -b " + branch + " && git push -u origin " + branch + " && (command -v gh >/dev/null && gh pr create --fill || true)", cwd, timeoutSecs: 300 });
      onLog(r.output, r.code === 0 ? "stdout" : "stderr");
      onToast(r.code === 0 ? "success" : "error", r.code === 0 ? "Миссия завершена: PR создан" : "PR не создан");
    } else {
      const r = await invoke<{ code: number; output: string }>("run_capture", { cmd: "git push origin HEAD:main", cwd, timeoutSecs: 300 });
      onLog(r.output, r.code === 0 ? "stdout" : "stderr");
      onToast(r.code === 0 ? "success" : "error", r.code === 0 ? "Миссия завершена: запушено в main" : "Пуш не удался");
    }
    setPhase("done");
    onNote("**Миссия выполнена**: " + goal);
  };

  const rollback = async (cp: Checkpoint) => {
    const ok = await gate("git reset --hard " + cp.sha, "Откат к чекпоинту: " + cp.label);
    if (!ok) return;
    const r = await invoke<{ code: number; output: string }>("run_capture", { cmd: "git reset --hard " + cp.sha, cwd, timeoutSecs: 120 });
    onLog(r.output, r.code === 0 ? "stdout" : "stderr");
    onToast(r.code === 0 ? "success" : "error", r.code === 0 ? "Откат выполнен: " + cp.sha.slice(0, 7) : "Откат не удался");
  };

  const done = steps.filter(s => s.status === "done").length;
  const pct = steps.length ? Math.round(done / steps.length * 100) : 0;

  return (
    <>
      <div className="scrim scrim-open" onClick={onClose} />
      <aside className="drawer drawer-open" style={{ width: 480 }}>
        <div className="flex items-center justify-between border-b border-[var(--line)] p-4">
          <span className="flex items-center gap-2 font-bold text-[var(--text)]"><Target size={16} className="text-[var(--magenta)]" /> Миссия</span>
          <div className="flex items-center gap-1.5">
            <span className="badge badge-run">{phase}</span>
            <button className="mini-btn" onClick={onClose}><X size={13} /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <textarea rows={3} className="field resize-none text-[12px]" value={goal} onChange={e => setGoal(e.target.value)} placeholder="Цель: например «добавь тёмную тему в настройки и покрой тестом»…" />
          <div className="flex gap-2">
            <button className="btn flex-1" disabled={phase === "planning" || phase === "running"} onClick={() => void plan()}>
              {phase === "planning" ? <Loader2 size={14} className="animate-spin" /> : <Target size={14} />} Запланировать
            </button>
            <button className="btn btn-primary flex-1" disabled={phase === "running" || steps.length === 0} onClick={() => void start()}><Play size={14} /> Старт</button>
            <button className="btn" disabled={phase !== "running" && phase !== "paused"} onClick={() => { pauseRef.current = !pauseRef.current; setPhase(pauseRef.current ? "paused" : "running"); }}>
              {phase === "paused" ? <Play size={14} /> : <Pause size={14} />}
            </button>
            <button className="btn btn-danger" disabled={phase !== "running" && phase !== "paused"} onClick={() => { stopRef.current = true; pauseRef.current = false; setPhase("idle"); }}><Square size={14} /></button>
          </div>
          {steps.length > 0 && (
            <div className="space-y-1">
              <div className="flex justify-between text-[10px] font-mono text-[var(--muted)]"><span>шаги {done}/{steps.length}</span><span>{pct}%</span></div>
              <div className="job-progress"><div className="job-progress-fill" style={{ width: pct + "%" }} /></div>
            </div>
          )}
          {steps.map((s, i) => (
            <div key={i} className="job-row">
              <div className="flex items-center gap-2">
                {s.status === "done" ? <CheckCircle2 size={13} className="text-[var(--green)]" /> : s.status === "failed" ? <XCircle size={13} className="text-[var(--red)]" /> : s.status === "running" ? <Loader2 size={13} className="animate-spin text-[var(--cyan)]" /> : <Clock size={13} className="text-[var(--muted)]" />}
                <span className="flex-1 truncate text-[12px] font-semibold text-[var(--text)]">{i + 1}. {s.title}</span>
                <span className="chip-static font-mono text-[9px]">{s.kind}</span>
                {s.repairs > 0 && <span className="badge badge-warn">ремонт {s.repairs}</span>}
              </div>
              {s.output && <pre className="cmd-pre mt-2 max-h-32 text-[10px]">{s.output}</pre>}
            </div>
          ))}
          <div className="space-y-1">
            <span className="lbl">Чекпоинты (откат)</span>
            {cps.length === 0 && <div className="text-[11px] text-[var(--muted)]">Пока нет — создаются перед миссией и каждым шагом.</div>}
            {cps.slice(0, 8).map(cp => (
              <div key={cp.sha + cp.at} className="flex items-center gap-2">
                <span className="flex-1 truncate font-mono text-[10px] text-[var(--muted)]">{cp.sha.slice(0, 7)} · {cp.label}</span>
                <button className="mini-btn mini-btn-stop" onClick={() => void rollback(cp)}><RotateCcw size={10} /></button>
              </div>
            ))}
          </div>
        </div>
        <div className="border-t border-[var(--line)] p-3 text-[10px] font-mono text-[var(--muted)]">
          режим: {settings.missionMode === "pr" ? "ветка + PR" : "коммиты + пуш в main"} · ремонтов на шаг: {settings.missionRepairs} · проверка: автотесты/сборка
        </div>
      </aside>
    </>
  );
}
