/**
 * The study design: 3 models × 4 skill conditions (3 skills + no skill) × 10 prompts = 120 sites.
 *
 * Keys must match the `model` / `skill` folder names used when uploading (generated/{prompt}/{model}/{skill}/).
 * Anything not listed still works; it just shows its raw id and sorts last.
 * Order matters: a model's chart color follows its position here, not its rank.
 */
export const PROMPT_COUNT = 10;

/** Number of people grading. Used to show each grader's share of the work. */
export const GRADERS = 3;

/** Each pair is judged by exactly this many different graders, then retired from voting. */
export const VOTES_PER_PAIR = 2;

export const MODELS: Record<string, string> = {
  // Order sets chart colors: slot 1 blue, slot 2 orange (matches Claude's brand), slot 3 aqua.
  "gpt-6-1-sol": "GPT 6.1 Sol",
  "claude-opus-5-5": "Claude Opus 5.5",
  "inkling-2-small": "Inkling 2 Small",
};

/**
 * Company logo per model, served from /public/logos. Shown ONLY on the leaderboard,
 * never while voting. Missing files fall back to a lettermark automatically, so to add
 * a logo, drop the file into public/logos/ with this name.
 */
export const MODEL_LOGOS: Record<string, { src: string; company: string; mark: string }> = {
  "claude-opus-5-5": { src: "/logos/claude.svg", company: "Anthropic", mark: "A" },
  "inkling-2-small": { src: "/logos/inkling.png", company: "Inkling", mark: "In" },
  "gpt-6-1-sol": { src: "/logos/openai.png", company: "OpenAI", mark: "AI" },
};

export const SKILLS: Record<string, string> = {
  none: "No skill",
  taste: "Taste",
  emil: "Emil",
  vercel: "Vercel",
};

/** Skill names as Valkyrie writes them → our skill ids. */
export const SKILL_ALIASES: Record<string, string> = {
  "emil-design-engineering": "emil",
  "web-design-guidelines": "vercel",
  "vercel-web-design-guidelines": "vercel",
  "taste-skill": "taste",
  "no-skill": "none",
  baseline: "none",
};

/**
 * Valkyrie model strings look like "openai/gpt-6.1-sol" or "modal-inkling/thinkingmachines/inkling-2-small".
 * Take the last segment and slugify it: "gpt-6.1-sol" → "gpt-6-1-sol".
 */
export const normalizeModel = (raw: string) =>
  raw.trim().split("/").pop()!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const normalizeSkill = (raw: string) => {
  const s = raw.trim().toLowerCase();
  return SKILL_ALIASES[s] ?? s;
};

export const EXPECTED_SITES = PROMPT_COUNT * Object.keys(MODELS).length * Object.keys(SKILLS).length;

export const modelLabel = (id: string) => MODELS[id] ?? id;
export const skillLabel = (id: string) => SKILLS[id] ?? id;

export function orderBy(ids: string[], reference: Record<string, string>) {
  const ref = Object.keys(reference);
  const rank = (id: string) => (ref.includes(id) ? ref.indexOf(id) : ref.length);
  return [...new Set(ids)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export const conditionKey = (model: string, skill: string) => `${model}|${skill}`;
