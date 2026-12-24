"""
Custom Harbor adapter for Kimi K3.2 Flash via OpenCode + the Kimi Code
subscription endpoint (api.kimi.com/coding/v1).

At launch (2026-12-22) the model is sales-gated on the Kimi API Platform and
absent from OpenRouter, but the Kimi Code plan serves it as `k3.2-flash`.
Auth is the subscription's static `sk-kimi` key (KIMI_API_KEY), not the CLI's
OAuth token, which expires after 15 min.

Effort is pinned to "high", this endpoint's advertised default_effort for
k3.2-flash (/coding/v1/models, 2026-12-23; valid: low/high/max). Note the API
Platform docs give "max" as the default there.

Cost: the plan bills $0 per token, so the published API Platform rate is
declared: $0.30/$1.20 per 1M, cache read $0.006. Keep in sync with
'kimi32flash' in shared/pricing.ts.

Usage with Harbor:
    PYTHONPATH=. harbor run \\
        --agent-import-path 'kimi32flash_adapter:Kimi32FlashOpenCode' \\
        -m 'kimi-code-plan-cn/k3.2-flash' \\
        -p tasks -i 'woodcutting-xp-30m'
"""

from opencode_adapter import OpenCodeAdapter


class Kimi32FlashOpenCode(OpenCodeAdapter):
    _default_model = "kimi-code-plan-cn/k3.2-flash"
    _log_prefix = "kimi32flash"
    _log_file = "opencode-kimi32flash.txt"
    _model_options = {"reasoningEffort": "high"}

    @staticmethod
    def name() -> str:
        return "kimi32flash-opencode"

    def _build_opencode_config(self) -> dict:
        config = super()._build_opencode_config()
        models = config["provider"]["kimi-code-plan-cn"]["models"]
        models["k3.2-flash"] = {
            **models.get("k3.2-flash", {}),
            "name": "Kimi K3.2 Flash",
            "reasoning": True,
            "tool_call": True,
            "attachment": True,
            "temperature": False,
            "interleaved": {"field": "reasoning_content"},
            "cost": {"input": 0.3, "output": 1.2, "cache_read": 0.006},
            "limit": {"context": 1048576, "output": 131072},
        }
        return config


# Next effort level up. Probe 2026-12-24 on this endpoint: max is honored
# (3874 / >=5997 reasoning tokens vs 1205 / 2511 at high on the same prompts).
class Kimi32FlashMaxOpenCode(Kimi32FlashOpenCode):
    _log_prefix = "kimi32flash-max"
    _log_file = "opencode-kimi32flash-max.txt"
    _model_options = {"reasoningEffort": "max"}

    @staticmethod
    def name() -> str:
        return "kimi32flash-max-opencode"
