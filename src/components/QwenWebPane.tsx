import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Globe, RefreshCw, ExternalLink, MessageSquare, LogIn, KeyRound, AlertTriangle, Image as ImageIcon } from "lucide-react";
import type { ToastFn } from "../lib/types";

interface Props {
  onToast: ToastFn;
  onBack: () => void;
}

export default function QwenWebPane({ onToast, onBack }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const [cookie, setCookie] = useState("");
  const [applying, setApplying] = useState(false);
  const [showCookie, setShowCookie] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const rect = () => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const sync = () => {
      const r = rect();
      if (r.w <= 40 || r.h <= 40) return;
      const l = lastRef.current;
      if (l && Math.abs(l.x - r.x) < 0.5 && Math.abs(l.y - r.y) < 0.5 && Math.abs(l.w - r.w) < 0.5 && Math.abs(l.h - r.h) < 0.5) return;
      lastRef.current = r;
      void invoke("qwen_web_bounds", r).catch(() => {});
    };
    const initial = rect();
    lastRef.current = initial;
    invoke("qwen_web_open", initial).catch(e => onToast("error", "Не удалось открыть chat.qwen.ai: " + e));
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    const un = listen("win://sync", sync);
    const unErr = listen<string>("qwenweb://load-error", e => setLoadError(e.payload));
    const unOk = listen("qwenweb://load-ok", () => setLoadError(null));
    const unLogin = listen("qwenweb://login-done", () => {
      void invoke("qwen_login_close").catch(() => {});
      window.setTimeout(() => {
        const r = rect();
        void invoke("qwen_web_close").catch(() => {})
          .then(() => invoke("qwen_web_open", r).catch(() => {}))
          .then(() => onToast("success", "Сессия Qwen подключена к встроенной панели и сохранена в профиле приложения"));
      }, 600);
    });
    return () => {
      ro.disconnect();
      void un.then(f => f());
      void unErr.then(f => f());
      void unOk.then(f => f());
      void unLogin.then(f => f());
      void invoke("qwen_web_close").catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applySession = async () => {
    if (!cookie.trim()) { onToast("warn", "Вставьте заголовок Cookie из браузера"); return; }
    setApplying(true);
    try {
      const n = await invoke<number>("qwen_web_cookies", { header: cookie });
      onToast("success", "Сессия перенесена: " + n + " cookies");
      setCookie("");
      setShowCookie(false);
    } catch (e) {
      onToast("error", String(e));
    } finally { setApplying(false); }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pane-head">
        <span className="flex items-center gap-2"><Globe size={15} className="text-[var(--cyan)]" /> chat.qwen.ai — проекты</span>
        <div className="flex items-center gap-1.5">
          <button className="mini-btn mini-btn-run" title="Откроется отдельное окно входа Google; после входа нажмите зелёную кнопку в нём" onClick={() => void invoke("qwen_login_open").catch(e => onToast("error", String(e)))}>
            <LogIn size={11} /> Войти через Google
          </button>
          <button className="mini-btn" onClick={onBack}><MessageSquare size={11} /> API-чат</button>
          <button className="mini-btn" title="Вставить скриншот из буфера в чат (Ctrl+V тоже работает)" onClick={() => void invoke("qwen_paste_clipboard").catch(() => {})}><ImageIcon size={11} /></button>
          <button className="mini-btn" onClick={() => void invoke("qwen_web_reload").catch(() => {})}><RefreshCw size={11} /></button>
          <button className="mini-btn" title="Cookie-метод (резервный)" onClick={() => setShowCookie(v => !v)}><KeyRound size={11} /></button>
          <button className="mini-btn" onClick={() => void invoke("open_external", { url: "https://chat.qwen.ai/" })}><ExternalLink size={11} /></button>
        </div>
      </div>

      <div ref={boxRef} className="flex-1 min-h-0 bg-[#0a0f1c]" />

      <div className="border-t border-[var(--line)] bg-[var(--surface)] px-3 py-2 space-y-1.5">
        {loadError && (
          <div className="flex items-center gap-2 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-2 py-1">
            <AlertTriangle size={12} className="text-[var(--red)]" />
            <span className="flex-1 text-[10px] font-mono text-[var(--red)]">Загрузка прервана: {loadError}</span>
            <button className="mini-btn" onClick={() => void invoke("qwen_web_reload").catch(() => {})}><RefreshCw size={11} /> Повторить</button>
          </div>
        )}
        {showCookie && (
          <div className="flex gap-2">
            <input
              className="field field-xs flex-1 font-mono"
              type="password"
              value={cookie}
              onChange={e => setCookie(e.target.value)}
              placeholder="Cookie: session=…; token=… (из DevTools браузера)"
            />
            <button className="btn btn-primary" disabled={applying} onClick={() => void applySession()}>
              <KeyRound size={13} /> {applying ? "Переношу…" : "Перенести сессию"}
            </button>
          </div>
        )}
        <div className="text-[10px] font-mono text-[var(--muted)] leading-relaxed">
          Вход: «Войти через Google» → отдельное окно → после входа зелёная кнопка «Вход завершён». Сессия хранится в профиле приложения и переживает переустановки. Выделенный код в чате → «▶ В терминал».
        </div>
      </div>
    </div>
  );
}
