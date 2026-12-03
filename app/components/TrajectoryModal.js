import { html, useState, useEffect, useRef, useCallback, useMemo } from '../html.js';
import { navigate } from '../router.js';
import { useModelDetail } from '../model-data.js';

const TIERS = {
  zero: { bg: 'rgba(200,200,200,0.2)' },
  low:  { bg: 'rgba(200,230,201,0.3)' },
  mid:  { bg: 'rgba(129,199,132,0.3)' },
  high: { bg: 'rgba(67,160,71,0.3)' },
};

function cellTier(rate, maxRate) {
  if (rate <= 0 || maxRate <= 0) return TIERS.zero;
  const t = rate / maxRate;
  if (t >= 0.9) return TIERS.high;
  if (t >= 0.5) return TIERS.mid;
  return TIERS.low;
}

const SKILL_COLORS = {
  attack:'#e04040', defence:'#6090d0', strength:'#40a040', hitpoints:'#d04070',
  ranged:'#50b050', prayer:'#d0d060', magic:'#6060d0', woodcutting:'#8b6040',
  fishing:'#40a0c0', mining:'#a07840', cooking:'#b04080', fletching:'#408060',
  crafting:'#c09040', smithing:'#707070', firemaking:'#e08020', thieving:'#a040a0',
};

function formatTimestamp(seconds) {
  if (seconds == null || isNaN(seconds) || seconds < 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return m + ':' + String(s).padStart(2, '0');
}

function trajectoryUrl(model, skill, seconds) {
  const base = window.location.href.split('#')[0];
  const ts = seconds == null || isNaN(seconds) ? '' : '@' + Math.round(seconds);
  return base + '#/trajectory/' + model + '/' + skill + ts;
}

async function copyText(text) {
  let clipboardError = null;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (err) {
      clipboardError = err;
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!copied) throw clipboardError || new Error('Copy command was not accepted');
}

function findSkillLevel(sample, skillKey) {
  if (!sample?.skills) return 1;
  const skillName = SKILL_DISPLAY[skillKey] || skillKey;
  for (const [sName, sData] of Object.entries(sample.skills)) {
    if (sName.toLowerCase() === skillKey || sName.toLowerCase() === skillName.toLowerCase()) {
      return sData.level || 1;
    }
  }
  return 1;
}

function findSkillXp(sample, skillKey) {
  if (!sample?.skills) return 0;
  const skillName = SKILL_DISPLAY[skillKey] || skillKey;
  for (const [sName, sData] of Object.entries(sample.skills)) {
    if (sName.toLowerCase() === skillKey || sName.toLowerCase() === skillName.toLowerCase()) {
      return sData.xp || 0;
    }
  }
  return 0;
}

function computeRateData(samples, skillKey) {
  const rates = [];    // { x: minutes, y: XP/min }
  const peakRates = []; // { x: minutes, y: running max XP/min }
  let peak = 0;
  for (let i = 1; i < samples.length; i++) {
    const curr = samples[i];
    // window starts at the nearest earlier sample ≥ MIN_PEAK_WINDOW_MS back (i-1 normally)
    let k = i - 1;
    while (k > 0 && curr.elapsedMs - samples[k].elapsedMs < MIN_PEAK_WINDOW_MS) k--;
    const prev = samples[k];
    const dxp = findSkillXp(curr, skillKey) - findSkillXp(prev, skillKey);
    const dms = curr.elapsedMs - prev.elapsedMs;
    if (dms <= 0) continue;
    const rate = (dxp / dms) * 60000 / XP_NORMALIZATION_DIVISOR; // global from views/shared-constants.js
    const mins = curr.elapsedMs / 60000;
    rates.push({ x: mins, y: Math.max(0, rate) });
    if (dms >= MIN_PEAK_WINDOW_MS) peak = Math.max(peak, rate); // sub-cadence windows never count as peak
    peakRates.push({ x: mins, y: peak });
  }
  return { rates, peakRates };
}

function getActiveSkills(samples, targetSkill) {
  if (!samples || samples.length === 0) return [targetSkill];
  const firstSample = samples[0];
  const seen = new Set();
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i];
    if (!s.skills) continue;
    for (const sk of SKILL_ORDER) {
      const startLvl = findSkillLevel(firstSample, sk);
      const currLvl = findSkillLevel(s, sk);
      if (currLvl > startLvl) seen.add(sk);
    }
  }
  seen.add(targetSkill);
  return SKILL_ORDER.filter(sk => seen.has(sk));
}

function makeSkillIcon(skill, size) {
  const img = new Image(size, size);
  img.src = VIEWS_BASE + 'skill-icons/' + skill + '.png';
  return img;
}

