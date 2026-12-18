"""
Custom Harbor adapters for the Gemini Flash family via OpenCode + the Google
API directly (GEMINI_API_KEY; the base adapter also exports it as
GOOGLE_GENERATIVE_AI_API_KEY for OpenCode's google provider).

Covers the 2026-07-21 launch pair (gemini-3.6-flash, gemini-3.5-flash-lite) and
gemini-3.7-flash (2026-08-13).
OpenCode is installed @latest per-sandbox (nothing is baked in the image), and
models.dev already carries both models' rate cards ($1.50/$7.50 and $0.30/$2.50
per 1M), so OpenCode reports real per-step cost_usd — no postprocess backfill.

Usage with Harbor:
    PYTHONPATH=. harbor run \
        --agent-import-path 'gemini_oc_adapter:Gemini36FlashOpenCode' \
        -m 'google/gemini-3.6-flash' \
        -p tasks/woodcutting-xp-30m
"""

from opencode_adapter import OpenCodeAdapter


class Gemini36FlashOpenCode(OpenCodeAdapter):
    _default_model = "google/gemini-3.6-flash"
    _log_prefix = "gemini36flash"
    _log_file = "opencode-gemini36flash.txt"

    @staticmethod
    def name() -> str:
        return "gemini36flash-opencode"


class Gemini37FlashOpenCode(OpenCodeAdapter):
    _default_model = "google/gemini-3.7-flash"
    _log_prefix = "gemini37flash"
    _log_file = "opencode-gemini37flash.txt"

    @staticmethod
    def name() -> str:
        return "gemini37flash-opencode"


class Gemini35FlashLiteOpenCode(OpenCodeAdapter):
    _default_model = "google/gemini-3.5-flash-lite"
    _log_prefix = "gemini35flashlite"
    _log_file = "opencode-gemini35flashlite.txt"

    @staticmethod
    def name() -> str:
        return "gemini35flashlite-opencode"


class Gemini4CarbonOpenCode(OpenCodeAdapter):
    """Gemini 4 Carbon EAP via the Google API directly.

    Not on models.dev, so OpenCode has
    no rate card; per-step cost is pinned to the Gemini 4 Argon regular card
    ($4/$20, cache read $0.20) as a STAND-IN until Carbon pricing is known.
    Keep in sync with 'gemini4carbon' in shared/pricing.ts.
    """

    _default_model = "google/gemini-4-carbon-eap"
    _log_prefix = "gemini4carbon"
    _log_file = "opencode-gemini4carbon.txt"

    @staticmethod
    def name() -> str:
        return "gemini4carbon-opencode"

    def _build_opencode_config(self) -> dict:
        config = super()._build_opencode_config()
        models = config["provider"]["google"]["models"]
        models["gemini-4-carbon-eap"] = {
            **models.get("gemini-4-carbon-eap", {}),
            "name": "Gemini 4 Carbon EAP",
            "reasoning": True,
            "tool_call": True,
            "limit": {"context": 1048576, "output": 32768},
            "cost": {"input": 4, "output": 20, "cache_read": 0.2, "cache_write": 0.375},
        }
        return config
