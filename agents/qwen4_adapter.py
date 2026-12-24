"""
Custom Harbor adapters for Qwen4 via OpenCode + OpenRouter.

Qwen4MaxOpenCode     — qwen/qwen4-max (1M ctx, Alibaba is the sole provider).
Qwen4A3B35OpenCode   — qwen/qwen4-35b-a3b (open weights, many hosts of mixed
                       quantization).

Both pinned to first-party Alibaba with no fallbacks. Probed 2026-12-24: tool
calls OK, reasoning ON by default, implicit prompt caching works, ~60-80 tok/s.
No effort override.

Usage with Harbor:
    PYTHONPATH=. harbor run \
        --agent-import-path 'qwen4_adapter:Qwen4MaxOpenCode' \
        -m 'openrouter/qwen/qwen4-max' \
        -p tasks/woodcutting-xp-30m
"""

from nemotron_adapter import _PinnedOpenRouter


class Qwen4MaxOpenCode(_PinnedOpenRouter):
    _default_model = "openrouter/qwen/qwen4-max"
    _or_model = "qwen/qwen4-max"
    _log_prefix = "qwen4max"
    _log_file = "opencode-qwen4max.txt"
    _model_options = {"provider": {"order": ["alibaba"], "allow_fallbacks": False}}
    # Per-1M list rates (OpenRouter endpoints API, 2026-12-24, before its 5%
    # discount). Keep in sync with shared/pricing.ts.
    _cost = {"input": 1.50, "output": 4.50, "cache_read": 0.075, "cache_write": 1.875}
    _limit = {"context": 1000000, "output": 32768}

    @staticmethod
    def name() -> str:
        return "qwen4max-opencode"


class Qwen4A3B35OpenCode(_PinnedOpenRouter):
    _default_model = "openrouter/qwen/qwen4-35b-a3b"
    _or_model = "qwen/qwen4-35b-a3b"
    _log_prefix = "qwen4-35b"
    _log_file = "opencode-qwen4-35b.txt"
    _model_options = {"provider": {"order": ["alibaba"], "allow_fallbacks": False}}
    _cost = {"input": 0.06, "output": 0.36, "cache_read": 0.003, "cache_write": 0.075}
    _limit = {"context": 1000000, "output": 32768}

    @staticmethod
    def name() -> str:
        return "qwen4-35b-opencode"
