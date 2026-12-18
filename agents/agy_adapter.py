"""
Harbor adapter for Google's Antigravity CLI (`agy`), authenticated with the
user's consumer Antigravity subscription (Google AI Pro/Ultra OAuth sign-in),
not an API key.

How auth gets into the sandbox
------------------------------
On macOS `agy` keeps its sign-in in the login keychain (go-keyring, service
"gemini", account "antigravity") as `go-keyring-base64:<b64 JSON>`; the JSON is
{"token": {access_token, refresh_token, expiry, ...}, "auth_method": "consumer",
...}. On Linux with no D-Bus session bus `agy` logs
"Using file-based token storage because no D-Bus session bus detected" and reads
the SAME JSON from ~/.gemini/antigravity-cli/antigravity-oauth-token.
Verified 2026-11-10 (agy 1.5.4, image v71): with an expired access_token the CLI
refreshes from the refresh_token and rewrites the file, so one sign-in outlives
a 30-min sweep and each sandbox refreshes independently.

The run script passes the decoded JSON as AGY_OAUTH_TOKEN_B64 (base64). Like
codex_adapter's CODEX_AUTH_JSON_B64 it is decoded ONCE per process into a shared
tempfile, uploaded to each sandbox, and installed 0600 into the agent user's
home. The agent can read its own token (same exposure as codex auth.json).

Run loop
--------
`agy -p` runs one turn and exits when the model stops. Like OpenCodeAdapter we
wrap it in a time-budgeted restart loop; restarts use `--continue` so the model
keeps its context (note: `-p` must be the LAST flag, or agy takes the next flag
as the prompt). Output is `--output-format stream-json`, one event per line,
which we stamp with wall-clock time (agy's events carry none) into
/logs/agent/agy.txt and convert to an ATIF trajectory.json post-run.

stream-json carries per-step usage (input_tokens = uncached input,
cache_read_tokens, output_tokens, thinking_tokens) but NOT thinking text.

Usage with Harbor:
    AGY_OAUTH_TOKEN_B64=... PYTHONPATH=agents harbor run \\
        --agent-import-path 'agy_adapter:AgyAdapter' \\
        --ak run_timeout_sec=1800 \\
        -m 'google/gemini-4-argon-medium' \\
        -p tasks/woodcutting-xp-30m
"""

import atexit
import base64
import json
import logging
import os
import shlex
import tempfile
import threading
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

_LOG_FILE = "agy.txt"
_TOKEN_REMOTE_TMP = "/tmp/agy-oauth-token.upload"

# List-price card used to put a dollar figure on subscription usage, keyed by
# model-id prefix. Gemini 4 Argon REGULAR card (the $2/$10 launch price was a
# half-price promo — see the gemini4argon row). Keep in sync with
# 'gemini4argon-agy' in shared/pricing.ts.
_PRICE_CARDS = {
    # Gemini Helium (GA 2026-12-18): official standard paid tier, implicit caching only.
    "gemini-helium": {"input": 1.5e-6, "cache_read": 0.075e-6, "output": 7.5e-6},
    "gemini-4-argon": {"input": 4e-6, "cache_read": 0.2e-6, "output": 20e-6},
    # API-key EAP models reached through agy_model_proxy.ts: no public price —
    # Argon regular card stand-in (same convention as the Carbon EAP rows).
    "gemini-4-cobalt": {"input": 3e-6, "cache_read": 0.15e-6, "output": 15e-6},  # = Neon pre-GA
    "gemini-4-neon": {"input": 3e-6, "cache_read": 0.15e-6, "output": 15e-6},
}
_PROXY_PORT = 8089
_PROXY_REMOTE = "/opt/agy_model_proxy.ts"
_KEY_REMOTE_TMP = "/tmp/agy-gemini-key.upload"

_TOKEN_TEMPFILE: str | None = None
_TOKEN_TEMPFILE_LOCK = threading.Lock()


def _shared_token_tempfile(token_b64: str) -> str:
    """Decode AGY_OAUTH_TOKEN_B64 once per process; delete at exit."""
    global _TOKEN_TEMPFILE
    with _TOKEN_TEMPFILE_LOCK:
        if _TOKEN_TEMPFILE and os.path.isfile(_TOKEN_TEMPFILE):
            return _TOKEN_TEMPFILE
        raw = base64.b64decode(token_b64)
        parsed = json.loads(raw)  # fail loudly on a malformed token
        if not parsed.get("token", {}).get("refresh_token"):
            raise ValueError("AGY_OAUTH_TOKEN_B64 has no token.refresh_token")
        fd, path = tempfile.mkstemp(prefix="agy-oauth-", suffix=".json")
        with os.fdopen(fd, "wb") as f:
            f.write(raw)
        _TOKEN_TEMPFILE = path
        atexit.register(lambda: os.path.exists(path) and os.unlink(path))
        return path


