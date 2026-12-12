const RULES: { re: RegExp; reason: string }[] = [
  { re: /rm\s+(-[a-z]*\s+)*-?[rf]{1,2}\s+\/(\s|$)/i, reason: "рекурсивное удаление от корня" },
  { re: /\bsudo\b/i, reason: "команда с правами суперпользователя" },
  { re: /\bmkfs(\.|\s)/i, reason: "форматирование файловой системы" },
  { re: /\bdd\s+if=/i, reason: "низкоуровневая запись dd" },
  { re: /chmod\s+777/i, reason: "полные права для всех" },
  { re: /git\s+push[^|;&]*--force/i, reason: "принудительный push перезапишет историю" },
  { re: /(curl|wget)[^|;&]*\|\s*(ba|z|da)?sh/i, reason: "исполнение скачанного скрипта" },
  { re: />\s*\/dev\/sd/i, reason: "запись на блочное устройство" },
  { re: /:\(\)\s*\{.*\};\s*:/, reason: "fork-бомба" }
];

export function dangerReason(cmd: string): string | null {
  for (const r of RULES) {
    if (r.re.test(cmd)) return r.reason;
  }
  return null;
}
