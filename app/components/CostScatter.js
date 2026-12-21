import { html, useEffect, useRef, useMemo, useState } from '../html.js';
import { makeLabelPlugin } from './scatter-labels.js';

// Thinking-effort variants (opus5-xhigh, gpt61sol-low, grok46-medium, …) share
// a family with their default-effort row, and only the variants that earn a
// spot are plotted. A variant is hidden when its score is within
// VARIANT_SCORE_TOL of the default's (in doubt, show the default) or when
// another row of its family Pareto-dominates it (cheaper-or-equal and
// higher-or-equal scoring). The default itself is hidden only when a surviving
// variant dominates it.
const THINKING_SUFFIX = /-(xhigh|high|medium|low|max)$/;
const VARIANT_SCORE_TOL = 0.1; // ⟨ln⟩ units, ~10% XP/min
// Rows exempt from the variant pruning above: always plotted alongside the
// rest of their family (Opus 5.5 xhigh sits within VARIANT_SCORE_TOL of Opus 5.5).
const KEEP_VARIANTS = new Set(['opus55', 'opus55-xhigh']);

function familyOf(key) {
  return key.replace(THINKING_SUFFIX, '');
}

function dominates(o, r) {
  return o.avgCost <= r.avgCost && o.logMean >= r.logMean &&
    (o.avgCost < r.avgCost || o.logMean > r.logMean);
}

function dropDominatedVariants(rows) {
  const families = new Map();
  for (const r of rows) {
    const f = familyOf(r.key);
    if (!families.has(f)) families.set(f, []);
    families.get(f).push(r);
  }
  const out = [];
  for (const [f, members] of families) {
    const def = members.find((r) => r.key === f);
    const variants = members.filter((r) => r !== def);
    const kept = variants.filter((v) => KEEP_VARIANTS.has(v.key) || (
      !(def && Math.abs(v.logMean - def.logMean) < VARIANT_SCORE_TOL) &&
      !members.some((o) => o !== v && dominates(o, v))
    ));
    if (def && (KEEP_VARIANTS.has(def.key) || !kept.some((v) => dominates(v, def)))) out.push(def);
    out.push(...kept);
  }
  return out;
}

// Models intentionally hidden from the cost scatter (older points that clutter
// the frontier without adding signal).
// Gemini 4 Neon: only the agy (default-effort) run is plotted.
const EXCLUDED = new Set(['gemini4neon-oc2', 'gemini4neon-agy-high', 'sonnet45', 'gemini', 'kimi26', 'muse', 'codex53', 'qwen3max', 'qwen37max', 'gpt55', 'gpt55-apikey', 'gptoss120b']);

// By default only models released within this many days of the newest
// release on the board are plotted; the "show older" toggle brings the rest
// back. Anchored to the newest release (not today) so the view doesn't drift
// empty between runs. Models with no releaseDate are always shown.
const RECENT_WINDOW_DAYS = 90;

// Older models kept on the default view regardless of the recency window —
// reference points for how far cheap new models have come (Opus 4.5/4.6 vs
// Haiku 5.5).
const ALWAYS_SHOWN = new Set(['opus', 'opus45']);

// With "Open weights only" on, closed Claude and OpenAI rows under this cost per
// run stay on the chart as faded reference points. They don't count toward the
// Pareto frontier, which is drawn over the open models alone.
const REF_MAX_COST = 5;
const REF_ICON = /model-icons\/(anthropic|openai)\./;
const REF_ALPHA = 0.45;
const isReference = (r) => REF_ICON.test(MODEL_CONFIG[r.key].icon || '') && r.avgCost < REF_MAX_COST;

