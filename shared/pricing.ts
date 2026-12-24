/**
 * Single source of truth for model pricing.
 *
 * Two representations:
 *   MODEL_PRICING (by internal label: "opus", "sonnet46", "codex53", ...)
 *     — matches the labels used in run scripts and view data.
 *   HARBOR_MODEL_PRICING (by provider/name: "anthropic/claude-opus-4-6", ...)
 *     — matches the model IDs Harbor records in result.json.
 *
 * Prices are per-token (USD). Source: https://models.dev/api.json where
 * available; manually curated for preview/private models.
 *
 * Used by:
 *   - scripts/postprocess-costs.ts (backfill cost_usd on Harbor result.json)
 *   - extractors/extract-*-results.ts (emit costUsd into _data.js)
 *   - views/graph-gold.html, app/components/CostTable.js (display)
 */

import type { ClaudeRequestUsage } from './claude-usage';

export interface ModelPricing {
  /** USD per input token (non-cached). */
  input: number;
  /** USD per cached-input token (cache READ). */
  cachedInput: number;
  /**
   * USD per cache-WRITE (creation) token, for reference. Anthropic costs don't read
   * this: computeClaudeCost prices each write by its actual cache lifetime (5-min
   * 1.25× input, 1h 2× input). OpenAI/Gemini writes are counted as normal input
   * (no write bucket is reported), so for them it is inert.
   */
  cacheWrite: number;
  /** USD per output token. */
  output: number;
  /**
   * Long-context rate card: a request whose prompt (input + cache reads + cache
   * writes) exceeds `thresholdTokens` bills ALL its tokens at these rates. Needs
   * per-request token counts, so only computeClaudeCost applies it.
   */
  longContext?: { thresholdTokens: number; input: number; cachedInput: number; cacheWrite: number; output: number };
}

