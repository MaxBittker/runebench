// Shared constants and helpers for RuneBench views
// Used by graph-skills.html and index.html (via cumulative-chart.js)

const VIEWS_BASE = window.VIEWS_BASE || '';

// XP score normalization: raw server XP ÷ 8 (game speed) ÷ 25 (server xpRate) = real-game XP.
// scripts/check-xp-normalization-sync.ts guards this against drift.
const XP_NORMALIZATION_DIVISOR = 8 * 25;
// Peak windows shorter than this are ignored (tracker cadence is 15s; shorter gaps are
// restart artifacts). Mirrors shared/extract-utils.ts MIN_PEAK_WINDOW_MS.
const MIN_PEAK_WINDOW_MS = 12000;

// releaseDate (YYYY-MM-DD) sourced from https://models.dev/. xhigh variants
// inherit their base model's date.
const MODEL_CONFIG = {
  // Both fable rows are the 2026-07-20 runs on image v52 (they started ~3h before
  // the v53 pin landed in 676038b). The June runs (image v40,
  // pre-÷200 task prompt) are archived under jobs/_archive-v40-fable.
  // Fable 5.2 (claude-fable-5-2, GA 2026-11-09) — subscription-OAuth run via scripts/run-claude-oauth-30m.sh.
  'fable52':   { displayName: 'Claude Fable 5.2', shortName: 'Fable 5.2',  color: '#e8955a', order: 0.03, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-11-09' },
  'fable52-xhigh': { displayName: 'Claude Fable 5.2 xhigh', shortName: 'Fable 5.2 xh', color: '#b86a35', order: 0.04, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-11-09' },
  // Fable 5.1 (claude-fable-5-1) — API-key run via scripts/run-fable51-30m.sh.
  'fable51':   { displayName: 'Claude Fable 5.1', shortName: 'Fable 5.1',  color: '#d9843a', order: 0.05, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-09-01' },
  'fable51-xhigh': { displayName: 'Claude Fable 5.1 xhigh', shortName: 'Fable 5.1 xh', color: '#a8582a', order: 0.07, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-09-01' },
  'fable-5':   { displayName: 'Claude Fable 5',   shortName: 'Fable 5',    color: '#c2703e', order: 0.1, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-06-09' },
  'fable-5-xhigh': { displayName: 'Claude Fable 5 xhigh', shortName: 'Fable 5 xh', color: '#9c5226', order: 0.12, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-06-09' },
  // Opus 5.6 (claude-opus-5-6, GA 2026-12-21) — subscription-OAuth runs via scripts/run-claude-oauth-30m.sh.
  // Base row = Claude Code default effort (medium); -high = one level up.
  'opus56':    { displayName: 'Claude Opus 5.6', shortName: 'Opus 5.6', color: '#a0662f', order: 0.16, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-12-21' },
  'opus56-high': { displayName: 'Claude Opus 5.6 high', shortName: 'Opus 5.6 hi', color: '#74481d', order: 0.18, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-12-21' },
  // Opus 5.5 (claude-opus-5-5, GA 2026-09-22) — API-key run via scripts/run-opus55-30m.sh.
  'opus55':    { displayName: 'Claude Opus 5.5', shortName: 'Opus 5.5', color: '#8c5a2b', order: 0.2, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-09-22' },
  'opus55-xhigh': { displayName: 'Claude Opus 5.5 xhigh', shortName: 'Opus 5.5 xh', color: '#6b421c', order: 0.22, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-09-22' },
  'opus5-fast': { displayName: 'Claude Opus 5 fast', shortName: 'Opus 5 fast', color: '#5c4020', order: 0.24, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-07-24' },
  'opus5':    { displayName: 'Claude Opus 5',     shortName: 'Opus 5',      color: '#8a6a3f', order: 0.26, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-07-24' },
  'opus5-xhigh': { displayName: 'Claude Opus 5 xhigh', shortName: 'Opus 5 xh', color: '#7a4a2b', order: 0.27, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-07-24' },
  'opus5-medium': { displayName: 'Claude Opus 5 medium', shortName: 'Opus 5 med', color: '#c9714b', order: 0.28, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-07-24' },
  'opus5-low': { displayName: 'Claude Opus 5 low', shortName: 'Opus 5 lo', color: '#c78d5e', order: 0.29, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-07-24' },
  'opus48':   { displayName: 'Claude Opus 4.8',   shortName: 'Opus 4.8',    color: '#7a6045', order: 0.3, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-05-28' },
  'opus48-max': { displayName: 'Claude Opus 4.8 max', shortName: 'Opus 4.8 max', color: '#2e1f10', order: 0.35, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-05-28' },
  'opus47':   { displayName: 'Claude Opus 4.7',   shortName: 'Opus 4.7',    color: '#6d5843', order: 0.5, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-04-16' },
  'opus47-xhigh': { displayName: 'Claude Opus 4.7 xhigh', shortName: 'Opus 4.7 xh', color: '#4a3320', order: 0.55, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-04-16' },
  'opus':     { displayName: 'Claude Opus 4.6',   shortName: 'Opus 4.6',    color: '#8b7355', order: 1, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-03-13' },
  'opus45':   { displayName: 'Claude Opus 4.5',   shortName: 'Opus 4.5',    color: '#a08060', order: 2, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2025-11-24' },
  // Sonnet 5.6 (claude-sonnet-5-6, GA 2026-12-21) — subscription-OAuth runs via scripts/run-claude-oauth-30m.sh.
  'sonnet56': { displayName: 'Claude Sonnet 5.6', shortName: 'Sonnet 5.6',  color: '#ef4444', order: 2.5, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-12-21' },
  'sonnet56-high': { displayName: 'Claude Sonnet 5.6 high', shortName: 'Sonnet 5.6 hi', color: '#b42323', order: 2.55, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-12-21' },
  // Sonnet 5.5 (claude-sonnet-5-5, GA 2026-09-28) — OpenRouter run via scripts/run-sonnet55-30m.sh.
  'sonnet55': { displayName: 'Claude Sonnet 5.5', shortName: 'Sonnet 5.5',  color: '#dc2626', order: 2.6, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-09-28' },
  'sonnet55-xhigh': { displayName: 'Claude Sonnet 5.5 xhigh', shortName: 'Sonnet 5.5 xh', color: '#991b1b', order: 2.65, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-09-28' },
  'sonnet5':  { displayName: 'Claude Sonnet 5',  shortName: 'Sonnet 5',    color: '#b91c1c', order: 2.7, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-06-30' },
  'sonnet5-xhigh': { displayName: 'Claude Sonnet 5 xhigh', shortName: 'Sonnet 5 xh', color: '#7f1010', order: 2.75, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-06-30' },
  'sonnet46': { displayName: 'Claude Sonnet 4.6', shortName: 'Sonnet 4.6',  color: '#d4442a', order: 3, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-03-13' },
  'sonnet45': { displayName: 'Claude Sonnet 4.5', shortName: 'Sonnet 4.5',  color: '#e07850', order: 4, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2025-09-29' },
  'sonnet4':  { displayName: 'Claude Sonnet 4',   shortName: 'Sonnet 4',    color: '#eb9a78', order: 4.1, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2025-05-22' },
  'gemini':   { displayName: 'Gemini 3 Pro',      shortName: 'Gemini 3 Pro',    color: '#4285f4', order: 5, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2025-11-18' },
  'gemini31': { displayName: 'Gemini 3.1 Pro',    shortName: 'Gemini 3.1 Pro',  color: '#1a57c4', order: 6, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-02-19' },
  'gemini4carbon-agy-high': { displayName: 'Gemini 4 Carbon high (EAP, Antigravity)', shortName: 'Carbon hi (agy)', color: '#3d1478', order: 6.055, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-11-05' },
  'geminihelium-agy': { displayName: 'Gemini Helium', shortName: 'Gemini Helium', color: '#4c8dff', order: 6.61, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-12-18' },
  'gemini4neon-agy-high': { displayName: 'Gemini 4 Neon high', shortName: 'Gemini 4 Neon hi', color: '#2f4fa8', order: 6.62, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-11-18' },
  'gemini4neon-oc2': { displayName: 'Gemini 4 Neon (OpenCode 2)', shortName: 'Neon (OC2)', color: '#5b7fe0', order: 6.64, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-11-18' },
  'gemini4neon-agy': { displayName: 'Gemini 4 Neon', shortName: 'Gemini 4 Neon', color: '#3d63c9', order: 6.63, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-11-18' },
  'gemini4carbon-agy': { displayName: 'Gemini 4 Carbon (EAP, Antigravity)', shortName: 'Carbon (agy)', color: '#5b2fb0', order: 6.06, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-11-05' },
  'gemini4carbon': { displayName: 'Gemini 4 Carbon (EAP)', shortName: 'Gemini 4 Carbon', color: '#3d1f8a', order: 6.05, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-11-05' },
  'gemini4argon': { displayName: 'Gemini 4 Argon', shortName: 'Gemini 4 Argon', color: '#0b2f8a', order: 6.1, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-10-13' },
  // Reflection API created=2026-10-04. 30m run 2026-10-20 (rs-bench2, v71) after the org moved to 150k req/min — 1 × 429 total (the 2026-10-19 bench3 run was throttled at 60 req/min). Cost uses OpenRouter's default-route card (shared/pricing.ts).
  'beam': { displayName: 'Beam 1.0 501B', shortName: 'Beam 1.0', color: '#5fa83a', order: 19.5, icon: VIEWS_BASE + 'model-icons/reflection.svg', releaseDate: '2026-10-04' },
  'geminiflash': { displayName: 'Gemini 3 Flash', shortName: 'Gemini 3 Flash', color: '#7baaf7', order: 6.5, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2025-12-17' },
  'gemini35flash': { displayName: 'Gemini 3.5 Flash', shortName: 'Gemini 3.5 Flash', color: '#5295e8', order: 6.6, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-05-19' },
  'gemini35flash-high': { displayName: 'Gemini 3.5 Flash high', shortName: 'Gemini 3.5 Flash hi', color: '#1f6fd0', order: 6.65, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-05-19' },
  'gemini36flash': { displayName: 'Gemini 3.6 Flash', shortName: 'Gemini 3.6 Flash', color: '#2d6bdf', order: 6.67, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-07-21' },
  'gemini37flash': { displayName: 'Gemini 3.7 Flash', shortName: 'Gemini 3.7 Flash', color: '#1a4fc0', order: 6.675, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-08-13' },
  'gemini38flash': { displayName: 'Gemini 3.8 Flash', shortName: 'Gemini 3.8 Flash', color: '#123c9c', order: 6.676, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-09-02' },
  'gemini35flashlite': { displayName: 'Gemini 3.5 Flash-Lite', shortName: 'Gemini 3.5 F-Lite', color: '#9dc0f9', order: 6.68, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-07-21' },
  // Haiku 5.5 (claude-haiku-5-5, GA 2026-10-07) — OAuth runs via scripts/run-claude-oauth-30m.sh;
  // the CLI default effort for this model is medium, so the -high row is one level up.
  'haiku55':  { displayName: 'Claude Haiku 5.5',   shortName: 'Haiku 5.5',  color: '#c0306e', order: 6.9, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-10-07' },
  'haiku55-high': { displayName: 'Claude Haiku 5.5 high', shortName: 'Haiku 5.5 hi', color: '#8f1d4f', order: 6.95, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2026-10-07' },
  'haiku':    { displayName: 'Claude Haiku 4.5',   shortName: 'Haiku 4.5',  color: '#e06090', order: 7, icon: VIEWS_BASE + 'model-icons/anthropic.svg', releaseDate: '2025-10-15' },
  'codex':    { displayName: 'Codex CLI 5.2',       shortName: 'Codex 5.2', color: '#10a37f', order: 8, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2025-12-11' },
  'codex53':  { displayName: 'Codex CLI 5.3',       shortName: 'Codex 5.3', color: '#0d8c6b', order: 9, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-02-05' },
  'gpt63astra': { displayName: 'GPT-6.3 Astra',     shortName: 'GPT-6.3 Astra', color: '#000d08', order: 9.28, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-12-11' },
  'gpt63astra-high': { displayName: 'GPT-6.3 Astra high', shortName: 'GPT-6.3 Astra hi', color: '#02241a', order: 9.281, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-12-11' },
  'gpt62astra': { displayName: 'GPT-6.2 Astra',     shortName: 'GPT-6.2 Astra', color: '#001a11', order: 9.29, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-11-17' },
  'gpt62sol': { displayName: 'GPT-6.2 Sol',          shortName: 'GPT-6.2 Sol', color: '#064a31', order: 9.295, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-11-17' },
  'gpt62astra-high': { displayName: 'GPT-6.2 Astra high', shortName: 'GPT-6.2 Astra hi', color: '#03301f', order: 9.291, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-11-17' },
  'gpt62astra-xhigh': { displayName: 'GPT-6.2 Astra xhigh', shortName: 'GPT-6.2 Astra xh', color: '#06452e', order: 9.292, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-11-17' },
  'gpt62sol-high': { displayName: 'GPT-6.2 Sol high', shortName: 'GPT-6.2 Sol hi', color: '#0a6342', order: 9.296, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-11-17' },
  'gpt62sol-xhigh': { displayName: 'GPT-6.2 Sol xhigh', shortName: 'GPT-6.2 Sol xh', color: '#0e7d54', order: 9.297, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-11-17' },
  'gpt6astra': { displayName: 'GPT-6 Astra',          shortName: 'GPT-6 Astra', color: '#012a1c', order: 9.3, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-09-03' },
  'gpt6astra-high': { displayName: 'GPT-6 Astra high', shortName: 'GPT-6 Astra hi', color: '#0a5a3f', order: 9.31, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-09-03' },
  'gpt61sol': { displayName: 'GPT-6.1 Sol',          shortName: 'GPT-6.1 Sol', color: '#08563a', order: 9.315, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-09-29' },
  'gpt61sol-low': { displayName: 'GPT-6.1 Sol low', shortName: 'GPT-6.1 Sol lo', color: '#0c7550', order: 9.316, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-09-29' },
  'gpt61sol-high': { displayName: 'GPT-6.1 Sol high', shortName: 'GPT-6.1 Sol hi', color: '#139163', order: 9.317, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-09-29' },
  'gpt61terra': { displayName: 'GPT-6.1 Terra',      shortName: 'GPT-6.1 Terra', color: '#1aa874', order: 9.318, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-10-26' },
  'gpt6sol':  { displayName: 'GPT-6 Sol',             shortName: 'GPT-6 Sol',   color: '#0f6b47', order: 9.32, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-09-22' },
  'gpt6sol-high': { displayName: 'GPT-6 Sol high',    shortName: 'GPT-6 Sol hi', color: '#1a8a5e', order: 9.33, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-09-22' },
  'gpt6luna': { displayName: 'GPT-6 Luna',            shortName: 'GPT-6 Luna',  color: '#2fb07a', order: 9.34, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-09-22' },
  'gpt6luna-high': { displayName: 'GPT-6 Luna high',  shortName: 'GPT-6 Luna hi', color: '#6fcf9f', order: 9.35, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-09-22' },
  'gpt56':    { displayName: 'GPT-5.6 Sol',          shortName: 'GPT-5.6 Sol', color: '#044f36', order: 9.4, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-07-09' },
  'gpt56-xhigh': { displayName: 'GPT-5.6 Sol xhigh', shortName: 'GPT-5.6 Sol xh', color: '#022c1e', order: 9.42, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-07-09' },
  'gpt56-fast': { displayName: 'GPT-5.6 Sol fast',   shortName: 'GPT-5.6 Sol fast', color: '#2f7f63', order: 9.425, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-07-09' },
  'gpt56terra': { displayName: 'GPT-5.6 Terra',      shortName: 'GPT-5.6 Terra', color: '#0c8a5b', order: 9.43, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-07-09' },
  'gpt56terra-xhigh': { displayName: 'GPT-5.6 Terra xhigh', shortName: 'GPT-5.6 Terra xh', color: '#06603d', order: 9.435, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-07-09' },
  'gpt56terra-fast': { displayName: 'GPT-5.6 Terra fast', shortName: 'GPT-5.6 Terra fast', color: '#3f9b78', order: 9.437, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-07-09' },
  'gpt56luna': { displayName: 'GPT-5.6 Luna',        shortName: 'GPT-5.6 Luna', color: '#12a56f', order: 9.44, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-07-09' },
  'gpt56luna-xhigh': { displayName: 'GPT-5.6 Luna xhigh', shortName: 'GPT-5.6 Luna xh', color: '#0b7a50', order: 9.46, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-07-09' },
  'gpt56luna-fast': { displayName: 'GPT-5.6 Luna fast', shortName: 'GPT-5.6 Luna fast', color: '#56c496', order: 9.47, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-07-09' },
  'gpt55':    { displayName: 'GPT-5.5',             shortName: 'GPT-5.5',  color: '#066f4a', order: 9.5, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-04-23' },
  'gpt55-apikey': { displayName: 'GPT-5.5 xhigh',  shortName: 'GPT-5.5 xh', color: '#02392a', order: 9.6, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-04-23' },
  'gpt54':    { displayName: 'GPT-5.4',             shortName: 'GPT-5.4',  color: '#0a7a5a', order: 10, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-03-05' },
  'gpt54mini': { displayName: 'GPT-5.4 Mini',     shortName: 'GPT-5.4 Mini', color: '#15b886', order: 10.5, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-03-17' },
  'gpt54nano': { displayName: 'GPT-5.4 Nano',     shortName: 'GPT-5.4 Nano', color: '#20d6a2', order: 10.6, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2026-03-17' },
  'glm':      { displayName: 'GLM 5',             shortName: 'GLM 5',       color: '#6c5ce7', order: 11, icon: VIEWS_BASE + 'model-icons/zai.png', releaseDate: '2026-02-11' },
  'glm52':    { displayName: 'GLM 5.2',           shortName: 'GLM 5.2',     color: '#4834d4', order: 11.2, icon: VIEWS_BASE + 'model-icons/zai.png', releaseDate: '2026-06-16' },
  'glm52-wandb': { displayName: 'GLM 5.2 (WandB fp4)', shortName: 'GLM 5.2 fp4', color: '#2d1fa0', order: 11.25, icon: VIEWS_BASE + 'model-icons/zai.png', releaseDate: '2026-06-16' },
  'glm53':    { displayName: 'GLM 5.3',           shortName: 'GLM 5.3',     color: '#8e44ec', order: 11.3, icon: VIEWS_BASE + 'model-icons/zai.png', releaseDate: '2026-08-14' },
  'glm53-prime': { displayName: 'GLM 5.3 (Prime)', shortName: 'GLM 5.3 Prime', color: '#6a1fc9', order: 11.32, icon: VIEWS_BASE + 'model-icons/zai.png', releaseDate: '2026-08-14' },
  'glm53flash': { displayName: 'GLM 5.3 Flash',    shortName: 'GLM 5.3 Flash', color: '#b58cf5', order: 11.35, icon: VIEWS_BASE + 'model-icons/zai.png', releaseDate: '2026-08-26' },
  'gemma4':   { displayName: 'Gemma 4 31B',       shortName: 'Gemma 4 31B', color: '#9b72cb', order: 6.8, icon: VIEWS_BASE + 'model-icons/gemini.webp', releaseDate: '2026-04-02' },
  'gptoss120b': { displayName: 'GPT-OSS-120B',    shortName: 'GPT-OSS-120B', color: '#33c79e', order: 10.8, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2025-08-05' },
  'gpt4o':    { displayName: 'GPT-4o',            shortName: 'GPT-4o',      color: '#74aa9c', order: 10.9, icon: VIEWS_BASE + 'model-icons/openai.png', releaseDate: '2024-08-06' },
  'kimi':     { displayName: 'Kimi K2.5',         shortName: 'Kimi K2.5',   color: '#00b4d8', order: 12, icon: VIEWS_BASE + 'model-icons/kimi.png', releaseDate: '2026-01-15' },
  'kimi26':   { displayName: 'Kimi K2.6',         shortName: 'Kimi K2.6',   color: '#0077b6', order: 12.5, icon: VIEWS_BASE + 'model-icons/kimi.png', releaseDate: '2026-04-21' },
  'kimi27':   { displayName: 'Kimi K2.7 Code',    shortName: 'Kimi K2.7',   color: '#023e8a', order: 12.6, icon: VIEWS_BASE + 'model-icons/kimi.png', releaseDate: '2026-06-12' },
  'kimi3':    { displayName: 'Kimi K3',           shortName: 'Kimi K3',     color: '#03045e', order: 12.7, icon: VIEWS_BASE + 'model-icons/kimi.png', releaseDate: '2026-07-16' },
  'kimi31pro': { displayName: 'Kimi K3.1 Pro',   shortName: 'Kimi K3.1 Pro', color: '#0077b6', order: 12.8, icon: VIEWS_BASE + 'model-icons/kimi.png', releaseDate: '2026-10-23' },
  'kimi32flash': { displayName: 'Kimi K3.2 Flash', shortName: 'K3.2 Flash', color: '#48cae4', order: 12.81, icon: VIEWS_BASE + 'model-icons/kimi.png', releaseDate: '2026-12-22' },
  'kimi32flash-max': { displayName: 'Kimi K3.2 Flash max', shortName: 'K3.2 Flash max', color: '#0096c7', order: 12.811, icon: VIEWS_BASE + 'model-icons/kimi.png', releaseDate: '2026-12-22' },
  'deepseek': { displayName: 'DeepSeek V4 Pro',   shortName: 'DeepSeek V4', color: '#4d6bfe', order: 12.8, icon: VIEWS_BASE + 'model-icons/deepseek.png', releaseDate: '2026-04-24' },
  'deepseekflash': { displayName: 'DeepSeek V4 Flash', shortName: 'DS V4 Flash', color: '#8fa3ff', order: 12.85, icon: VIEWS_BASE + 'model-icons/deepseek.png', releaseDate: '2026-04-24' },
  'deepseekflash0731': { displayName: 'DeepSeek V4 Flash 0731', shortName: 'DS Flash 0731', color: '#6b85f0', order: 12.86, icon: VIEWS_BASE + 'model-icons/deepseek.png', releaseDate: '2026-07-31' },
  'deepseek41flash': { displayName: 'DeepSeek V4.1 Flash', shortName: 'DS V4.1 Flash', color: '#3a56d4', order: 12.87, icon: VIEWS_BASE + 'model-icons/deepseek.png', releaseDate: '2026-09-10' },
  'deepseek41flash1017': { displayName: 'DeepSeek V4.1 Flash 1017', shortName: 'DS V4.1 Flash 1017', color: '#2440b8', order: 12.88, icon: VIEWS_BASE + 'model-icons/deepseek.png', releaseDate: '2026-10-17' },
  'deepseek41flash1214': { displayName: 'DeepSeek V4.1 Flash 1214', shortName: 'DS V4.1 Flash 1214', color: '#1a2f8f', order: 12.89, icon: VIEWS_BASE + 'model-icons/deepseek.png', releaseDate: '2026-12-14' },
  'deepseek41flash1214-max': { displayName: 'DeepSeek V4.1 Flash 1214 max', shortName: 'DS 1214 max', color: '#0f1f6b', order: 12.891, icon: VIEWS_BASE + 'model-icons/deepseek.png', releaseDate: '2026-12-14' },
  'qwen35':   { displayName: 'Qwen3.5 35B',     shortName: 'Qwen3.5 35B', color: '#818cf8', order: 14, icon: VIEWS_BASE + 'model-icons/qwen.webp', releaseDate: '2026-02-16' },
  'qwen3max': { displayName: 'Qwen3 Max',       shortName: 'Qwen3 Max',   color: '#a5b4fc', order: 15, icon: VIEWS_BASE + 'model-icons/qwen.webp', releaseDate: '2025-09-23' },
  'qwen37max': { displayName: 'Qwen3.7 Max',    shortName: 'Qwen3.7 Max', color: '#4f46e5', order: 15.5, icon: VIEWS_BASE + 'model-icons/qwen.webp', releaseDate: '2026-05-21' },
  'qwen38max': { displayName: 'Qwen3.8 Max',    shortName: 'Qwen3.8 Max', color: '#3730a3', order: 15.6, icon: VIEWS_BASE + 'model-icons/qwen.webp', releaseDate: '2026-08-03' },
  'qwen38':   { displayName: 'Qwen3.8 27B',     shortName: 'Qwen3.8 27B', color: '#6366f1', order: 15.65, icon: VIEWS_BASE + 'model-icons/qwen.webp', releaseDate: '2026-08-14' },
  'qwen4max': { displayName: 'Qwen4 Max',       shortName: 'Qwen4 Max',   color: '#312e81', order: 15.7, icon: VIEWS_BASE + 'model-icons/qwen.webp', releaseDate: '2026-11-15' },
  'qwen4-35b': { displayName: 'Qwen4 35B A3B',  shortName: 'Qwen4 35B',   color: '#7c83f7', order: 15.75, icon: VIEWS_BASE + 'model-icons/qwen.webp', releaseDate: '2026-12-03' },
  'grok47':   { displayName: 'Grok 4.7',        shortName: 'Grok 4.7',    color: '#000000', order: 15.85, icon: VIEWS_BASE + 'model-icons/xai.svg', releaseDate: '2026-09-16' },
  'grok47-xhigh': { displayName: 'Grok 4.7 xhigh', shortName: 'Grok 4.7 xhigh', color: '#2b2b2b', order: 15.86, icon: VIEWS_BASE + 'model-icons/xai.svg', releaseDate: '2026-09-16' },
  'grok46':   { displayName: 'Grok 4.6',        shortName: 'Grok 4.6',    color: '#000000', order: 15.9, icon: VIEWS_BASE + 'model-icons/xai.svg', releaseDate: '2026-08-10' },
  'grok46-medium': { displayName: 'Grok 4.6 medium', shortName: 'Grok 4.6 med', color: '#4a4a4a', order: 15.91, icon: VIEWS_BASE + 'model-icons/xai.svg', releaseDate: '2026-08-10' },
  'grok46-xhigh': { displayName: 'Grok 4.6 xhigh', shortName: 'Grok 4.6 xhigh', color: '#2b2b2b', order: 15.92, icon: VIEWS_BASE + 'model-icons/xai.svg', releaseDate: '2026-08-10' },
  'grok45':   { displayName: 'Grok 4.5',        shortName: 'Grok 4.5',    color: '#1c1c1c', order: 16, icon: VIEWS_BASE + 'model-icons/xai.svg', releaseDate: '2026-07-08' },
  'grok45-medium': { displayName: 'Grok 4.5 medium', shortName: 'Grok 4.5 med', color: '#555555', order: 16.1, icon: VIEWS_BASE + 'model-icons/xai.svg', releaseDate: '2026-07-08' },
  'grok43':   { displayName: 'Grok 4.3',        shortName: 'Grok 4.3',    color: '#8a8a8a', order: 16.2, icon: VIEWS_BASE + 'model-icons/xai.svg', releaseDate: '2026-04-17' },
  'muse':     { displayName: 'Muse Spark 1.1',  shortName: 'Muse Spark',  color: '#0064e0', order: 18, icon: VIEWS_BASE + 'model-icons/meta.svg', releaseDate: '2026-07-09' },
  'muse12':   { displayName: 'Muse Spark 1.2', shortName: 'Muse Spark 1.2', color: '#003f8c', order: 17.9, icon: VIEWS_BASE + 'model-icons/meta.svg', releaseDate: '2026-08-05' },
  'musewonder': { displayName: 'Muse Wonder', shortName: 'Muse Wonder', color: '#2f6fe0', order: 17.9, icon: VIEWS_BASE + 'model-icons/meta.svg', releaseDate: '2026-10-12' },
  'musewonder-meta': { displayName: 'Muse Wonder (Meta API)', shortName: 'Muse Wonder (Meta)', color: '#1f4fb0', order: 17.9, icon: VIEWS_BASE + 'model-icons/meta.svg', releaseDate: '2026-10-12' },
  'museember': { displayName: 'Muse Ember', shortName: 'Muse Ember', color: '#e0702f', order: 17.95, icon: VIEWS_BASE + 'model-icons/meta.svg', releaseDate: '2026-11-09' },
  'muse13':   { displayName: 'Muse Spark 1.3', shortName: 'Muse Spark 1.3', color: '#4c8ff0', order: 17.8, icon: VIEWS_BASE + 'model-icons/meta.svg', releaseDate: '2026-09-02' },
  'mistrallarge4oss': { displayName: 'Mistral Large 4 (open weights)', shortName: 'Mistral L4 OSS', color: '#ff8205', order: 16.52, icon: VIEWS_BASE + 'model-icons/mistral.svg', releaseDate: '2026-10-29' },
  'inkling':  { displayName: 'Inkling',         shortName: 'Inkling',     color: '#343a40', order: 17, icon: VIEWS_BASE + 'model-icons/thinkingmachines.png', releaseDate: '2026-07-15' },
  'inkling2small': { displayName: 'Inkling 2 Small', shortName: 'Inkling 2 S', color: '#6c757d', order: 17.1, icon: VIEWS_BASE + 'model-icons/thinkingmachines.png', releaseDate: '2026-11-11' },
  'inkling2mini': { displayName: 'Inkling 2 Mini', shortName: 'Inkling 2 M', color: '#adb5bd', order: 17.2, icon: VIEWS_BASE + 'model-icons/thinkingmachines.png', releaseDate: '2026-11-20' },
  'musesparkopen': { displayName: 'Muse Spark Open', shortName: 'Muse Spark Open', color: '#00a3a3', order: 17.85, icon: VIEWS_BASE + 'model-icons/meta.svg', releaseDate: '2026-10-15' },
  'nemotron3ultra': { displayName: 'Nemotron 3 Ultra', shortName: 'Nemotron 3 Ultra', color: '#76b900', order: 19.2, icon: VIEWS_BASE + 'model-icons/nvidia.svg', releaseDate: '2026-06-04' },
  'nemotron35super': { displayName: 'Nemotron 3.5 Super', shortName: 'Nemotron 3.5 Super', color: '#4a7a00', order: 19.3, icon: VIEWS_BASE + 'model-icons/nvidia.svg', releaseDate: '2026-10-15' },
  'hy4preview': { displayName: 'Hy4 preview', shortName: 'Hy4 preview', color: '#0052d9', order: 19.4, icon: VIEWS_BASE + 'model-icons/tencent.png', releaseDate: '2026-08-27' },
  'ergo': { displayName: 'Amazon Ergo 1.0', shortName: 'Ergo 1.0', color: '#ff9900', order: 19.45, icon: VIEWS_BASE + 'model-icons/amazon.png', releaseDate: '2026-12-01' },
  'intellect4': { displayName: 'INTELLECT-4 (Prime Agent)', shortName: 'INTELLECT-4', color: '#8568db', order: 19.6, icon: VIEWS_BASE + 'model-icons/primeintellect.png', releaseDate: '2026-12-18' },
  'intellect4-max': { displayName: 'INTELLECT-4 max (Prime Agent)', shortName: 'INTELLECT-4 max', color: '#5c3ec2', order: 19.61, icon: VIEWS_BASE + 'model-icons/primeintellect.png', releaseDate: '2026-12-18' },
  'laguna':   { displayName: 'Laguna S 2.1',    shortName: 'Laguna S',    color: '#0891b2', order: 19, icon: VIEWS_BASE + 'model-icons/poolside.png', releaseDate: '2026-07-20' },
};

// Models whose weights are publicly downloadable. Matches a key exactly or any
// variant of it (`<key>-xhigh`, `glm53-prime`, `kimi31pro-modal`, …). Used by
// the cost scatter's "Open weights only" toggle.
const OPEN_WEIGHTS = [
  'glm', 'glm52', 'glm53', 'glm53flash',
  'gemma4', 'gptoss120b',
  'kimi', 'kimi26', 'kimi27', 'kimi3', 'kimi31pro',
  'kimi32flash', // weights not public (as of 2026-12-24); counted as open by choice
  'deepseek', 'deepseekflash', 'deepseekflash0731',
  'deepseek41flash', 'deepseek41flash1017', 'deepseek41flash1214',
  'qwen35', 'qwen38', 'qwen4-35b',
  'mistrallarge4oss', 'musesparkopen', 'nemotron3ultra', 'nemotron35super',
  'beam', 'laguna', 'inkling', 'inkling2small', 'inkling2mini',
  'intellect4', 'ergo',
];

function isOpenWeights(key) {
  return OPEN_WEIGHTS.some((b) => key === b || key.startsWith(b + '-'));
}

const SKILL_ORDER = [
  'attack', 'defence', 'strength', 'hitpoints',
  'ranged', 'prayer', 'magic', 'woodcutting',
  'fishing', 'mining', 'cooking', 'fletching',
  'crafting', 'smithing', 'firemaking', 'thieving',
];

const SKILL_DISPLAY = {
  attack: 'Attack', defence: 'Defence', strength: 'Strength', hitpoints: 'Hitpoints',
  ranged: 'Ranged', prayer: 'Prayer', magic: 'Magic', woodcutting: 'Woodcutting',
  fishing: 'Fishing', mining: 'Mining', cooking: 'Cooking', fletching: 'Fletching',
  crafting: 'Crafting', smithing: 'Smithing', firemaking: 'Firemaking', thieving: 'Thieving',
};

function formatXp(xp) {
  if (xp >= 1_000_000) return (xp / 1_000_000).toFixed(1) + 'M';
  if (xp >= 1_000) return (xp / 1_000).toFixed(1) + 'k';
  return String(xp);
}

function formatRate(rate) {
  if (rate >= 1000) return (rate / 1000).toFixed(1) + 'k/min';
  if (rate >= 1) return Math.round(rate) + '/min';
  if (rate > 0) return rate.toFixed(1) + '/min';
  return '0/min';
}

function sanitizePoints(points) {
  if (points.length < 3) return points;
  const result = [];
  for (let i = 0; i < points.length; i++) {
    const prev = i > 0 ? points[i - 1].y : 0;
    const next = i < points.length - 1 ? points[i + 1].y : points[i].y;
    if (points[i].y === 0 && prev > 0 && next > 0) continue;
    result.push(points[i]);
  }
  return result;
}

/** Extract raw XP points over time for a skill (used by trajectory views) */
function extractSkillPoints(skillData, skill, horizonMinutes) {
  if (!skillData || !skillData.samples || skillData.samples.length === 0) return [];
  const skillNameCaps = SKILL_DISPLAY[skill] || skill;

  const points = [];
  for (const s of skillData.samples) {
    const x = s.elapsedMs / 60000;
    if (x > horizonMinutes) break;
    let xp = 0;
    if (s.skills) {
      for (const [sName, sData] of Object.entries(s.skills)) {
        if (sName.toLowerCase() === skillNameCaps.toLowerCase() ||
            sName.toLowerCase() === skill.toLowerCase()) {
          xp = sData.xp || 0;
          break;
        }
      }
    }
    points.push({ x, y: xp });
  }

  return sanitizePoints(points);
}

/**
 * Extract peak XP rate (XP/min) over time for a skill.
 * Returns monotonically increasing points: at each sample, the running max of
 * per-window XP rates seen so far.
 */
function extractPeakRatePoints(skillData, skill, horizonMinutes) {
  if (!skillData || !skillData.samples || skillData.samples.length < 2) return [];
  const skillNameCaps = SKILL_DISPLAY[skill] || skill;

  function getXp(sample) {
    if (!sample.skills) return 0;
    for (const [sName, sData] of Object.entries(sample.skills)) {
      if (sName.toLowerCase() === skillNameCaps.toLowerCase() ||
          sName.toLowerCase() === skill.toLowerCase()) {
        return sData.xp || 0;
      }
    }
    return 0;
  }

  let peakRate = 0;
  const points = [];
  const samples = skillData.samples;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const x = s.elapsedMs / 60000;
    if (x > horizonMinutes) break;

    if (i > 0) {
      // window starts at the nearest earlier sample ≥ MIN_PEAK_WINDOW_MS back (i-1 normally)
      let k = i - 1;
      while (k > 0 && s.elapsedMs - samples[k].elapsedMs < MIN_PEAK_WINDOW_MS) k--;
      const prev = samples[k];
      const deltaXp = getXp(s) - getXp(prev);
      const deltaMs = s.elapsedMs - prev.elapsedMs;
      if (deltaMs >= MIN_PEAK_WINDOW_MS && deltaXp > 0) {
        const rate = (deltaXp / deltaMs) * 60000 / XP_NORMALIZATION_DIVISOR; // real-game XP/min
        if (rate > peakRate) peakRate = rate;
      }
    }

    points.push({ x, y: Math.round(peakRate) });
  }

  return points;
}
