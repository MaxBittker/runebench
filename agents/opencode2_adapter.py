"""
Harbor adapter for OpenCode 2.x (npm @opencode/cli — the Anomaly rewrite; the
1.x line is npm opencode-ai and is what every other OpenCode row runs).

Same restart loop, opencode.json and log parser as OpenCodeAdapter; only the
install, the CLI invocation and two config details differ:

  - Install: `npm i -g @opencode/cli@<ver>` with a root-owned node 24 under
    /opt/node24 (the image ships no node; the CLI itself is a native binary
    pulled in as an optional dependency, ~260 MB).
  - Invocation: `opencode run --standalone --auto --format json --thinking -m X`.
    --standalone = private in-process server (2.x otherwise talks to a shared
    background service); --auto = auto-approve permissions.
  - Instructions: 2.x reads AGENTS.md only — no CLAUDE.md fallback (verified
    2026-11-12). The image has lowercase /app/agents.md + /app/CLAUDE.md (same
    text), so on Linux 2.x would load neither; `instructions: ["/app/agents.md"]`
    restores what the 1.x rows got via the CLAUDE.md fallback.
  - 2.x exposes MCP tools through "Code Mode": the model calls an `execute`
    tool with JS like `await tools["rs-agent"].execute_code({...})`; the inner
    MCP calls are in part.state.metadata.metadata.toolCalls. That is the
    harness's default behaviour and is left on.

Event stream is the 1.x shape (step_start/reasoning/text/tool_use/step_finish)
except tool parts carry the call id in `id` and tokens have no `total`; the
shared parser handles both.

Usage with Harbor:
    PYTHONPATH=agents harbor run \\
        --agent-import-path 'opencode2_adapter:Gemini4NeonOpenCode2' \\
        --ak run_timeout_sec=1800 \\
        -m 'google/gemini-4-cobalt-eap' \\
        -p tasks/woodcutting-xp-30m
"""

from pathlib import Path

from harbor.environments.base import BaseEnvironment

from opencode_adapter import OpenCodeAdapter

OPENCODE2_VERSION = "2.2.7"  # npm @opencode/cli `latest` on 2026-11-12
NODE_VERSION = "v24.22.3"
_NODE_DIR = "/opt/node24"
# Captured from 2.2.7's first request on 2026-11-12 (deepseek model, env block
# normalised to the sandbox: /app, linux). Used for the synthetic system step.
_V2_PROMPT = Path(__file__).parent / "opencode_prompts" / "v2-default.txt"


class OpenCode2Adapter(OpenCodeAdapter):
    _log_prefix = "opencode2"
    _log_file = "opencode2.txt"

    @staticmethod
    def name() -> str:
        return "opencode2-adapter"

    def get_version_command(self) -> str | None:
        return "opencode --version"

    async def install(self, environment: BaseEnvironment) -> None:
        tarball = f"node-{NODE_VERSION}-linux-x64"
        await self.exec_as_root(
            environment,
            command=(
                "set -euo pipefail; "
                f"if [ ! -x {_NODE_DIR}/bin/node ]; then "
                f"  curl -fsSL https://nodejs.org/dist/{NODE_VERSION}/{tarball}.tar.gz | tar -xz -C /opt && "
                f"  mv /opt/{tarball} {_NODE_DIR}; fi; "
                f"export PATH={_NODE_DIR}/bin:$PATH; "
                f"npm i -g --no-fund --no-audit @opencode/cli@{OPENCODE2_VERSION} >/tmp/oc2-install.log 2>&1 "
                "|| { tail -30 /tmp/oc2-install.log; exit 1; }; "
                f"chmod -R a+rX {_NODE_DIR}; "
                f"ln -sf {_NODE_DIR}/bin/opencode /usr/local/bin/opencode; "
                "opencode --version"
            ),
            timeout_sec=900,
        )

    def _build_opencode_config(self) -> dict:
        config = super()._build_opencode_config()
        config["instructions"] = ["/app/agents.md"]
        return config

    def _opencode_cmd(self, escaped_model: str) -> str:
        return f"opencode run --standalone --auto --format json --thinking -m {escaped_model}"

    def _system_prompt_text(self) -> str | None:
        return _V2_PROMPT.read_text() if _V2_PROMPT.exists() else None


class Gemini4NeonOpenCode2(OpenCode2Adapter):
    """Gemini 4 Neon on OpenCode 2 via the Gemini API directly (key passed as
    GEMINI_API_KEY → GOOGLE_GENERATIVE_AI_API_KEY). The 2026-11-18 run used the
    pre-GA id gemini-4-cobalt-eap on the EAP key (GA id: gemini-4-neon).

    Same model as the gemini4neon-agy rows, but
    OpenCode's google provider takes any model id, so no rewrite proxy is
    needed. Not on models.dev: cost pinned to Neon's official card ($3/$15, cache
    read $0.15, implicit caching only). The 2026-11-18 run used the Argon $4/$20
    stand-in; postprocess-costs rescales it. Thinking
    level is left at OpenCode's default. Keep in sync with 'gemini4neon-oc2'
    in shared/pricing.ts.
    """

    _default_model = "google/gemini-4-cobalt-eap"
    _log_prefix = "gemini4neonoc2"
    _log_file = "opencode2-gemini4neon.txt"

    @staticmethod
    def name() -> str:
        return "gemini4neon-opencode2"

    def _build_opencode_config(self) -> dict:
        config = super()._build_opencode_config()
        models = config["provider"]["google"]["models"]
        models["gemini-4-cobalt-eap"] = {
            **models.get("gemini-4-cobalt-eap", {}),
            "name": "Gemini 4 Neon",
            "reasoning": True,
            "tool_call": True,
            "limit": {"context": 1048576, "output": 32768},
            "cost": {"input": 3, "output": 15, "cache_read": 0.15},
        }
        return config
