import { useEffect, useRef, useState } from "react";
import { Send, Play, Copy, Sparkles, Loader2, Trash2, FileDown, Globe, Files, FileDiff, X } from "lucide-react";
import { effectiveModel, type Settings } from "../lib/settings";
import type { ChatMsg, ToastFn, ContextFile } from "../lib/types";
import { qwenChat } from "../lib/api";
import { copyText } from "../lib/clipboard";

interface Props {
  settings: Settings;
  density: Settings["density"];
  onRun: (cmd: string) => void;
  onToast: ToastFn;
  externalPrompt: { text: string; nonce: number } | null;
  onOpenWeb: () => void;
  onApplyPatch: (patch: string) => void;
  onOpenContext: () => void;
  contextFiles: ContextFile[];
  onClearContext: () => void;
  note: { text: string; nonce: number } | null;
}

const WELCOME = `Привет! Я **UniversalCoder AI** — твой пульт разработки.

Слева я пишу код и команды, справа сверху они исполняются в живом терминале, справа снизу — статус сборок GitHub Actions с поиском, фильтром и разбором падений.

Попробуй прямо сейчас — выполни безопасную команду:
\`\`\`bash
git status
\`\`\`
Или спроси: «покажи последние коммиты». История чата сохраняется между запусками.`;

const chatKey = (repo: string) => "uc-chat-v1:" + repo;

function loadChat(key: string): ChatMsg[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const arr = JSON.parse(raw) as ChatMsg[];
      if (Array.isArray(arr) && arr.length) return arr;
    }
  } catch { /* ignore */ }
  return [{ role: "assistant", content: WELCOME }];
}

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

function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((seg, i) => {
    if (seg.startsWith("**") && seg.endsWith("**")) return <strong key={i}>{seg.slice(2, -2)}</strong>;
    if (seg.startsWith("`") && seg.endsWith("`")) return <code key={i} className="inline-code">{seg.slice(1, -1)}</code>;
    return <span key={i}>{seg}</span>;
  });
}

