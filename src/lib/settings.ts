export interface Settings {
  apiKey: string; baseUrl: string; model: string; repo: string;
  ghToken: string; pollSec: number; fontSize: number; cwd: string;
  customEndpoint: string; customModel: string;
  glow: boolean; grain: boolean; aurora: number; hue: number;
  density: "comfortable" | "compact";
  autopilotMax: number;
  autopilotConfirm: boolean;
  localCheck: boolean;
  projects: { name: string; cwd: string; repo: string }[];
  activeProject: string;
  missionRepairs: number;
  missionConfirm: boolean;
  missionMode: "commit" | "pr";
  autoMap: boolean;
}
export const DEFAULTS: Settings = {
  apiKey: "",
  baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
  model: "qwen3.8-flash",
  repo: "elistratovalexey/CODER",
  ghToken: "",
  pollSec: 60,
  fontSize: 14,
  cwd: "",
  customEndpoint: "",
  customModel: "",
  glow: true,
  grain: true,
  aurora: 35,
  hue: 0,
  density: "comfortable",
  autopilotMax: 2,
  autopilotConfirm: true,
  localCheck: true,
  projects: [],
  activeProject: "",
  missionRepairs: 2,
  missionConfirm: true,
  missionMode: "commit",
  autoMap: true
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
export const effectiveBase = (s: Settings) => s.customEndpoint.trim() || s.baseUrl;
export const effectiveModel = (s: Settings) => s.customModel.trim() || s.model;

export const TOKEN_PLAN_BASE = "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1";
