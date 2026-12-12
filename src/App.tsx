import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, emit } from "@tauri-apps/api/event";
import { fetch as tFetch } from "@tauri-apps/plugin-http";
import { Settings as SettingsIcon, RefreshCw, Download, X, CheckCircle2, AlertTriangle, XCircle, Info, Bot, Square, Loader2 } from "lucide-react";
import ChatPane from "./components/ChatPane";
import TerminalPane from "./components/TerminalPane";
import GitHubPane from "./components/GitHubPane";
import SettingsDrawer from "./components/SettingsDrawer";
import ControlStrip from "./components/ControlStrip";
import ConfirmDialog from "./components/ConfirmDialog";
import ErrorsModal from "./components/ErrorsModal";
import CommitDialog from "./components/CommitDialog";
import ContextDrawer from "./components/ContextDrawer";
import MissionDrawer from "./components/MissionDrawer";
import CommandPalette, { type PaletteAction } from "./components/CommandPalette";
import DiffPreview from "./components/DiffPreview";
import { detectTests } from "./lib/mission";
import QwenWebPane from "./components/QwenWebPane";
import { dangerReason } from "./lib/safety";
import { loadSettings, saveSettings, type Settings } from "./lib/settings";
import { ghLatestRelease, ghFailedJob, ghJobLogs, ghAnnotations, ghJobs, ghRuns, qwenChat, extractErrors, cmpVersion, type Annotation } from "./lib/api";
import type { Release, Run, Toast, ToastKind, ToastAction, ContextFile } from "./lib/types";

const NL = String.fromCharCode(10);
const FENCE = String.fromCharCode(96, 96, 96);

