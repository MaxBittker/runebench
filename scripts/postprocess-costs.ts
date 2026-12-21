#!/usr/bin/env bun
/**
 * Backfill cost_usd on Harbor trial results.
 *
 * Ported from vendor-runescape-rl/scripts/postprocess-costs.ts but reads the
 * pricing table from shared/pricing.ts so the UI and extractors agree.
 *
 * Walks a jobs directory, reads each trial's result.json + trajectory.json,
 * computes cost, and writes cost_usd back in-place when it's missing (or when
 * --force is set).
 *
 * claude-code trials are costed per API request from Claude Code's own session logs
 * (shared/claude-usage.ts), and their token totals are rewritten to match; Harbor's
 * originals are kept under agent_result.harbor_tokens. Everything else uses
 * n_input_tokens / n_cache_tokens / n_output_tokens.
 *
 * OpenCode-run trials already have cost_usd filled in (OpenCode reports it per
 * step). This script primarily helps claude-code, codex, and gemini-cli runs.
 *
 * Usage:
 *   bun scripts/postprocess-costs.ts                  # default: jobs/
 *   bun scripts/postprocess-costs.ts --jobs-dir eval_results
 *   bun scripts/postprocess-costs.ts --force          # overwrite existing cost_usd
 *   bun scripts/postprocess-costs.ts --force --models gpt54mini,gpt54nano
 *                                                     # force-recompute only for
 *                                                     # trials whose resolved
 *                                                     # pricing key is in the list
 */

import { readdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';
import { computeClaudeCost, computeCost, MODEL_PRICING, HARBOR_MODEL_PRICING } from '../shared/pricing';
import { readClaudeRequests } from '../shared/claude-usage';

// ── CLI args ────────────────────────────────────────────────────────
let jobsDir = join(process.cwd(), 'jobs');
let force = false;
let modelsFilter: Set<string> | null = null;
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--jobs-dir' && process.argv[i + 1]) {
    jobsDir = process.argv[++i];
    if (!jobsDir.startsWith('/')) jobsDir = join(process.cwd(), jobsDir);
  } else if (process.argv[i] === '--force') {
    force = true;
  } else if (process.argv[i] === '--models' && process.argv[i + 1]) {
    modelsFilter = new Set(process.argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
  }
}

function resolvePricingKey(modelName: string): string | null {
  if (MODEL_PRICING[modelName]) return modelName;
  if (HARBOR_MODEL_PRICING[modelName]) return HARBOR_MODEL_PRICING[modelName];
  return null;
}

/**
 * Summed `steps[].metrics.cost_usd` from agent/trajectory.json. OpenCode reports the
 * real provider cost per step (cache-write premiums included), so this is the
 * authoritative cost for OpenCode runs.
 */
function readPerStepCost(trialDir: string): number {
  const trajPath = join(trialDir, 'agent', 'trajectory.json');
  if (!existsSync(trajPath)) return 0;
  let sum = 0;
  try {
    const steps = JSON.parse(readFileSync(trajPath, 'utf-8')).steps;
    for (const s of Array.isArray(steps) ? steps : []) {
      if (typeof s?.metrics?.cost_usd === 'number') sum += s.metrics.cost_usd;
    }
  } catch {}
  return sum;
}

/**
 * OpenCode bakes its per-step cost from the model entry the adapter declared at
 * run time. When that was a stand-in card and the real card is a uniform
 * multiple of it (every component, incl. zero cache writes), rescale here —
 * keyed by job-dir name token.
 *   gemini4neon-*  — ran pre-GA (gemini-4-cobalt-eap) with OpenCode / agy_adapter
 *                    per-step cost at the Argon $4/$20/$0.20 stand-in; Neon's
 *                    card is $3/$15/$0.15 (×0.75) and Google reports 0 writes.
 *   deepseek41flash*  — DeepSeek bills 2× in weekday UTC peak windows; OpenCode
 *                    costs every step at the off-peak list rate. Shown at a
 *                    50/50 peak/off-peak blend (×1.5), matching pricing.ts.
 */
const PER_STEP_COST_SCALE: Array<[RegExp, number]> = [
  [/[/-]gemini4neon-(?:oc2|agy|agy-high)-\d{8}-/, 0.75],
  [/[/-]deepseek41flash(?:1017|1214)?(?:-max)?-\d{8}-/, 1.5],
];
function perStepCostScale(trialDir: string): number {
  for (const [re, k] of PER_STEP_COST_SCALE) if (re.test(trialDir)) return k;
  return 1;
}

if (!existsSync(jobsDir)) {
  console.error(`Directory not found: ${jobsDir}`);
  process.exit(1);
}

// ── Walk trial dirs ─────────────────────────────────────────────────
let updated = 0;
let skippedNoChange = 0;
let skippedNoTokens = 0;
let skippedNoPricing = 0;