def _price_card(model: str) -> dict | None:
    for prefix, card in _PRICE_CARDS.items():
        if model.startswith(prefix):
            return card
    return None


# Stamps each stdout line from agy with wall-clock ms: {"_ts": ..., **event}.
_STAMPER = (
    "import sys,json,time\n"
    "for l in sys.stdin:\n"
    "    l=l.strip()\n"
    "    if not l: continue\n"
    "    try:\n"
    "        o=json.loads(l)\n"
    "        o['_ts']=int(time.time()*1000)\n"
    "        print(json.dumps(o),flush=True)\n"
    "    except Exception:\n"
    "        print(json.dumps({'event':'raw','_ts':int(time.time()*1000),'text':l}),flush=True)\n"
)


class AgyAdapter(BaseInstalledAgent):
    """Antigravity CLI (`agy`) in print mode with a time-budgeted restart loop."""

    def __init__(
        self,
        run_timeout_sec: int | None = None,
        agy_model: str | None = None,
        rewrite_to: str | None = None,
        *args,
        **kwargs,
    ):
        """API-key mode (AGY_GEMINI_API_KEY set): agy runs with
        modelProvider=gemini against the Gemini API instead of the consumer
        sign-in. With `rewrite_to`, agy is pointed at agy_model_proxy.ts, run
        with the catalog model `agy_model`, and the proxy swaps that model id
        for `rewrite_to` upstream — how an EAP model agy's catalog doesn't
        know (gemini-4-cobalt-eap) is reached."""
        super().__init__(*args, **kwargs)
        self._run_timeout_sec = (
            int(run_timeout_sec) if run_timeout_sec is not None else None
        )
        self._agy_model_override = agy_model
        self._rewrite_to = rewrite_to

    @staticmethod
    def name() -> str:
        return "agy"

    def get_version_command(self) -> str | None:
        return "agy --version"

    @property
    def _harbor_model(self) -> str:
        m = self.model_name or "google/gemini-4-argon-medium"
        return m.split("/", 1)[1] if "/" in m else m

    @property
    def _agy_model(self) -> str:
        return self._agy_model_override or self._harbor_model

    async def install(self, environment: BaseEnvironment) -> None:
        # Official installer drops the binary in ~/.local/bin of the invoking
        # user; install as root and expose it at /usr/local/bin (root-owned, so
        # agy's background auto-updater can't swap the binary mid-run).
        await self.exec_as_root(
            environment,
            command=(
                "set -euo pipefail; "
                "curl -fsSL https://antigravity.google/cli/install.sh -o /tmp/agy-install.sh && "
                "bash /tmp/agy-install.sh >/tmp/agy-install.log 2>&1 || "
                "{ tail -20 /tmp/agy-install.log; exit 1; }; "
                "install -m 0755 /root/.local/bin/agy /usr/local/bin/agy && "
                "/usr/local/bin/agy --version"
            ),
            timeout_sec=600,
        )

    async def run(
        self,
        instruction: str,
        environment: BaseEnvironment,
        context: AgentContext,
    ) -> None:
        self._last_instruction = instruction

        api_key = os.environ.get("AGY_GEMINI_API_KEY", "")
        if api_key:
            await self._setup_api_key_mode(environment, api_key)
        else:
            await self._install_oauth_token(environment)
        await self._run_agy(instruction, environment, api_key_mode=bool(api_key))

    async def _setup_api_key_mode(self, environment: BaseEnvironment, api_key: str) -> None:
        # Key → agent-owned 0600 file (read into env at launch, so it never
        # appears in a logged command line).
        fd, path = tempfile.mkstemp(prefix="agy-key-")
        with os.fdopen(fd, "w") as f:
            f.write(api_key)
        try:
            await environment.upload_file(path, _KEY_REMOTE_TMP)
        finally:
            os.unlink(path)
        await self.exec_as_root(environment, command=f"chmod 0644 {_KEY_REMOTE_TMP}")
        try:
            await self.exec_as_agent(
                environment,
                command=(
                    "set -e; umask 077; mkdir -p ~/.gemini/antigravity-cli; "
                    f"cp {_KEY_REMOTE_TMP} ~/.gemini/antigravity-cli/gemini-api-key"
                ),
            )
        finally:
            await self.exec_as_root(environment, command=f"rm -f {_KEY_REMOTE_TMP}")
        if not self._rewrite_to:
            return
        # Proxy runs as root so the agent can't swap or kill it.
        await environment.upload_file(
            str(Path(__file__).with_name("agy_model_proxy.ts")), _PROXY_REMOTE
        )
        rw_from = shlex.quote(self._agy_model.rsplit("-", 1)[0] + "(?:-[a-z]+)?")
        await self.exec_as_root(
            environment,
            command=(
                "BUN=$(command -v bun || ls /root/.bun/bin/bun /usr/local/bin/bun 2>/dev/null | head -1); "
                f"PORT={_PROXY_PORT} REWRITE_FROM={rw_from} REWRITE_TO={shlex.quote(self._rewrite_to)} "
                "PROXY_LOG=/logs/agent/agy-proxy.txt "
                f"setsid nohup $BUN {_PROXY_REMOTE} >/logs/agent/agy-proxy-stdout.txt 2>&1 < /dev/null & "
                f"for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:{_PROXY_PORT}/ && exit 0; sleep 0.5; done; "
                "echo 'agy model proxy failed to start'; cat /logs/agent/agy-proxy-stdout.txt; exit 1"
            ),
            timeout_sec=60,
        )

    async def _install_oauth_token(self, environment: BaseEnvironment) -> None:
        token_b64 = os.environ.get("AGY_OAUTH_TOKEN_B64", "")
        if not token_b64:
            raise RuntimeError(
                "AGY_OAUTH_TOKEN_B64 not set (base64 of agy's keychain token JSON)"
            )
        token_path = _shared_token_tempfile(token_b64)
        await environment.upload_file(token_path, _TOKEN_REMOTE_TMP)
        await self.exec_as_root(environment, command=f"chmod 0644 {_TOKEN_REMOTE_TMP}")
        try:
            await self.exec_as_agent(
                environment,
                command=(
                    "set -e; umask 077; mkdir -p ~/.gemini/antigravity-cli; "
                    f"cp {_TOKEN_REMOTE_TMP} ~/.gemini/antigravity-cli/antigravity-oauth-token; "
                    "chmod 600 ~/.gemini/antigravity-cli/antigravity-oauth-token"
                ),
            )
        finally:
            await self.exec_as_root(environment, command=f"rm -f {_TOKEN_REMOTE_TMP}")

    async def _run_agy(
        self, instruction: str, environment: BaseEnvironment, api_key_mode: bool
    ) -> None:
        # Register the task's MCP servers with agy (~/.gemini/config/mcp_config.json).
        for server in self.mcp_servers or []:
            if server.transport == "stdio":
                parts = [server.command, *(server.args or [])]
                cmd = "agy mcp add " + shlex.quote(server.name) + " -- " + " ".join(
                    shlex.quote(p) for p in parts
                )
            else:
                cmd = f"agy mcp add --type http {shlex.quote(server.name)} {shlex.quote(server.url)}"
            await self.exec_as_agent(environment, command=f"cd /app && {cmd}")
        await self.exec_as_agent(
            environment,
            command=f"cd /app && agy mcp list 2>&1 | tee /logs/agent/agy-mcp.txt",
        )

        model = shlex.quote(self._agy_model)
        prompt = shlex.quote(instruction)
        continue_prompt = shlex.quote(
            "You stopped early, but there is still time remaining on the "
            "30-minute run. Check the current game state with sdk.getState() and "
            "CONTINUE training. Do NOT write a summary — keep going."
        )
        stamper = shlex.quote(_STAMPER)
        log = f"/logs/agent/{_LOG_FILE}"
        err = "/logs/agent/agy-stderr.txt"
        budget = self._run_timeout_sec or 1620
        # `-p` LAST: agy treats the token after -p as the prompt.
        base = f"agy --model {model} --dangerously-skip-permissions --output-format stream-json"
        env_setup = ""
        if api_key_mode:
            base = "agy --settings '{\"modelProvider\":\"gemini\"}'" + base[3:]
            env_setup = 'export GEMINI_API_KEY="$(cat ~/.gemini/antigravity-cli/gemini-api-key)"; '
            if self._rewrite_to:
                env_setup += f"export GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:{_PROXY_PORT}; "

        run_command = (
            "cd /app; " + env_setup +
            "AGY_START=$(date +%s); "
            f"AGY_TIMEOUT={budget}; AGY_MIN_RESTART=120; AGY_FAST_FAILS=0; AGY_RUN=1; "
            f"echo \"[agy-loop] Run 1 starting (budget=${{AGY_TIMEOUT}}s)\" >> {err}; "
            "AGY_RUN_START=$(date +%s); "
            f"timeout -k 15 ${{AGY_TIMEOUT}}s {base} -p {prompt} </dev/null 2>>{err} "
            f"| python3 -u -c {stamper} >> {log}; "
            "AGY_RUN_DUR=$(( $(date +%s) - AGY_RUN_START )); "
            f"echo \"[agy-loop] agy exited after ${{AGY_RUN_DUR}}s\" >> {err}; "
            "if [ $AGY_RUN_DUR -lt 10 ]; then AGY_FAST_FAILS=$((AGY_FAST_FAILS+1)); else AGY_FAST_FAILS=0; fi; "
            "while true; do "
            "  if [ $AGY_FAST_FAILS -ge 3 ]; then "
            f"    echo \"[agy-loop] 3 consecutive fast failures, aborting\" >> {err}; break; fi; "
            "  AGY_REMAINING=$(( AGY_TIMEOUT - ($(date +%s) - AGY_START) )); "
            "  if [ $AGY_REMAINING -lt $AGY_MIN_RESTART ]; then "
            f"    echo \"[agy-loop] ${{AGY_REMAINING}}s left, stopping\" >> {err}; break; fi; "
            "  AGY_RUN=$((AGY_RUN+1)); "
            f"  echo \"[agy-loop] Run $AGY_RUN (--continue) starting, ${{AGY_REMAINING}}s left\" >> {err}; "
            "  AGY_RUN_START=$(date +%s); "
            f"  timeout -k 15 ${{AGY_REMAINING}}s {base} --continue -p {continue_prompt} </dev/null 2>>{err} "
            f"  | python3 -u -c {stamper} >> {log}; "
            "  AGY_RUN_DUR=$(( $(date +%s) - AGY_RUN_START )); "
            f"  echo \"[agy-loop] agy exited after ${{AGY_RUN_DUR}}s\" >> {err}; "
            "  if [ $AGY_RUN_DUR -lt 10 ]; then AGY_FAST_FAILS=$((AGY_FAST_FAILS+1)); else AGY_FAST_FAILS=0; fi; "
            "done; "
            f"echo \"[agy-loop] Finished after $AGY_RUN runs\" >> {err}"
        )

        modal_timeout = budget + 60
        try:
            await self.exec_as_agent(
                environment, command=run_command, timeout_sec=modal_timeout
            )
        finally:
            # Keep the tail of agy's own glog for debugging (full log can be
            # tens of MB; harbor's download has no timeout), then drop the token
            # so it isn't pulled back with the logs.
            try:
                await self.exec_as_agent(
                    environment,
                    command=(
                        "tail -c 3000000 ~/.gemini/antigravity-cli/cli.log "
                        "> /logs/agent/agy-cli-log-tail.txt 2>/dev/null; "
                        "agy -p=/quota --output-format text > /logs/agent/agy-quota-after.txt 2>&1 </dev/null; "
                        "rm -f ~/.gemini/antigravity-cli/antigravity-oauth-token "
                        "~/.gemini/antigravity-cli/gemini-api-key; true"
                    ),
                    timeout_sec=90,
                )
            except Exception:
                pass

    def populate_context_post_run(self, context: AgentContext) -> None:
        log_path = self.logs_dir / _LOG_FILE
        if not log_path.exists():
            logger.warning("agy log not found: %s", log_path)
            return
        try:
            traj = _parse_agy_log(
                log_path,
                model_name=self._rewrite_to or self._agy_model,
                agent_name=self.name(),
                version=self._version,
                instruction=getattr(self, "_last_instruction", None),
            )
        except Exception:
            logger.exception("Failed to parse agy log into ATIF trajectory")
            return
        with open(self.logs_dir / "trajectory.json", "w") as f:
            json.dump(traj.model_dump(exclude_none=True), f, indent=2)
        fm = traj.final_metrics
        if fm:
            context.n_input_tokens = fm.total_prompt_tokens or 0
            context.n_output_tokens = fm.total_completion_tokens or 0
            context.n_cache_tokens = fm.total_cached_tokens or 0
            context.cost_usd = fm.total_cost_usd


