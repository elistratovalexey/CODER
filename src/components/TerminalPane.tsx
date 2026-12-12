import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Terminal as TermIcon, Square, Eraser, CornerDownLeft, Copy, FolderOpen, ClipboardPaste, Play, GitCommit, FlaskConical } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import "@xterm/xterm/css/xterm.css";
import type { ToastFn } from "../lib/types";
import { copyText } from "../lib/clipboard";

interface Props {
  fontSize: number;
  cwd: string;
  pendingCmd: { cmd: string; nonce: number } | null;
  onToast: ToastFn;
  onCwdChange: (dir: string) => void;
  gate: (cmd: string) => Promise<boolean>;
  onCommit: () => void;
  onTests: () => void;
}

export default function TerminalPane({ fontSize, cwd, pendingCmd, onToast, onCwdChange, gate, onCommit, onTests }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [line, setLine] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!boxRef.current) return;
    const term = new Terminal({
      theme: { background: "#0a0f1c", foreground: "#dce7ff", cursor: "#22d3ee", selectionBackground: "#2b3f6b" },
      fontSize, fontFamily: "'JetBrains Mono', ui-monospace, monospace", cursorBlink: true, convertEol: true,
      rightClickSelectsWord: true
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(boxRef.current);
    requestAnimationFrame(() => fit.fit());
    term.writeln("\x1b[1;36m╭─ UniversalCoder Terminal ─╮\x1b[0m");
    term.writeln("\x1b[2mПКМ — меню вставки · Enter — выполнить · Shift+Enter — перенос строки\x1b[0m");
    termRef.current = term; fitRef.current = fit;

    const ro = new ResizeObserver(() => fit.fit());
    ro.observe(boxRef.current);

    const unOut = listen<{ id: number; stream: string; line: string }>("term://out", e => {
      const t = termRef.current; if (!t) return;
      t.writeln(e.payload.stream === "stderr" ? `\x1b[31m${e.payload.line}\x1b[0m` : e.payload.line);
    });
    const unExit = listen<{ id: number; code: number | null }>("term://exit", e => {
      const t = termRef.current; if (!t) return;
      const c = e.payload.code;
      t.writeln(c === 0 ? `\x1b[32m[exit 0]\x1b[0m` : `\x1b[31m[exit ${c ?? "?"}]\x1b[0m`);
      setActiveId(a => (a === e.payload.id ? null : a));
    });

    return () => { ro.disconnect(); void unOut.then(f => f()); void unExit.then(f => f()); term.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = termRef.current; if (!t) return;
    t.options.fontSize = fontSize;
    fitRef.current?.fit();
  }, [fontSize]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  const run = async (cmd: string) => {
    const t = termRef.current; if (!t || !cmd.trim()) return;
    if (!(await gate(cmd))) return;
    const lines = cmd.split("\n");
    const preview = lines.length > 1 ? `${lines[0]} … (+${lines.length - 1} строк)` : cmd;
    t.writeln(`\x1b[1;33m$ ${preview}\x1b[0m`);
    try {
      const id = await invoke<number>("run_command", { cmd, cwd: cwd || null });
      setActiveId(id);
      setHistory(h => [...h, cmd]);
      setHistIdx(-1);
    } catch (e) {
      t.writeln(`\x1b[31mОшибка запуска: ${e}\x1b[0m`);
      onToast("error", "Не удалось запустить команду");
    }
  };

  useEffect(() => {
    if (pendingCmd) void run(pendingCmd.cmd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCmd?.nonce]);

  const stop = async () => {
    if (activeId === null) return;
    try { await invoke("term_kill", { id: activeId }); onToast("warn", "Процесс остановлен"); }
    catch { onToast("error", "Не удалось остановить процесс"); }
  };

  const readClip = async (): Promise<string> => {
    try { const t = await readText(); if (t) return t; } catch { /* next */ }
    try { const t = await navigator.clipboard.readText(); if (t) return t; } catch { /* next */ }
    try { return await invoke<string>("clipboard_read_fallback"); } catch { return ""; }
  };

  const writeClip = async (text: string): Promise<boolean> => {
    try { await writeText(text); return true; } catch { return copyText(text); }
  };

  const appendClip = async () => {
    const t = await readClip();
    if (!t) { onToast("warn", "Буфер обмена пуст"); return; }
    setLine(l => (l && !l.endsWith("\n") ? l + "\n" : l) + t);
    inputRef.current?.focus();
  };

  const pasteRun = async () => {
    const t = (await readClip()).trim();
    if (!t) { onToast("warn", "Буфер обмена пуст"); return; }
    setLine("");
    await run(t);
  };

  const copySel = async () => {
    const s = termRef.current?.getSelection() ?? "";
    if (!s) { onToast("warn", "Нет выделения в терминале"); return; }
    onToast((await writeClip(s)) ? "success" : "error", "Выделение скопировано");
  };

  const copyLog = async () => {
    const t = termRef.current; if (!t) return;
    const buf = t.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buf.length; i++) lines.push(buf.getLine(i)?.translateToString(true) ?? "");
    onToast((await writeClip(lines.join("\n").replace(/\n+$/, ""))) ? "success" : "error", "Лог терминала скопирован");
  };

  const pickDir = async () => {
    const dir = await open({ directory: true, multiple: false, title: "Рабочая папка терминала" });
    if (typeof dir === "string") { onCwdChange(dir); onToast("success", `Рабочая папка: ${dir}`); }
  };

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setMenu({
      x: Math.min(e.clientX, window.innerWidth - 240),
      y: Math.min(e.clientY, window.innerHeight - 220)
    });
  };

  const onBoxPaste = (e: React.ClipboardEvent) => {
    const t = e.clipboardData.getData("text");
    if (!t) return;
    e.preventDefault();
    setLine(l => (l && !l.endsWith("\n") ? l + "\n" : l) + t);
    inputRef.current?.focus();
  };

  const rows = Math.min(6, Math.max(1, line.split("\n").length));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pane-head">
        <span className="flex items-center gap-2"><TermIcon size={15} className="text-[var(--green)]" /> Terminal</span>
        <div className="flex items-center gap-1.5">
          {activeId !== null && (
            <button className="mini-btn mini-btn-stop" onClick={() => void stop()}><Square size={11} /> Стоп</button>
          )}
          <button className="mini-btn" onClick={onTests}><FlaskConical size={11} /> Тесты</button>
          <button className="mini-btn mini-btn-run" onClick={onCommit}><GitCommit size={11} /> Коммит+пуш</button>
          <button className="mini-btn" onClick={() => void pickDir()}><FolderOpen size={11} /> Папка</button>
          <button className="mini-btn" onClick={() => void copyLog()}><Copy size={11} /> Лог</button>
          <button className="mini-btn" onClick={() => termRef.current?.clear()}><Eraser size={11} /> Очистить</button>
          <span className="text-[10px] font-mono text-[var(--muted)] truncate max-w-[220px]">{cwd || "~"}</span>
        </div>
      </div>

      <div
        ref={boxRef}
        className="flex-1 min-h-0 bg-[#0a0f1c] px-2 py-1"
        onContextMenu={openMenu}
        onPaste={onBoxPaste}
        onAuxClick={e => { if (e.button === 1) { e.preventDefault(); void appendClip(); } }}
      />

      <div className="flex items-start gap-2 border-t border-[var(--line)] bg-[var(--surface)] px-3 py-2" onContextMenu={openMenu}>
        <span className="font-mono text-[var(--green)] text-[13px] leading-5">$</span>
        <textarea
          ref={inputRef}
          rows={rows}
          className="term-input flex-1"
          value={line}
          onChange={e => setLine(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void run(line); setLine(""); }
            else if (e.ctrlKey && e.key === "ArrowUp") { e.preventDefault(); const i = histIdx < 0 ? history.length - 1 : Math.max(0, histIdx - 1); if (history[i]) { setHistIdx(i); setLine(history[i]); } }
            else if (e.ctrlKey && e.key === "ArrowDown") { e.preventDefault(); if (histIdx >= 0) { const i = histIdx + 1; if (i >= history.length) { setHistIdx(-1); setLine(""); } else { setHistIdx(i); setLine(history[i]); } } }
          }}
          placeholder="введите команду или вставьте скрипт (ПКМ → вставить)… Enter — выполнить, Shift+Enter — перенос, Ctrl+↑/↓ — история"
        />
        <button className="mini-btn mini-btn-run self-end" onClick={() => { void run(line); setLine(""); }}><CornerDownLeft size={11} /></button>
      </div>

      {menu && (
        <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} onPointerDown={e => e.stopPropagation()}>
          <button className="ctx-item" onClick={() => { setMenu(null); void appendClip(); }}><ClipboardPaste size={12} /> Вставить в строку</button>
          <button className="ctx-item ctx-run" onClick={() => { setMenu(null); void pasteRun(); }}><Play size={12} /> Вставить и выполнить</button>
          <button className="ctx-item" onClick={() => { setMenu(null); void copySel(); }}><Copy size={12} /> Копировать выделение</button>
          <div className="ctx-sep" />
          <button className="ctx-item" onClick={() => { setMenu(null); termRef.current?.clear(); }}><Eraser size={12} /> Очистить терминал</button>
          {activeId !== null && (
            <button className="ctx-item ctx-stop" onClick={() => { setMenu(null); void stop(); }}><Square size={12} /> Остановить процесс</button>
          )}
        </div>
      )}
    </div>
  );
}
