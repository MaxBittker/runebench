"""
Custom Harbor adapter for Amazon Ergo 1.0 via OpenCode + OpenRouter.

ErgoOpenCode — amazon/ergo-1.0 (open-weight 1.1T MoE, 55B active, 1M ctx),
pinned to the sole Amazon Bedrock endpoint with no fallbacks (nemotron/hy4
pattern). The endpoint supports `tools`/`tool_choice` and serves reasoning ON by
default (probed 2026-12-01: tool call + 76 reasoning tokens), so no effort
override.

Usage with Harbor:
    PYTHONPATH=. harbor run \
        --agent-import-path 'ergo_adapter:ErgoOpenCode' \
        -m 'openrouter/amazon/ergo-1.0' \
        -p tasks/woodcutting-xp-30m
"""

from nemotron_adapter import _PinnedOpenRouter


class ErgoOpenCode(_PinnedOpenRouter):
    _default_model = "openrouter/amazon/ergo-1.0"
    _or_model = "amazon/ergo-1.0"
    _log_prefix = "ergo"
    _log_file = "opencode-ergo.txt"
    _model_options = {"provider": {"order": ["amazon-bedrock"], "allow_fallbacks": False}}
    # Per-1M rates (OpenRouter endpoints API, 2026-12-01). Keep in sync with
    # shared/pricing.ts.
    _cost = {"input": 1.00, "output": 3.00, "cache_read": 0.03}
    _limit = {"context": 1048568, "output": 32768}

    @staticmethod
    def name() -> str:
        return "ergo-opencode"
