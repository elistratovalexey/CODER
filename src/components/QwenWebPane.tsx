import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Globe, RefreshCw, ExternalLink, MessageSquare } from "lucide-react";
import type { ToastFn } from "../lib/types";

interface Props {
  onToast: ToastFn;
  onBack: () => void;
}

export default function QwenWebPane({ onToast, onBack }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const rect = () => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const b = rect();
    invoke("qwen_web_open", b).catch(e => onToast("error", `Не удалось открыть chat.qwen.ai: ${e}`));
    const ro = new ResizeObserver(() => {
      const r = rect();
      if (r.w > 40 && r.h > 40) void invoke("qwen_web_bounds", r).catch(() => {});
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      void invoke("qwen_web_close").catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pane-head">
        <span className="flex items-center gap-2"><Globe size={15} className="text-[var(--cyan)]" /> chat.qwen.ai — проекты</span>
        <div className="flex items-center gap-1.5">
          <button className="mini-btn" onClick={onBack}><MessageSquare size={11} /> API-чат</button>
          <button className="mini-btn" onClick={() => void invoke("qwen_web_reload").catch(() => {})}><RefreshCw size={11} /></button>
          <button className="mini-btn" onClick={() => void invoke("open_external", { url: "https://chat.qwen.ai/" })}><ExternalLink size={11} /></button>
        </div>
      </div>
      <div ref={boxRef} className="flex-1 min-h-0 bg-[#0a0f1c]" />
      <div className="border-t border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[10px] font-mono text-[var(--muted)]">
        Выделите код в чате → кнопка «▶ В терминал» слева внизу, либо ▶ на блоке кода. Вход и проекты — как в веб-версии.
      </div>
    </div>
  );
}