// Prepare trajectory steps for rendering
function prepareSteps(trajectory) {
  if (!trajectory || trajectory.length === 0) return [];
  const result = [];
  let toolBuffer = [];
  let toolTsBuffer = [];

  function flushTools() {
    if (toolBuffer.length === 0) return;
    const groupTs = toolTsBuffer.find(t => t != null);
    result.push({
      type: 'tool-group',
      tools: toolBuffer.map(t => t.replace(/^mcp__rs-agent__/, '').replace(/^mcp__\w+__/, '')),
      ts: groupTs,
    });
    toolBuffer = [];
    toolTsBuffer = [];
  }

  for (const step of trajectory) {
    if (step.source === 'tool') {
      const label = step.text.replace(/^mcp__rs-agent__/, '').replace(/^mcp__\w+__/, '');
      if (step.detail) {
        flushTools();
        result.push({ type: 'tool-detail', label, detail: step.detail, ts: step.ts });
      } else {
        toolBuffer.push(step.text);
        toolTsBuffer.push(step.ts);
      }
    } else {
      flushTools();
      result.push({ type: 'agent', text: step.text, ts: step.ts, thinking: !!step.thinking });
    }
  }
  flushTools();
  return result;
}

// Sub-component for expandable tool details
function ToolDetail({ label, detail }) {
  const [open, setOpen] = useState(false);

  return html`
    <div className=${`traj-tool-detail${open ? ' open' : ''}`}>
      <div className="traj-tool-detail-header"
           onClick=${(e) => { e.stopPropagation(); setOpen(!open); }}>
        <span className="traj-tool-detail-toggle">\u25b6</span>
        <span>${label}</span>
      </div>
      ${open && html`<pre className="traj-tool-code">${detail}</pre>`}
    </div>
  `;
}

