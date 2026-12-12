import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GitCommit, X } from "lucide-react";
import type { ToastFn } from "../lib/types";

interface Props {
  open: boolean;
  cwd: string;
  onClose: () => void;
  onToast: ToastFn;
  onDone: () => void;
}

export default function CommitDialog({ open, cwd, onClose, onToast, onDone }: Props) {
  const [msg, setMsg] = useState("feat: update via UniversalCoder");
  const [addAll, setAddAll] = useState(true);
  const [busy, setBusy] = useState(false);
  if (!open) return null;

  const submit = async () => {
    if (!msg.trim()) { onToast("warn", "Введите сообщение коммита"); return; }
    setBusy(true);
    try {
      const res = await invoke<string>("git_commit_push", { message: msg, addAll, cwd: cwd || null });
      onToast("success", res);
      onDone();
      onClose();
    } catch (e) {
      onToast("error", String(e));
    } finally { setBusy(false); }
  };

  return (
    <>
      <div className="modal-scrim" onClick={onClose} />
      <div className="modal">
        <div className="modal-head">
          <span className="flex items-center gap-2 font-bold text-[var(--text)]"><GitCommit size={16} className="text-[var(--green)]" /> Коммит и пуш</span>
          <button className="mini-btn" onClick={onClose}><X size={13} /></button>
        </div>
        <div className="modal-body space-y-3">
          <label className="block space-y-1">
            <span className="lbl">Сообщение коммита (feat/fix/BREAKING управляют версией)</span>
            <input className="field font-mono" value={msg} onChange={e => setMsg(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-[12px] text-[var(--muted)] cursor-pointer">
            <input type="checkbox" className="file-check" checked={addAll} onChange={e => setAddAll(e.target.checked)} />
            включить все изменения (git add -A)
          </label>
          <div className="text-[10px] font-mono text-[var(--muted)]">папка: {cwd || "~"} · вывод появится в терминале, CI обновится автоматически</div>
        </div>
        <div className="modal-foot">
          <button className="btn flex-1" onClick={onClose}>Отмена</button>
          <button className="btn btn-primary flex-1" disabled={busy} onClick={() => void submit()}>
            <GitCommit size={14} /> {busy ? "Отправляю…" : "Коммит и пуш"}
          </button>
        </div>
      </div>
    </>
  );
}
