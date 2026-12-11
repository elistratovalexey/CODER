export interface Settings {
  apiKey: string; baseUrl: string; model: string; repo: string;
  ghToken: string; pollSec: number; fontSize: number; cwd: string;
}
export const DEFAULTS: Settings = {
  apiKey: "",
  baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
  model: "qwen3.8-flash",
  repo: "elistratovalexey/CODER",
  ghToken: "",
  pollSec: 60,
  fontSize: 14,
  cwd: ""
};
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem("uc-settings");
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULTS };
}
export function saveSettings(s: Settings) {
  localStorage.setItem("uc-settings", JSON.stringify(s));
}