/** By internal label used in rs-bench2 (opus, sonnet46, gpt54, ...). */
export const MODEL_PRICING: Record<string, ModelPricing> = {
  // Anthropic: cacheWrite = 1.25× input (5-min ephemeral cache).
  // Fable 5: published rate card $10/M input, $50/M output (above Opus). Anthropic
  // cache: read 0.1× input, 5-min cache write 1.25× input.
  'fable-5':    { input: 10e-6,   cachedInput: 1e-6,     cacheWrite: 12.5e-6,  output: 50e-6 },
  // Fable 5.1 (claude-fable-5-1, 2026-09-01): same $10/$50 tier as Fable 5; cache
  // reads dropped to $0.25/M (0.025×). 5-min cache write stays 1.25× input.
  fable51:      { input: 10e-6,   cachedInput: 0.25e-6,  cacheWrite: 12.5e-6,  output: 50e-6 },
  // Fable 5.2 (claude-fable-5-2, GA 2026-11-09): $8/M input, $40/M output (20% below
  // 5.1), cache read $0.20/M. The fable52 row runs via subscription OAuth, which uses
  // the 1h cache bucket, so cacheWrite is the 1h rate $16/M (2×), not 5-min $10/M.
  fable52:      { input: 8e-6,    cachedInput: 0.2e-6,   cacheWrite: 16e-6,    output: 40e-6 },
  // Opus 5.6 (claude-opus-5-6, GA 2026-12-21): $4/M input, $20/M output, cache read
  // $0.20/M, 5m write $5, 1h write $8 (platform.claude.com/docs/en/models/opus-5-6/overview).
  // Claude rows are priced per request from session logs (computeClaudeCost: real
  // 5m/1h write split); cacheWrite here is the 1h rate since the rows run via OAuth.
  opus56:       { input: 4e-6,    cachedInput: 0.2e-6,   cacheWrite: 8e-6,     output: 20e-6 },
  // Sonnet 5.6 (claude-sonnet-5-6, GA 2026-12-21): $2/M input, $10/M output, cache read
  // $0.10/M (half of Sonnet 5.5's), 5m write $2.50, 1h write $4. OAuth rows → 1h rate.
  sonnet56:     { input: 2e-6,    cachedInput: 0.1e-6,   cacheWrite: 4e-6,     output: 10e-6 },
  // Opus 5.5 (claude-opus-5-5, GA 2026-09-22): $4/M input, $20/M output, cache
  // read $0.20/M (0.05×). The opus55 / opus55-xhigh rows are the 2026-09-18
  // pre-GA runs of the same model via subscription OAuth (1h cache bucket), so
  // cacheWrite is the 1h rate $8/M (2×). An API-key run (5-min bucket) would be
  // $5/M (1.25×) — split the key if one is ever added. postprocess-costs maps
  // these job dirs here off the '-opus55-' token (the harbor model id is the
  // pre-release id).
  opus55:       { input: 4e-6,    cachedInput: 0.2e-6,   cacheWrite: 8e-6,     output: 20e-6 },
  // Opus 5, launched 2026-07-24: standard $5/$25 (same rate card as 4.8).
  // Fast mode (2.5x speed) is 2x base: $10/$50; cache multipliers apply on the
  // fast rates (read 0.1x, 5-min write 1.25x). Fast runs share the harbor model
  // id 'anthropic/claude-opus-5' with standard runs — postprocess-costs keys
  // the fast row off the '-opus5-fast-' job-dir token instead.
  opus5:        { input: 5e-6,    cachedInput: 0.5e-6,   cacheWrite: 6.25e-6,  output: 25e-6 },
  // opus5-fast ran via subscription OAuth (run-claude-oauth-30m.sh + CLAUDE_FAST=1),
  // which writes the 1h cache bucket → cacheWrite = 2× fast input, not 5-min 1.25×.
  'opus5-fast': { input: 10e-6,   cachedInput: 1e-6,     cacheWrite: 20e-6,    output: 50e-6 },
  opus48:       { input: 5e-6,    cachedInput: 0.5e-6,   cacheWrite: 6.25e-6,  output: 25e-6 }, // same rate card as 4.7
  'opus48-max': { input: 5e-6,    cachedInput: 0.5e-6,   cacheWrite: 6.25e-6,  output: 25e-6 },
  opus47:       { input: 5e-6,    cachedInput: 0.5e-6,   cacheWrite: 6.25e-6,  output: 25e-6 },
  opus:         { input: 5e-6,    cachedInput: 0.5e-6,   cacheWrite: 6.25e-6,  output: 25e-6 },
  opus45:       { input: 5e-6,    cachedInput: 0.5e-6,   cacheWrite: 6.25e-6,  output: 25e-6 },
  // Sonnet 5.5 (claude-sonnet-5-5, GA 2026-09-28): same card as Sonnet 5 — $2/M in,
  // $10/M out, cache read $0.20/M, 5-min cache write $2.50/M (1.25×).
  // Run via OpenRouter with an API key (scripts/run-sonnet55-30m.sh).
  sonnet55:     { input: 2e-6,    cachedInput: 0.2e-6,   cacheWrite: 2.5e-6,   output: 10e-6 },
  'sonnet55-xhigh': { input: 2e-6, cachedInput: 0.2e-6,  cacheWrite: 2.5e-6,   output: 10e-6 },
  // Sonnet 5: $2/M in, $10/M out, cache read $0.20/M — the launch price became the
  // standard price (the planned $3/$15 increase never happened). 5-min cache write 1.25×.
  sonnet5:      { input: 2e-6,    cachedInput: 0.2e-6,   cacheWrite: 2.5e-6,   output: 10e-6 },
  // Same rate card as sonnet5 — xhigh effort just emits more thinking (billed as output).
  'sonnet5-xhigh': { input: 2e-6, cachedInput: 0.2e-6,   cacheWrite: 2.5e-6,   output: 10e-6 },
  sonnet46:     { input: 3e-6,    cachedInput: 0.3e-6,   cacheWrite: 3.75e-6,  output: 15e-6 },
  sonnet45:     { input: 3e-6,    cachedInput: 0.3e-6,   cacheWrite: 3.75e-6,  output: 15e-6 },
  // Sonnet 4 (claude-sonnet-4, 2025-05-22): $3/$15 card, via OpenRouter (Bedrock endpoint)
  // with claude-code (scripts/run-claude-openrouter-30m.sh).
  sonnet4:      { input: 3e-6,    cachedInput: 0.3e-6,   cacheWrite: 3.75e-6,  output: 15e-6 },
  // Haiku 5.5 (claude-haiku-5-5, GA 2026-10-07): $0.10/$0.50, cache read $0.01,
  // 5-min cache write $0.125 for prompts ≤100k tokens; the WHOLE request bills 5×
  // ($0.50/$2.50, read $0.05, write $0.625) once its prompt exceeds 100k.
  haiku55:      { input: 0.1e-6,  cachedInput: 0.01e-6,  cacheWrite: 0.125e-6, output: 0.5e-6,
    longContext: { thresholdTokens: 100_000, input: 0.5e-6, cachedInput: 0.05e-6, cacheWrite: 0.625e-6, output: 2.5e-6 } },
  haiku:        { input: 1e-6,    cachedInput: 0.1e-6,   cacheWrite: 1.25e-6,  output: 5e-6 },
  // OpenAI/Gemini/OpenRouter: no separate cache-write premium → cacheWrite = input (inert).
  codex:        { input: 1.75e-6, cachedInput: 0.175e-6, cacheWrite: 1.75e-6,  output: 14e-6 }, // gpt-5.2-codex
  codex53:      { input: 1.75e-6, cachedInput: 0.175e-6, cacheWrite: 1.75e-6,  output: 14e-6 },
  gpt54:        { input: 2.5e-6,  cachedInput: 0.25e-6,  cacheWrite: 2.5e-6,   output: 15e-6 },
  gpt54mini:    { input: 0.75e-6, cachedInput: 0.075e-6, cacheWrite: 0.75e-6,  output: 4.5e-6 },
  gpt54nano:    { input: 0.2e-6,  cachedInput: 0.02e-6,  cacheWrite: 0.2e-6,   output: 1.25e-6 },
  gpt55:        { input: 5e-6,    cachedInput: 0.5e-6,   cacheWrite: 5e-6,     output: 30e-6 },
  // gpt-5.6 family, released 2026-07-09. Sol matches gpt-5.5's $5/$30 rate card.
  // 2026-07-30 price cut (openai.com/index/advancing-the-price-performance-
  // frontier-with-gpt-5-6): Terra $2.50/$15 → $2/$12, Luna $1/$6 → $0.20/$1.20;
  // Sol unchanged. Pre-cut runs were --force-backfilled to the NEW rates on
  // 2026-07-30 (leaderboard shows current replication cost, not historical). 5.6
  // introduces a 1.25× cache-write premium (inert unless usage reports a write
  // bucket). xhigh variants share the base rate card — higher effort just
  // emits more reasoning tokens (billed as output).
  // gpt-6-astra, released 2026-09-03 (openai.com/index/gpt-6-astra). $10/$50,
  // cache read $1 (0.1x), cache write $12.50 (1.25x). Requests >272K input
  // tokens reprice the WHOLE request 2x in / 1.5x out — not modelled here
  // (codex compaction keeps the benchmark well under it). Fast tier = 2x.
  gpt6astra:    { input: 10e-6,   cachedInput: 1e-6,     cacheWrite: 12.5e-6,  output: 50e-6 },
  // gpt-6-sol / gpt-6-luna, released 2026-09-22 (developers.openai.com/api/docs/
  // pricing). Same shape as astra: cache read 0.1x, cache write 1.25x, long-
  // context (>272K) repricing 2x in / 1.5x out not modelled, fast tier 2x.
  // OpenAI states these are permanent (non-promotional) rates.
  gpt6sol:      { input: 2e-6,    cachedInput: 0.2e-6,   cacheWrite: 2.5e-6,   output: 10e-6 },
  gpt6luna:     { input: 0.1e-6,  cachedInput: 0.01e-6,  cacheWrite: 0.125e-6, output: 0.5e-6 },
  // gpt-6.1-sol, released 2026-09-29 (developers.openai.com/api/docs/models/
  // gpt-6.1-sol). Same $2/$10 as gpt-6-sol but cache read is $0.10 (0.05x, half
  // of 6-sol's); cache write 1.25x. Long-context (>272K) 2x/1.5x not modelled.
  gpt61sol:     { input: 2e-6,    cachedInput: 0.1e-6,   cacheWrite: 2.5e-6,   output: 10e-6 },
  // gpt-6.1-terra, released 2026-10-26 (openai.com/index/introducing-gpt-6-1-terra):
  // $1 in / $0.05 cache read / $1.25 cache write / $5 out — half of 5.6 Terra.
  gpt61terra:   { input: 1e-6,    cachedInput: 0.05e-6,  cacheWrite: 1.25e-6,  output: 5e-6 },
  // gpt-6.2-astra / gpt-6.2-sol, released 2026-11-17 (openai.com/index/
  // introducing-gpt-6-2-astra-sol; developers.openai.com/api/docs/pricing).
  // Astra $8/$40 (20% below 6 Astra), cache read $0.40 (0.05x); Sol unchanged
  // from 6.1 Sol. Cache write 1.25x (30m tier). Long-context (>272K) 2x/1.5x
  // not modelled.
  gpt62astra:   { input: 8e-6,    cachedInput: 0.4e-6,   cacheWrite: 10e-6,    output: 40e-6 },
  // gpt-6.3-astra, released 2026-12-11 (developers.openai.com/api/docs/pricing,
  // checked 2026-12-11): identical to the 6.2 Astra card — $8 / $0.40 cache
  // read / $10 cache write (30m tier) / $40 out. Long-context (>272K) 2x/1.5x
  // not modelled.
  gpt63astra:   { input: 8e-6,    cachedInput: 0.4e-6,   cacheWrite: 10e-6,    output: 40e-6 },
  gpt62sol:     { input: 2e-6,    cachedInput: 0.1e-6,   cacheWrite: 2.5e-6,   output: 10e-6 },
  gpt56:        { input: 5e-6,    cachedInput: 0.5e-6,   cacheWrite: 6.25e-6,  output: 30e-6 },
  'gpt56-xhigh': { input: 5e-6,   cachedInput: 0.5e-6,   cacheWrite: 6.25e-6,  output: 30e-6 },
  gpt56terra:   { input: 2e-6,    cachedInput: 0.2e-6,   cacheWrite: 2.5e-6,   output: 12e-6 },
  'gpt56terra-xhigh': { input: 2e-6, cachedInput: 0.2e-6, cacheWrite: 2.5e-6, output: 12e-6 },
  gpt56luna:    { input: 0.2e-6,  cachedInput: 0.02e-6,  cacheWrite: 0.25e-6,  output: 1.2e-6 },
  'gpt56luna-xhigh': { input: 0.2e-6, cachedInput: 0.02e-6, cacheWrite: 0.25e-6, output: 1.2e-6 },
  // Fast rows: codex `service_tier = "fast"`, which goes out as the API's
  // "priority" tier. Priority serving bills 2.5x the standard rate card (vs
  // opus5-fast's 2x). The family's 1.25x cache-write premium and 0.1x cache
  // read apply on the FAST rates, not the base ones.
  // These share a harbor model id with their base row, so postprocess-costs
  // keys them off the '-gpt56*-fast-' job-dir token — same trick as opus5-fast.
  // cost_usd is cached in jobs/, so changing these needs:
  //   bun scripts/postprocess-costs.ts --force --models gpt56-fast,gpt56terra-fast,gpt56luna-fast
  'gpt56-fast':      { input: 12.5e-6, cachedInput: 1.25e-6,  cacheWrite: 15.625e-6, output: 75e-6 },
  'gpt56terra-fast': { input: 5e-6,    cachedInput: 0.5e-6,   cacheWrite: 6.25e-6,   output: 30e-6 },
  'gpt56luna-fast':  { input: 0.5e-6,  cachedInput: 0.05e-6,  cacheWrite: 0.625e-6,  output: 3e-6 },
  gemini:       { input: 2e-6,    cachedInput: 0.2e-6,   cacheWrite: 2e-6,     output: 12e-6 },
  gemini31:     { input: 2e-6,    cachedInput: 0.2e-6,   cacheWrite: 2e-6,     output: 12e-6 },
  geminiflash:  { input: 0.5e-6,  cachedInput: 0.05e-6,  cacheWrite: 0.5e-6,   output: 3e-6 },
  gemini35flash:{ input: 1.5e-6,  cachedInput: 0.15e-6,  cacheWrite: 1.5e-6,   output: 9e-6 },
  // Same per-token rates as gemini35flash — thinking_level=high just emits more
  // thinking tokens (billed as output), it doesn't change the rate card.
  'gemini35flash-high': { input: 1.5e-6, cachedInput: 0.15e-6, cacheWrite: 1.5e-6, output: 9e-6 },
  // gemini-3.6-flash / gemini-3.5-flash-lite, launched 2026-07-21 (Google blog +
  // models.dev). 3.6 keeps 3.5 Flash's input rate but drops output $9 → $7.50.
  // Run via OpenCode (google provider) which reports native cost_usd from the
  // same models.dev rates — these entries are for display/backfill parity only.
  gemini36flash:     { input: 1.5e-6, cachedInput: 0.15e-6, cacheWrite: 1.5e-6, output: 7.5e-6 },
  // gemini-3.7-flash, launched 2026-08-13 (models.dev) — halves 3.6 Flash's
  // rates ($0.75/$3.75, cache read $0.075). Same OpenCode-native cost note.
  gemini37flash:     { input: 0.75e-6, cachedInput: 0.075e-6, cacheWrite: 0.75e-6, output: 3.75e-6 },
  // gemini-3.8-flash, launched 2026-09-02 — same rate card as 3.7 Flash
  // (models.dev + OpenRouter). Run via OpenRouter (Google first-party
  // endpoints), OpenCode-native cost; entry for display/backfill parity.
  gemini38flash:     { input: 0.75e-6, cachedInput: 0.075e-6, cacheWrite: 0.75e-6, output: 3.75e-6 },
  // gemini-4-argon, OpenRouter 2026-10-13 — Google's REGULAR standard-tier card
  // ($4/$20, cache read $0.20, cache write $0.375). Launch billing is an
  // introductory half-price promo ($2/$10); the row displays the regular price,
  // like muse12/13. Keep in sync with Gemini4ArgonOpenCode._build_opencode_config.
  // Gemini 4 Carbon EAP: price unknown — Argon regular card as a stand-in (keep in sync w/ gemini_oc_adapter.py)
  'gemini4carbon-agy-high': { input: 4e-6, cachedInput: 0.2e-6, cacheWrite: 0.375e-6, output: 20e-6 }, // Carbon EAP high via agy — Argon card stand-in
  // Gemini 4 Neon (gemini-4-neon, GA 2026-11-18; ran pre-GA as gemini-4-cobalt-eap):
  // official standard paid tier $3/$15, cached input $0.15, implicit caching only
  // (no cache-write charge). The OC2 run's per-step OpenCode cost was computed at
  // the Argon $4/$20 stand-in — postprocess-costs rescales it (PER_STEP_COST_SCALE).
  'gemini4neon-agy-high': { input: 3e-6, cachedInput: 0.15e-6, cacheWrite: 3e-6, output: 15e-6 }, // Neon high via agy API-key + proxy
  'gemini4neon-oc2': { input: 3e-6, cachedInput: 0.15e-6, cacheWrite: 3e-6, output: 15e-6 }, // Neon via OpenCode 2
  'gemini4neon-agy': { input: 3e-6, cachedInput: 0.15e-6, cacheWrite: 3e-6, output: 15e-6 }, // Neon via agy API-key + proxy
  'gemini4carbon-agy': { input: 4e-6, cachedInput: 0.2e-6, cacheWrite: 0.375e-6, output: 20e-6 }, // Carbon EAP via agy subscription — Argon card stand-in
  gemini4carbon:     { input: 4e-6, cachedInput: 0.2e-6, cacheWrite: 0.375e-6, output: 20e-6 },
  gemini4argon:      { input: 4e-6, cachedInput: 0.2e-6, cacheWrite: 0.375e-6, output: 20e-6 },
  // Gemini Helium (gemini-helium, GA 2026-12-18), run via agy on the consumer subscription
  // (billed $0); shown at Google's standard paid tier $1.50/$7.50, cached $0.075, implicit
  // caching only (no write charge). Keep in sync with _PRICE_CARDS in agents/agy_adapter.py.
  'geminihelium-agy': { input: 1.5e-6, cachedInput: 0.075e-6, cacheWrite: 1.5e-6, output: 7.5e-6 },
  // Reflection Beam-1.0-501B-A23B, run direct on api.reflection.ai (no public
  // rate card). Priced at OpenRouter's default route, 2026-10-19
  // (reflection/beam-1.0-501b-a23b → CoreWeave fp4): $0.30/$1.00 per 1M, cache
  // read $0.04. Other OR endpoints: Nebius $0.25/$1.00, Together $0.40/$1.20,
  // BaseTen $1.30/$4.30. No cache-write premium → cacheWrite = input (inert).
  beam:              { input: 0.3e-6, cachedInput: 0.04e-6, cacheWrite: 0.3e-6, output: 1e-6 },
  gemini35flashlite: { input: 0.3e-6, cachedInput: 0.03e-6, cacheWrite: 0.3e-6, output: 2.5e-6 },
  glm:          { input: 0.72e-6,   cachedInput: 0,        cacheWrite: 0.72e-6,   output: 2.3e-6 },
  glm52:        { input: 1.4e-6,    cachedInput: 0,        cacheWrite: 1.4e-6,    output: 4.4e-6 }, // z-ai/glm-5.2, OpenRouter 2026-06-16
  // z-ai/glm-5.2 pinned to the WandB fp4 endpoint, OpenRouter 2026-07-17.
  // Native OpenCode cost is accurate (rates declared in glm52wandb_adapter.py).
  'glm52-wandb': { input: 1.39e-6,  cachedInput: 0.26e-6,  cacheWrite: 1.39e-6,   output: 4.4e-6 },
  // glm-5.3 via the z.ai GLM Coding Plan direct (api.z.ai/api/coding/paas/v4),
  // launched 2026-08-14 as a coding-plan exclusive — no pay-as-you-go per-token
  // rate published yet. Displayed at GLM-5.2's official list rate ($1.40/$4.40
  // per 1M, cache read $0.26) as a stand-in, by the same comparability decision
  // as muse12 (subscription billing isn't comparable to per-token rows).
  // Keep in sync with the per-1M `cost` block in agents/glm53_adapter.py, and
  // update BOTH when z.ai publishes real 5.3 rates (then re-run
  // postprocess-costs --force --models glm53 + re-extract).
  glm53:        { input: 1.4e-6,    cachedInput: 0.26e-6,  cacheWrite: 1.4e-6,    output: 4.4e-6 },
  // z-ai/glm-5.3 via OpenRouter pinned to the PrimeIntellect endpoint, 2026-10-01
  // (OpenRouter list rate). Native OpenCode cost (rates declared in glm53prime_adapter.py).
  'glm53-prime': { input: 1.4e-6,  cachedInput: 0.26e-6,  cacheWrite: 1.4e-6,    output: 4.4e-6 },
  // z-ai/glm-5.3-flash via OpenRouter (Z.AI endpoint), listed 2026-08-26:
  // $0.075/$0.25 per 1M, cache read $0.015. OpenCode-native cost.
  glm53flash:   { input: 0.075e-6,  cachedInput: 0.015e-6, cacheWrite: 0.075e-6,  output: 0.25e-6 },
  // google/gemma-4-31b-it pinned to Cerebras fp16, OpenRouter 2026-07-17 (cache read = full
  // input price). Friendli was the original pick but its endpoint rejects tool calls.
  gemma4:       { input: 0.99e-6,   cachedInput: 0.99e-6,  cacheWrite: 0.99e-6,   output: 1.49e-6 },
  // openai/gpt-oss-120b pinned to Cerebras fp16, OpenRouter 2026-07-17 (cache read = full input price).
  gptoss120b:   { input: 0.35e-6,   cachedInput: 0.35e-6,  cacheWrite: 0.35e-6,   output: 0.75e-6 },
  kimi:         { input: 0.6e-6,    cachedInput: 0.1e-6,   cacheWrite: 0.6e-6,    output: 3e-6 },
  qwen35:       { input: 0.1625e-6, cachedInput: 0,        cacheWrite: 0.1625e-6, output: 1.3e-6 },
  qwen3max:     { input: 0.78e-6,   cachedInput: 0,        cacheWrite: 0.78e-6,   output: 3.9e-6 },
  // OpenRouter listed rates as of 2026-06-09.
  // qwen3.7-max: Alibaba bills cache writes at 1.25× input (like Anthropic).
  qwen37max:    { input: 1.25e-6,   cachedInput: 0.25e-6,  cacheWrite: 1.5625e-6, output: 3.75e-6 },
  // qwen/qwen3.8-max, OpenRouter (Alibaba, sole provider) 2026-08-12.
  // $2/$6 per 1M; cache read $0.25/1M, cache write $2.50/1M (1.25× input).
  qwen38max:    { input: 2e-6,       cachedInput: 0.25e-6,  cacheWrite: 2.5e-6,    output: 6e-6 },
  // qwen/qwen3.8-27b, OpenRouter model-level rates 2026-08-16 ($0.45/$3.20 per 1M,
  // cache read $0.05/1M). Unpinned — routes across Chutes fp8 ($0.40/$3.00) and
  // AkashML bf16 ($0.45/$3.20), both tool-capable. No cache-write premium →
  // cacheWrite = input (inert).
  qwen38:       { input: 0.45e-6,    cachedInput: 0.05e-6,  cacheWrite: 0.45e-6,   output: 3.2e-6 },
  // Qwen4, OpenRouter pinned to first-party Alibaba, 2026-12-24. Max is shown at list
  // price (OpenRouter had a 5% discount). Keep in sync with agents/qwen4_adapter.py.
  qwen4max:     { input: 1.5e-6,     cachedInput: 0.075e-6, cacheWrite: 1.875e-6,  output: 4.5e-6 },
  'qwen4-35b':  { input: 0.06e-6,    cachedInput: 0.003e-6, cacheWrite: 0.075e-6,  output: 0.36e-6 },
  deepseek:     { input: 0.435e-6,  cachedInput: 0.003625e-6, cacheWrite: 0.435e-6, output: 0.87e-6 }, // deepseek-v4-pro
  // deepseek-v4-flash, OpenRouter 2026-07-21. No cache-write premium → cacheWrite = input (inert).
  deepseekflash: { input: 0.0938e-6, cachedInput: 0.01876e-6, cacheWrite: 0.0938e-6, output: 0.1876e-6 },
  // deepseek-v4-flash-0731 pinned to DeepInfra fp4, OpenRouter 2026-08-03 ($0.09/$0.18
  // per 1M, cache read $0.018). No cache-write premium → cacheWrite = input (inert).
  // Keep in sync with the per-1M `cost` block in agents/deepseek_adapter.py (cost
  // declared in opencode.json → OpenCode reports real cost_usd; postprocess-costs
  // needs --force to override it).
  deepseekflash0731: { input: 0.09e-6, cachedInput: 0.018e-6, cacheWrite: 0.09e-6, output: 0.18e-6 },
  // DeepSeek V4.1 Flash (all snapshots), pinned to the DeepSeek first-party endpoint via OpenRouter.
  // Off-peak list $0.15/$0.60 per 1M, cache read $0.003; DeepSeek bills 2x in weekday UTC peak
  // windows (01-04, 06-10). Shown at a 50/50 peak/off-peak blend = 1.5x off-peak. OpenCode's
  // per-step cost is off-peak, so postprocess-costs.ts scales it x1.5 (PER_STEP_COST_SCALE).
  // No cache-write premium → cacheWrite = input (inert).
  deepseek41flash:           { input: 0.225e-6, cachedInput: 0.0045e-6, cacheWrite: 0.225e-6, output: 0.9e-6 },
  deepseek41flash1017:       { input: 0.225e-6, cachedInput: 0.0045e-6, cacheWrite: 0.225e-6, output: 0.9e-6 },
  // 1214 checkpoint (2026-12-14); -max = reasoning.effort max.
  deepseek41flash1214:       { input: 0.225e-6, cachedInput: 0.0045e-6, cacheWrite: 0.225e-6, output: 0.9e-6 },
  'deepseek41flash1214-max': { input: 0.225e-6, cachedInput: 0.0045e-6, cacheWrite: 0.225e-6, output: 0.9e-6 },
  // GPT-4o 2024-08-06 snapshot, OpenAI first-party via OpenRouter (rates declared in gpt4o_adapter.py).
  gpt4o:        { input: 2.5e-6,  cachedInput: 1.25e-6,  cacheWrite: 2.5e-6,   output: 10e-6 },
  // mistralai/mistral-large-4-0 via OpenRouter (Mistral endpoint), open-weight release (2026-10-29;
  // the slug's Oct-6 preview checkpoint is gone): $0.70/$2.10 per 1M, cache read $0.07, reasoning on by
  // default. OpenCode-native cost (rates declared in mistrallarge4_adapter.py).
  mistrallarge4oss: { input: 0.7e-6, cachedInput: 0.07e-6, cacheWrite: 0.7e-6, output: 2.1e-6 },
  kimi26:       { input: 0.68e-6,   cachedInput: 0.34e-6,  cacheWrite: 0.68e-6,   output: 3.41e-6 },
  kimi27:       { input: 0.75e-6,   cachedInput: 0.16e-6,  cacheWrite: 0.75e-6,   output: 3.5e-6 }, // kimi-k2.7-code, OpenRouter 2026-06-14
  kimi3:        { input: 3e-6,      cachedInput: 0.3e-6,   cacheWrite: 3e-6,      output: 15e-6 }, // kimi-k3, OpenRouter 2026-07-16 (no cache-write premium listed)
  kimi31pro:    { input: 2e-6,      cachedInput: 0.2e-6,   cacheWrite: 2e-6,      output: 10e-6 }, // k3.1-pro via OpenRouter pinned modal→inference-net (mxfp4); OR list rate (keep in sync w/ kimi31pro_adapter.py)
  kimi32flash:  { input: 0.3e-6,    cachedInput: 0.006e-6, cacheWrite: 0.3e-6,    output: 1.2e-6 }, // k3.2-flash via Kimi Code subscription ($0 billed); shown at the published API Platform rate, 2026-12-23 (keep in sync w/ kimi32flash_adapter.py)
  'kimi32flash-max': { input: 0.3e-6, cachedInput: 0.006e-6, cacheWrite: 0.3e-6, output: 1.2e-6 }, // same model + rates, reasoning effort max
  // x-ai/grok-4.7 (endpoint grok-4.7-20260916), OpenRouter 2026-09-21. ≤200k-
  // context rates ($1.60/$4.80 per 1M, cache read $0.40/1M); 2× past 200k input.
  // No cache-write premium listed → cacheWrite = input (inert).
  grok47:       { input: 1.6e-6,    cachedInput: 0.4e-6,   cacheWrite: 1.6e-6,    output: 4.8e-6 },
  'grok47-xhigh':  { input: 1.6e-6, cachedInput: 0.4e-6,   cacheWrite: 1.6e-6,    output: 4.8e-6 }, // same rate card, more reasoning tokens
  // x-ai/grok-4.6, OpenRouter 2026-08-12. ≤200k-context rates ($2/$6 per 1M,
  // cache read $0.50/1M); xAI doubles rates past 200k input. No cache-write
  // premium listed → cacheWrite = input (inert).
  grok46:       { input: 2e-6,      cachedInput: 0.5e-6,   cacheWrite: 2e-6,      output: 6e-6 },
  // Same rate card — effort only changes how many reasoning tokens are emitted.
  'grok46-medium': { input: 2e-6,   cachedInput: 0.5e-6,   cacheWrite: 2e-6,      output: 6e-6 },
  'grok46-xhigh':  { input: 2e-6,   cachedInput: 0.5e-6,   cacheWrite: 2e-6,      output: 6e-6 },
  // x-ai/grok-4.5, OpenRouter 2026-07-09. ≤200k-context rates; xAI doubles
  // rates past 200k input but our runs stay well under that.
  grok45:       { input: 2e-6,      cachedInput: 0.5e-6,   cacheWrite: 2e-6,      output: 6e-6 },
  // Same rate card — medium effort just emits fewer reasoning tokens (billed as output).
  'grok45-medium': { input: 2e-6,   cachedInput: 0.5e-6,   cacheWrite: 2e-6,      output: 6e-6 },
  // x-ai/grok-4.3, OpenRouter/models.dev 2026-07-09. ≤200k-context rates (2× past 200k).
  grok43:       { input: 1.25e-6,   cachedInput: 0.2e-6,   cacheWrite: 1.25e-6,   output: 2.5e-6 },
  // muse-spark-1.1 via the Meta Model API direct (api.meta.ai), standard tier.
  // $1.25/$4.25 per 1M; cache read $0.15/1M — same rate card as the retired
  // OpenRouter route (original 2026-07-16 row; jobs archived under
  // jobs/_archive-muse-openrouter-20260813, replaced by the 2026-08-12 Meta-API
  // run). No cache-write premium listed → cacheWrite = input (inert).
  muse:         { input: 1.25e-6,   cachedInput: 0.15e-6,  cacheWrite: 1.25e-6,   output: 4.25e-6 },
  // muse-spark-1.2-contributor via the Meta Model API direct (api.meta.ai),
  // 2026-08-12. Displayed at muse-spark-1.2 STANDARD list price ($1.25/$4.25
  // per 1M, cache read $0.15 — same card as 1.1) by decision: the contributor
  // tier's ~95% data-for-training discount ($0.10/$0.20, cache read $0.002)
  // is what the API actually bills, but it isn't comparable to the other
  // rows' list prices. No cache-write premium → cacheWrite = input (inert).
  // Keep in sync with the per-1M `cost` block in agents/muse_adapter.py
  // (declared in opencode.json → OpenCode reports standard-rate cost_usd
  // natively for future runs; the 2026-08-12 job was repriced in place).
  muse12:       { input: 1.25e-6,   cachedInput: 0.15e-6,  cacheWrite: 1.25e-6,   output: 4.25e-6 },
  // muse-spark-1.3-contributor via OpenRouter (single Meta endpoint), 2026-09-03.
  // Same display decision as muse12: contributor tier actually bills
  // $0.10/$0.20 (cache read $0.002); shown at the muse-spark-1.3 STANDARD list
  // price ($1.25/$4.25, cache read $0.15 — unchanged since 1.1). Keep in sync
  // with the per-1M `cost` block in agents/muse_adapter.py.
  // muse-wonder via OpenRouter (single Meta endpoint), 2026-10-12. Standard
  // paid tier: $4/$20 per 1M, cache read $0.20 (no cache-write charge).
  musewonder:   { input: 4e-6,      cachedInput: 0.2e-6,   cacheWrite: 4e-6,      output: 20e-6 },
  // muse-wonder-1.0 via Meta Model API direct (api.meta.ai), same card.
  'musewonder-meta': { input: 4e-6, cachedInput: 0.2e-6,   cacheWrite: 4e-6,      output: 20e-6 },
  muse13:       { input: 1.25e-6,   cachedInput: 0.15e-6,  cacheWrite: 1.25e-6,   output: 4.25e-6 },
  // muse-ember via OpenRouter (single Meta endpoint), 2026-11-09. $0.10/$0.50
  // per 1M, cache read $0.004, cache write $0.125. Keep in sync with the
  // per-1M `cost` block in agents/muse_adapter.py.
  museember:    { input: 0.1e-6,    cachedInput: 0.004e-6, cacheWrite: 0.125e-6,  output: 0.5e-6 },
  // thinkingmachines/inkling, OpenRouter (Together endpoint, the model's only
  // provider) 2026-07-21. No cache-write premium → cacheWrite = input (inert).
  // Keep in sync with the per-1M `cost` block in agents/inkling_adapter.py —
  // cost is declared in opencode.json, so OpenCode reports real cost_usd and
  // postprocess-costs needs --force to override it. (Earlier Tinker-direct runs
  // at $3.74/$9.36 were deleted and re-benchmarked on OpenRouter.)
  inkling:      { input: 1.0e-6,    cachedInput: 0.17e-6,  cacheWrite: 1.0e-6,    output: 4.05e-6 },
  // thinkingmachines/Inkling-2-Small:peft:262144, Tinker serverless inference
  // direct, 2026-11-11: $0.30/$1.00 per 1M, cached prefill $0.03. No
  // cache-write premium → cacheWrite = input (inert). Keep in sync with the
  // per-1M `cost` block in agents/inkling2small_adapter.py.
  inkling2small: { input: 0.3e-6,   cachedInput: 0.03e-6,  cacheWrite: 0.3e-6,    output: 1.0e-6 },
  // thinkingmachines/Inkling-2-Mini:peft:262144, Tinker direct, 2026-11-20.
  // No serverless row on the models page yet (endpoint serves it anyway);
  // training-table prefill/sample: $0.15/$0.50 per 1M, cached $0.015. Keep
  // in sync with agents/inkling2mini_adapter.py.
  inkling2mini:  { input: 0.15e-6,  cachedInput: 0.015e-6, cacheWrite: 0.15e-6,   output: 0.5e-6 },
  // poolside/laguna-s-2.1, OpenRouter (Poolside bf16, the model's only provider)
  // 2026-07-22. $0.10/$0.20 per 1M; cache read $0.01/1M. No cache-write premium
  // → cacheWrite = input (inert). Keep in sync with the per-1M `cost` block in
  // agents/laguna_adapter.py (cost declared in opencode.json → OpenCode reports
  // real cost_usd; postprocess-costs needs --force to override it).
  laguna:       { input: 0.1e-6,    cachedInput: 0.01e-6,  cacheWrite: 0.1e-6,    output: 0.2e-6 },
  // meta/muse-spark-open (open weights), OpenRouter 2026-10-20, restricted to
  // Together/Fireworks/Modal (all $1.25/$4.25, cache read $0.15). No cache-write
  // premium → cacheWrite = input (inert). Keep in sync with
  // MuseSparkOpenOpenRouter in agents/muse_adapter.py (cost declared in
  // opencode.json → postprocess-costs needs --force to override it).
  musesparkopen:   { input: 1.25e-6, cachedInput: 0.15e-6, cacheWrite: 1.25e-6, output: 4.25e-6 },
  // nvidia/nemotron-3-ultra-550b-a55b, OpenRouter pinned to BaseTen fp4
  // 2026-10-20 ($0.60/$2.40, cache read $0.12). Keep in sync with
  // agents/nemotron_adapter.py.
  nemotron3ultra:  { input: 0.6e-6,  cachedInput: 0.12e-6, cacheWrite: 0.6e-6,  output: 2.4e-6 },
  // nvidia/nemotron-3.5-super-vl, OpenRouter pinned to Together 2026-10-20
  // ($0.15/$0.50, cache read $0.02). Keep in sync with agents/nemotron_adapter.py.
  nemotron35super: { input: 0.15e-6, cachedInput: 0.02e-6, cacheWrite: 0.15e-6, output: 0.5e-6 },
  // tencent/hy4-preview, OpenRouter pinned to Tencent (fp8) 2026-10-26. Tencent
  // bills by UTC hour: 16–24h $0.7506/$2.2509 (cache read $0.0378), 0–16h
  // $0.834/$2.501 ($0.042). Stored at the 16–24h rate the first sweep ran in.
  // Keep in sync with agents/hy4_adapter.py.
  hy4preview:      { input: 0.7506e-6, cachedInput: 0.0378e-6, cacheWrite: 0.7506e-6, output: 2.2509e-6 },
  // amazon/ergo-1.0, OpenRouter pinned to Amazon Bedrock 2026-12-01 ($1/$3,
  // cache read $0.03). Keep in sync with agents/ergo_adapter.py.
  ergo:            { input: 1e-6,    cachedInput: 0.03e-6, cacheWrite: 1e-6,    output: 3e-6 },
  // prime-intellect/intellect-4, OpenRouter pinned to PrimeIntellect 2026-12-18
  // ($0.10/$0.40, cache read $0.01). Keep in sync with agents/prime_agent_adapter.py.
  intellect4:      { input: 0.1e-6,  cachedInput: 0.01e-6, cacheWrite: 0.1e-6,  output: 0.4e-6 },
  'intellect4-max': { input: 0.1e-6, cachedInput: 0.01e-6, cacheWrite: 0.1e-6,  output: 0.4e-6 },
};

