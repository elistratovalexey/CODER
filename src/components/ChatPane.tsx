import { useEffect, useRef, useState } from "react";
import { Send, Play, Copy, Sparkles, Loader2 } from "lucide-react";
import type { Settings } from "../lib/settings";
import type { ChatMsg, ToastKind } from "../lib/types";
import { qwenChat } from "../lib/api";

interface Props {
  settings: Settings;
  onRun: (cmd: string) => void;
  onToast: (kind: ToastKind, text: string) => void;
  externalPrompt: { text: string; nonce: number } | null;
}

const WELCOME = `Привет! Я **UniversalCoder AI** — твой пульт разработки.

Слева я пишу код и команды, справа сверху они исполняются в живом терминале, справа снизу — статус сборок GitHub Actions.

Попробуй прямо сейчас — выполни безопасную команду:
\`\`\`bash
git status
\`\`\`
Или спроси меня: «покажи последние коммиты».`;

function parseContent(content: string) {
  const parts: { type: "text" | "code"; lang: string; body: string }[] = [];
  const re = /```([a-zA-Z0-9+-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (m.index > last) parts.push({ type: "text", lang: "", body: content.slice(last, m.index) });
    parts.push({ type: "code", lang: m[1] || "sh", body: m[2].replace(/\n$/, "") });
    last = m.index + m[0].length;
  }
  if (last < content.length) parts.push({ type: "text", lang: "", body: content.slice(last) });
  return parts;
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fallback below */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy"); document.body.removeChild(ta); return ok;
  } catch { return false; }
}

export default function ChatPane({ settings, onRun, onToast, externalPrompt }: Props) {
  const [messages, setMessages] = useState<ChatMsg[]>([{ role: "assistant", content: WELCOME }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef(messages);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages, busy]);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    if (!settings.apiKey) {
      onToast("warn", "Добавьте Qwen API-ключ в настройках (шестерёнка сверху)");
      setMessages(p => [...p, { role: "user", content: text }, { role: "assistant", content: "⚠️ API-ключ не задан. Откройте настройки (⚙️ в шапке) и вставьте ключ DashScope." }]);
      return;
    }
    const user: ChatMsg = { role: "user", content: text };
    setMessages(p => [...p, user]);
    setBusy(true);
    try {
      const sys: ChatMsg = {
        role: "system",
        content: `Ты UniversalCoder AI — помощник разработчика. ОС пользователя: ${navigator.platform}. Репозиторий: ${settings.repo}. Рабочая папка терминала: ${settings.cwd || "домашняя"}. Отвечай по-русски, кратко и по делу. Команды оформляй в блоки \`\`\`bash (Linux) или \`\`\`powershell (Windows), по одной команде на блок, чтобы их можно было выполнить кнопкой.`
      };
      const reply = await qwenChat(settings, [sys, ...messagesRef.current, user]);
      setMessages(p => [...p, { role: "assistant", content: reply || "(пустой ответ)" }]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setMessages(p => [...p, { role: "assistant", content: `⚠️ Ошибка запроса: ${msg}` }]);
      onToast("error", "Qwen: ошибка запроса");
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (externalPrompt) void send(externalPrompt.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPrompt?.nonce]);

  const chips = ["git status", "git log --oneline -5", "ls -la"];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pane-head">
        <span className="flex items-center gap-2"><Sparkles size={15} className="text-[var(--magenta)]" /> Qwen Assistant</span>
        <span className="text-[11px] text-[var(--muted)] font-mono">{settings.model}</span>
      </div>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4">
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role === "user" ? "msg-user" : "msg-ai"}`}>
            {parseContent(m.content).map((p, pi) =>
              p.type === "text" ? (
                <div key={pi} className="whitespace-pre-wrap text-[13px] leading-relaxed">{p.body}</div>
              ) : (
                <div key={pi} className="code-card">
                  <div className="code-card-head">
                    <span className="font-mono text-[10px] uppercase tracking-widest text-[var(--cyan)]">{p.lang}</span>
                    <div className="flex gap-1.5">
                      <button className="mini-btn" onClick={async () => onToast((await copyText(p.body)) ? "success" : "error", "Скопировано в буфер")}>
                        <Copy size={11} /> Копировать
                      </button>
                      <button className="mini-btn mini-btn-run" onClick={() => onRun(p.body)}>
                        <Play size={11} /> В терминал
                      </button>
                    </div>
                  </div>
                  <pre className="code-card-body">{p.body}</pre>
                </div>
              )
            )}
          </div>
        ))}
        {busy && (
          <div className="msg msg-ai flex items-center gap-2 text-[var(--muted)] text-[12px]">
            <Loader2 size={14} className="animate-spin text-[var(--cyan)]" /> Qwen думает
            <span className="typing"><i /><i /><i /></span>
          </div>
        )}
      </div>

      <div className="border-t border-[var(--line)] p-3 space-y-2">
        <div className="flex gap-1.5 flex-wrap">
          {chips.map(c => (
            <button key={c} className="chip" onClick={() => onRun(c)}><Play size={10} /> {c}</button>
          ))}
        </div>
        <div className="flex gap-2">
          <textarea
            rows={2}
            className="field flex-1 resize-none font-mono text-[13px]"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); setInput(""); } }}
            placeholder="Спросите Qwen или попросите команду… (Enter — отправить)"
          />
          <button className="btn btn-primary self-end" disabled={busy} onClick={() => { void send(input); setInput(""); }}>
            <Send size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
