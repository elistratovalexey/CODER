import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, emit } from "@tauri-apps/api/event";
import { Settings as SettingsIcon, RefreshCw, Download, X, CheckCircle2, AlertTriangle, XCircle, Info } from "lucide-react";
import ChatPane from "./components/ChatPane";
import TerminalPane from "./components/TerminalPane";
import GitHubPane from "./components/GitHubPane";
import SettingsDrawer from "./components/SettingsDrawer";
import ControlStrip from "./components/ControlStrip";
import ConfirmDialog from "./components/ConfirmDialog";
import CommitDialog from "./components/CommitDialog";
import ContextDrawer from "./components/ContextDrawer";
import { dangerReason } from "./lib/safety";
import QwenWebPane from "./components/QwenWebPane";
import { loadSettings, saveSettings, type Settings } from "./lib/settings";
import { ghLatestRelease, ghFailedStep, cmpVersion } from "./lib/api";
import type { Release, Run, Toast, ToastKind, ToastAction, ContextFile } from "./lib/types";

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
  const [splitX, setSplitX] = useState(46);
  const [splitY, setSplitY] = useState(52);
  const mainRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ axis: "x" | "y"; start: number; base: number } | null>(null);

  const toast = (kind: ToastKind, text: string, action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, kind, text, action }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), action ? 7000 : 4200);
  };

  useEffect(() => { invoke<string>("app_version").then(v => { setVersion(v); setVersionReady(true); }).catch(() => setVersionReady(true)); }, []);

  const checkUpdate = async (silent: boolean) => {
    setChecking(true);
    try {
      const rel = await ghLatestRelease(settings);
      if (cmpVersion(rel.tag_name, version) > 0) {
        setUpdate(rel);
        if (!silent) toast("success", `Доступна версия ${rel.tag_name}`);
      } else if (!silent) toast("info", `У вас актуальная версия v${version}`);
    } catch {
      if (!silent) toast("error", "Не удалось проверить обновления");
    } finally { setChecking(false); }
  };
  useEffect(() => { if (versionReady) void checkUpdate(true); /* eslint-disable-next-line */ }, [versionReady]);
  useEffect(() => { if (update && cmpVersion(update.tag_name, version) <= 0) setUpdate(null); }, [version, update]);

  useEffect(() => {
    const endDrag = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      document.body.style.cursor = "";
      void invoke("qwen_web_set_visible", { visible: true }).catch(() => {});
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

  const startDrag = (axis: "x" | "y") => (e: React.PointerEvent) => {
    dragRef.current = { axis, start: axis === "x" ? e.clientX : e.clientY, base: axis === "x" ? splitX : splitY };
    document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
    void invoke("qwen_web_set_visible", { visible: false }).catch(() => {});
  };

  const gate = (cmd: string): Promise<boolean> => {
    const reason = dangerReason(cmd);
    if (!reason) return Promise.resolve(true);
    return new Promise(resolve => setConfirm({ cmd, reason, resolve }));
  };

  const runInTerminal = async (cmd: string) => {
    if (!(await gate(cmd))) return;
    setPendingCmd({ cmd, nonce: Date.now() });
    toast("info", "Команда отправлена в терминал");
  };

  const applyPatch = async (patch: string) => {
    try {
      const res = await invoke<string>("apply_patch", { patch, cwd: settings.cwd || null });
      toast("success", res);
    } catch (e) {
      toast("error", `Патч не применён: ${String(e).slice(0, 160)}`);
    }
  };

  const addContext = async (paths: string[]) => {
    try {
      const files = await invoke<ContextFile[]>("read_files", { paths, cwd: settings.cwd || null });
      setContextFiles(files);
      toast("success", `В контексте: ${files.length} файлов`);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const diagnose = async (run: Run) => {
    toast("info", "Собираю данные о падении…");
    const step = await ghFailedStep(settings, run.id);
    setExternalPrompt({
      text: `Сборка GitHub Actions #${run.run_number} («${run.display_title}») завершилась с ошибкой на шаге: ${step}. Репозиторий ${settings.repo}. Предложи вероятные причины и команды для диагностики и исправления.`,
      nonce: Date.now()
    });
  };

  const patch = (p: Partial<Settings>) => setSettings(s => ({ ...s, ...p }));
  const save = () => { saveSettings(settings); toast("success", "Настройки сохранены"); setDrawer(false); };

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
        <span className={`led ${settings.apiKey ? "led-ok" : "led-warn"}`} title={settings.apiKey ? "Qwen подключён" : "Qwen: нет ключа"} />
        <div className="flex-1" />
        <button className="btn" onClick={() => void checkUpdate(false)} disabled={checking}>
          <RefreshCw size={14} className={checking ? "animate-spin" : ""} /> Обновление
        </button>
        <button className="btn" onClick={() => setDrawer(true)}><SettingsIcon size={14} /> Настройки</button>
      </header>

      <ControlStrip settings={settings} onChange={patch} onToast={toast} onResetLayout={() => { setSplitX(46); setSplitY(52); }} />

      {update && (
        <div className="relative z-10 flex items-center gap-3 border-b border-[var(--amber)]/40 bg-gradient-to-r from-[var(--amber)]/15 via-[var(--magenta)]/10 to-[var(--blue)]/15 px-4 py-2">
          <Download size={15} className="text-[var(--amber)]" />
          <span className="text-[12px]">Доступна <b className="font-mono">{update.tag_name}</b> — установка поверх текущей версии, данные сохраняются.</span>
          <div className="flex-1" />
          {deb && <button className="mini-btn mini-btn-run" onClick={() => void invoke("open_external", { url: deb.browser_download_url })}>.deb ({(deb.size / 1048576).toFixed(1)} MB)</button>}
          {exe && <button className="mini-btn mini-btn-run" onClick={() => void invoke("open_external", { url: exe.browser_download_url })}>.exe ({(exe.size / 1048576).toFixed(1)} MB)</button>}
          <button className="mini-btn" onClick={() => void invoke("open_external", { url: update.html_url })}>Релиз</button>
          <button className="mini-btn" onClick={() => setUpdate(null)}><X size={12} /></button>
        </div>
      )}

      <div ref={mainRef} className="relative z-10 flex min-h-0 flex-1">
        <section className="min-w-0 min-h-0 border-r border-[var(--line)] bg-[var(--surface)]/60" style={{ width: `${splitX}%` }}>
          {qwenMode === "api" ? (
            <ChatPane settings={settings} density={settings.density} onRun={(c) => void runInTerminal(c)} onToast={toast} externalPrompt={externalPrompt} onOpenWeb={() => setQwenMode("web")} onApplyPatch={(p) => void applyPatch(p)} onOpenContext={() => setContextOpen(true)} contextFiles={contextFiles} onClearContext={() => setContextFiles([])} />
          ) : (
            <QwenWebPane onToast={toast} onBack={() => setQwenMode("api")} />
          )}
        </section>
        <div className="splitter splitter-x" onPointerDown={startDrag("x")} />
        <section className="flex min-w-0 min-h-0 flex-1 flex-col">
          <div className="min-h-0 border-b border-[var(--line)] bg-[var(--surface)]/60" style={{ height: `${splitY}%` }}>
            <TerminalPane fontSize={settings.fontSize} cwd={settings.cwd} pendingCmd={pendingCmd} onToast={toast} onCwdChange={(d) => { patch({ cwd: d }); saveSettings({ ...settings, cwd: d }); }} gate={gate} onCommit={() => setCommitOpen(true)} />
          </div>
          <div className="splitter splitter-y" onPointerDown={startDrag("y")} />
          <div className="min-h-0 flex-1 bg-[var(--surface)]/60">
            <GitHubPane settings={settings} onToast={toast} onDiagnose={(r) => void diagnose(r)} />
          </div>
        </section>
      </div>

      <footer className="relative z-10 flex h-8 shrink-0 items-center gap-4 border-t border-[var(--line)] bg-[var(--surface)]/80 px-4 text-[10px] font-mono text-[var(--muted)]">
        <span>cwd: {settings.cwd || "~"}</span>
        <span>model: {settings.customModel || settings.model}</span>
        <span>repo: {settings.repo}</span>
        <span className="flex-1" />
        <span>poll: {settings.pollSec}s</span>
      </footer>

      <SettingsDrawer open={drawer} settings={settings} onChange={patch} onClose={() => setDrawer(false)} onSave={save} />
      <ContextDrawer open={contextOpen} cwd={settings.cwd} onClose={() => setContextOpen(false)} onToast={toast} onAdd={(p) => void addContext(p)} />
      <CommitDialog open={commitOpen} cwd={settings.cwd} onClose={() => setCommitOpen(false)} onToast={toast} onDone={() => void emit("ci://refresh")} />
      <ConfirmDialog cmd={confirm?.cmd ?? null} reason={confirm?.reason ?? ""} onAllow={() => { confirm?.resolve(true); setConfirm(null); }} onDeny={() => { confirm?.resolve(false); setConfirm(null); }} />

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
