import { Minus, Plus, Wand2, Download, RotateCcw } from "lucide-react";
import type { Settings } from "../lib/settings";
import type { ToastFn } from "../lib/types";
import { copyText } from "../lib/clipboard";

interface Props {
  settings: Settings;
  onChange: (p: Partial<Settings>) => void;
  onToast: ToastFn;
  onResetLayout: () => void;
}

function Switch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button className={`switch ${on ? "switch-on" : ""}`} onClick={onClick} aria-pressed={on} title={label}>
      <i />
    </button>
  );
}

export default function ControlStrip({ settings, onChange, onToast, onResetLayout }: Props) {
  const step = (key: "fontSize" | "pollSec", d: number, min: number, max: number) =>
    onChange({ [key]: Math.min(max, Math.max(min, settings[key] + d)) } as Partial<Settings>);

  const randomize = () => {
    onChange({
      hue: Math.floor(Math.random() * 360),
      aurora: 20 + Math.floor(Math.random() * 70),
      glow: Math.random() > 0.3,
      grain: Math.random() > 0.4
    });
    onToast("info", "Атмосфера перемешана");
  };

  const reset = () => {
    onChange({ glow: true, grain: true, aurora: 35, hue: 0, density: "comfortable", fontSize: 14, pollSec: 60 });
    onResetLayout();
    onToast("success", "Вид сброшен к исходному");
  };

  const exportCfg = async () => {
    const ok = await copyText(JSON.stringify(settings, null, 2));
    onToast(ok ? "success" : "error", ok ? "Конфигурация скопирована в буфер" : "Не удалось скопировать");
  };

  return (
    <div className="ctrl-strip">
      <div className="ctrl-group">
        <span className="ctrl-lbl">Шрифт</span>
        <button className="stepper" onClick={() => step("fontSize", -1, 11, 22)}><Minus size={11} /></button>
        <span className="ctrl-val">{settings.fontSize}px</span>
        <button className="stepper" onClick={() => step("fontSize", 1, 11, 22)}><Plus size={11} /></button>
      </div>
      <div className="ctrl-group">
        <span className="ctrl-lbl">Опрос CI</span>
        <button className="stepper" onClick={() => step("pollSec", -15, 15, 300)}><Minus size={11} /></button>
        <span className="ctrl-val">{settings.pollSec}с</span>
        <button className="stepper" onClick={() => step("pollSec", 15, 15, 300)}><Plus size={11} /></button>
      </div>
      <div className="ctrl-group">
        <span className="ctrl-lbl">Плотность</span>
        <select className="field field-xs" value={settings.density} onChange={e => onChange({ density: e.target.value as Settings["density"] })}>
          <option value="comfortable">свободно</option>
          <option value="compact">компактно</option>
        </select>
      </div>
      <div className="ctrl-group">
        <span className="ctrl-lbl">Свечение</span>
        <Switch on={settings.glow} onClick={() => onChange({ glow: !settings.glow })} label="Свечение" />
      </div>
      <div className="ctrl-group">
        <span className="ctrl-lbl">Зерно</span>
        <Switch on={settings.grain} onClick={() => onChange({ grain: !settings.grain })} label="Зерно" />
      </div>
      <div className="ctrl-group ctrl-wide">
        <span className="ctrl-lbl">Аврора</span>
        <input type="range" min={0} max={100} className="range range-xs" value={settings.aurora} onChange={e => onChange({ aurora: Number(e.target.value) })} />
      </div>
      <div className="ctrl-group ctrl-wide">
        <span className="ctrl-lbl">Оттенок</span>
        <input type="range" min={0} max={360} className="range range-xs" value={settings.hue} onChange={e => onChange({ hue: Number(e.target.value) })} />
      </div>
      <div className="ctrl-group">
        <button className="mini-btn" onClick={randomize}><Wand2 size={11} /> Микс</button>
        <button className="mini-btn" onClick={reset}><RotateCcw size={11} /> Сброс</button>
        <button className="mini-btn" onClick={() => void exportCfg()}><Download size={11} /> Экспорт</button>
      </div>
    </div>
  );
}