function extractBash(reply: string): string | null {
  const tag = FENCE + "bash";
  const start = reply.indexOf(tag);
  if (start < 0) return null;
  const bodyStart = reply.indexOf(NL, start);
  if (bodyStart < 0) return null;
  const end = reply.indexOf(FENCE, bodyStart);
  if (end < 0) return null;
  return reply.slice(bodyStart + 1, end);
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pendingCmd, setPendingCmd] = useState<{ cmd: string; nonce: number } | null>(null);
  const [externalPrompt, setExternalPrompt] = useState<{ text: string; nonce: number } | null>(null);
  const [version, setVersion] = useState("0.1.0");
  const [versionReady, setVersionReady] = useState(false);
  const [update, setUpdate] = useState<Release | null>(null);
  const [checking, setChecking] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [qwenMode, setQwenMode] = useState<"api" | "web">("api");
  const [confirm, setConfirm] = useState<{ cmd: string; reason: string; resolve: (v: boolean) => void } | null>(null);
  const [commitOpen, setCommitOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [contextFiles, setContextFiles] = useState<ContextFile[]>([]);
  const [apEnabled, setApEnabled] = useState(false);
  const [apPhase, setApPhase] = useState("выключен");
  const [apIter, setApIter] = useState(0);
  const [apBusy, setApBusy] = useState(false);
  const [chatNote, setChatNote] = useState<{ text: string; nonce: number } | null>(null);
  const [errors, setErrors] = useState<{ title: string; text: string } | null>(null);
  const [errorsLoading, setErrorsLoading] = useState(false);
  const [missionOpen, setMissionOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [diffPatch, setDiffPatch] = useState<string | null>(null);
  const [splitX, setSplitX] = useState(46);
  const [splitY, setSplitY] = useState(52);
  const mainRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ axis: "x" | "y"; start: number; base: number } | null>(null);
  const apBusyRef = useRef(false);
  const apIterRef = useRef(0);
  const handledRef = useRef<Set<number>>(new Set());
  const stepRef = useRef<() => Promise<void>>(async () => {});

  const toast = (kind: ToastKind, text: string, action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, kind, text, action }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), action ? 7000 : 4200);
  };

  const termLog = (text: string, stream: "stdout" | "stderr" = "stdout") => {
    for (const line of text.split(NL)) void emit("term://out", { id: 0, stream, line });
  };

  useEffect(() => {
    invoke<string>("app_version").then(v => { setVersion(v); setVersionReady(true); }).catch(() => setVersionReady(true));
  }, []);

  const checkUpdate = async (silent: boolean) => {
    setChecking(true);
    try {
      const rel = await ghLatestRelease(settings);
      if (cmpVersion(rel.tag_name, version) > 0) {
        setUpdate(rel);
        if (!silent) toast("success", "Доступна версия " + rel.tag_name);
      } else if (!silent) toast("info", "У вас актуальная версия v" + version);
    } catch {
      if (!silent) toast("error", "Не удалось проверить обновления");
    } finally { setChecking(false); }
  };
  useEffect(() => { if (versionReady) void checkUpdate(true); }, [versionReady]);
  useEffect(() => { if (update && cmpVersion(update.tag_name, version) <= 0) setUpdate(null); }, [version, update]);

  useEffect(() => {
    const endDrag = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      document.body.style.cursor = "";
      void invoke("qwen_web_set_visible", { visible: !modalOpenRef.current }).catch(() => {});
    };
    const move = (e: PointerEvent) => {
      const d = dragRef.current; const box = mainRef.current;
      if (!d || !box) return;
      if (e.buttons === 0) { endDrag(); return; }
      const r = box.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return;
      if (d.axis === "x") setSplitX(Math.min(72, Math.max(28, d.base + ((e.clientX - d.start) / r.width) * 100)));
      else setSplitY(Math.min(78, Math.max(24, d.base + ((e.clientY - d.start) / r.height) * 100)));
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") endDrag(); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    window.addEventListener("blur", endDrag);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
      window.removeEventListener("blur", endDrag);
      window.removeEventListener("keydown", key);
    };
  }, []);

  const modalOpenRef = useRef(false);
  useEffect(() => {
    const overlay = confirm !== null || commitOpen || errors !== null;
    modalOpenRef.current = overlay;
    if (qwenMode === "web") {
      void invoke("qwen_web_set_visible", { visible: !overlay }).catch(() => {});
    }
  }, [confirm, commitOpen, qwenMode]);

  const startDrag = (axis: "x" | "y") => (e: React.PointerEvent) => {
    dragRef.current = { axis, start: axis === "x" ? e.clientX : e.clientY, base: axis === "x" ? splitX : splitY };
    document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
    void invoke("qwen_web_set_visible", { visible: false }).catch(() => {});
  };

  const gate = (cmd: string, reasonOverride?: string): Promise<boolean> => {
    const reason = reasonOverride ?? dangerReason(cmd);
    if (!reason) return Promise.resolve(true);
    return new Promise(resolve => setConfirm({ cmd, reason, resolve }));
  };

  const runInTerminal = async (cmd: string) => {
    if (!(await gate(cmd))) return;
    setPendingCmd({ cmd, nonce: Date.now() });
    toast("info", "Команда отправлена в терминал");
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen(o => !o); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const runTests = async () => {
    const cmd = await detectTests(settings.cwd);
    termLog("$ " + cmd);
    const r = await invoke<{ code: number; output: string }>("run_capture", { cmd, cwd: settings.cwd || null, timeoutSecs: 900 });
    termLog(r.output, r.code === 0 ? "stdout" : "stderr");
    toast(r.code === 0 ? "success" : "error", r.code === 0 ? "Тесты зелёные" : "Тесты упали — вывод в терминале");
  };

  const diagnoseLatest = async () => {
    const runs = await ghRuns(settings);
    const failed = runs.find(r => r.conclusion === "failure");
    if (!failed) { toast("info", "Падений не найдено"); return; }
    await diagnose(failed);
  };

  const applyPatch = async (patch: string) => {
    try {
      const res = await invoke<string>("apply_patch", { patch, cwd: settings.cwd || null });
      toast("success", res);
    } catch (e) {
      toast("error", "Патч не применён: " + String(e).slice(0, 160));
    }
  };

  const addContext = async (paths: string[]) => {
    try {
      const files = await invoke<ContextFile[]>("read_files", { paths, cwd: settings.cwd || null });
      setContextFiles(files);
      toast("success", "В контексте: " + files.length + " файлов");
    } catch (e) {
      toast("error", String(e));
    }
  };

  useEffect(() => {
    const un = listen<string>("qwenweb://code", e => {
      void gate(e.payload).then(ok => {
        if (!ok) return;
        setPendingCmd({ cmd: e.payload, nonce: Date.now() });
        toast("success", "Код из chat.qwen.ai отправлен в терминал");
      });
    });
    return () => { void un.then(f => f()); };
  }, []);

  const diagnose = async (run: Run) => {
    toast("info", "Запрашиваю текст ошибок на GitHub…");
    try {
      const job = await ghFailedJob(settings, run.id);
      if (!job) { toast("warn", "Упавший job не найден"); return; }
      const [logs, anns] = await Promise.all([
        ghJobLogs(settings, job.id).catch(() => null),
        ghAnnotations(settings, job.id).catch(() => [] as Annotation[])
      ]);
      const annText = anns.map(a => a.path + ":" + a.start_line + "-" + a.end_line + " [" + a.annotation_level + "] " + (a.title ?? "") + ": " + a.message).join(NL);
      const logText = logs ? extractErrors(logs) : "";
      const errorText = [annText, logText].filter(Boolean).join(NL + NL).slice(0, 14000);
      const text = `Сборка GitHub Actions #${run.run_number} («${run.display_title}») упала на шаге «${job.step}» (job: ${job.name}).

ТЕКСТ ОШИБОК ИЗ GITHUB:
${errorText || "(логи недоступны: добавь GitHub-токен в настройках и повтори)"}

Проанализируй причины и выведи ОДИН полный самодостаточный bash-скрипт в блоке ${FENCE}bash, который исправляет все ошибки и перепроверяет сборку. Скрипт выполняется целиком в рабочей папке репозитория: начни с set -e, добавь проверки и команды исправления. В конце скрипта ОБЯЗАТЕЛЬНО строки коммита и запуска сборки/релиза: git add -A; git commit -m 'fix: repair CI errors'; git push origin HEAD:main; затем запуск релиза: если command -v gh существует — gh workflow run release.yml --ref main, иначе выведи комментарий что push в main уже триггерит Release UniversalCoder. Перед блоком — краткий список причин (до 5 пунктов). Никогда не дописывай импорты в конец файла; правь только заменой существующих блоков; перед коммитом выполни cargo check --manifest-path src-tauri/Cargo.toml и npm run build; при падении проверки не коммить.`;
      setExternalPrompt({ text, nonce: Date.now() });
      toast("success", errorText ? "Логи GitHub переданы Qwen" : "Qwen запрошен без логов (нужен GH-токен)");
    } catch (e) {
      toast("error", "Не удалось получить логи: " + String(e).slice(0, 120));
    }
  };

  stepRef.current = async () => {
    if (apBusyRef.current) return;
    apBusyRef.current = true;
    setApBusy(true);
    try {
      const runs = await ghRuns(settings);
      const latest = runs[0];
      if (!latest) { setApPhase("нет запусков"); return; }
      if (latest.status !== "completed") { setApPhase("сборка #" + latest.run_number + " ещё идёт"); return; }
      if (latest.conclusion === "success") {
        setApPhase(apIterRef.current > 0 ? "зелёная сборка #" + latest.run_number + " после " + apIterRef.current + " итераций" : "зелёная сборка #" + latest.run_number);
        if (apIterRef.current > 0) { toast("success", "Автопилот: CI зелёный"); setApEnabled(false); }
        return;
      }
      if (handledRef.current.has(latest.id)) { setApPhase("жду новый коммит"); return; }
      if (apIterRef.current >= settings.autopilotMax) { setApPhase("лимит итераций исчерпан"); toast("warn", "Автопилот остановлен: лимит итераций"); setApEnabled(false); return; }
      handledRef.current.add(latest.id);
      setApPhase("логи ошибки #" + latest.run_number);
      const job = await ghFailedJob(settings, latest.id);
      if (!job) { setApPhase("упавший job не найден"); return; }
      const [logs, anns] = await Promise.all([
        ghJobLogs(settings, job.id).catch(() => null),
        ghAnnotations(settings, job.id).catch(() => [] as Annotation[])
      ]);
      const annText = anns.map(a => a.path + ":" + a.start_line + " [" + a.annotation_level + "] " + a.message).join(NL);
      const errorText = [annText, logs ? extractErrors(logs) : ""].filter(Boolean).join(NL + NL).slice(0, 14000);
      setApPhase("Qwen готовит исправление");
      const reply = await qwenChat(settings, [
        { role: "system", content: "Ты инженер CI. Отвечай по-русски. Выведи краткий список причин (до 5) и ОДИН полный самодостаточный bash-скрипт в блоке " + FENCE + "bash с set -e, который исправляет ошибки сборки и перепроверяет её. Скрипт выполняется в корне репозитория. В конце скрипта ОБЯЗАТЕЛЬНО: git add -A; git commit -m 'fix: repair CI'; git push origin HEAD:main; и запуск релиза через gh workflow run release.yml --ref main если gh доступен (иначе комментарий что push триггерит Release UniversalCoder). Никогда не дописывай импорты в конец файла; правь только заменой существующих блоков; используй только существующие API tauri и webkit2gtk; перед коммитом выполни cargo check --manifest-path src-tauri/Cargo.toml и npm run build; при падении проверки не коммить." },
        { role: "user", content: "Сборка #" + latest.run_number + " упала на шаге «" + job.step + "»." + NL + NL + "ОШИБКИ:" + NL + (errorText || "(логи недоступны)") + NL + NL + "Дай исправляющий bash-скрипт." }
      ]);
      setChatNote({ text: "**Автопилот · итерация " + (apIterRef.current + 1) + "**" + NL + NL + reply, nonce: Date.now() });
      const script = extractBash(reply);
      if (!script) { setApPhase("Qwen не вернул bash-блок"); toast("error", "Автопилот: нет скрипта"); return; }
      if (settings.autopilotConfirm) {
        const ok = await gate(script, "Автопилот: скрипт исправления от Qwen");
        if (!ok) { setApPhase("остановлен пользователем"); setApEnabled(false); return; }
      }
      setApPhase("применяю исправление");
      termLog("$ autopilot fix (iteration " + (apIterRef.current + 1) + ")");
      const fix = await invoke<{ code: number; output: string }>("run_capture", { cmd: script, cwd: settings.cwd || null, timeoutSecs: 600 });
      termLog(fix.output, fix.code === 0 ? "stdout" : "stderr");
      if (fix.code !== 0) { setApPhase("скрипт исправления завершился с ошибкой"); toast("error", "Автопилот: скрипт упал"); return; }
      if (settings.localCheck) {
        setApPhase("локальная проверка npm run build");
        const chk = await invoke<{ code: number; output: string }>("run_capture", { cmd: "npm run build", cwd: settings.cwd || null, timeoutSecs: 600 });
        termLog(chk.output, chk.code === 0 ? "stdout" : "stderr");
        if (chk.code !== 0) { setApPhase("локальная проверка не прошла"); toast("error", "Автопилот: локальная сборка упала"); return; }
      }
      setApPhase("коммит и пуш исправления");
      const push = await invoke<{ code: number; output: string }>("run_capture", { cmd: "git add -A && (git commit -m " + JSON.stringify("fix: autopilot repair CI #" + latest.run_number) + " || true) && git push origin HEAD:main", cwd: settings.cwd || null, timeoutSecs: 300 });
      termLog(push.output, push.code === 0 ? "stdout" : "stderr");
      if (push.code !== 0) { setApPhase("пуш не удался"); toast("error", "Автопилот: пуш упал"); return; }
      apIterRef.current += 1;
      setApIter(apIterRef.current);
      void emit("ci://refresh");
      setApPhase("исправление в CI, жду результат");
      toast("success", "Автопилот: итерация " + apIterRef.current + " отправлена");
    } catch (e) {
      setApPhase("ошибка: " + String(e).slice(0, 80));
      toast("error", "Автопилот: сбой шага");
    } finally {
      apBusyRef.current = false;
      setApBusy(false);
    }
  };

  useEffect(() => {
    if (!apEnabled) { setApPhase("выключен"); return; }
    setApPhase("наблюдаю за CI");
    const t = setInterval(() => void stepRef.current(), 20000);
    void stepRef.current();
    return () => clearInterval(t);
  }, [apEnabled]);

  const collectErrors = async (run: Run) => {
    setErrorsLoading(true);
    setErrors({ title: "Запуск #" + run.run_number, text: "" });
    try {
      const jobs = await ghJobs(settings, run.id);
      const failed = jobs.filter(j => j.conclusion === "failure");
      const target = failed.length > 0 ? failed : jobs.slice(0, 3);
      const parts: string[] = ["# Запуск #" + run.run_number + " — " + (run.display_title || run.name), ""];
      for (const j of target) {
        parts.push("## " + j.name + " (" + (j.conclusion ?? j.status) + ")");
        const anns = await ghAnnotations(settings, j.id).catch(() => [] as Annotation[]);
        if (anns.length > 0) {
          parts.push("### Аннотации");
          parts.push(anns.map(a => a.path + ":" + a.start_line + "-" + a.end_line + " [" + a.annotation_level + "] " + (a.title ?? "") + ": " + a.message).join(NL));
        }
        const log = await ghJobLogs(settings, j.id).catch(() => null);
        if (log) {
          parts.push("### Лог (вырезка ошибок)");
          parts.push(extractErrors(log));
        } else {
          parts.push("### Лог недоступен (нужен GH-токен)");
        }
        parts.push("");
      }
      if (target.length === 0) parts.push("Job не найдены.");
      setErrors({ title: "Запуск #" + run.run_number, text: parts.join(NL).slice(0, 60000) });
      toast("success", "Ошибки собраны: " + target.length + " job");
    } catch (e) {
      setErrors({ title: "Запуск #" + run.run_number, text: "Не удалось собрать ошибки: " + String(e) });
      toast("error", "Сбор ошибок не удался");
    } finally { setErrorsLoading(false); }
  };

  const switchProject = (name: string) => {
    if (!name) { patch({ activeProject: "" }); return; }
    const pr = settings.projects.find(x => x.name === name);
    if (!pr) return;
    const next = { ...settings, cwd: pr.cwd, repo: pr.repo, activeProject: name };
    setSettings(next);
    saveSettings(next);
    setContextFiles([]);
    toast("info", "Проект: " + name);
  };

  const addProject = () => {
    const name = settings.repo.split("/")[1] || "project";
    if (settings.projects.some(x => x.name === name)) { toast("warn", "Проект уже сохранён"); return; }
    const next = {
      ...settings,
      projects: [...settings.projects, { name, cwd: settings.cwd, repo: settings.repo }],
      activeProject: name
    };
    setSettings(next);
    saveSettings(next);
    toast("success", "Проект " + name + " сохранён");
  };

  const toB64 = (buf: ArrayBuffer): string => {
    const u = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < u.length; i += 0x8000) {
      bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  };

  const installUpdate = async () => {
    if (!deb) return;
    try {
      toast("info", "Скачиваю обновление…");
      const buf = await (await tFetch(deb.browser_download_url)).arrayBuffer();
      const path = await invoke<string>("write_temp_file_b64", { name: deb.name, data: toB64(buf) });
      const cmd = "pkexec apt install -y " + JSON.stringify(path);
      const ok = await gate(cmd, "Установка обновления UniversalCoder");
      if (!ok) return;
      termLog("$ " + cmd);
      const res = await invoke<{ code: number; output: string }>("run_capture", { cmd, cwd: null, timeoutSecs: 600 });
      termLog(res.output, res.code === 0 ? "stdout" : "stderr");
      toast(res.code === 0 ? "success" : "error", res.code === 0 ? "Обновление установлено — перезапустите приложение" : "Установка не удалась");
    } catch (e) {
      toast("error", "Обновление: " + String(e).slice(0, 120));
    }
  };

  const saveTimer = useRef<number | null>(null);
  const [savedAt, setSavedAt] = useState<string>("");

  const persist = (next: Settings) => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveSettings(next);
      setSavedAt(new Date().toLocaleTimeString("ru-RU"));
    }, 400);
  };

  useEffect(() => () => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
  }, []);

  const patch = (p: Partial<Settings>) => {
    const next = { ...settings, ...p };
    setSettings(next);
    persist(next);
  };
  const save = () => { saveSettings(settings); setSavedAt(new Date().toLocaleTimeString("ru-RU")); toast("success", "Настройки сохранены"); setDrawer(false); };

  const deb = update?.assets.find(a => a.name.endsWith(".deb"));
  const exe = update?.assets.find(a => a.name.endsWith(".exe"));

  const toastIcon = (k: ToastKind) =>
    k === "success" ? <CheckCircle2 size={15} /> : k === "error" ? <XCircle size={15} /> : k === "warn" ? <AlertTriangle size={15} /> : <Info size={15} />;

  return (
    <div className={`relative flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)] ${settings.glow ? "" : "no-glow"}`}>
      <div className="aurora-wrap" style={{ opacity: settings.aurora / 100, filter: `hue-rotate(${settings.hue}deg)` }}>
        <div className="aurora aurora-a" /><div className="aurora aurora-b" /><div className="aurora aurora-c" />
      </div>
      {settings.grain && <div className="grain" />}

      <header className="relative z-10 flex h-14 shrink-0 items-center gap-3 border-b border-[var(--line)] bg-[var(--surface)]/80 px-4 backdrop-blur">
        <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
          <defs><linearGradient id="lg" x1="0" y1="0" x2="26" y2="26"><stop stopColor="#4f8cff" /><stop offset="0.5" stopColor="#e879f9" /><stop offset="1" stopColor="#ffb020" /></linearGradient></defs>
          <rect x="1" y="1" width="24" height="24" rx="7" stroke="url(#lg)" strokeWidth="2" />
          <path d="M9 9l-3 4 3 4M17 9l3 4-3 4M14 8l-2 10" stroke="url(#lg)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div className="leading-tight">
          <div className="font-display text-[15px] font-bold tracking-wide bg-gradient-to-r from-[var(--blue)] via-[var(--magenta)] to-[var(--amber)] bg-clip-text text-transparent">UniversalCoder</div>
          <div className="text-[10px] font-mono text-[var(--muted)]">AI · Terminal · CI</div>
        </div>
        <span className="chip-static font-mono">v{version}</span>
        <select className="field field-xs w-auto max-w-[170px]" value={settings.activeProject} onChange={e => switchProject(e.target.value)} title="Переключить проект">
          <option value="">текущий проект</option>
          {settings.projects.map(pr => <option key={pr.name} value={pr.name}>{pr.name}</option>)}
        </select>
        <button className="mini-btn" title="Сохранить текущие cwd+repo как проект" onClick={addProject}>+</button>
        <span className={`led ${settings.apiKey ? "led-ok" : "led-warn"}`} title={settings.apiKey ? "Qwen подключён" : "Qwen: нет ключа"} />
        <div className="flex-1" />
        <button className="btn" onClick={() => void checkUpdate(false)} disabled={checking}>
          <RefreshCw size={14} className={checking ? "animate-spin" : ""} /> Обновление
        </button>
        <button className="btn" onClick={() => setDrawer(true)}><SettingsIcon size={14} /> Настройки</button>
      </header>

      <ControlStrip settings={settings} onChange={patch} onToast={toast} onResetLayout={() => { setSplitX(46); setSplitY(52); }} />

      {apEnabled && (
        <div className="ap-strip">
          <Bot size={14} className="text-[var(--magenta)]" />
          <span className="ap-phase">{apPhase}</span>
          <span className="chip-static font-mono">итерация {apIter}/{settings.autopilotMax}</span>
          {apBusy && <Loader2 size={13} className="animate-spin text-[var(--cyan)]" />}
          <div className="flex-1" />
          <button className="mini-btn mini-btn-stop" onClick={() => { setApEnabled(false); setApPhase("выключен"); }}><Square size={11} /> Стоп</button>
        </div>
      )}

      {update && (
        <div className="relative z-10 flex items-center gap-3 border-b border-[var(--amber)]/40 bg-gradient-to-r from-[var(--amber)]/15 via-[var(--magenta)]/10 to-[var(--blue)]/15 px-4 py-2">
          <Download size={15} className="text-[var(--amber)]" />
          <span className="text-[12px]">Доступна <b className="font-mono">{update.tag_name}</b> — установка поверх текущей версии, данные сохраняются.</span>
          <div className="flex-1" />
          {deb && <button className="mini-btn mini-btn-run" onClick={() => void invoke("open_external", { url: deb.browser_download_url })}>.deb ({(deb.size / 1048576).toFixed(1)} MB)</button>}
          {deb && navigator.platform.toLowerCase().includes("linux") && <button className="mini-btn mini-btn-run" onClick={() => void installUpdate()}>Установить</button>}
          {exe && <button className="mini-btn mini-btn-run" onClick={() => void invoke("open_external", { url: exe.browser_download_url })}>.exe ({(exe.size / 1048576).toFixed(1)} MB)</button>}
          <button className="mini-btn" onClick={() => void invoke("open_external", { url: update.html_url })}>Релиз</button>
          <button className="mini-btn" onClick={() => setUpdate(null)}><X size={12} /></button>
        </div>
      )}

      <div ref={mainRef} className="relative z-10 flex min-h-0 flex-1">
        <section className="min-w-0 min-h-0 border-r border-[var(--line)] bg-[var(--surface)]/60" style={{ width: `${splitX}%` }}>
          {qwenMode === "api" ? (
            <ChatPane settings={settings} density={settings.density} onRun={(c) => void runInTerminal(c)} onToast={toast} externalPrompt={externalPrompt} onOpenWeb={() => setQwenMode("web")} onApplyPatch={(p) => setDiffPatch(p)} onOpenContext={() => setContextOpen(true)} contextFiles={contextFiles} onClearContext={() => setContextFiles([])} note={chatNote} />
          ) : (
            <QwenWebPane onToast={toast} onBack={() => setQwenMode("api")} />
          )}
        </section>
        <div className="splitter splitter-x" onPointerDown={startDrag("x")} />
        <section className="flex min-w-0 min-h-0 flex-1 flex-col">
          <div className="min-h-0 border-b border-[var(--line)] bg-[var(--surface)]/60" style={{ height: `${splitY}%` }}>
            <TerminalPane fontSize={settings.fontSize} cwd={settings.cwd} pendingCmd={pendingCmd} onToast={toast} onCwdChange={(d) => { patch({ cwd: d }); saveSettings({ ...settings, cwd: d }); }} gate={gate} onCommit={() => setCommitOpen(true)} onTests={() => void runTests()} />
          </div>
          <div className="splitter splitter-y" onPointerDown={startDrag("y")} />
          <div className="min-h-0 flex-1 bg-[var(--surface)]/60">
            <GitHubPane settings={settings} onToast={toast} onDiagnose={(r) => void diagnose(r)} apEnabled={apEnabled} apIter={apIter} onToggleAp={() => setApEnabled(v => !v)} onCollectErrors={(r) => void collectErrors(r)} />
          </div>
        </section>
      </div>

      <footer className="relative z-0 flex h-8 shrink-0 items-center gap-4 border-t border-[var(--line)] bg-[var(--surface)]/80 px-4 text-[10px] font-mono text-[var(--muted)]">
        <span>cwd: {settings.cwd || "~"}</span>
        <span>model: {settings.customModel || settings.model}</span>
        <span>repo: {settings.repo}</span>
        <span className="flex-1" />
        <span>автосохран: {savedAt || "ожидание изменений"}</span>
        <span>poll: {settings.pollSec}s</span>
      </footer>

      <SettingsDrawer open={drawer} settings={settings} onChange={patch} onClose={() => setDrawer(false)} onSave={save} onToast={toast} />
      <ContextDrawer open={contextOpen} cwd={settings.cwd} onClose={() => setContextOpen(false)} onToast={toast} onAdd={(p) => void addContext(p)} />
      <CommitDialog open={commitOpen} cwd={settings.cwd} onClose={() => setCommitOpen(false)} onToast={toast} onDone={() => void emit("ci://refresh")} localCheck={settings.localCheck} onLog={termLog} />
      <MissionDrawer open={missionOpen} settings={settings} onClose={() => setMissionOpen(false)} onToast={toast} onLog={termLog} onNote={(t) => setChatNote({ text: t, nonce: Date.now() })} gate={gate} />
      <DiffPreview patch={diffPatch} onClose={() => setDiffPatch(null)} onApply={() => { const p = diffPatch; setDiffPatch(null); if (p) void applyPatch(p); }} />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={[
          { id: "mission", label: "Новая миссия: цель → план → выполнение", hint: "агент", run: () => setMissionOpen(true) },
          { id: "tests", label: "Прогнать тесты проекта", run: () => void runTests() },
          { id: "commit", label: "Коммит и пуш…", run: () => setCommitOpen(true) },
          { id: "diag", label: "Диагностика последнего падения CI", run: () => void diagnoseLatest() },
          { id: "ap", label: "Автопилот CI: вкл/выкл", run: () => setApEnabled(v => !v) },
          { id: "ctx", label: "Контекст файлов проекта…", run: () => setContextOpen(true) },
          { id: "web", label: "Переключить API-чат / chat.qwen.ai", run: () => setQwenMode(m => m === "api" ? "web" : "api") },
          { id: "settings", label: "Настройки…", run: () => setDrawer(true) },
          { id: "update", label: "Проверить обновления", run: () => void checkUpdate(false) }
        ] as PaletteAction[]}
      />
      <ConfirmDialog cmd={confirm?.cmd ?? null} reason={confirm?.reason ?? ""} onAllow={() => { confirm?.resolve(true); setConfirm(null); }} onDeny={() => { confirm?.resolve(false); setConfirm(null); }} />
      <ErrorsModal open={errors !== null} title={errors?.title ?? ""} text={errors?.text ?? ""} loading={errorsLoading} onClose={() => setErrors(null)} onToast={toast} />

      <div className="pointer-events-none fixed bottom-10 right-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map(t => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            {toastIcon(t.kind)}<span className="flex-1">{t.text}</span>
            {t.action && <button className="mini-btn" onClick={() => { t.action?.run(); setToasts(x => x.filter(y => y.id !== t.id)); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
