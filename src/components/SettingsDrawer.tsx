import { X, KeyRound, Save, RotateCcw } from "lucide-react";
import type { Settings } from "../lib/settings";
import { DEFAULTS } from "../lib/settings";

interface Props {
  open: boolean;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
  onSave: () => void;
}

export default function SettingsDrawer({ open, settings, onChange, onClose, onSave }: Props) {
  return (
    <>
      <div className={`scrim ${open ? "scrim-open" : ""}`} onClick={onClose} />
      <aside className={`drawer ${open ? "drawer-open" : ""}`}>
        <div className="flex items-center justify-between border-b border-[var(--line)] p-4">
          <span className="flex items-center gap-2 font-bold text-[var(--text)]"><KeyRound size={16} className="text-[var(--amber)]" /> Настройки</span>
          <button className="mini-btn" onClick={onClose}><X size={13} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <label className="block space-y-1">
            <span className="lbl">Qwen API-ключ (DashScope)</span>
            <input type="password" className="field font-mono" value={settings.apiKey} onChange={e => onChange({ apiKey: e.target.value })} placeholder="sk-…" />
          </label>
          <label className="block space-y-1">
            <span className="lbl">Эндпоинт Qwen</span>
            <select className="field" value={settings.baseUrl} onChange={e => onChange({ baseUrl: e.target.value })}>
              <option value="https://dashscope-intl.aliyuncs.com/compatible-mode/v1">International (Singapore)</option>
              <option value="https://dashscope.aliyuncs.com/compatible-mode/v1">China (Beijing)</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="lbl">Модель</span>
            <select className="field" value={settings.model} onChange={e => onChange({ model: e.target.value })}>
              <option value="qwen3.8-flash">qwen3.8-flash — бесплатная квота</option>
              <option value="qwen3.7-plus">qwen3.7-plus — бесплатная квота</option>
              <option value="qwen4-max">qwen4-max — флагман, квота</option>
              <option value="qwen-plus">qwen-plus — платно, центы</option>
              <option value="qwen-max">qwen-max — платно</option>
              <option value="qwen-turbo">qwen-turbo — платно, дёшево</option>
              <option value="qwen-coder-plus">qwen-coder-plus — платно</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="lbl">Свой эндпоинт (OpenRouter / Ollama / другой)</span>
            <input className="field font-mono" value={settings.customEndpoint} onChange={e => onChange({ customEndpoint: e.target.value })} placeholder="https://openrouter.ai/api/v1 или http://localhost:11434/v1" />
          </label>
          <label className="block space-y-1">
            <span className="lbl">Своя модель (переопределяет список)</span>
            <input className="field font-mono" value={settings.customModel} onChange={e => onChange({ customModel: e.target.value })} placeholder="qwen/qwen3-coder:free или qwen2.5-coder:7b" />
          </label>
          <label className="block space-y-1">
            <span className="lbl">Репозиторий GitHub</span>
            <input className="field font-mono" value={settings.repo} onChange={e => onChange({ repo: e.target.value })} placeholder="owner/repo" />
          </label>
          <label className="block space-y-1">
            <span className="lbl">GitHub-токен (нужен для «Запустить сборку» и снятия лимитов)</span>
            <input type="password" className="field font-mono" value={settings.ghToken} onChange={e => onChange({ ghToken: e.target.value })} placeholder="ghp_…" />
          </label>
          <label className="block space-y-1">
            <span className="lbl">Рабочая папка терминала</span>
            <input className="field font-mono" value={settings.cwd} onChange={e => onChange({ cwd: e.target.value })} placeholder="/home/elistratov/Basa_project/CODER" />
          </label>
        </div>
        <div className="flex gap-2 border-t border-[var(--line)] p-4">
          <button className="btn btn-primary flex-1" onClick={onSave}><Save size={14} /> Сохранить</button>
          <button className="btn" onClick={() => onChange({ ...DEFAULTS })}><RotateCcw size={14} /> Сброс</button>
        </div>
      </aside>
    </>
  );
}