/** By Harbor model ID (provider/name). Aliased to MODEL_PRICING entries. */
export const HARBOR_MODEL_PRICING: Record<string, string> = {
  'anthropic/claude-fable-5-2[1m]':    'fable52',
  'anthropic/claude-fable-5-2':        'fable52',
  'anthropic/claude-fable-5-1[1m]':    'fable51',
  'anthropic/claude-fable-5-1':        'fable51',
  'anthropic/claude-fable-5[1m]':      'fable-5',
  'anthropic/claude-fable-5':          'fable-5',
  // NOTE: opus5-fast shares this model id — postprocess-costs overrides the
  // pricing key from the job-dir name for '-opus5-fast-' runs.
  'anthropic/claude-opus-5-6[1m]':     'opus56',
  'anthropic/claude-opus-5-6':         'opus56',
  'anthropic/claude-sonnet-5-6[1m]':   'sonnet56',
  'anthropic/claude-sonnet-5-6':       'sonnet56',
  'anthropic/claude-opus-5-5[1m]':     'opus55',
  'anthropic/claude-opus-5-5':         'opus55',
  'anthropic/claude-opus-5':           'opus5',
  'anthropic/claude-opus-4-8':         'opus48',
  'anthropic/claude-opus-4-7':         'opus47',
  'anthropic/claude-opus-4-6':         'opus',
  'anthropic/claude-opus-4-5':         'opus45',
  'anthropic/claude-sonnet-5.5':       'sonnet55',
  'anthropic/claude-sonnet-5':         'sonnet5',
  'anthropic/claude-sonnet-5-xhigh':   'sonnet5-xhigh',
  'anthropic/claude-sonnet-4-6':       'sonnet46',
  'anthropic/claude-sonnet-4-5':       'sonnet45',
  'anthropic/claude-sonnet-4':         'sonnet4',
  'anthropic/claude-haiku-5-5':        'haiku55',
  'anthropic/claude-haiku-4-5':        'haiku',
  'openai/gpt-5.2-codex':              'codex',
  'openai/gpt-5.3-codex':              'codex53',
  'openai/gpt-5.4':                    'gpt54',
  'openai/gpt-5.4-mini':               'gpt54mini',
  'openai/gpt-5.4-nano':               'gpt54nano',
  'openai/gpt-5.5':                    'gpt55',
  // gpt6astra (medium, the CLI default) and gpt6astra-high share this model id
  // and bill at identical rates, so one entry covers both rows.
  'openai/gpt-6-astra':                'gpt6astra',
  'openai/gpt-6.3-astra':              'gpt63astra',
  'openai/gpt-6.2-astra':              'gpt62astra',
  'openai/gpt-6.2-sol':                'gpt62sol',
  'openai/gpt-6.1-sol':                'gpt61sol',
  'openai/gpt-6.1-terra':              'gpt61terra',
  'openai/gpt-6-sol':                  'gpt6sol',
  'openai/gpt-6-luna':                 'gpt6luna',
  'openai/gpt-5.6-sol':                'gpt56',
  'openai/gpt-5.6':                    'gpt56', // alias — routes to Sol
  'openai/gpt-5.6-terra':              'gpt56terra',
  'openai/gpt-5.6-luna':               'gpt56luna',
  'google/gemini-3-pro-preview':       'gemini',
  'google/gemini-3.1-pro-preview':     'gemini31',
  'google/gemini-3-flash-preview':     'geminiflash',
  'google/gemini-3.5-flash':           'gemini35flash',
  'google/gemini-3.6-flash':           'gemini36flash',
  'google/gemini-3.7-flash':           'gemini37flash',
  'openrouter/google/gemini-3.8-flash': 'gemini38flash',
  'google/gemini-4-cobalt-eap-high':    'gemini4neon-agy-high',
  'google/gemini-4-cobalt-eap':         'gemini4neon-agy',
  'google/gemini-4-neon':               'gemini4neon-agy',
  'google/gemini-4-carbon-eap':         'gemini4carbon',
  'openrouter/google/gemini-4-argon':   'gemini4argon',
  'google/gemini-helium-high':         'geminihelium-agy',
  'google/gemini-4-carbon-medium':      'gemini4carbon-agy',
  'google/gemini-4-carbon-high':        'gemini4carbon-agy-high',
  'reflection/Beam-1.0-501B-A23B':     'beam',
  'google/gemini-3.5-flash-lite':      'gemini35flashlite',
  'gemini/gemini-3-pro-preview':       'gemini',
  'gemini/gemini-3.1-pro-preview':     'gemini31',
  'gemini/gemini-3-flash-preview':     'geminiflash',
  'gemini/gemini-3.5-flash':           'gemini35flash',
  'openrouter/z-ai/glm-5':             'glm',
  // NOTE: 'openrouter/z-ai/glm-5.2' maps to the z-ai-pinned baseline; the
  // glm52-wandb row shares the model ID so it can't be keyed here — its
  // adapter declares endpoint cost, so OpenCode-native cost_usd is correct.
  'openrouter/z-ai/glm-5.2':           'glm52',
  'zai-coding-plan/glm-5.3':           'glm53',
  'openrouter/z-ai/glm-5.3':           'glm53-prime',
  'openrouter/z-ai/glm-5.3-flash':     'glm53flash',
  'openrouter/google/gemma-4-31b-it':  'gemma4',
  'openrouter/openai/gpt-oss-120b':    'gptoss120b',
  'openrouter/moonshotai/kimi-k2.5':   'kimi',
  'openrouter/qwen/qwen3.5-35b-a3b':   'qwen35',
  'openrouter/qwen/qwen3-max':         'qwen3max',
  'openrouter/qwen/qwen3.7-max':       'qwen37max',
  'openrouter/qwen/qwen3.8-max':       'qwen38max',
  'openrouter/qwen/qwen3.8-27b':       'qwen38',
  'openrouter/qwen/qwen4-max':         'qwen4max',
  'openrouter/qwen/qwen4-35b-a3b':     'qwen4-35b',
  'openrouter/deepseek/deepseek-v4-pro': 'deepseek',
  'openrouter/deepseek/deepseek-v4-flash': 'deepseekflash',
  'openrouter/deepseek/deepseek-v4-flash-0731': 'deepseekflash0731',
  'openrouter/deepseek/deepseek-v4.1-flash': 'deepseek41flash',
  'openrouter/deepseek/deepseek-v4.1-flash-1017': 'deepseek41flash1017',
  'openrouter/deepseek/deepseek-v4.1-flash-1214': 'deepseek41flash1214',
  'openrouter/openai/gpt-4o-2024-08-06': 'gpt4o',
  'openrouter/mistralai/mistral-large-4-0': 'mistrallarge4oss',
  'openrouter/moonshotai/kimi-k2.6':   'kimi26',
  'openrouter/moonshotai/kimi-k2.7-code': 'kimi27',
  'openrouter/moonshotai/kimi-k3':     'kimi3',
  'openrouter/moonshotai/kimi-k3.1-pro': 'kimi31pro',
  'kimi-code-plan-cn/k3.2-flash':     'kimi32flash',
  'openrouter/x-ai/grok-4.7':          'grok47',
  'openrouter/x-ai/grok-4.6':          'grok46',
  'openrouter/x-ai/grok-4.5':          'grok45',
  'openrouter/x-ai/grok-4.3':          'grok43',
  'openrouter/meta/muse-spark-1.1':    'muse',
  'meta/muse-spark-1.2-contributor':   'muse12',
  'openrouter/meta/muse-spark-1.3-contributor': 'muse13',
  'openrouter/meta/muse-wonder': 'musewonder',
  'openrouter/meta/muse-ember':  'museember',
  'meta/muse-wonder-1.0':      'musewonder-meta',
  'meta/muse-spark-1.1':               'muse',
  'openrouter/thinkingmachines/inkling': 'inkling',
  'tinker/thinkingmachines/Inkling-2-Small:peft:262144': 'inkling2small',
  'tinker/thinkingmachines/Inkling-2-Mini:peft:262144': 'inkling2mini',
  'openrouter/poolside/laguna-s-2.1':  'laguna',
  'openrouter/meta/muse-spark-open':   'musesparkopen',
  'openrouter/nvidia/nemotron-3-ultra-550b-a55b': 'nemotron3ultra',
  'openrouter/nvidia/nemotron-3.5-super-vl':      'nemotron35super',
  'openrouter/tencent/hy4-preview':               'hy4preview',
  'openrouter/amazon/ergo-1.0':                   'ergo',
  'openrouter/prime-intellect/intellect-4':       'intellect4',
};