// Reuse the same per-model aggregation as CostTable: log-average performance
// (⟨ln⟩ of peak XP/min across the 16 skills) vs. average API cost per run.
function buildRows(data) {
  if (!data) return [];
  const out = [];
  for (const key of Object.keys(data)) {
    if (!MODEL_CONFIG[key]) continue;
    if (EXCLUDED.has(key)) continue;
    let logSum = 0;
    let rateCount = 0;
    let totalCost = 0;
    let runsWithCost = 0;

    for (const skill of SKILL_ORDER) {
      const sd = data[key]?.[skill];
      if (!sd) continue;
      const rate = sd.peakXpRate || 0;
      logSum += Math.log(1 + rate);
      rateCount++;

      const tu = sd.tokenUsage;
      if (tu && tu.costUsd != null) {
        totalCost += tu.costUsd;
        runsWithCost++;
      }
    }

    // Zero-score skills count (ln(1+0) = 0 in the mean), but a model missing
    // skill runs entirely (e.g. gpt4o, woodcutting only) would be averaged over
    // a subset — leave it off rather than plot an inflated score.
    // ($0 can't sit on the log cost axis.)
    if (rateCount < SKILL_ORDER.length || runsWithCost === 0 || totalCost <= 0) continue;

    const releaseMs = Date.parse(MODEL_CONFIG[key].releaseDate);
    out.push({
      key,
      releaseMs: Number.isNaN(releaseMs) ? null : releaseMs,
      logMean: logSum / rateCount,
      avgCost: totalCost / runsWithCost,
    });
  }

  return out;
}

// Keys of models on the Pareto frontier: no other model is both cheaper (or
// equal) and higher-scoring (or equal), with at least one strict improvement.
function paretoKeys(rows) {
  const keys = new Set();
  for (const r of rows) {
    const dominated = rows.some(
      (o) =>
        o !== r &&
        o.avgCost <= r.avgCost &&
        o.logMean >= r.logMean &&
        (o.avgCost < r.avgCost || o.logMean > r.logMean)
    );
    if (!dominated) keys.add(r.key);
  }
  return keys;
}

// Icons are shared across chart rebuilds (hiding a model or toggling older
// ones tears the chart down and back up): a fresh Image per rebuild starts
// !complete even when the file is in the HTTP cache. One Image per src, kept
// for the page's life. Chart.js draws nothing for an icon that hasn't loaded
// yet and never revisits it, so icons still loading repaint the chart once
// they land.
const iconCache = new Map();

// Faded copy of an icon for reference points: Chart.js draws image point
// styles at full opacity, so bake the alpha into the bitmap (at 4× for hi-dpi).
// If the icon can't be read back (a cross-origin VIEWS_BASE), fall back to it unfaded.
const fadedCache = new Map();

function fadedIconFor(src, repaint) {
  let f = fadedCache.get(src);
  if (!f) {
    f = new Image(ICON_PX, ICON_PX);
    fadedCache.set(src, f);
    const base = iconFor(src, () => {});
    const bake = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = ICON_PX * 4;
        const g = c.getContext('2d');
        g.globalAlpha = REF_ALPHA;
        g.drawImage(base, 0, 0, c.width, c.height);
        f.src = c.toDataURL();
      } catch {
        f.src = src;
      }
    };
    if (base.complete && base.naturalWidth) bake();
    else base.addEventListener('load', bake, { once: true });
  }
  if (!(f.complete && f.naturalWidth)) {
    f.addEventListener('load', repaint, { once: true });
  }
  return f;
}

// Point icons are drawn ~30% larger than ReleaseScatter's (20px); the hit
// radius and label keep-out radius scale with them.
const ICON_PX = 26;
const ICON_R = 17;

function iconFor(src, repaint) {
  let img = iconCache.get(src);
  if (!img) {
    img = new Image(ICON_PX, ICON_PX);
    img.src = src;
    iconCache.set(src, img);
  }
  if (!(img.complete && img.naturalWidth)) {
    img.addEventListener('load', repaint, { once: true });
  }
  return img;
}

// 1-2-5 sequence helpers for the log cost axis.
const STEP_MULTS = [1, 2, 5];

