"""
Custom Harbor adapter for Inkling 2 Mini (Thinking Machines) via OpenCode +
Tinker's OpenAI-compatible inference endpoint (serverless inference beta).

Same custom `tinker` @ai-sdk/openai-compatible provider as
inkling2small_adapter (keyed by TINKER_API_KEY); only the model ID, name and
cost differ. Inkling 2 Mini is a distinct, smaller model (MoE 26B total /
5.4B active), not an alias of Inkling 2 Small.

Reasoning: returns `reasoning_content` by default (verified 2026-11-20
probe); tool calls work. No effort knob is set.

Pricing: the Tinker models page (2026-11-20) has no serverless row for Mini
yet (serverless table lists only Inkling / Inkling-Small / Inkling 2 Small),
but the endpoint serves it. Declared cost uses Mini's prefill/sample rates
from the training table: $0.15 prefill, $0.015 cached, $0.50 sample — exactly
half of Small, matching how Small's serverless row equals its training-table
prefill/sample rates.

Usage with Harbor:
    PYTHONPATH=. harbor run \
        --agent-import-path 'inkling2mini_adapter:Inkling2MiniOpenCode' \
        -m 'tinker/thinkingmachines/Inkling-2-Mini:peft:262144' \
        -p tasks -i 'woodcutting-xp-30m'
"""

from opencode_adapter import OpenCodeAdapter

_TINKER_BASE_URL = "https://tinker.thinkingmachines.dev/services/tinker-prod/oai/api/v1"
_MODEL_ID = "tinker/thinkingmachines/Inkling-2-Mini:peft:262144"
_MODEL_SUFFIX = "thinkingmachines/Inkling-2-Mini:peft:262144"

# Keep in sync with the `inkling2mini` entry in shared/pricing.ts.
_COST = {"input": 0.15, "output": 0.50, "cache_read": 0.015}
_LIMIT = {"context": 262144, "output": 32768}


class Inkling2MiniOpenCode(OpenCodeAdapter):
    _default_model = _MODEL_ID
    _log_prefix = "inkling2mini"
    _log_file = "opencode-inkling2mini.txt"

    @staticmethod
    def name() -> str:
        return "inkling2mini-opencode"

    def _build_opencode_config(self) -> dict:
        config = super()._build_opencode_config()
        provider = config["provider"]["tinker"]
        provider["npm"] = "@ai-sdk/openai-compatible"
        provider["name"] = "Tinker"
        provider["options"] = {
            **provider.get("options", {}),
            "baseURL": _TINKER_BASE_URL,
            # Unset var substitutes to "" silently — run-common.sh guards it.
            "apiKey": "{env:TINKER_API_KEY}",
        }
        models = provider["models"]
        models[_MODEL_SUFFIX] = {
            **models.get(_MODEL_SUFFIX, {}),
            "name": "Inkling 2 Mini (256K)",
            "cost": _COST,
            "limit": _LIMIT,
        }
        return config
