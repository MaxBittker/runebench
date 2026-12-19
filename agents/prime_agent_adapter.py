"""
Harbor adapter for Prime Intellect's Prime Agent (`prime-agent`, Rust CLI),
driving INTELLECT-4 through OpenRouter pinned to the PrimeIntellect endpoint.

How it works
------------
- `install()` runs the official `install.sh` as the unprivileged `agent` user
  (pinned to PRIME_AGENT_VERSION), which installs `~/.local/bin/prime-agent`,
  `uv`, and pre-warms `~/.prime/agent/kernel-venv` before the benchmark clock
  starts.
- `run()` writes `~/.prime/agent/models.json` (registering the OpenRouter
  `prime-intellect/intellect-4` card pinned to `primeintellect` with exact
  context/maxTokens/cost/thinkingLevelMap matching Prime Agent's built-in
  `PrimeIntellect/INTELLECT-4` card) and `~/.prime/agent/settings.json`
  (disabling telemetry and wiring the task's `mcpServers`, e.g. `rs-agent`).
- Runs `prime-agent -p --mode json --provider openrouter --model <slug>
  --thinking <level> --autonomous --autonomous-max-continuations 200
  --autonomous-max-turns 10000 --autonomous-max-tokens 100000000
  --autonomous-timeout-ms <budget*1000>` so the agent keeps its persistent
  IPython kernel alive across continuations for the full horizon, wrapped in
  the standard time-budgeted restart loop (`--continue`) in case the process
  exits early.
- Stdout NDJSON events (`turn_end`, etc.) are stamped with wall-clock `_ts`
  into `/logs/agent/prime-agent.txt`, session `.jsonl` files (including any
  subagent sessions) are copied into `/logs/agent/prime-agent-sessions/`, and
  post-run conversion writes an ATIF v1.6 `trajectory.json` and populates
  `AgentContext` tokens + cost.

Usage with Harbor:
    PYTHONPATH=agents harbor run \\
        --agent-import-path 'prime_agent_adapter:PrimeAgentIntellect4' \\
        --ak run_timeout_sec=1800 \\
        -m 'openrouter/prime-intellect/intellect-4' \\
        -p tasks/woodcutting-xp-30m
"""

import json
import logging
import os
import shlex
import uuid
from datetime import datetime, timezone
from pathlib import Path

from harbor.agents.installed.base import BaseInstalledAgent
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext
from harbor.models.trajectories.agent import Agent as ATIFAgent
from harbor.models.trajectories.final_metrics import FinalMetrics
from harbor.models.trajectories.metrics import Metrics
from harbor.models.trajectories.observation import Observation
from harbor.models.trajectories.observation_result import ObservationResult
from harbor.models.trajectories.step import Step
from harbor.models.trajectories.tool_call import ToolCall
from harbor.models.trajectories.trajectory import Trajectory

logger = logging.getLogger(__name__)

PRIME_AGENT_VERSION = "0.10.10"
_LOG_FILE = "prime-agent.txt"
_BIN = "$HOME/.local/bin/prime-agent"

# Stamps each JSON line from prime-agent with wall-clock ms (_ts).
# Drops noisy streaming delta frames (message_update) so the log stays compact
# while keeping every session header, message_start/end, turn_end, tool event,
# and compaction/autonomous status line.
_STAMPER = (
    "import sys,json,time\n"
    "for l in sys.stdin:\n"
    "    l=l.strip()\n"
    "    if not l: continue\n"
    "    try:\n"
    "        o=json.loads(l)\n"
    "        if o.get('type')=='message_update': continue\n"
    "        o['_ts']=int(time.time()*1000)\n"
    "        print(json.dumps(o),flush=True)\n"
    "    except Exception:\n"
    "        print(json.dumps({'type':'raw','_ts':int(time.time()*1000),'text':l}),flush=True)\n"
)


