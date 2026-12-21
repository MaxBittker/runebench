// Leaderboard rank exactly as the website computes it (app/components/Heatmap.js):
//   ⟨ln⟩ = mean over SKILL_ORDER of ln(1 + peakXpRate), a missing skill counting as 0.
// Rows are sorted by ⟨ln⟩. Σ (sum of peak XP/min) is NOT the board metric — it is printed
// only for reference, and the two can disagree by many places (one quest burst inflates Σ).
//
// Usage:
//   bun scripts/board-rank.ts                       # whole 30m board
//   bun scripts/board-rank.ts 'deepseek|opus|fable' # only rows whose key matches the regex
//   bun scripts/board-rank.ts --horizon 15m
const args = process.argv.slice(2);
const hIdx = args.indexOf('--horizon');
const horizon = hIdx >= 0 ? args.splice(hIdx, 2)[1] : '30m';
const filter = new RegExp(args[0] ?? '.');

const root = new URL('..', import.meta.url).pathname;
const src = await Bun.file(`${root}results/skills-${horizon}/_data.js`).text();
const data: Record<string, Record<string, any>> = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));

// Read SKILL_ORDER from the same file the website uses, so the skill set can't drift.
const consts = await Bun.file(`${root}views/shared-constants.js`).text();
const m = consts.match(/const SKILL_ORDER = \[([\s\S]*?)\]/);
if (!m) throw new Error('SKILL_ORDER not found in views/shared-constants.js');
const SKILL_ORDER = [...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]);

const rows = Object.keys(data).map((key) => {
  let logSum = 0, sum = 0, zeros = 0, cost = 0;
  for (const skill of SKILL_ORDER) {
    const rate = data[key]?.[skill]?.peakXpRate || 0;
    logSum += Math.log(1 + rate);
    sum += rate;
    if (!(rate > 0)) zeros++;
    cost += data[key]?.[skill]?.tokenUsage?.costUsd || 0;
  }
  return { key, logMean: logSum / SKILL_ORDER.length, sum, zeros, cost };
}).sort((a, b) => b.logMean - a.logMean);

console.log(`rank  key                          ⟨ln⟩   geo-mean   Σ(ref)  zeros  $/sweep   (${rows.length} rows, ${SKILL_ORDER.length} skills, ${horizon})`);
rows.forEach((r, i) => {
  if (!filter.test(r.key)) return;
  console.log(
    `${String(i + 1).padStart(4)}  ${r.key.padEnd(28)} ${r.logMean.toFixed(3)}  ${String(Math.round(Math.exp(r.logMean) - 1)).padStart(7)}  ${String(Math.round(r.sum)).padStart(7)}  ${String(r.zeros).padStart(5)}  ${r.cost.toFixed(2).padStart(7)}`,
  );
});
