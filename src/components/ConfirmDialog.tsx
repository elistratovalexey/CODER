import { AlertTriangle, Play, X } from "lucide-react";

interface Props {
  cmd: string | null;
  reason: string;
  onAllow: () => void;
  onDeny: () => void;
}

export default function ConfirmDialog({ cmd, reason, onAllow, onDeny }: Props) {
  if (cmd === null) return null;
  return (
    <>
      <div className="modal-scrim" onClick={onDeny} />
      <div className="modal">
        <div className="modal-head">
          <span className="flex items-center gap-2 font-bold text-[var(--amber)]"><AlertTriangle size={16} /> Подтверждение команды</span>
          <button className="mini-btn" onClick={onDeny}><X size={13} /></button>
        </div>
        <div className="modal-body space-y-3">
          <div className="text-[12px] text-[var(--muted)]">Причина проверки: <b className="text-[var(--amber)]">{reason}</b>. Команда будет выполнена в рабочей папке терминала.</div>
          <pre className="cmd-pre">{cmd}</pre>
        </div>
        <div className="modal-foot">
          <button className="btn flex-1" onClick={onDeny}><X size={14} /> Отмена</button>
          <button className="btn btn-danger flex-1" onClick={onAllow}><Play size={14} /> Выполнить</button>
        </div>
      </div>
    </>
  );
}
