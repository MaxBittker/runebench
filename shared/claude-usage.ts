/**
 * Per-request token usage for claude-code trials, read from the session logs
 * Claude Code itself writes (agent/sessions/projects/**\/*.jsonl).
 *
 * Harbor's trajectory.json is NOT a safe source for Anthropic costs:
 *   - before ~April 2026 it emitted one step per content block, each repeating the whole
 *     request's usage, so totals came out ~2x or more;
 *   - whether prompt_tokens includes cache writes changed between Harbor versions;
 *   - some CLI versions repeat each request's usage under `usage.iterations`.
 * Counting each API message id once in the session logs matches the totals the CLI
 * reports in its final `result` event, for every version we have runs from.
 */
import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';

export interface ClaudeRequestUsage {
  /** Model that served this request (subagents and refusal fallbacks can differ). */
  model: string;
  /** Uncached input, excluding cache reads and writes. */
  input: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  output: number;
}

function jsonlFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return jsonlFiles(p);
    return e.isFile() && e.name.endsWith('.jsonl') ? [p] : [];
  });
}

/** One entry per API request; empty when the trial has no session logs. */
export function readClaudeRequests(trialDir: string): ClaudeRequestUsage[] {
  const byId = new Map<string, ClaudeRequestUsage>();
  for (const file of jsonlFiles(join(trialDir, 'agent', 'sessions', 'projects'))) {
    for (const line of readFileSync(file, 'utf-8').split('\n')) {
      if (!line.includes('"usage"')) continue;
      let e: any;
      try { e = JSON.parse(line); } catch { continue; }
      const u = e?.type === 'assistant' ? e.message?.usage : null;
      if (!u) continue;
      const writes = u.cache_creation_input_tokens || 0;
      const write1h = u.cache_creation?.ephemeral_1h_input_tokens || 0;
      const id = e.message.id ?? e.uuid;
      // Several records share a message id (one per content block); output_tokens only
      // reaches its final value on the last one.
      byId.set(id, {
        model: e.message.model || '',
        input: u.input_tokens || 0,
        cacheRead: u.cache_read_input_tokens || 0,
        cacheWrite5m: Math.max(0, writes - write1h),
        cacheWrite1h: write1h,
        output: Math.max(u.output_tokens || 0, byId.get(id)?.output ?? 0),
      });
    }
  }
  return [...byId.values()];
}