function processTrialDir(trialDir: string) {
  const resultPath = join(trialDir, 'result.json');
  if (!existsSync(resultPath)) return;

  const result = JSON.parse(readFileSync(resultPath, 'utf-8'));

  // Resolve model name (prefer agent_info.model_info which is post-run truth)
  const cfgAgent = result.config?.agent || {};
  const modelInfo = result.agent_info?.model_info || {};
  let modelName = cfgAgent.model_name || '';
  if (modelInfo.provider && modelInfo.name) {
    modelName = `${modelInfo.provider}/${modelInfo.name}`;
  }

  // Rows whose rate card differs from the base model's but share its harbor
  // model id — the job-dir name token is the only signal.
  //   opus5-fast      — fast mode is 2x the standard claude-opus-5 rates.
  //   gpt56*-fast     — codex service_tier="fast" (premium-speed serving).
  //   opus55(-xhigh)  — 2026-09-18 pre-GA runs of claude-opus-5-5 under its
  //                     pre-release harbor id; priced at the GA rate card.
  //   opus5(-low|-medium|-xhigh) — pre-GA runs of claude-opus-5, likewise.
  const harborModel = modelName;
  if (/[/-]opus5-fast-/.test(trialDir)) modelName = 'opus5-fast';
  if (/[/-]opus5(?:-(?:low|medium|xhigh))?-\d{8}-/.test(trialDir)) modelName = 'opus5';
  if (/[/-]opus55(?:-xhigh)?-\d{8}-/.test(trialDir)) modelName = 'opus55';
  const gpt56Fast = /[/-](gpt56(?:terra|luna)?)-fast-/.exec(trialDir);
  if (gpt56Fast) modelName = `${gpt56Fast[1]}-fast`;

  const ar = result.agent_result || {};
  const inputTokens = ar.n_input_tokens || 0;
  const cacheTokens = ar.n_cache_tokens || 0;
  const outputTokens = ar.n_output_tokens || 0;

  const claudeRequests =
    result.agent_info?.name === 'claude-code' ? readClaudeRequests(trialDir) : [];
  const perStepCost = readPerStepCost(trialDir);

  if (inputTokens === 0 && outputTokens === 0 && perStepCost === 0) {
    skippedNoTokens++;
    return;
  }

  // Cost source priority:
  //   1. claude-code: per request from its session logs.
  //   2. OpenCode: its real per-step cost.
  //   3. codex / gemini-cli: flat formula on the trial totals.
  let cost: number | null;
  if (claudeRequests.length > 0) {
    cost = computeClaudeCost(modelName, harborModel, claudeRequests);
  } else if (perStepCost > 0) {
    cost = perStepCost * perStepCostScale(trialDir);
  } else {
    cost = computeCost(modelName, inputTokens, cacheTokens, outputTokens);
  }
  if (cost === null) {
    skippedNoPricing++;
    return;
  }

  // If a models filter is set, force only applies to matching models
  const pricingKey = resolvePricingKey(modelName);
  const forceThis = force && (modelsFilter === null || (pricingKey !== null && modelsFilter.has(pricingKey)));

  // Write cost_usd back if missing or forced for this model
  let dirty = false;
  if (ar.cost_usd == null || forceThis) {
    ar.cost_usd = Math.round(cost * 1_000_000) / 1_000_000;
    if (claudeRequests.length > 0) {
      const sum = (f: (r: (typeof claudeRequests)[number]) => number) =>
        claudeRequests.reduce((n, r) => n + f(r), 0);
      ar.harbor_tokens ??= { input: inputTokens, cache: cacheTokens, output: outputTokens };
      ar.n_input_tokens = sum((r) => r.input + r.cacheRead + r.cacheWrite5m + r.cacheWrite1h);
      ar.n_cache_tokens = sum((r) => r.cacheRead);
      ar.n_cache_write_tokens = sum((r) => r.cacheWrite5m + r.cacheWrite1h);
      ar.n_output_tokens = sum((r) => r.output);
    }
    result.agent_result = ar;
    dirty = true;
  }
  if (dirty) writeFileSync(resultPath, JSON.stringify(result, null, 2));

  // Mirror into trajectory.json final_metrics.total_cost_usd
  const trajPath = join(trialDir, 'agent', 'trajectory.json');
  if (existsSync(trajPath)) {
    try {
      const traj = JSON.parse(readFileSync(trajPath, 'utf-8'));
      const fm = traj.final_metrics;
      if (fm && (fm.total_cost_usd == null || forceThis)) {
        fm.total_cost_usd = Math.round(cost * 1_000_000) / 1_000_000;
        traj.final_metrics = fm;
        writeFileSync(trajPath, JSON.stringify(traj, null, 2));
      }
    } catch {}
  }

  if (dirty) updated++;
  else skippedNoChange++;
}

function isTrialDir(dir: string): boolean {
  return existsSync(join(dir, 'agent')) || existsSync(join(dir, 'verifier'));
}

const topEntries = readdirSync(jobsDir, { withFileTypes: true });
for (const entry of topEntries) {
  if (!entry.isDirectory()) continue;
  const jobDir = join(jobsDir, entry.name);

  try {
    const subEntries = readdirSync(jobDir, { withFileTypes: true });
    for (const sub of subEntries) {
      if (!sub.isDirectory()) continue;
      const subDir = join(jobDir, sub.name);
      if (isTrialDir(subDir)) processTrialDir(subDir);
    }
  } catch {}

  if (isTrialDir(jobDir)) processTrialDir(jobDir);
}

console.log(`Updated ${updated} trial(s).`);
console.log(`  skipped ${skippedNoChange} already-had-cost`);
console.log(`  skipped ${skippedNoTokens} no-token-data`);
console.log(`  skipped ${skippedNoPricing} no-pricing-for-model`);
