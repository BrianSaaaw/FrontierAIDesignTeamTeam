/**
 * Display names and fixed display order for models and skills.
 * Keys must match the `model` / `skill` values stored in `generations`.
 * Anything not listed still works; it just shows its raw id and sorts last.
 * Order matters: a model's chart color follows its position here, not its rank.
 */
export const MODELS: Record<string, string> = {
  "gpt-6-2-astra": "GPT 6.2 Astra",
  "claude-opus-5-5": "Claude Opus 5.5",
  "kimi-k3-1-pro": "Kimi K3.1 Pro",
  "deepseek-v4-1-flash": "DeepSeek V4.1 Flash",
};

export const SKILLS: Record<string, string> = {
  none: "No skill",
  taste: "Taste",
  emil: "Emil",
  vercel: "Vercel",
};

export const modelLabel = (id: string) => MODELS[id] ?? id;
export const skillLabel = (id: string) => SKILLS[id] ?? id;

export function orderBy(ids: string[], reference: Record<string, string>) {
  const ref = Object.keys(reference);
  const rank = (id: string) => (ref.includes(id) ? ref.indexOf(id) : ref.length);
  return [...new Set(ids)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export const conditionKey = (model: string, skill: string) => `${model}|${skill}`;
