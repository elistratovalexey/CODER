import { FileDiff, X, CheckCircle2 } from "lucide-react";

interface Props {
  patch: string | null;
  onApply: () => void;
  onClose: () => void;
}

export default function DiffPreview({ patch, onApply, onClose }: Props) {
  if (patch === null) return null;
  const lines = patch.split(String.fromCharCode(10));
  return (
    <>
      <div className="modal-scrim" onClick={onClose} />
      <div className="modal" style={{ width: "min(760px, 94vw)" }}>
        <div className="modal-head">
          <span className="flex items-center gap-2 font-bold text-[var(--text)]"><FileDiff size={16} className="text-[var(--cyan)]" /> Превью патча · {lines.length} строк</span>
          <button className="mini-btn" onClick={onClose}><X size={13} /></button>
        </div>
        <div className="modal-body">
          <pre className="diff-pre">
            {lines.map((l, i) => (
              <div key={i} className={l.startsWith("+") ? "diff-add" : l.startsWith("-") ? "diff-del" : l.startsWith("@@") ? "diff-hunk" : l.startsWith("diff --git") ? "diff-file" : ""}>{l || " "}</div>
            ))}
          </pre>
        </div>
        <div className="modal-foot">
          <button className="btn flex-1" onClick={onClose}><X size={14} /> Отклонить</button>
          <button className="btn btn-primary flex-1" onClick={onApply}><CheckCircle2 size={14} /> Применить патч</button>
        </div>
      </div>
    </>
  );
}