// Highlight the active step and optionally scroll to it
function highlightAndScrollToStep(container, currentStepTs, doScroll) {
  if (!container) return;
  const allSteps = container.querySelectorAll('[data-ts]');
  let activeEl = null;
  for (const el of allSteps) {
    el.classList.remove('active');
    const ts = parseFloat(el.dataset.ts);
    if (ts <= currentStepTs) activeEl = el;
  }
  if (activeEl) {
    activeEl.classList.add('active');
    if (doScroll) {
      const paneRect = container.getBoundingClientRect();
      const elRect = activeEl.getBoundingClientRect();
      const elCenter = elRect.top + elRect.height / 2;
      const paneCenter = paneRect.top + paneRect.height / 2;
      if (Math.abs(elCenter - paneCenter) > paneRect.height * 0.35) {
        activeEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }
}

const GOLD_CONDITIONS = ['gold-vanilla', 'gold-smith-alch', 'gold-fish', 'gold-fletch-alch'];
const GOLD_LABELS = {
  'gold-vanilla':     'Vanilla',
  'gold-smith-alch':  'Smith + Alch',
  'gold-fish':        'Fish',
  'gold-fletch-alch': 'Fletch + Alch',
};
const GOLD_BASE_SKILLS = {
  'gold-vanilla':     null,
  'gold-smith-alch':  'smithing',
  'gold-fish':        'fishing',
  'gold-fletch-alch': 'fletching',
};

function isGold(skill) { return typeof skill === 'string' && skill.startsWith('gold-'); }

function GoldIcon({ skill, size, className }) {
  const coinsSrc = VIEWS_BASE + 'coins.png';
  const sz = size || 18;
  if (!skill) {
    return html`
      <span className=${'gold-icon coins-only ' + (className || '')}
            style=${{ width: sz + 'px', height: sz + 'px' }}>
        <img className="gold-icon-coins" src=${coinsSrc} alt="gold" />
      </span>
    `;
  }
  return html`
    <span className=${'gold-icon ' + (className || '')}
          style=${{ width: sz + 'px', height: sz + 'px' }}>
      <img className="gold-icon-skill"
           src=${VIEWS_BASE + 'skill-icons/' + skill + '.png'}
           width=${sz} height=${sz} alt="" />
      <img className="gold-icon-coins" src=${coinsSrc} alt="gold" />
    </span>
  `;
}

function getNavLists(data, model, skill) {
  const gold = isGold(skill);
  const metric = gold ? 'peakGold' : 'peakXpRate';
  // Models that have data for this skill, best score first (config order breaks ties)
  const modelsForSkill = Object.keys(MODEL_CONFIG)
    .filter(m => data?.[m]?.[skill])
    .sort((a, b) =>
      (data[b][skill][metric] || 0) - (data[a][skill][metric] || 0)
      || (MODEL_CONFIG[a]?.order || 99) - (MODEL_CONFIG[b]?.order || 99));
  // Rail: skills for skill runs, conditions for gold runs.
  const skillsForModel = gold
    ? GOLD_CONDITIONS.filter(s => data?.[model]?.[s])
    : SKILL_ORDER.filter(s => data?.[model]?.[s]);
  return { modelsForSkill, skillsForModel };
}

export function TrajectoryModal({ model, skill, data, seekTs }) {
  const baseData = data?.[model]?.[skill];
  // Gold entries arrive with trajectory/samples embedded; skill entries need the lazy fetch.
  const needsDetail = !!baseData && (!baseData.trajectory || !baseData.samples);
  const detail = useModelDetail(needsDetail ? model : null);
  const trajData = useMemo(() => {
    if (!baseData || !needsDetail) return baseData;
    const d = detail?.[skill];
    return d ? { ...baseData, trajectory: d.trajectory, samples: d.samples } : baseData;
  }, [baseData, needsDetail, detail, skill]);
  const config = MODEL_CONFIG[model] || { displayName: model, color: '#999' };
  const skillName = SKILL_DISPLAY[skill] || skill;
  const videoSrc = trajData?.videoUrl || (trajData?.trialDir ? trajData.trialDir + '/verifier/recording.mp4' : null);
  const hasVideo = !!(trajData?.videoUrl || (trajData?.videoAvailable && trajData?.trialDir));
  const steps = useMemo(() => prepareSteps(trajData?.trajectory), [trajData]);
  const hasThinking = useMemo(() => steps.some(s => s.thinking), [steps]);
  const [showThinking, setShowThinking] = useState(() => {
    try { return localStorage.getItem('traj-show-thinking') !== '0'; } catch { return true; }
  });
  const toggleThinking = useCallback((e) => {
    e.stopPropagation();
    setShowThinking(v => {
      try { localStorage.setItem('traj-show-thinking', v ? '0' : '1'); } catch {}
      return !v;
    });
  }, []);

  const { modelsForSkill, skillsForModel } = useMemo(
    () => getNavLists(data, model, skill), [data, model, skill]
  );

  // Compute heatmap-style tier colors for nav buttons. For gold runs we tier
  // by peakGold; for skill runs by peakXpRate.
  const { modelTiers, skillTiers } = useMemo(() => {
    if (!data) return { modelTiers: {}, skillTiers: {} };
    const allModels = Object.keys(data).filter(k => typeof data[k] === 'object');
    const metric = isGold(skill) ? 'peakGold' : 'peakXpRate';

    const maxForSkill = Math.max(0, ...allModels.map(m => data[m]?.[skill]?.[metric] || 0));
    const modelTiers = {};
    for (const m of modelsForSkill) {
      const rate = data[m]?.[skill]?.[metric] || 0;
      modelTiers[m] = cellTier(rate, maxForSkill);
    }

    const skillTiers = {};
    for (const s of skillsForModel) {
      const skMetric = isGold(s) ? 'peakGold' : 'peakXpRate';
      const maxForS = Math.max(0, ...allModels.map(m => data[m]?.[s]?.[skMetric] || 0));
      const rate = data[model]?.[s]?.[skMetric] || 0;
      skillTiers[s] = cellTier(rate, maxForS);
    }

    return { modelTiers, skillTiers };
  }, [data, model, skill, modelsForSkill, skillsForModel]);

  const [videoOffset, setVideoOffset] = useState(0);
  const [copiedTs, setCopiedTs] = useState(null);

  const containerRef = useRef(null);
  const videoRef = useRef(null);
  const transcriptRef = useRef(null);
  const navChipsRef = useRef(null);
  const chartCanvasRef = useRef(null);
  const chartInstanceRef = useRef(null);
  const rateChartCanvasRef = useRef(null);
  const rateChartInstanceRef = useRef(null);
  const videoOffsetRef = useRef(0);
  const maxVideoTimeRef = useRef(Infinity);
  const videoReadyRef = useRef(false);
  const chartDraggingRef = useRef(false);
  const initialRenderRef = useRef(true);
  const pendingSeekTsRef = useRef(null);

  // Scroll into view when user navigates (not on initial load)
  useEffect(() => {
    if (initialRenderRef.current) {
      initialRenderRef.current = false;
      return;
    }
    if (containerRef.current) {
      containerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [model, skill]);

  // Keep the active model chip visible in the horizontally-scrolling chip strip.
  // Sets scrollLeft directly — scrollIntoView would also scroll the page.
  useEffect(() => {
    const strip = navChipsRef.current;
    const chip = strip?.querySelector('.traj-chip.active');
    if (!chip) return;
    const s = strip.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    if (c.left < s.left || c.right > s.right) {
      strip.scrollLeft += c.left - s.left - (s.width - c.width) / 2;
    }
  }, [model, skill, modelsForSkill]);

  // Seek video to a step timestamp
  const seekVideo = useCallback((stepTs) => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoReadyRef.current) return;
    const targetTime = Math.min(stepTs + videoOffsetRef.current, maxVideoTimeRef.current);
    if (targetTime >= 0 && targetTime <= (videoEl.duration || Infinity)) {
      videoEl.currentTime = targetTime;
      videoEl.play();
    }
    highlightAndScrollToStep(transcriptRef.current, stepTs, false);
  }, []);

  // Scroll transcript and seek video to seekTs when navigating with a timestamp
  useEffect(() => {
    if (seekTs == null) {
      pendingSeekTsRef.current = null;
      return;
    }
    pendingSeekTsRef.current = seekTs;
    // Small delay to let the transcript render
    const timer = setTimeout(() => {
      if (transcriptRef.current) {
        highlightAndScrollToStep(transcriptRef.current, seekTs, true);
      }
      // Try seeking video now; if not ready yet, onMetadataReady will pick it up
      seekVideo(seekTs);
    }, 100);
    return () => clearTimeout(timer);
  }, [model, skill, seekTs, seekVideo]);

  // Handle click on a transcript step
  const handleStepClick = useCallback((e) => {
    if (e.target.closest('.traj-tool-code')) return;
    if (e.target.closest('.traj-tool-detail-header')) return;
    if (e.target.closest('[data-copy-ts]')) return;
    const target = e.target.closest('[data-ts]');
    if (!target) return;
    const ts = parseFloat(target.dataset.ts);
    if (isNaN(ts)) return;
    seekVideo(ts);
  }, [seekVideo]);

  const handleCopyLink = useCallback(async (e) => {
    const target = e.target.closest('[data-copy-ts]');
    if (!target) return;
    e.preventDefault();
    e.stopPropagation();
    const ts = parseFloat(target.dataset.copyTs);
    const copyKey = Math.round(ts);
    try {
      await copyText(trajectoryUrl(model, skill, ts));
      setCopiedTs(copyKey);
      window.setTimeout(() => setCopiedTs(curr => curr === copyKey ? null : curr), 1400);
    } catch (err) {
      console.warn('Could not copy trajectory link', err);
    }
  }, [model, skill]);

  // Handle hover on transcript step → show ghost playhead on charts
  const handleStepHover = useCallback((e) => {
    const target = e.target.closest('[data-ts]');
    if (!target) return;
    const ts = parseFloat(target.dataset.ts);
    if (isNaN(ts)) return;
    const gameMinutes = ts / 60;
    if (chartInstanceRef.current) {
      chartInstanceRef.current._ghostPlayheadX =
        chartInstanceRef.current.scales.x.getPixelForValue(gameMinutes);
      chartInstanceRef.current.draw();
    }
    if (rateChartInstanceRef.current) {
      rateChartInstanceRef.current._ghostPlayheadX =
        rateChartInstanceRef.current.scales.x.getPixelForValue(gameMinutes);
      rateChartInstanceRef.current.draw();
    }
  }, []);

  const handleStepHoverEnd = useCallback(() => {
    if (chartInstanceRef.current) {
      chartInstanceRef.current._ghostPlayheadX = null;
      chartInstanceRef.current.draw();
    }
    if (rateChartInstanceRef.current) {
      rateChartInstanceRef.current._ghostPlayheadX = null;
      rateChartInstanceRef.current.draw();
    }
  }, []);

  // Video setup
  useEffect(() => {
    if (!hasVideo || !videoRef.current) return;
    const videoEl = videoRef.current;

    function onMetadataReady() {
      videoReadyRef.current = true;
      videoEl.playbackRate = 2;
      videoEl.play();
      let offset = 0;
      if (trajData.containerFinishedAt) {
        const finishedMs = new Date(trajData.containerFinishedAt).getTime();
        // Use ffprobe-measured duration (fragmented mp4 causes browsers to report wrong duration)
        const realDuration = trajData.videoDuration || videoEl.duration;
        const videoStartWallclock = finishedMs - (realDuration * 1000);
        // Use firstStepAt (when first trajectory step was recorded) for accurate sync,
        // fall back to agentStartedAt (when agent execution began, before first step)
        const syncTimestamp = trajData.firstStepAt || trajData.agentStartedAt;
        if (syncTimestamp) {
          const syncMs = new Date(syncTimestamp).getTime();
          offset = (syncMs - videoStartWallclock) / 1000;
        }
      }
      // If offset is negative, the video started after the agent — clamp to 0
      // so the video still plays (early tracking data just won't have video coverage)
      videoOffsetRef.current = Math.max(0, offset);
      // Clamp video to the game duration (don't show post-horizon recording)
      const gameDuration = trajData.durationSeconds || (30 * 60);
      const maxTime = videoOffsetRef.current + gameDuration;
      maxVideoTimeRef.current = maxTime > 0 ? maxTime : Infinity;
      setVideoOffset(offset);

      // If there's a pending seekTs from URL navigation, seek now that video is ready
      if (pendingSeekTsRef.current != null) {
        const ts = pendingSeekTsRef.current;
        pendingSeekTsRef.current = null;
        const targetTime = Math.min(ts + videoOffsetRef.current, maxVideoTimeRef.current);
        if (targetTime >= 0 && targetTime <= (videoEl.duration || Infinity)) {
          videoEl.currentTime = targetTime;
          videoEl.play();
        }
      }
    }

    // If metadata already loaded before effect ran, handle immediately
    if (videoEl.readyState >= 1) {
      onMetadataReady();
    }
    videoEl.onloadedmetadata = onMetadataReady;

    videoEl.onerror = () => {
      videoReadyRef.current = false;
    };

    videoEl.ontimeupdate = () => {
      // Clamp video to game duration (don't play past horizon)
      const maxTime = maxVideoTimeRef.current;
      if (isFinite(maxTime) && videoEl.currentTime > maxTime) {
        videoEl.pause();
        videoEl.currentTime = maxTime;
      }

      // Update chart playheads
      if (trajData?.samples?.length) {
        const agentTime = Math.max(0, videoEl.currentTime - videoOffsetRef.current);
        const gameMinutes = agentTime / 60;
        if (chartInstanceRef.current) {
          const xPixel = chartInstanceRef.current.scales.x.getPixelForValue(gameMinutes);
          chartInstanceRef.current._playheadX = xPixel;
          chartInstanceRef.current.draw();
        }
        if (rateChartInstanceRef.current) {
          const xPixel = rateChartInstanceRef.current.scales.x.getPixelForValue(gameMinutes);
          rateChartInstanceRef.current._playheadX = xPixel;
          rateChartInstanceRef.current.draw();
        }
      }

      // Auto-highlight current transcript step (no forced scroll)
      const currentStepTs = videoEl.currentTime - videoOffsetRef.current;
      highlightAndScrollToStep(transcriptRef.current, currentStepTs, false);
    };

    return () => {
      videoEl.pause();
      videoEl.ontimeupdate = null;
      videoEl.onloadedmetadata = null;
      videoEl.onerror = null;
    };
  }, [hasVideo, trajData]);

  // Skills chart setup
  useEffect(() => {
    const canvas = chartCanvasRef.current;
    if (!canvas || !trajData?.samples?.length) return;

    const samples = trajData.samples;
    const activeSkills = getActiveSkills(samples, skill);
    const lastElapsed = samples[samples.length - 1].elapsedMs || 1;
    const chartMaxMinutes = trajData.durationSeconds ? trajData.durationSeconds / 60 : lastElapsed / 60000;

    // Find data min/max for y-axis padding
    let yMin = Infinity, yMax = -Infinity;
    for (const s of samples) {
      for (const sk of activeSkills) {
        const lvl = findSkillLevel(s, sk);
        if (lvl < yMin) yMin = lvl;
        if (lvl > yMax) yMax = lvl;
      }
    }
    const yRange = Math.max(yMax - yMin, 1);
    const yPad = Math.max(yRange * 0.12, 2);

    const datasets = activeSkills.map(sk => {
      const color = SKILL_COLORS[sk] || '#888';
      const isTarget = sk === skill;
      return {
        label: SKILL_DISPLAY[sk] || sk,
        _skillKey: sk,
        data: samples.map(s => ({ x: s.elapsedMs / 60000, y: findSkillLevel(s, sk) })),
        borderColor: color,
        backgroundColor: color,
        borderWidth: isTarget ? 2.5 : 1.2,
        pointRadius: 0,
        pointStyle: makeSkillIcon(sk, 14),
        tension: 0,
        order: isTarget ? 0 : 1,
      };
    });

    const chart = new Chart(canvas, {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        scales: {
          x: {
            type: 'linear', min: 0, max: chartMaxMinutes,
            title: { display: false },
            ticks: { display: false },
            grid: { display: false },
            border: { display: false },
          },
          y: {
            min: Math.max(0, yMin - yPad),
            max: yMax + yPad,
            title: { display: false },
            afterFit: axis => { axis.width = 36; },
            ticks: {
              display: true,
              font: { size: 9 },
              color: '#aaa',
              maxTicksLimit: 5,
              callback: v => Number.isInteger(v) ? v : '',
            },
            grid: { color: 'rgba(0,0,0,0.04)' },
            border: { display: false },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false },
        },
        layout: { padding: { top: 8, bottom: 10, left: 2, right: 24 } },
        interaction: { mode: 'nearest', intersect: false },
      },
      plugins: [{
        id: 'axisLines',
        afterDraw(chart) {
          const ctx = chart.ctx;
          const area = chart.chartArea;
          const yPx = chart.scales.y.getPixelForValue(yMin);
          const xPx = chart.scales.x.getPixelForValue(0);
          ctx.save();
          ctx.strokeStyle = 'rgba(0,0,0,0.12)';
          ctx.lineWidth = 1;
          // Horizontal line at data min
          ctx.beginPath();
          ctx.moveTo(area.left, yPx);
          ctx.lineTo(area.right, yPx);
          ctx.stroke();
          // Vertical line at x=0
          ctx.beginPath();
          ctx.moveTo(xPx, area.top);
          ctx.lineTo(xPx, area.bottom);
          ctx.stroke();
          ctx.restore();
        }
      }, {
        id: 'playhead',
        afterDraw(chart) {
          const ctx = chart.ctx;
          const area = chart.chartArea;
          // Ghost playhead (transcript hover)
          if (chart._ghostPlayheadX != null) {
            const gx = chart._ghostPlayheadX;
            if (gx >= area.left && gx <= area.right) {
              ctx.save();
              ctx.beginPath();
              ctx.moveTo(gx, area.top);
              ctx.lineTo(gx, area.bottom);
              ctx.strokeStyle = 'rgba(100,100,255,0.5)';
              ctx.lineWidth = 1.5;
              ctx.setLineDash([4, 3]);
              ctx.stroke();
              ctx.restore();
            }
          }
          // Main playhead (video position)
          if (chart._playheadX == null) return;
          const x = chart._playheadX;
          if (x < area.left || x > area.right) return;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(x, area.top);
          ctx.lineTo(x, area.bottom);
          ctx.strokeStyle = 'rgba(0,0,0,0.3)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }
      }, {
        id: 'endIcons',
        _iconCache: {},
        _loadIcon(sk, cb) {
          const c = this._iconCache;
          if (c[sk]) { cb(c[sk]); return; }
          const img = new Image();
          img.onload = () => { c[sk] = img; cb(img); };
          img.onerror = () => cb(null);
          img.src = VIEWS_BASE + 'skill-icons/' + sk + '.png';
        },
        afterDraw(chart) {
          const ctx = chart.ctx;
          const area = chart.chartArea;
          const self = this;
          const size = 12;
          const icons = [];
          for (let i = 0; i < chart.data.datasets.length; i++) {
            const ds = chart.data.datasets[i];
            const meta = chart.getDatasetMeta(i);
            if (meta.hidden) continue;
            const pts = ds.data;
            if (!pts || pts.length === 0) continue;
            const lastPt = pts[pts.length - 1];
            const yPx = chart.scales.y.getPixelForValue(lastPt.y);
            icons.push({ skill: ds._skillKey, yPx });
          }
          // Resolve vertical overlaps
          icons.sort((a, b) => a.yPx - b.yPx);
          for (let j = 1; j < icons.length; j++) {
            if (icons[j].yPx - icons[j - 1].yPx < size + 1) {
              icons[j].yPx = icons[j - 1].yPx + size + 1;
            }
          }
          const xStart = area.right + 5;
          let needsRedraw = false;
          for (const ic of icons) {
            const y = Math.max(area.top, Math.min(area.bottom - size, ic.yPx - size / 2));
            const img = self._iconCache[ic.skill];
            if (img) {
              ctx.drawImage(img, xStart, y, size, size);
            } else {
              needsRedraw = true;
              self._loadIcon(ic.skill, () => {
                if (needsRedraw) { needsRedraw = false; chart.draw(); }
              });
            }
          }
        }
      }],
    });

    chartInstanceRef.current = chart;

    // Click + drag on chart scrubs video
    function seekChartToX(clientX) {
      if (!videoReadyRef.current) return;
      const rect = canvas.getBoundingClientRect();
      const area = chart.chartArea;
      const xPx = clientX - rect.left;
      const ratio = (xPx - area.left) / (area.right - area.left);
      if (ratio < 0 || ratio > 1) return;
      const videoEl = videoRef.current;
      if (videoEl) {
        const xScale = chart.scales.x;
        const gameMinutes = xScale.min + ratio * (xScale.max - xScale.min);
        videoEl.currentTime = Math.max(0, gameMinutes * 60 + videoOffsetRef.current);
      }
    }

    const onMouseDown = (e) => { chartDraggingRef.current = true; seekChartToX(e.clientX); };
    const onMouseMove = (e) => { if (chartDraggingRef.current) seekChartToX(e.clientX); };
    const onMouseUp = () => { chartDraggingRef.current = false; };

    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);

    return () => {
      chart.destroy();
      chartInstanceRef.current = null;
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }, [trajData?.samples, skill]);

  // XP Rate chart (skill mode) / gold-over-time chart (gold mode)
  useEffect(() => {
    const canvas = rateChartCanvasRef.current;
    if (!canvas || !trajData?.samples?.length) return;

    const gold = isGold(skill);
    const lastElapsed = trajData.samples[trajData.samples.length - 1].elapsedMs || 1;
    const rateChartMaxMinutes = trajData.durationSeconds ? trajData.durationSeconds / 60 : lastElapsed / 60000;

    let datasets;
    let maxRate;
    if (gold) {
      const goldPts = [];
      const peakPts = [];
      let runningPeak = 0;
      for (const s of trajData.samples) {
        const x = (s.elapsedMs || 0) / 60000;
        const g = typeof s.gold === 'number' ? s.gold : 0;
        goldPts.push({ x, y: g });
        if (g > runningPeak) runningPeak = g;
        peakPts.push({ x, y: runningPeak });
      }
      maxRate = runningPeak;
      datasets = [
        {
          label: 'Gold',
          data: goldPts,
          borderColor: '#c07000',
          backgroundColor: 'rgba(255,179,0,0.2)',
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0,
          fill: true,
          order: 1,
        },
        {
          label: 'Peak',
          data: peakPts,
          borderColor: '#333',
          backgroundColor: 'transparent',
          borderWidth: 2,
          borderDash: [4, 3],
          pointRadius: 0,
          tension: 0,
          fill: false,
          order: 0,
        },
      ];
    } else {
      const { rates, peakRates } = computeRateData(trajData.samples, skill);
      if (rates.length === 0) return;
      maxRate = peakRates.length > 0 ? peakRates[peakRates.length - 1].y : 0;
      datasets = [
        {
          label: 'XP Rate',
          data: rates,
          borderColor: SKILL_COLORS[skill] || '#888',
          backgroundColor: (SKILL_COLORS[skill] || '#888') + '20',
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0,
          fill: true,
          order: 1,
        },
        {
          label: 'Peak Rate',
          data: peakRates,
          borderColor: '#333',
          backgroundColor: 'transparent',
          borderWidth: 2,
          borderDash: [4, 3],
          pointRadius: 0,
          tension: 0,
          fill: false,
          order: 0,
        },
      ];
    }

    const chart = new Chart(canvas, {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        scales: {
          x: {
            type: 'linear', min: 0, max: rateChartMaxMinutes,
            title: { display: false },
            ticks: { display: false },
            grid: { display: false },
            border: { display: false },
          },
          y: {
            min: 0,
            max: maxRate * 1.15,
            title: { display: false },
            afterFit: axis => { axis.width = 36; },
            ticks: {
              display: true,
              font: { size: 9 },
              color: '#aaa',
              callback: v => Math.round(v),
              maxTicksLimit: 4,
            },
            grid: { color: 'rgba(0,0,0,0.04)' },
            border: { display: false },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false },
        },
        layout: { padding: { top: 2, bottom: 10, left: 2, right: 24 } },
      },
      plugins: [{
        id: 'ratePlayhead',
        afterDraw(chart) {
          const ctx = chart.ctx;
          const area = chart.chartArea;
          // Ghost playhead (transcript hover)
          if (chart._ghostPlayheadX != null) {
            const gx = chart._ghostPlayheadX;
            if (gx >= area.left && gx <= area.right) {
              ctx.save();
              ctx.beginPath();
              ctx.moveTo(gx, area.top);
              ctx.lineTo(gx, area.bottom);
              ctx.strokeStyle = 'rgba(100,100,255,0.5)';
              ctx.lineWidth = 1.5;
              ctx.setLineDash([4, 3]);
              ctx.stroke();
              ctx.restore();
            }
          }
          // Main playhead (video position)
          if (chart._playheadX == null) return;
          const x = chart._playheadX;
          if (x < area.left || x > area.right) return;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(x, area.top);
          ctx.lineTo(x, area.bottom);
          ctx.strokeStyle = 'rgba(0,0,0,0.3)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }
      }],
    });

    rateChartInstanceRef.current = chart;

    // Click + drag on rate chart scrubs video
    function seekChartToX(clientX) {
      if (!videoReadyRef.current) return;
      const rect = canvas.getBoundingClientRect();
      const area = chart.chartArea;
      const xPx = clientX - rect.left;
      const ratio = (xPx - area.left) / (area.right - area.left);
      if (ratio < 0 || ratio > 1) return;
      const videoEl = videoRef.current;
      if (videoEl) {
        const xScale = chart.scales.x;
        const gameMinutes = xScale.min + ratio * (xScale.max - xScale.min);
        videoEl.currentTime = Math.max(0, gameMinutes * 60 + videoOffsetRef.current);
      }
    }

    const onMouseDown = (e) => { chartDraggingRef.current = true; seekChartToX(e.clientX); };
    const onMouseMove = (e) => { if (chartDraggingRef.current) seekChartToX(e.clientX); };
    const onMouseUp = () => { chartDraggingRef.current = false; };

    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);

    return () => {
      chart.destroy();
      rateChartInstanceRef.current = null;
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }, [trajData?.samples, skill]);

  const gold = isGold(skill);
  const displayLabel = gold ? (GOLD_LABELS[skill] || skill) : (SKILL_DISPLAY[skill] || skill);
  const headerIcon = gold
    ? html`<${GoldIcon} skill=${GOLD_BASE_SKILLS[skill]} size=${14} className="traj-transcript-header-icon" />`
    : html`<img src=${VIEWS_BASE + 'skill-icons/' + skill + '.png'} className="traj-transcript-header-icon" />`;
  const horizonMin = trajData?.durationSeconds ? Math.round(trajData.durationSeconds / 60) : 30;
  const runDate = trajData?.containerFinishedAt || trajData?.agentStartedAt || trajData?.firstStepAt;
  const dateStr = runDate ? new Date(runDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

  const skillRail = html`
    <aside className="traj-skill-rail" aria-label=${gold ? 'Condition navigation' : 'Skill navigation'}>
      ${skillsForModel.map(s => {
        const tier = skillTiers[s] || TIERS.zero;
        const label = isGold(s) ? (GOLD_LABELS[s] || s) : (SKILL_DISPLAY[s] || s);
        const iconEl = isGold(s)
          ? html`<${GoldIcon} skill=${GOLD_BASE_SKILLS[s]} size=${20} />`
          : html`<img src=${VIEWS_BASE + 'skill-icons/' + s + '.png'} alt=${label} />`;
        return html`
          <button key=${s}
            type="button"
            className=${`traj-skill-rail-btn${s === skill ? ' active' : ''}`}
            style=${{ background: tier.bg }}
            title=${label}
            onClick=${() => navigate('trajectory/' + model + '/' + s)}>
            ${iconEl}
          </button>
        `;
      })}
    </aside>
  `;

  const navBar = html`
    <div className="traj-topbar">
      <div className="traj-nav-chips" ref=${navChipsRef}>
        ${modelsForSkill.map(m => {
          const mc = MODEL_CONFIG[m] || { shortName: m };
          const tier = modelTiers[m] || TIERS.zero;
          return html`
            <button key=${m}
              className=${`traj-chip model${m === model ? ' active' : ''}`}
              style=${{ background: tier.bg }}
              onClick=${() => navigate('trajectory/' + m + '/' + skill)}>
              ${mc.icon && html`<img src=${mc.icon} className="traj-chip-icon" />`}
              <span className="traj-chip-label">${mc.shortName || mc.displayName || m}</span>
            </button>
          `;
        })}
      </div>
    </div>
  `;

  const trajHeader = html`
    <section className="section" style=${{ paddingBottom: '0.75rem' }}>
      <div className="container is-max-widescreen has-text-centered">
        <h2 className="title is-3">Trajectories</h2>
      </div>
    </section>
  `;

  if (!trajData) {
    return html`
      <div ref=${containerRef}>
        ${trajHeader}
        <div className="traj-inline">
          ${navBar}
          <div className="traj-body">
            ${skillRail}
            <div style=${{ flex: 1, padding: '32px', textAlign: 'center', color: '#999' }}>
              No data available for this run.
            </div>
          </div>
        </div>
      </div>
    `;
  }

  return html`
    <div ref=${containerRef}>
      ${trajHeader}
      <div className="traj-inline">
        ${navBar}
        <div className="traj-body">
          ${skillRail}
          <div className="traj-video-container">
            ${hasVideo && html`
              <div className="traj-video-pane">
                <video ref=${videoRef} controls preload="auto" muted
                       src=${videoSrc} />
                <div className="traj-skills-chart-wrap">
                  <div className="traj-rate-legend">
                    <span className="traj-rate-legend-item">
                      <span className="traj-rate-legend-line" style=${{ borderColor: gold ? '#c07000' : (SKILL_COLORS[skill] || '#888'), background: gold ? 'rgba(255,179,0,0.2)' : ((SKILL_COLORS[skill] || '#888') + '20') }}></span>
                      ${gold ? 'Gold' : 'XP Rate'}
                    </span>
                    <span className="traj-rate-legend-item">
                      <span className="traj-rate-legend-line dashed" style=${{ borderColor: '#333' }}></span>
                      ${gold ? 'Peak' : 'Peak Rate'}
                    </span>
                  </div>
                  <canvas ref=${rateChartCanvasRef}></canvas>
                </div>
                <div className="traj-skills-chart-wrap">
                  <canvas ref=${chartCanvasRef}></canvas>
                </div>
              </div>
            `}
            <div className="traj-transcript-pane" ref=${transcriptRef} onClick=${handleStepClick}
                 onMouseOver=${handleStepHover} onMouseLeave=${handleStepHoverEnd}>
              <div className="traj-transcript-header">
                ${headerIcon}
                <span>${displayLabel} \u00b7 ${horizonMin}m \u00b7 ${config.shortName || config.displayName}</span>
                ${dateStr && html`<span className="traj-transcript-header-date">\u00b7 ${dateStr}</span>`}
                ${hasThinking && html`
                  <button className=${`traj-thinking-toggle${showThinking ? ' on' : ''}`} onClick=${toggleThinking}
                          title="Model reasoning is shown dimmed and italic">
                    ${showThinking ? 'Hide reasoning' : 'Show reasoning'}
                  </button>
                `}
              </div>
              ${steps.length === 0
                ? html`<div style=${{ color: '#999', textAlign: 'center', padding: '32px' }}>No trajectory data available for this run.</div>`
                : steps.map((step, i) => {
                    if (step.type === 'agent') {
                      if (step.thinking && !showThinking) return null;
                      return html`
                        <div key=${i} className=${`traj-step agent${step.thinking ? ' thinking' : ''}`} data-ts=${step.ts != null ? String(step.ts) : undefined}>
                          ${step.ts != null && html`
                            <span className="traj-timestamp">${formatTimestamp(step.ts)}</span>
                            <button
                              type="button"
                              className="traj-copy-link"
                              title="Copy link to this moment"
                              aria-label="Copy link to this moment"
                              data-copy-ts=${String(step.ts)}
                              onClick=${handleCopyLink}
                            >${copiedTs === Math.round(step.ts) ? 'copied' : 'link'}</button>
                          `}
                          ${step.text}
                        </div>
                      `;
                    }
                    if (step.type === 'tool-group') {
                      return html`
                        <div key=${i} className="traj-tool-group" data-ts=${step.ts != null ? String(step.ts) : undefined}>
                          ${step.ts != null && html`
                            <button
                              type="button"
                              className="traj-copy-link"
                              title="Copy link to this moment"
                              aria-label="Copy link to this moment"
                              data-copy-ts=${String(step.ts)}
                              onClick=${handleCopyLink}
                            >${copiedTs === Math.round(step.ts) ? 'copied' : 'link'}</button>
                          `}
                          ${step.tools.map((t, j) => html`
                            <span key=${j} className="traj-tool-chip">${t}</span>
                          `)}
                        </div>
                      `;
                    }
                    if (step.type === 'tool-detail') {
                      return html`
                        <div key=${i} className="traj-tool-detail-row" data-ts=${step.ts != null ? String(step.ts) : undefined}>
                          ${step.ts != null && html`
                            <button
                              type="button"
                              className="traj-copy-link"
                              title="Copy link to this moment"
                              aria-label="Copy link to this moment"
                              data-copy-ts=${String(step.ts)}
                              onClick=${handleCopyLink}
                            >${copiedTs === Math.round(step.ts) ? 'copied' : 'link'}</button>
                          `}
                          <${ToolDetail} label=${step.label} detail=${step.detail} />
                        </div>
                      `;
                    }
                    return null;
                  })
              }
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}