def _iso(ms: int | None) -> str | None:
    if not ms:
        return None
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat()


def _parse_agy_log(
    log_path: Path,
    model_name: str,
    agent_name: str,
    version: str | None = None,
    instruction: str | None = None,
) -> Trajectory:
    """agy stream-json (+ our _ts stamps) → ATIF.

    Each agy step_index is one step: `agent_response` steps carry text deltas
    and usage; `tool` steps carry tool_info {name, parameters, output}. A tool
    step is attached to the preceding agent_response as its tool call (agy
    issues tool calls from the response step that precedes them).
    """
    card = _price_card(model_name)
    steps: list[Step] = []
    sid = 0
    session_id = None
    if instruction:
        sid += 1
        steps.append(Step(step_id=sid, source="user", message=instruction))

    # (conversation_id, step_index) → accumulated state, in first-seen order
    order: list[tuple] = []
    acc: dict[tuple, dict] = {}
    with open(log_path) as f:
        for line in f:
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            if ev.get("event") == "init":
                session_id = session_id or ev.get("conversation_id")
                continue
            su = ev.get("step_update")
            if not su:
                continue
            key = (su.get("conversation_id"), su.get("step_index"))
            st = acc.get(key)
            if st is None:
                st = acc[key] = {"type": su.get("step_type"), "ts": ev.get("_ts"),
                                 "text": [], "tool": None, "usage": None}
                order.append(key)
            if su.get("text_delta"):
                st["text"].append(su["text_delta"])
            if su.get("tool_info"):
                st["tool"] = su["tool_info"]
            if su.get("usage"):
                st["usage"] = su["usage"]

    tot_prompt = tot_completion = tot_cached = 0
    tot_cost = 0.0
    cur: dict | None = None  # pending agent step being assembled

    def flush():
        nonlocal sid, cur
        if cur is None:
            return
        sid += 1
        steps.append(Step(
            step_id=sid,
            timestamp=_iso(cur["ts"]),
            source="agent",
            message="".join(cur["text"]).strip() or "(no text)",
            tool_calls=cur["calls"] or None,
            observation=Observation(results=cur["obs"]) if cur["obs"] else None,
            metrics=cur["metrics"],
        ))
        cur = None

    for key in order:
        st = acc[key]
        if st["type"] == "user_input":
            continue
        if st["type"] == "tool":
            tool = st["tool"] or {}
            if cur is None:
                cur = {"ts": st["ts"], "text": [], "calls": [], "obs": [], "metrics": None}
            call_id = f"{key[0]}:{key[1]}"
            cur["calls"].append(ToolCall(
                tool_call_id=call_id,
                function_name=tool.get("name") or "unknown",
                arguments=tool.get("parameters") or {},
            ))
            out = tool.get("output")
            cur["obs"].append(ObservationResult(
                source_call_id=call_id, content=str(out) if out is not None else None,
            ))
            continue
        # agent_response (or anything else): starts a new agent step
        flush()
        u = st["usage"] or {}
        inp = int(u.get("input_tokens") or 0)
        cached = int(u.get("cache_read_tokens") or 0)
        out_t = int(u.get("output_tokens") or 0) + int(u.get("thinking_tokens") or 0)
        cost = None
        if card:
            cost = inp * card["input"] + cached * card["cache_read"] + out_t * card["output"]
            tot_cost += cost
        tot_prompt += inp + cached
        tot_completion += out_t
        tot_cached += cached
        cur = {"ts": st["ts"], "text": st["text"], "calls": [], "obs": [],
               "metrics": Metrics(prompt_tokens=inp + cached, completion_tokens=out_t,
                                  cached_tokens=cached, cost_usd=cost)}
    flush()

    if len(steps) <= 1:
        steps.append(Step(step_id=sid + 1, source="system", message="No steps recorded"))

    return Trajectory(
        schema_version="ATIF-v1.6",
        session_id=session_id or str(uuid.uuid4()),
        agent=ATIFAgent(name=agent_name, version=version or "unknown", model_name=model_name),
        steps=steps,
        final_metrics=FinalMetrics(
            total_prompt_tokens=tot_prompt,
            total_completion_tokens=tot_completion,
            total_cached_tokens=tot_cached,
            total_cost_usd=round(tot_cost, 6) if card else None,
            total_steps=len(steps),
        ),
    )
