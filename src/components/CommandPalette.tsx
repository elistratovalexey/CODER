import { useEffect, useState } from "react";
import { Command, Search } from "lucide-react";

export interface PaletteAction { id: string; label: string; hint?: string; run: () => void; }

interface Props {
  open: boolean;
  onClose: () => void;
  actions: PaletteAction[];
}

export default function CommandPalette({ open, onClose, actions }: Props) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  useEffect(() => { if (open) { setQ(""); setActive(0); } }, [open]);
  if (!open) return null;
  const filtered = actions.filter(a => !q.trim() || a.label.toLowerCase().includes(q.trim().toLowerCase()));
  const pick = (a: PaletteAction) => { onClose(); a.run(); };
  return (
    <>
      <div className="modal-scrim" onClick={onClose} />
      <div className="palette">
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-3 py-2">
          <Search size={14} className="text-[var(--cyan)]" />
          <input
            autoFocus
            className="flex-1 bg-transparent text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
            value={q}
            onChange={e => { setQ(e.target.value); setActive(0); }}
            onKeyDown={e => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(filtered.length - 1, a + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); if (filtered[active]) pick(filtered[active]); }
              else if (e.key === "Escape") onClose();
            }}
            placeholder="Команда или действие… (Ctrl+K)"
          />
          <Command size={14} className="text-[var(--muted)]" />
        </div>
        <div className="max-h-72 overflow-y-auto p-1">
          {filtered.length === 0 && <div className="px-3 py-2 text-[12px] text-[var(--muted)]">Ничего не найдено</div>}
          {filtered.map((a, i) => (
            <button key={a.id} className={`palette-item ${i === active ? "palette-active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => pick(a)}>
              <span className="flex-1 text-left text-[12px] text-[var(--text)]">{a.label}</span>
              {a.hint && <span className="text-[9px] font-mono text-[var(--muted)]">{a.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
