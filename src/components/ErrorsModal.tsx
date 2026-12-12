import { useEffect } from "react";
import { X, Copy, FileWarning, Loader2 } from "lucide-react";
import { copyText } from "../lib/clipboard";
import type { ToastFn } from "../lib/types";

interface Props {
  open: boolean;
  title: string;
  text: string;
  loading: boolean;
  onClose: () => void;
  onToast: ToastFn;
}

export default function ErrorsModal({ open, title, text, loading, onClose, onToast }: Props) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      <div className="modal-scrim" onClick={onClose} />
      <div className="modal modal-wide">
        <div className="modal-head">
          <span className="flex items-center gap-2 font-bold text-[var(--red)]"><FileWarning size={16} /> Ошибки сборки · {title}</span>
          <button className="mini-btn" onClick={onClose}><X size={13} /></button>
        </div>
        <div className="modal-body">
          {loading ? (
            <div className="flex items-center gap-2 text-[12px] text-[var(--muted)]"><Loader2 size={14} className="animate-spin" /> Собираю логи и аннотации с GitHub…</div>
          ) : (
            <pre className="cmd-pre errors-pre">{text || "Пусто"}</pre>
          )}
        </div>
        <div className="modal-foot">
          <button
            className="btn flex-1"
            disabled={loading || !text}
            onClick={() => void copyText(text).then(ok => onToast(ok ? "success" : "error", ok ? "Все ошибки скопированы" : "Не удалось скопировать"))}
          ><Copy size={14} /> Все скопировать</button>
          <button className="btn btn-primary flex-1" onClick={onClose}><X size={14} /> Закрыть</button>
        </div>
      </div>
    </>
  );
}