class PrimeAgentAdapter(BaseInstalledAgent):
    """Prime Agent (`prime-agent`) headless runner with autonomous + resume loop."""

    _default_model = "openrouter/prime-intellect/intellect-4"
    _model_display_name = "INTELLECT-4"
    # PrimeIntellect list pricing per 1M tokens (OpenRouter endpoints API, 2026-12-18).
    # Keep in sync with shared/pricing.ts.
    _cost_per_m = {"input": 0.1, "output": 0.4, "cacheRead": 0.01, "cacheWrite": 0.1}
    _context_window = 1_048_576
    _max_tokens = 131_072
    _or_provider = "primeintellect"
    # Prime Agent's default thinking level (medium) clamps to `high` for INTELLECT-4.
    # Subclasses override to "max" for the published technical-report setting.
    _thinking: str = "high"
    # Optional `--subagent-effort` ("off" | "low" | "medium" | "high"). None leaves
    # prime-agent at its default (unset).
    _subagent_effort: str | None = None

    def __init__(
        self,
        run_timeout_sec: int | None = None,
        thinking: str | None = None,
        subagent_effort: str | None = None,
        *args,
        **kwargs,
    ):
        super().__init__(*args, **kwargs)
        self._run_timeout_sec = int(run_timeout_sec) if run_timeout_sec is not None else None
        if thinking is not None:
            self._thinking = thinking
        if subagent_effort is not None:
            self._subagent_effort = subagent_effort

    @staticmethod
    def name() -> str:
        return "prime-agent"

    def get_version_command(self) -> str | None:
        return f"{_BIN} --version"

    @property
    def _or_slug(self) -> str:
        m = self.model_name or self._default_model
        return m.split("/", 1)[1] if m.startswith("openrouter/") else m

    async def install(self, environment: BaseEnvironment) -> None:
        ver = self._version or PRIME_AGENT_VERSION
        # Install as the `agent` user so the binary (~/.local/bin/prime-agent),
        # uv (~/.local/bin/uv), and pre-warmed Python kernel venv
        # (~/.prime/agent/kernel-venv) are all owned by `agent` and ready
        # before the benchmark timer starts.
        await self.exec_as_agent(
            environment,
            command=(
                "set -euo pipefail; "
                "export PATH=\"$HOME/.local/bin:$PATH\"; "
                f"if [ ! -x \"$HOME/.local/bin/prime-agent\" ]; then "
                f"  PRIME_AGENT_VERSION={shlex.quote(ver)} "
                "  curl -fsSL https://app.primeintellect.ai/prime-agent/install.sh | sh "
                "  >/tmp/prime-agent-install.log 2>&1 "
                "  || { tail -40 /tmp/prime-agent-install.log; exit 1; }; "
                "fi; "
                "\"$HOME/.local/bin/prime-agent\" --version"
            ),
            timeout_sec=900,
        )

    def _models_json(self) -> dict:
        slug = self._or_slug
        return {
            "providers": {
                "openrouter": {
                    "api": "openai-completions",
                    "baseUrl": "https://openrouter.ai/api/v1",
                    "apiKey": "OPENROUTER_API_KEY",
                    "models": [
                        {
                            "id": slug,
                            "name": self._model_display_name,
                            "api": "openai-completions",
                            "reasoning": True,
                            "input": ["text"],
                            "cost": self._cost_per_m,
                            "contextWindow": self._context_window,
                            "maxTokens": self._max_tokens,
                            "thinkingLevelMap": {
                                "off": "none",
                                "minimal": None,
                                "low": "low",
                                "medium": None,
                                "high": "high",
                                "xhigh": None,
                                "max": "max",
                            },
                            "compat": {
                                "supportsStore": False,
                                "supportsDeveloperRole": False,
                                "supportsReasoningEffort": True,
                                "maxTokensField": "max_tokens",
                                "thinkingFormat": "openrouter",
                                "supportsStrictMode": False,
                                "openRouterRouting": {
                                    "only": [self._or_provider],
                                    "order": [self._or_provider],
                                },
                            },
                        }
                    ],
                }
            }
        }

    def _settings_json(self) -> dict:
        mcp_servers: dict = {}
        for s in list(self.mcp_servers or []):
            if s.transport == "stdio":
                mcp_servers[s.name] = {
                    "type": "stdio",
                    "command": s.command,
                    "args": list(s.args or []),
                    "cwd": "/app",
                    "env": {
                        "GATEWAY_URL": {"env": "GATEWAY_URL"},
                        "PATH": {"env": "PATH"},
                    },
                    "callTimeoutMs": 300000,
                }
            else:
                mcp_servers[s.name] = {
                    "type": "http",
                    "url": s.url,
                    "callTimeoutMs": 300000,
                }
        cfg: dict = {
            "defaultProvider": "openrouter",
            "defaultModel": self._or_slug,
            "defaultThinkingLevel": self._thinking,
            "telemetry": {"enabled": False},
        }
        if self._subagent_effort:
            cfg["defaultSubagentEffort"] = self._subagent_effort
        if mcp_servers:
            cfg["mcpServers"] = mcp_servers
        return cfg

    async def run(
        self,
        instruction: str,
        environment: BaseEnvironment,
        context: AgentContext,
    ) -> None:
        self._last_instruction = instruction
        key = os.environ.get("OPENROUTER_API_KEY", "")
        if not key:
            raise RuntimeError("OPENROUTER_API_KEY not set")

        env = {
            "OPENROUTER_API_KEY": key,
            "PRIME_AGENT_TELEMETRY": "0",
            "DO_NOT_TRACK": "1",
        }

        models_payload = shlex.quote(json.dumps(self._models_json(), indent=2))
        settings_payload = shlex.quote(json.dumps(self._settings_json(), indent=2))

        await self.exec_as_agent(
            environment,
            command=(
                "set -euo pipefail; "
                "mkdir -p \"$HOME/.prime/agent\" /logs/agent; "
                f"printf '%s\\n' {models_payload} > \"$HOME/.prime/agent/models.json\"; "
                f"printf '%s\\n' {settings_payload} > \"$HOME/.prime/agent/settings.json\"; "
                "cp \"$HOME/.prime/agent/models.json\" /logs/agent/prime-agent-models.json; "
                "cp \"$HOME/.prime/agent/settings.json\" /logs/agent/prime-agent-settings.json"
            ),
            env=env,
        )

        prompt = shlex.quote(instruction)
        continue_prompt = shlex.quote(
            "You stopped early, but there is still time remaining on the "
            "run. Check the current game state with sdk.getState() and "
            "CONTINUE training. Do NOT write a summary — keep going."
        )
        stamper = shlex.quote(_STAMPER)
        log = f"/logs/agent/{_LOG_FILE}"
        err = "/logs/agent/prime-agent-stderr.txt"
        budget = self._run_timeout_sec or 1620
        slug = shlex.quote(self._or_slug)
        thinking = shlex.quote(self._thinking)
        subagent_flag = (
            f"--subagent-effort {shlex.quote(self._subagent_effort)} "
            if self._subagent_effort
            else ""
        )

        base_cmd = (
            f"\"$HOME/.local/bin/prime-agent\" --mode json "
            f"--provider openrouter --model {slug} --thinking {thinking} "
            f"{subagent_flag}"
            f"--cwd /app "
            "--autonomous "
            "--autonomous-max-continuations 200 "
            "--autonomous-max-turns 10000 "
            "--autonomous-max-tokens 100000000 "
        )

        run_command = (
            "cd /app; "
            "export PATH=\"$HOME/.local/bin:$PATH\"; "
            "export GATEWAY_URL=\"${GATEWAY_URL:-ws://localhost:7780}\"; "
            "PA_START=$(date +%s); "
            f"PA_TIMEOUT={budget}; PA_MIN_RESTART=60; PA_FAST_FAILS=0; PA_RUN=1; "
            f"echo \"[pa-loop] Run 1 starting (budget=${{PA_TIMEOUT}}s, thinking={self._thinking}, subagent_effort={self._subagent_effort or 'default'})\" >> {err}; "
            "PA_RUN_START=$(date +%s); "
            f"timeout -k 15 ${{PA_TIMEOUT}}s {base_cmd} "
            f"--autonomous-timeout-ms $(( PA_TIMEOUT * 1000 )) "
            f"-p {prompt} </dev/null 2>>{err} "
            f"| python3 -u -c {stamper} >> {log}; "
            "PA_RUN_DUR=$(( $(date +%s) - PA_RUN_START )); "
            f"echo \"[pa-loop] prime-agent exited after ${{PA_RUN_DUR}}s\" >> {err}; "
            "if [ $PA_RUN_DUR -lt 10 ]; then PA_FAST_FAILS=$((PA_FAST_FAILS+1)); else PA_FAST_FAILS=0; fi; "
            "while true; do "
            "  if [ $PA_FAST_FAILS -ge 3 ]; then "
            f"    echo \"[pa-loop] 3 consecutive fast failures, aborting\" >> {err}; break; fi; "
            "  PA_REMAINING=$(( PA_TIMEOUT - ($(date +%s) - PA_START) )); "
            "  if [ $PA_REMAINING -lt $PA_MIN_RESTART ]; then "
            f"    echo \"[pa-loop] ${{PA_REMAINING}}s left, stopping\" >> {err}; break; fi; "
            "  PA_RUN=$((PA_RUN+1)); "
            f"  echo \"[pa-loop] Run $PA_RUN (--continue) starting, ${{PA_REMAINING}}s left\" >> {err}; "
            "  PA_RUN_START=$(date +%s); "
            f"  timeout -k 15 ${{PA_REMAINING}}s {base_cmd} --continue "
            f"  --autonomous-timeout-ms $(( PA_REMAINING * 1000 )) "
            f"  -p {continue_prompt} </dev/null 2>>{err} "
            f"  | python3 -u -c {stamper} >> {log}; "
            "  PA_RUN_DUR=$(( $(date +%s) - PA_RUN_START )); "
            f"  echo \"[pa-loop] prime-agent exited after ${{PA_RUN_DUR}}s\" >> {err}; "
            "  if [ $PA_RUN_DUR -lt 10 ]; then PA_FAST_FAILS=$((PA_FAST_FAILS+1)); else PA_FAST_FAILS=0; fi; "
            "done; "
            f"echo \"[pa-loop] Finished after $PA_RUN runs\" >> {err}; "
            "true"
        )

        try:
            await self.exec_as_agent(
                environment, command=run_command, env=env, timeout_sec=budget + 60
            )
        finally:
            try:
                await self.exec_as_agent(
                    environment,
                    command=(
                        "mkdir -p /logs/agent/prime-agent-sessions && "
                        "for d in \"$HOME/.prime/agent/sessions\" \"$HOME/.prime/agent/session-artifacts\"; do "
                        "  if [ -d \"$d\" ]; then "
                        "    find \"$d\" -name '*.jsonl' "
                        "    -exec cp --parents {} /logs/agent/prime-agent-sessions/ \\; 2>/dev/null || "
                        "    find \"$d\" -name '*.jsonl' "
                        "    -exec cp {} /logs/agent/prime-agent-sessions/ \\; ; "
                        "  fi; "
                        "done; true"
                    ),
                    timeout_sec=60,
                )
            except Exception:
                pass

    def populate_context_post_run(self, context: AgentContext) -> None:
        log_path = self.logs_dir / _LOG_FILE
        sessions_dir = self.logs_dir / "prime-agent-sessions"
        if not log_path.exists():
            logger.warning("prime-agent log not found: %s", log_path)
            return
        try:
            traj = _parse_prime_agent_log(
                log_path,
                sessions_dir=sessions_dir,
                model_name=self.model_name or self._default_model,
                agent_name=self.name(),
                version=self._version or PRIME_AGENT_VERSION,
                instruction=getattr(self, "_last_instruction", None),
                cost_per_m=self._cost_per_m,
            )
        except Exception:
            logger.exception("Failed to parse prime-agent log into ATIF trajectory")
            return
        with open(self.logs_dir / "trajectory.json", "w") as f:
            json.dump(traj.model_dump(exclude_none=True), f, indent=2)
        fm = traj.final_metrics
        if fm:
            context.n_input_tokens = fm.total_prompt_tokens or 0
            context.n_output_tokens = fm.total_completion_tokens or 0
            context.n_cache_tokens = fm.total_cached_tokens or 0
            context.cost_usd = fm.total_cost_usd


