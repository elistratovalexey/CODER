import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Files, X, Search, CheckSquare, Square } from "lucide-react";
import type { ToastFn } from "../lib/types";

interface Props {
  open: boolean;
  cwd: string;
  onClose: () => void;
  onToast: ToastFn;
  onAdd: (paths: string[]) => void;
}

export default function ContextDrawer({ open, cwd, onClose, onToast, onAdd }: Props) {
  const [files, setFiles] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    invoke<string[]>("list_files", { cwd: cwd || null })
      .then(f => { setFiles(f); setSel([]); })
      .catch(e => onToast("error", String(e)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cwd]);

  if (!open) return null;
  const filtered = files.filter(f => !q.trim() || f.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (f: string) => setSel(s => s.includes(f) ? s.filter(x => x !== f) : [...s, f]);

  return (
    <>
      <div className="scrim scrim-open" onClick={onClose} />
      <aside className="drawer drawer-open" style={{ width: 420 }}>
        <div className="flex items-center justify-between border-b border-[var(--line)] p-4">
          <span className="flex items-center gap-2 font-bold text-[var(--text)]"><Files size={16} className="text-[var(--cyan)]" /> Контекст проекта</span>
          <button className="mini-btn" onClick={onClose}><X size={13} /></button>
        </div>
        <div className="filterbar">
          <div className="relative flex-1">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input className="field field-xs pl-7" placeholder="поиск файла…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <button className="mini-btn" onClick={() => setSel(filtered)}><CheckSquare size={11} /> все</button>
          <button className="mini-btn" onClick={() => setSel([])}><Square size={11} /> снять</button>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {loading && <div className="text-[12px] text-[var(--muted)] p-2">Читаю репозиторий…</div>}
          {!loading && filtered.length === 0 && <div className="text-[12px] text-[var(--muted)] p-2">Файлы не найдены.</div>}
          {filtered.map(f => (
            <label key={f} className="file-row">
              <input type="checkbox" className="file-check" checked={sel.includes(f)} onChange={() => toggle(f)} />
              <span className="flex-1 truncate font-mono text-[11px] text-[var(--text)]">{f}</span>
            </label>
          ))}
        </div>
        <div className="flex items-center gap-2 border-t border-[var(--line)] p-4">
          <span className="text-[11px] font-mono text-[var(--muted)] flex-1">выбрано: {sel.length}</span>
          <button className="btn btn-primary" disabled={sel.length === 0} onClick={() => { onAdd(sel); onClose(); }}>
            <Files size={14} /> Добавить в контекст
          </button>
        </div>
      </aside>
    </>
  );
}
