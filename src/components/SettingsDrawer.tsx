import { X, KeyRound, Save, RotateCcw, FolderOpen } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import type { Settings } from "../lib/settings";
import { DEFAULTS, TOKEN_PLAN_BASE } from "../lib/settings";
import RepoPicker from "./RepoPicker";
import type { ToastFn } from "../lib/types";

interface Props {
  open: boolean;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
  onSave: () => void;
  onToast: ToastFn;
}

export default function SettingsDrawer({ open: isOpen, settings, onChange, onClose, onSave, onToast }: Props) {
  const pickDir = async () => {
    const dir = await open({ directory: true, multiple: false, title: "Рабочая папка терминала" });
    if (typeof dir === "string") onChange({ cwd: dir });
  };

  return (
    <>
      <div className={`scrim ${isOpen ? "scrim-open" : ""}`} onClick={onClose} />
      <aside className={`drawer ${isOpen ? "drawer-open" : ""}`}>
        <div className="flex items-center justify-between border-b border-[var(--line)] p-4">
          <span className="flex items-center gap-2 font-bold text-[var(--text)]"><KeyRound size={16} className="text-[var(--amber)]" /> Настройки</span>
          <button className="mini-btn" onClick={onClose}><X size={13} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <label className="block space-y-1">
            <span className="lbl">API-ключ (DashScope sk-… или Token Plan sk-sp-…)</span>
            <input type="password" className="field font-mono" value={settings.apiKey} onChange={e => onChange({ apiKey: e.target.value })} placeholder="sk-… / sk-sp-…" />
          </label>
          <label className="block space-y-1">
            <span className="lbl">Эндпоинт</span>
            <select className="field" value={settings.baseUrl} onChange={e => onChange({ baseUrl: e.target.value })}>
              <option value="https://dashscope-intl.aliyuncs.com/compatible-mode/v1">International (Singapore) — ключ sk-</option>
              <option value="https://dashscope.aliyuncs.com/compatible-mode/v1">China (Beijing) — ключ sk-</option>
              <option value={TOKEN_PLAN_BASE}>Token Plan (Singapore) — ключ sk-sp-</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="lbl">Модель</span>
            <select className="field" value={settings.model} onChange={e => onChange({ model: e.target.value })}>
              <option value="auto">auto — Token Plan, авто-выбор</option>
              <option value="qwen4-max">qwen4-max — Token Plan / квота</option>
              <option value="qwen3.8-flash">qwen3.8-flash — бесплатная квота</option>
              <option value="qwen3.7-plus">qwen3.7-plus — бесплатная квота</option>
              <option value="qwen-plus">qwen-plus — платно, центы</option>
              <option value="qwen-max">qwen-max — платно</option>
              <option value="qwen-turbo">qwen-turbo — платно, дёшево</option>
              <option value="qwen-coder-plus">qwen-coder-plus — платно</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="lbl">Свой эндпоинт (скопируйте Plan Exclusive Base URL из консоли)</span>
            <input className="field font-mono" value={settings.customEndpoint} onChange={e => onChange({ customEndpoint: e.target.value })} placeholder="https://token-plan.ap-southeast-1.maas.aliyuncs.com/…" />
          </label>
          <label className="block space-y-1">
            <span className="lbl">Своя модель (переопределяет список)</span>
            <input className="field font-mono" value={settings.customModel} onChange={e => onChange({ customModel: e.target.value })} placeholder="auto / qwen4-max / qwen2.5-coder:7b" />
          </label>
          <div className="space-y-1">
            <span className="lbl">Репозиторий GitHub</span>
            <RepoPicker value={settings.repo} onChange={(r) => onChange({ repo: r })} token={settings.ghToken} hasToken={!!settings.ghToken} onToast={onToast} />
          </div>
          <label className="block space-y-1">
            <span className="lbl">GitHub-токен (для «Запустить сборку» и снятия лимитов)</span>
            <input type="password" className="field font-mono" value={settings.ghToken} onChange={e => onChange({ ghToken: e.target.value })} placeholder="ghp_…" />
          </label>
          <label className="block space-y-1">
            <span className="lbl">Автопилот: максимум итераций исправления CI</span>
            <input type="number" min={1} max={5} className="field" value={settings.autopilotMax} onChange={e => onChange({ autopilotMax: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })} />
          </label>
          <label className="flex items-center gap-2 text-[12px] text-[var(--muted)] cursor-pointer">
            <input type="checkbox" className="file-check" checked={settings.autopilotConfirm} onChange={e => onChange({ autopilotConfirm: e.target.checked })} />
            Автопилот: подтверждать каждый скрипт исправления
          </label>
          <label className="flex items-center gap-2 text-[12px] text-[var(--muted)] cursor-pointer">
            <input type="checkbox" className="file-check" checked={settings.localCheck} onChange={e => onChange({ localCheck: e.target.checked })} />
            Локальная проверка npm run build перед пушем
          </label>
          <label className="block space-y-1">
            <span className="lbl">Миссии: ремонтов на шаг</span>
            <input type="number" min={0} max={4} className="field" value={settings.missionRepairs} onChange={e => onChange({ missionRepairs: Math.min(4, Math.max(0, Number(e.target.value) || 0)) })} />
          </label>
          <label className="block space-y-1">
            <span className="lbl">Миссии: финальный режим</span>
            <select className="field" value={settings.missionMode} onChange={e => onChange({ missionMode: e.target.value as Settings["missionMode"] })}>
              <option value="commit">коммиты + пуш в main</option>
              <option value="pr">ветка + pull request</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[12px] text-[var(--muted)] cursor-pointer">
            <input type="checkbox" className="file-check" checked={settings.missionConfirm} onChange={e => onChange({ missionConfirm: e.target.checked })} />
            Миссии: подтверждать план перед выполнением
          </label>
          <label className="flex items-center gap-2 text-[12px] text-[var(--muted)] cursor-pointer">
            <input type="checkbox" className="file-check" checked={settings.autoMap} onChange={e => onChange({ autoMap: e.target.checked })} />
            Авто-карта репозитория в контексте запросов
          </label>
          <div className="space-y-1">
            <span className="lbl">Проекты (cwd + repo + история чата)</span>
            {settings.projects.length === 0 && (
              <div className="text-[11px] text-[var(--muted)]">Нет сохранённых проектов — добавьте кнопкой «+» в шапке.</div>
            )}
            {settings.projects.map(pr => (
              <div key={pr.name} className="flex items-center gap-2">
                <span className="flex-1 truncate font-mono text-[11px] text-[var(--text)]">{pr.name} · {pr.repo}</span>
                <button
                  className="mini-btn mini-btn-stop"
                  onClick={() => onChange({
                    projects: settings.projects.filter(x => x.name !== pr.name),
                    activeProject: settings.activeProject === pr.name ? "" : settings.activeProject
                  })}
                ><X size={11} /></button>
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <span className="lbl">Рабочая папка терминала</span>
            <div className="flex gap-2">
              <input className="field font-mono flex-1" value={settings.cwd} onChange={e => onChange({ cwd: e.target.value })} placeholder="/home/elistratov/Basa_project/CODER" />
              <button className="btn" onClick={() => void pickDir()}><FolderOpen size={14} /></button>
            </div>
          </div>
        </div>
        <div className="flex gap-2 border-t border-[var(--line)] p-4">
          <button className="btn btn-primary flex-1" onClick={onSave}><Save size={14} /> Сохранить</button>
          <button className="btn" onClick={() => onChange({ ...DEFAULTS })}><RotateCcw size={14} /> Сброс</button>
        </div>
      </aside>
    </>
  );
}