class PrimeAgentIntellect4(PrimeAgentAdapter):
    """INTELLECT-4 via Prime Agent at default thinking (high)."""

    _thinking = "high"

    @staticmethod
    def name() -> str:
        return "intellect4-pa"


class PrimeAgentIntellect4Max(PrimeAgentAdapter):
    """INTELLECT-4 via Prime Agent at max thinking (matches technical report)."""

    _thinking = "max"

    @staticmethod
    def name() -> str:
        return "intellect4-max-pa"


class PrimeAgentIntellect4MaxSubHigh(PrimeAgentAdapter):
    """INTELLECT-4 via Prime Agent at max thinking + high subagent effort."""

    _thinking = "max"
    _subagent_effort = "high"

    @staticmethod
    def name() -> str:
        return "intellect4-max-subhigh-pa"


def _iso(ms) -> str | None:
    if not ms:
        return None
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat()


def _extract_text(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, dict) and item.get("type") == "text" and item.get("text"):
                parts.append(str(item["text"]))
        return "\n".join(parts)
    return ""


def _subagent_session_usage(sessions_dir: Path, root_session_ids: set[str]) -> tuple[int, int, int, float]:
    """Sum token usage & cost from any extra (subagent) session JSONL files."""
    if not sessions_dir.exists():
        return 0, 0, 0, 0.0
    extra_prompt = extra_comp = extra_cached = 0
    extra_cost = 0.0
    for jf in sessions_dir.rglob("*.jsonl"):
        try:
            with open(jf) as f:
                first_line = f.readline()
                if not first_line:
                    continue
                hdr = json.loads(first_line)
                if hdr.get("type") != "session":
                    continue
                if hdr.get("id") in root_session_ids:
                    continue
                for line in f:
                    try:
                        rec = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    msg = rec.get("message") if rec.get("type") == "message" else None
                    if not isinstance(msg, dict) or msg.get("role") != "assistant":
                        continue
                    u = msg.get("usage")
                    if not isinstance(u, dict):
                        continue
                    inp = int(u.get("input") or 0)
                    out = int(u.get("output") or 0)
                    cr = int(u.get("cacheRead") or 0)
                    cw = int(u.get("cacheWrite") or 0)
                    extra_prompt += inp + cr + cw
                    extra_comp += out
                    extra_cached += cr
                    c = (u.get("cost") or {}).get("total")
                    if isinstance(c, (int, float)):
                        extra_cost += float(c)
        except Exception:
            continue
    return extra_prompt, extra_comp, extra_cached, extra_cost


