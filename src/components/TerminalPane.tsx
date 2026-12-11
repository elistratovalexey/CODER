import { useEffect, useRef, useState } from "react";
import { Terminal } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Terminal as TermIcon, Square, Eraser, CornerDownLeft, Copy, FolderOpen } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import "xterm/css/xterm.css";
import type { ToastFn } from "../lib/types";
import { copyText } from "../lib/clipboard";

interface Props {
  fontSize: number;
  cwd: string;
  pendingCmd: { cmd: string; nonce: number } | null;
  onToast: ToastFn;
  onCwdChange: (dir: string) => void;
}

export default function TerminalPane({ fontSize, cwd, pendingCmd, onToast, onCwdChange }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [line, setLine] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);

  useEffect(() => {
    if (!boxRef.current) return;
    const term = new Terminal({
      theme: { background: "#0a0f1c", foreground: "#dce7ff", cursor: "#22d3ee", selectionBackground: "#2b3f6b" },
      fontSize, fontFamily: "'JetBrains Mono', ui-monospace, monospace", cursorBlink: true, convertEol: true
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(boxRef.current);
    requestAnimationFrame(() => fit.fit());
    term.writeln("\x1b[1;36m╭─ UniversalCoder Terminal ─╮\x1b[0m");
    term.writeln("\x1b[2mВведите команду ниже или нажмите ▶ в чате\x1b[0m");
    term.write("\x1b[1;32m$\x1b[0m ");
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
      t.write("\x1b[1;32m$\x1b[0m ");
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

  const run = async (cmd: string) => {
    const t = termRef.current; if (!t || !cmd.trim()) return;
    t.writeln(`\x1b[1;33m$ ${cmd}\x1b[0m`);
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

  const pickDir = async () => {
    const dir = await open({ directory: true, multiple: false, title: "Рабочая папка терминала" });
    if (typeof dir === "string") { onCwdChange(dir); onToast("success", `Рабочая папка: ${dir}`); }
  };

  const copyLog = async () => {
    const t = termRef.current; if (!t) return;
    const buf = t.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buf.length; i++) lines.push(buf.getLine(i)?.translateToString(true) ?? "");
    onToast((await copyText(lines.join("\n").replace(/\n+$/, ""))) ? "success" : "error", "Лог терминала скопирован");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pane-head">
        <span className="flex items-center gap-2"><TermIcon size={15} className="text-[var(--green)]" /> Terminal</span>
        <div className="flex items-center gap-1.5">
          {activeId !== null && (
            <button className="mini-btn mini-btn-stop" onClick={() => void stop()}><Square size={11} /> Стоп</button>
          )}
          <button className="mini-btn" onClick={() => void pickDir()}><FolderOpen size={11} /> Папка</button>
          <button className="mini-btn" onClick={() => void copyLog()}><Copy size={11} /> Лог</button>
          <button className="mini-btn" onClick={() => termRef.current?.clear()}><Eraser size={11} /> Очистить</button>
          <span className="text-[10px] font-mono text-[var(--muted)] truncate max-w-[220px]">{cwd || "~"}</span>
        </div>
      </div>
      <div ref={boxRef} className="flex-1 min-h-0 bg-[#0a0f1c] px-2 py-1" />
      <div className="flex items-center gap-2 border-t border-[var(--line)] bg-[var(--surface)] px-3 py-2">
        <span className="font-mono text-[var(--green)] text-[13px]">$</span>
        <input
          className="flex-1 bg-transparent font-mono text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
          value={line}
          onChange={e => setLine(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter") { void run(line); setLine(""); }
            else if (e.key === "ArrowUp") { e.preventDefault(); const i = histIdx < 0 ? history.length - 1 : Math.max(0, histIdx - 1); if (history[i]) { setHistIdx(i); setLine(history[i]); } }
            else if (e.key === "ArrowDown") { e.preventDefault(); if (histIdx >= 0) { const i = histIdx + 1; if (i >= history.length) { setHistIdx(-1); setLine(""); } else { setHistIdx(i); setLine(history[i]); } } }
          }}
          placeholder="введите команду и нажмите Enter… (↑/↓ — история)"
        />
        <button className="mini-btn mini-btn-run" onClick={() => { void run(line); setLine(""); }}><CornerDownLeft size={11} /></button>
      </div>
    </div>
  );
}