function niceSteps(lo, hi) {
  const out = [];
  for (let e = Math.floor(Math.log10(lo)) - 1; e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of STEP_MULTS) {
      const v = +(m * 10 ** e).toPrecision(3);
      if (v >= lo && v <= hi) out.push(v);
    }
  }
  return out;
}

// Nearest 1-2-5 step strictly past v (a v already on a step still gets
// padded, so its icon clears the axis edge).
function niceStep(v, dir) {
  const steps = niceSteps(v / 10, v * 10);
  return dir === 'down'
    ? steps.filter((s) => s < v).pop()
    : steps.find((s) => s > v);
}

// Pareto frontier as a dashed line through the frontier points (cheapest
// first), drawn under the icons. A plugin rather than a line dataset so it never
// shows up in tooltips or click hit-testing. The logos are transparent and the
// line would otherwise cut through label text, so it's stroked offscreen and
// then erased around every icon and label box before compositing (erasing
// rather than clipping, so overlapping cut-outs can't cancel each other out).
// layoutLabels(chart) returns the label plugin's placements for the current
// geometry (solving them now if needed).
function makeFrontierPlugin(frontierPts, allPts, layoutLabels) {
  const off = document.createElement('canvas');
  return {
    id: 'paretoFrontier',
    beforeDatasetsDraw(chart) {
      if (frontierPts.length < 2) return;
      const { ctx, chartArea, scales, canvas } = chart;
      if (off.width !== canvas.width || off.height !== canvas.height) {
        off.width = canvas.width;
        off.height = canvas.height;
      }
      const o = off.getContext('2d');
      o.setTransform(1, 0, 0, 1, 0, 0);
      o.clearRect(0, 0, off.width, off.height);
      o.setTransform(ctx.getTransform());
      o.save();
      o.beginPath();
      o.rect(chartArea.left, chartArea.top, chartArea.right - chartArea.left, chartArea.bottom - chartArea.top);
      o.clip();
      o.setLineDash([6, 4]);
      o.lineWidth = 1.5;
      o.lineCap = 'round';
      o.strokeStyle = 'rgba(70, 70, 70, 0.8)';
      o.beginPath();
      frontierPts.forEach((p, i) => {
        const x = scales.x.getPixelForValue(p.x);
        const y = scales.y.getPixelForValue(p.y);
        if (i === 0) o.moveTo(x, y);
        else o.lineTo(x, y);
      });
      o.stroke();
      o.restore();

      o.globalCompositeOperation = 'destination-out';
      o.beginPath();
      for (const p of allPts) {
        const x = scales.x.getPixelForValue(p.x);
        const y = scales.y.getPixelForValue(p.y);
        o.moveTo(x + ICON_PX / 2 + 2, y);
        o.arc(x, y, ICON_PX / 2 + 2, 0, Math.PI * 2);
      }
      o.fill();
      for (const L of layoutLabels(chart) || []) {
        o.fillRect(L.left - 3, L.y - L.h / 2 - 2, L.w + 6, L.h + 4);
      }
      o.globalCompositeOperation = 'source-over';

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(off, 0, 0);
      ctx.restore();
    },
  };
}