def _parse_prime_agent_log(
    log_path: Path,
    sessions_dir: Path,
    model_name: str,
    agent_name: str,
    version: str | None,
    instruction: str | None,
    cost_per_m: dict,
) -> Trajectory:
    """prime-agent --mode json NDJSON (+ _ts stamps) → ATIF v1.6.

    Each `turn_end` event carries the completed assistant `message` (content
    blocks: thinking / text / toolCall; usage: {input, output, cacheRead,
    cacheWrite, cost: {total}}) and `toolResults` executed for that turn.
    """
    steps: list[Step] = []
    sid = 0
    session_id = None
    seen_session_ids: set[str] = set()
    if instruction:
        sid += 1
        steps.append(Step(step_id=sid, source="user", message=instruction))

    tot_prompt = tot_completion = tot_cached = 0
    tot_cost = 0.0

    with open(log_path) as f:
        for line in f:
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            t = ev.get("type")
            if t == "session":
                if ev.get("id"):
                    seen_session_ids.add(ev["id"])
                    session_id = session_id or ev["id"]
                continue
            if t != "turn_end":
                continue

            msg = ev.get("message") or {}
            if not isinstance(msg, dict):
                continue

            ts = msg.get("timestamp") or ev.get("_ts")
            content = msg.get("content") or []
            texts: list[str] = []
            thinkings: list[str] = []
            calls: list[ToolCall] = []

            if isinstance(content, list):
                for blk in content:
                    if not isinstance(blk, dict):
                        continue
                    bt = blk.get("type")
                    if bt == "text" and blk.get("text"):
                        texts.append(str(blk["text"]))
                    elif bt == "thinking" and (blk.get("thinking") or "").strip():
                        thinkings.append(str(blk["thinking"]).strip())
                    elif bt == "toolCall":
                        cid = blk.get("id") or str(uuid.uuid4())
                        args = blk.get("arguments")
                        calls.append(ToolCall(
                            tool_call_id=cid,
                            function_name=blk.get("name") or "unknown",
                            arguments=args if isinstance(args, dict) else {"input": args},
                        ))

            obs_results: list[ObservationResult] = []
            for tr in ev.get("toolResults") or []:
                if not isinstance(tr, dict):
                    continue
                cid = tr.get("toolCallId") or ""
                txt = _extract_text(tr.get("content"))
                if tr.get("isError") and txt:
                    txt = f"[error] {txt}"
                obs_results.append(ObservationResult(source_call_id=cid, content=txt))

            u = msg.get("usage") or {}
            inp = int(u.get("input") or 0)
            out = int(u.get("output") or 0)
            cr = int(u.get("cacheRead") or 0)
            cw = int(u.get("cacheWrite") or 0)
            prompt_toks = inp + cr + cw

            cost_val = (u.get("cost") or {}).get("total")
            if isinstance(cost_val, (int, float)) and cost_val > 0:
                step_cost = float(cost_val)
            else:
                step_cost = (
                    inp * (cost_per_m["input"] / 1e6)
                    + cr * (cost_per_m["cacheRead"] / 1e6)
                    + cw * (cost_per_m["cacheWrite"] / 1e6)
                    + out * (cost_per_m["output"] / 1e6)
                )

            tot_prompt += prompt_toks
            tot_completion += out
            tot_cached += cr
            tot_cost += step_cost

            sid += 1
            steps.append(Step(
                step_id=sid,
                timestamp=_iso(ts),
                source="agent",
                message="\n".join(texts).strip() or "(no text)",
                reasoning_content="\n\n".join(thinkings) or None,
                tool_calls=calls or None,
                observation=Observation(results=obs_results) if obs_results else None,
                metrics=Metrics(
                    prompt_tokens=prompt_toks,
                    completion_tokens=out,
                    cached_tokens=cr,
                    cost_usd=round(step_cost, 8) if u else None,
                ),
            ))

    # Fold any subagent session token usage/cost into final_metrics totals.
    sp, sc, scr, scost = _subagent_session_usage(sessions_dir, seen_session_ids)
    tot_prompt += sp
    tot_completion += sc
    tot_cached += scr
    tot_cost += scost

    if not steps:
        steps.append(Step(step_id=1, source="system", message="No steps recorded"))
    return Trajectory(
        schema_version="ATIF-v1.6",
        session_id=session_id or str(uuid.uuid4()),
        agent=ATIFAgent(name=agent_name, version=version or "unknown", model_name=model_name),
        steps=steps,
        final_metrics=FinalMetrics(
            total_prompt_tokens=tot_prompt,
            total_completion_tokens=tot_completion,
            total_cached_tokens=tot_cached,
            total_cost_usd=round(tot_cost, 6),
            total_steps=len(steps),
        ),
    )
