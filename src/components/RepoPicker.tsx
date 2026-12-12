import { useEffect, useRef, useState } from "react";
import { RefreshCw, Lock, Star, ChevronDown, Loader2, AlertTriangle } from "lucide-react";
import { ghMyRepos, relTime, type RepoInfo } from "../lib/api";
import type { ToastFn } from "../lib/types";

interface Props {
  value: string;
  onChange: (v: string) => void;
  token: string;
  hasToken: boolean;
  onToast: ToastFn;
}

const CACHE_KEY = "uc-repos-cache";
const TTL = 10 * 60 * 1000;

function loadCache(): RepoInfo[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as { at: number; items: RepoInfo[] };
    if (Date.now() - c.at < TTL && Array.isArray(c.items) && c.items.length > 0) return c.items;
  } catch { /* ignore */ }
  return null;
}

export default function RepoPicker({ value, onChange, token, hasToken, onToast }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<RepoInfo[]>(() => loadCache() ?? []);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"token" | "public">(hasToken ? "token" : "public");

  const fetchRepos = async (force: boolean) => {
    if (!force) {
      const cached = loadCache();
      if (cached) { setItems(cached); return; }
    }
    setLoading(true);
    setError(null);
    try {
      let list: RepoInfo[];
      if (token) {
        try {
          list = await ghMyRepos(token, value);
          setMode("token");
        } catch (e) {
          const msg = String(e);
          if (msg.includes("401") || msg.includes("403")) {
            list = await ghMyRepos("", value);
            setMode("public");
            setError("Токен отклонён GitHub (" + (msg.includes("401") ? "401" : "403") + ") — показаны публичные репозитории. Обновите GH-токен в настройках.");
          } else {
            throw e;
          }
        }
      } else {
        list = await ghMyRepos("", value);
        setMode("public");
      }
      setItems(list);
      setActive(0);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), items: list })); } catch { /* ignore */ }
    } catch (e) {
      setError(String(e).slice(0, 140));
    } finally { setLoading(false); }
  };

  useEffect(() => { void fetchRepos(false); /* eslint-disable-next-line */ }, []);

  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, []);

  const q = value.trim().toLowerCase();
  const exact = items.some(r => r.full_name.toLowerCase() === q);
  const filtered = (!q || exact) ? items : items.filter(r => r.full_name.toLowerCase().includes(q) || (r.description ?? "").toLowerCase().includes(q));

  const select = (r: RepoInfo) => {
    onChange(r.full_name);
    setOpen(false);
    onToast("info", "Репозиторий: " + r.full_name);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive(a => Math.min(filtered.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === "Enter") { if (open && filtered[active]) { e.preventDefault(); select(filtered[active]); } }
    else if (e.key === "Escape") setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex gap-2">
        <input
          className="field font-mono flex-1"
          value={value}
          onChange={e => { onChange(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          placeholder="owner/repo"
        />
        <button className="btn" title="Обновить список репозиториев" disabled={loading} onClick={() => void fetchRepos(true)}>
          {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        </button>
        <button className="btn" title="Показать список" onClick={() => setOpen(o => !o)}><ChevronDown size={14} /></button>
      </div>
      {open && (
        <div className="repo-drop">
          {loading && <div className="repo-item text-[var(--muted)]"><Loader2 size={12} className="animate-spin" /> Загружаю репозитории…</div>}
          {error && (
            <div className="repo-item items-start text-[var(--amber)]">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              <span className="flex-1 text-[10px] leading-snug">{error}</span>
              <button className="mini-btn shrink-0" onClick={() => void fetchRepos(true)}><RefreshCw size={10} /></button>
            </div>
          )}
          {!loading && filtered.length === 0 && !error && <div className="repo-item text-[var(--muted)]">Ничего не найдено</div>}
          {filtered.map((r, i) => (
            <button key={r.full_name} className={`repo-item ${i === active ? "repo-active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => select(r)}>
              <span className="flex-1 truncate font-mono text-[11px] text-[var(--text)]">{r.full_name}</span>
              {r.private && <Lock size={10} className="text-[var(--amber)]" />}
              <span className="flex items-center gap-1 text-[9px] font-mono text-[var(--muted)]"><Star size={9} />{r.stargazers_count}</span>
              <span className="text-[9px] font-mono text-[var(--muted)]">{relTime(r.updated_at)}</span>
            </button>
          ))}
          <div className="repo-foot text-[9px] font-mono">
            {mode === "token" ? "все ваши репозитории (owner + collaborator)" : "публичные репозитории владельца; добавьте/обновите GH-токен для полного списка"} · {items.length}
          </div>
        </div>
      )}
    </div>
  );
}