/** Look up pricing by either internal label or Harbor model ID. */
export function getPricing(modelKey: string): ModelPricing | null {
  if (MODEL_PRICING[modelKey]) return MODEL_PRICING[modelKey];
  const alias = HARBOR_MODEL_PRICING[modelKey];
  if (alias && MODEL_PRICING[alias]) return MODEL_PRICING[alias];
  return null;
}

/**
 * Compute USD cost from trial-level token totals. Returns null if pricing unknown.
 *
 *   - `inputTokens` (n_input_tokens) is the whole prompt, cache reads included.
 *   - `cacheTokens` (n_cache_tokens) is cache READS only.
 *
 * Not for claude-code trials: use computeClaudeCost, which prices cache writes and
 * long-context tiers per request.
 */
export function computeCost(
  modelKey: string,
  inputTokens: number,
  cacheTokens: number,
  outputTokens: number,
): number | null {
  const p = getPricing(modelKey);
  if (!p) return null;
  if (p.input === 0 && p.output === 0) return null; // not yet priced
  const nonCached = Math.max(0, inputTokens - cacheTokens);
  return nonCached * p.input + cacheTokens * p.cachedInput + outputTokens * p.output;
}

const stripClaudeId = (m: string) =>
  m.replace(/^anthropic\//, '').replace(/\[1m\]$/, '').replace(/-\d{8}$/, '');

/**
 * USD cost of a claude-code trial from its individual API requests.
 *
 * `trialKey` prices the trial's own model (`trialModel`, the Harbor model id); requests
 * served by another known Claude model (subagents, refusal fallbacks) use that model's
 * card. Returns null if pricing is unknown.
 */
export function computeClaudeCost(
  trialKey: string,
  trialModel: string,
  requests: ClaudeRequestUsage[],
): number | null {
  const own = getPricing(trialKey);
  if (!own || (own.input === 0 && own.output === 0)) return null;
  let total = 0;
  for (const r of requests) {
    const model = stripClaudeId(r.model);
    const base = model === stripClaudeId(trialModel) ? own : getPricing(`anthropic/${model}`) ?? own;
    const prompt = r.input + r.cacheRead + r.cacheWrite5m + r.cacheWrite1h;
    const p = base.longContext && prompt > base.longContext.thresholdTokens ? base.longContext : base;
    total +=
      r.input * p.input +
      r.cacheRead * p.cachedInput +
      r.cacheWrite5m * p.input * 1.25 +
      r.cacheWrite1h * p.input * 2 +
      r.output * p.output;
  }
  return total;
}