export function CostScatter({ data }) {
  const canvasRef = useRef(null);
  const chartInstance = useRef(null);
  const [showOlder, setShowOlder] = useState(false);
  // Restrict to open-weights models (isOpenWeights, views/shared-constants.js);
  // the Pareto frontier and axes re-fit to just those.
  const [openOnly, setOpenOnly] = useState(false);
  // Session-local set of models hidden by clicking their point — not
  // persisted anywhere, a reload brings everything back.
  const [hidden, setHidden] = useState(() => new Set());

  const builtRows = useMemo(() => buildRows(data), [data]);
  const openCount = useMemo(
    () => builtRows.filter((r) => isOpenWeights(r.key)).length,
    [builtRows]
  );
  const allRows = useMemo(
    () => (openOnly
      ? builtRows
        .filter((r) => isOpenWeights(r.key) || isReference(r))
        .map((r) => (isOpenWeights(r.key) ? r : { ...r, ref: true }))
      : builtRows),
    [builtRows, openOnly]
  );
  const cutoffMs = useMemo(() => {
    const dates = builtRows.map((r) => r.releaseMs).filter((ms) => ms != null);
    return dates.length ? Math.max(...dates) - RECENT_WINDOW_DAYS * 86400000 : -Infinity;
  }, [builtRows]);
  const isRecent = (r) => r.releaseMs == null || r.releaseMs >= cutoffMs || ALWAYS_SHOWN.has(r.key);
  const olderCount = useMemo(
    () => allRows.filter((r) => !isRecent(r)).length,
    [allRows, cutoffMs]
  );
  const rows = useMemo(
    () => dropDominatedVariants(
      allRows.filter((r) => !hidden.has(r.key) && (showOlder || isRecent(r)))
    ),
    [allRows, hidden, showOlder, cutoffMs]
  );
  const frontier = useMemo(() => paretoKeys(rows.filter((r) => !r.ref)), [rows]);

  useEffect(() => {
    if (!canvasRef.current || !window.Chart) return;
    if (rows.length === 0) {
      // Everything hidden — tear down the stale chart; the restore link stays.
      if (chartInstance.current) {
        chartInstance.current.destroy();
        chartInstance.current = null;
      }
      return;
    }

    const repaint = () => chartInstance.current && chartInstance.current.update('none');

    // Preload model icons so points can be drawn as logos.
    const points = rows.map((r) => {
      const cfg = MODEL_CONFIG[r.key];
      return {
        x: r.avgCost,
        y: r.logMean,
        key: r.key,
        label: cfg.shortName,
        color: cfg.color,
        ref: !!r.ref,
        alpha: r.ref ? REF_ALPHA + 0.15 : undefined,
        img: r.ref ? fadedIconFor(cfg.icon, repaint) : iconFor(cfg.icon, repaint),
      };
    });
    // Log cost axis: pad out to the 1-2-5 steps just past the cheapest and
    // priciest points so edge icons aren't sitting on the axis.
    const costs = points.map((p) => p.x);
    const xMin = niceStep(Math.min(...costs), 'down');
    const xMax = niceStep(Math.max(...costs), 'up');
    const frontierPts = points
      .filter((p) => frontier.has(p.key))
      .sort((a, b) => a.x - b.x);

    if (chartInstance.current) {
      chartInstance.current.destroy();
      chartInstance.current = null;
    }

    const labelPlugin = makeLabelPlugin(points, 'pointLabelsCost', { iconR: ICON_R });

    chartInstance.current = new Chart(canvasRef.current, {
      type: 'scatter',
      data: {
        datasets: [{
          data: points,
          // Let edge icons overflow the chart area a little.
          clip: 18,
          pointStyle: points.map((p) => p.img),
          pointRadius: 14,
          pointHoverRadius: 17,
          backgroundColor: points.map((p) => p.color),
          borderColor: points.map((p) => p.color),
        }],
      },
      plugins: [makeFrontierPlugin(frontierPts, points, labelPlugin.layout), labelPlugin],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        devicePixelRatio: Math.max(2, window.devicePixelRatio || 1),
        // Point positions move on every animation frame, which invalidates the
        // label plugin's layout cache and re-solves placements ~60 times for
        // one rebuild. The entry animation isn't worth that.
        animation: false,
        scales: {
          x: {
            type: 'logarithmic',
            min: xMin,
            max: xMax,
            title: { display: true, text: 'Avg API Cost / Run (USD, log scale)' },
            // Chart.js's default log ticks are every integer multiple of each
            // decade (1,2,3…9,10,20…); keep just the 1-2-5 steps.
            afterBuildTicks: (axis) => {
              axis.ticks = niceSteps(xMin, xMax).map((value) => ({ value }));
            },
            ticks: {
              callback: (v) => '$' + v,
            },
          },
          y: {
            title: { display: true, text: '⟨ln⟩ XP/min' },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (item) => {
                const p = points[item.dataIndex];
                return `${p.label}: $${p.x.toFixed(2)} / ⟨ln⟩ ${p.y.toFixed(1)}${p.ref ? ' (closed, reference)' : ''}`;
              },
            },
          },
        },
      },
    });

    const canvas = canvasRef.current;
    // Point index under the cursor — the dot itself or its placed label.
    const idxAt = (e) => {
      const chart = chartInstance.current;
      if (!chart) return -1;
      const els = chart.getElementsAtEventForMode(e, 'nearest', { intersect: true }, true);
      if (els.length) return els[0].index;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      for (const L of labelPlugin.getLabels() || []) {
        if (x >= L.left - 2 && x <= L.left + L.w + 2 && Math.abs(y - L.y) <= L.h / 2 + 2) {
          return L.idx;
        }
      }
      return -1;
    };
    const onMove = (e) => {
      const idx = idxAt(e);
      canvas.style.cursor = idx >= 0 ? 'pointer' : 'default';
    };
    // Clicking a model (dot or label) hides it for this session; the chart
    // rebuilds and the axes re-fit to the models that remain.
    const onClick = (e) => {
      const idx = idxAt(e);
      const p = idx >= 0 ? points[idx] : null;
      if (!p) return;
      setHidden((prev) => {
        const next = new Set(prev);
        next.add(p.key);
        return next;
      });
    };
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('click', onClick);

    return () => {
      canvas.removeEventListener('mousemove', onMove);
      canvas.removeEventListener('click', onClick);
      if (chartInstance.current) {
        chartInstance.current.destroy();
        chartInstance.current = null;
      }
    };
  }, [rows, frontier]);

  if (!data || builtRows.length === 0) return null;

  return html`
    <div>
      <div style=${{ position: 'relative', marginBottom: '0.5rem' }}>
        <h2 className="title is-3 has-text-centered" style=${{ marginBottom: 0 }}>
          Cost vs. Performance
        </h2>
        ${hidden.size > 0 && html`
          <a
            onClick=${() => setHidden(new Set())}
            style=${{
              position: 'absolute',
              left: 0,
              top: '50%',
              transform: 'translateY(-50%)',
              fontSize: '0.8rem',
              color: '#666',
              textDecoration: 'underline',
              cursor: 'pointer',
            }}
          >
            restore ${hidden.size} hidden
          </a>
        `}
        <div
          style=${{
            position: 'absolute',
            right: 0,
            top: '50%',
            transform: 'translateY(-50%)',
            display: 'flex',
            gap: '0.9em',
            fontSize: '0.8rem',
            color: '#666',
          }}
        >
        ${openCount > 0 && html`
          <label className="checkbox" title=${`Faded: Claude and OpenAI models under $${REF_MAX_COST}/run, for reference`}>
            <input
              type="checkbox"
              checked=${openOnly}
              onChange=${(e) => setOpenOnly(e.target.checked)}
              style=${{ marginRight: '0.35em' }}
            />
            Open weights only
          </label>
        `}
        ${olderCount > 0 && html`
          <label className="checkbox">
            <input
              type="checkbox"
              checked=${showOlder}
              onChange=${(e) => setShowOlder(e.target.checked)}
              style=${{ marginRight: '0.35em' }}
            />
            Show older (${olderCount})
          </label>
        `}
        </div>
      </div>
      <div style=${{ position: 'relative', height: '480px' }}>
        <canvas ref=${canvasRef}></canvas>
      </div>
      ${openOnly && html`
        <p style=${{ textAlign: 'center', fontSize: '0.8rem', color: '#888', marginTop: '0.25rem' }}>
          Faded points: closed Claude and OpenAI models under $${REF_MAX_COST}/run, for reference (not on the frontier).
        </p>
      `}
    </div>
  `;
}