export default function ChatPane({ settings, density, onRun, onToast, externalPrompt, onOpenWeb, onApplyPatch, onOpenContext, contextFiles, onClearContext, note }: Props) {
  const [messages, setMessages] = useState<ChatMsg[]>(() => loadChat(chatKey(settings.repo)));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef(messages);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => {
    try { localStorage.setItem(chatKey(settings.repo), JSON.stringify(messages.slice(-120))); } catch { /* ignore */ }
  }, [messages, settings.repo]);
  useEffect(() => { setMessages(loadChat(chatKey(settings.repo))); }, [settings.repo]);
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
      const ctx = contextFiles.map(f => `--- ${f.path} ---\n${f.content}`).join("\n\n");
      const payloadUser: ChatMsg = { role: "user", content: ctx ? `Контекст файлов проекта:\n${ctx}\n\nЗапрос: ${text}` : text };
      const reply = await qwenChat(settings, [sys, ...messagesRef.current, payloadUser]);
      setMessages(p => [...p, { role: "assistant", content: reply || "(пустой ответ)" }]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const hint = msg.includes("AccessDenied.Unpurchased")
        ? "\n\nПодсказка: модель не подключена к аккаунту. Для бесплатного старта выберите qwen3.8-flash; для оплаченного Token Plan — эндпоинт Token Plan, ключ sk-sp-… и модель auto."
        : msg.includes("FreeTierOnly")
          ? "\n\nПодсказка: бесплатная квота исчерпана. Отключите Free Quota Only в консоли или перейдите на Token Plan."
          : msg.includes("401")
            ? "\n\nПодсказка: ключ не подходит к эндпоинту. Ключ sk- живёт на dashscope-эндпоинтах, sk-sp- — на token-plan."
            : "";
      setMessages(p => [...p, { role: "assistant", content: `⚠️ Ошибка запроса: ${msg}${hint}` }]);
      onToast("error", "Qwen: ошибка запроса");
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (externalPrompt) void send(externalPrompt.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPrompt?.nonce]);

  useEffect(() => {
    if (note) setMessages(p => [...p, { role: "assistant", content: note.text }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.nonce]);

  const clearChat = () => {
    const prev = messagesRef.current;
    setMessages([{ role: "assistant", content: WELCOME }]);
    onToast("warn", "Чат очищен", { label: "Вернуть", run: () => setMessages(prev) });
  };

  const exportChat = async () => {
    const md = messages.map(m => `## ${m.role === "user" ? "Вы" : "UniversalCoder"}\n\n${m.content}`).join("\n\n---\n\n");
    onToast((await copyText(md)) ? "success" : "error", "Диалог скопирован как Markdown");
  };

  const cmdChips = ["git status", "git log --oneline -5", "ls -la"];
  const compact = density === "compact";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pane-head">
        <span className="flex items-center gap-2"><Sparkles size={15} className="text-[var(--magenta)]" /> Qwen Assistant</span>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-[var(--muted)] font-mono">{effectiveModel(settings)}</span>
          <button className="mini-btn" title="Контекст файлов проекта" onClick={onOpenContext}><Files size={11} /></button>
          <button className="mini-btn mini-btn-run" title="Проекты chat.qwen.ai" onClick={onOpenWeb}><Globe size={11} /> Проекты</button>
          <button className="mini-btn" title="Экспорт диалога" onClick={() => void exportChat()}><FileDown size={11} /></button>
          <button className="mini-btn mini-btn-stop" title="Очистить чат" onClick={clearChat}><Trash2 size={11} /></button>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4">
        {messages.map((m, i) => (
          <div key={i} className={`msg group relative ${m.role === "user" ? "msg-user" : "msg-ai"} ${compact ? "msg-compact" : ""}`}>
            {m.role === "assistant" && (
              <button
                className="absolute right-2 top-2 mini-btn opacity-0 group-hover:opacity-100 transition"
                title="Копировать ответ"
                onClick={() => void copyText(m.content).then(ok => onToast(ok ? "success" : "error", "Ответ скопирован"))}
              ><Copy size={11} /></button>
            )}
            {parseContent(m.content).map((p, pi) =>
              p.type === "text" ? (
                <div key={pi} className="whitespace-pre-wrap text-[13px] leading-relaxed">{inline(p.body)}</div>
              ) : (
                <div key={pi} className="code-card">
                  <div className="code-card-head">
                    <span className="font-mono text-[10px] uppercase tracking-widest text-[var(--cyan)]">{p.lang}</span>
                    <div className="flex gap-1.5">
                      <button className="mini-btn" onClick={() => void copyText(p.body).then(ok => onToast(ok ? "success" : "error", "Скопировано в буфер"))}>
                        <Copy size={11} /> Копировать
                      </button>
                      {p.lang === "diff" || p.lang === "patch" ? (
                        <button className="mini-btn mini-btn-diag" onClick={() => onApplyPatch(p.body)}>
                          <FileDiff size={11} /> Применить патч
                        </button>
                      ) : (
                        <button className="mini-btn mini-btn-run" onClick={() => onRun(p.body)}>
                          <Play size={11} /> В терминал
                        </button>
                      )}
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
        {contextFiles.length > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-[var(--cyan)]/40 bg-[var(--cyan)]/10 px-2 py-1">
            <Files size={12} className="text-[var(--cyan)]" />
            <span className="flex-1 text-[10px] font-mono text-[var(--cyan)]">контекст: {contextFiles.length} файлов · {(contextFiles.reduce((a, f) => a + f.content.length, 0) / 1024).toFixed(0)} KB</span>
            <button className="mini-btn" onClick={onClearContext}><X size={11} /></button>
          </div>
        )}
        <div className="flex gap-1.5 flex-wrap">
          {cmdChips.map(c => (
            <button key={c} className="chip" onClick={() => onRun(c)}><Play size={10} /> {c}</button>
          ))}
          <button className="chip chip-prompt" onClick={() => void send("Предложи bash-команду, чтобы посмотреть размер папки проекта и топ-10 больших файлов.")}>
            <Sparkles size={10} /> спросить про размер папки
          </button>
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
