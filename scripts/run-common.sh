#!/bin/bash
# Shared shell functions for run scripts.
# Source this file: source "$(dirname "$0")/run-common.sh"

# ── load_env: source .env file and export all variables ──────────
load_env() {
  local env_file="$1"
  if [ -f "$env_file" ]; then
    set -a  # auto-export all variables
    source "$env_file"
    set +a
  fi
}

# ── lookup_model: find model entry by label (bash 3 compatible) ──
# Usage: entry=$(lookup_model "$name" "$ALL_MODELS")
lookup_model() {
  local name="$1"
  local models="$2"
  echo "$models" | while IFS='|' read -r agent model label; do
    if [ "$label" = "$name" ]; then
      echo "$agent|$model|$label"
      return 0
    fi
  done
}

# ── configure_model_env: set ENV_PREFIX/AGENT_FLAG for a model ───
# Sets these variables in the caller's scope:
#   ENV_PREFIX  — env vars to prepend to the harbor command
#   AGENT_FLAG  — agent flag for harbor (e.g. -a 'claude-code')
# Returns 1 if model should be skipped (missing credentials).
configure_model_env() {
  local model_name="$1"
  local agents_dir="$2"

  ENV_PREFIX=""
  AGENT_FLAG="-a '$(echo "$3" | cut -d'|' -f1)'"

  # Agent dispatch — agent_name (field 1 of ALL_MODELS entry) wins over model label.
  local agent_name
  agent_name="$(echo "$3" | cut -d'|' -f1)"

  case "$agent_name" in
    opencode)
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'opencode_adapter:OpenCodeAdapter'"
      ;;
    glm-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'glm_adapter:GlmOpenCode'"
      ;;
    glm52-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'glm52_adapter:Glm52OpenCode'"
      ;;
    glm52-wandb-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'glm52wandb_adapter:Glm52WandbOpenCode'"
      ;;
    glm53flash-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'glm53flash_adapter:Glm53FlashOpenCode'"
      ;;
    glm53-prime-opencode)
      # GLM-5.3 via OpenRouter pinned to the PrimeIntellect endpoint (harness
      # comparison vs PI's prime-agent run — analysis/primeintellect-traces/).
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'glm53prime_adapter:Glm53PrimeOpenCode'"
      ;;
    glm53-opencode)
      # z.ai GLM Coding Plan direct (api.z.ai/api/coding/paas/v4) — needs ZHIPU_API_KEY.
      if [ -z "${ZHIPU_API_KEY:-}" ]; then
        echo "  WARNING: ZHIPU_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'glm53_adapter:Glm53OpenCode'"
      ;;
    gemma4-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gemma4_adapter:Gemma4OpenCode'"
      ;;
    gptoss120b-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gptoss_adapter:GptOss120bOpenCode'"
      ;;
    kimi-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'kimi_adapter:KimiOpenCode'"
      ;;
    qwen35-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'qwen35_adapter:Qwen35OpenCode'"
      ;;
    qwen3max-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'qwen3max_adapter:Qwen3MaxOpenCode'"
      ;;
    qwen4max-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'qwen4_adapter:Qwen4MaxOpenCode'"
      ;;
    qwen4-35b-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'qwen4_adapter:Qwen4A3B35OpenCode'"
      ;;
    qwen38max-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'qwen38max_adapter:Qwen38MaxOpenCode'"
      ;;
    qwen38-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'qwen38_adapter:Qwen38OpenCode'"
      ;;
    qwen37max-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'qwen37max_adapter:Qwen37MaxOpenCode'"
      ;;
    deepseek-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'deepseek_adapter:DeepSeekOpenCode'"
      ;;
    deepseekflash-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'deepseek_adapter:DeepSeekFlashOpenCode'"
      ;;
    deepseekflash0731-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'deepseek_adapter:DeepSeekFlash0731OpenCode'"
      ;;
    deepseek41flash-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'deepseek41flash_adapter:DeepSeek41FlashOpenCode'"
      ;;
    deepseek41flash1017-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'deepseek41flash_adapter:DeepSeek41Flash1017OpenCode'"
      ;;
    deepseek41flash1214-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'deepseek41flash_adapter:DeepSeek41Flash1214OpenCode'"
      ;;
    deepseek41flash1214-max-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'deepseek41flash_adapter:DeepSeek41Flash1214MaxOpenCode'"
      ;;
    mistrallarge4oss-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'mistrallarge4_adapter:MistralLarge4OSSOpenCode'"
      ;;
    gpt4o-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gpt4o_adapter:Gpt4oOpenCode'"
      ;;
    kimi26-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'kimi26_adapter:Kimi26OpenCode'"
      ;;
    kimi27-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'kimi27_adapter:Kimi27OpenCode'"
      ;;
    kimi3-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'kimi3_adapter:Kimi3OpenCode'"
      ;;
    kimi3-low-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'kimi3_adapter:Kimi3LowOpenCode'"
      ;;
    kimi32flash-opencode)
      # Kimi Code subscription direct (api.kimi.com/coding/v1) — needs KIMI_API_KEY.
      if [ -z "${KIMI_API_KEY:-}" ]; then
        echo "  WARNING: KIMI_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'kimi32flash_adapter:Kimi32FlashOpenCode'"
      ;;
    kimi32flash-max-opencode)
      # Kimi Code subscription direct (api.kimi.com/coding/v1) — needs KIMI_API_KEY.
      if [ -z "${KIMI_API_KEY:-}" ]; then
        echo "  WARNING: KIMI_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'kimi32flash_adapter:Kimi32FlashMaxOpenCode'"
      ;;
    kimi31pro-opencode)
      # Kimi K3.1 Pro via OpenRouter, pinned to Modal → InferenceNet (fast mxfp4).
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'kimi31pro_adapter:Kimi31ProOpenCode'"
      ;;
    beam-opencode)
      # Reflection Beam-1.0-501B-A23B — Reflection API direct (api.reflection.ai).
      if [ -z "${REFLECTION_API_KEY:-}" ]; then
        echo "  WARNING: REFLECTION_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'beam_adapter:BeamOpenCode'"
      ;;
    muse-opencode)
      # Meta Model API direct (api.meta.ai) — needs META_MODEL_API_KEY.
      if [ -z "${META_MODEL_API_KEY:-}" ]; then
        echo "  WARNING: META_MODEL_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'muse_adapter:MuseSparkOpenCode'"
      ;;
    muse12-opencode)
      if [ -z "${META_MODEL_API_KEY:-}" ]; then
        echo "  WARNING: META_MODEL_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'muse_adapter:Muse12ContributorOpenCode'"
      ;;
    muse13-opencode)
      # muse-spark-1.3-contributor via OpenRouter (single Meta endpoint, pinned).
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'muse_adapter:Muse13ContributorOpenRouter'"
      ;;
    musewonder-meta-opencode)
      # muse-wonder-1.0 via Meta Model API direct (api.meta.ai).
      if [ -z "${META_MODEL_API_KEY:-}" ]; then
        echo "  WARNING: META_MODEL_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'muse_adapter:MuseWonderMetaOpenCode'"
      ;;
    musewonder-opencode)
      # muse-wonder via OpenRouter (single Meta endpoint, pinned).
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'muse_adapter:MuseWonderOpenRouter'"
      ;;
    museember-opencode)
      # muse-ember via OpenRouter (single Meta endpoint, pinned).
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'muse_adapter:MuseEmberOpenRouter'"
      ;;
    grok47-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'grok47_adapter:Grok47OpenCode'"
      ;;
    grok47-xhigh-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'grok47_adapter:Grok47XhighOpenCode'"
      ;;
    grok46-medium-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'grok46_adapter:Grok46MediumOpenCode'"
      ;;
    grok46-xhigh-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'grok46_adapter:Grok46XhighOpenCode'"
      ;;
    grok46-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'grok46_adapter:Grok46OpenCode'"
      ;;
    grok45-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'grok45_adapter:Grok45OpenCode'"
      ;;
    grok43-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'grok43_adapter:Grok43OpenCode'"
      ;;
    grok45-medium-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'grok45_adapter:Grok45MediumOpenCode'"
      ;;
    gemini4argon-opencode)
      # OpenRouter, pinned to Google's standard-tier endpoints (no flex/priority),
      # see agents/gemini4argon_adapter.py.
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gemini4argon_adapter:Gemini4ArgonOpenCode'"
      ;;
    agy)
      # Antigravity CLI on the consumer Antigravity subscription (OAuth, no API
      # key). The sign-in lives in the macOS keychain (go-keyring, service
      # "gemini", account "antigravity") — run `agy` once and sign in first.
      # The decoded token JSON is shipped as AGY_OAUTH_TOKEN_B64; agy_adapter
      # installs it as ~/.gemini/antigravity-cli/antigravity-oauth-token (agy's
      # no-D-Bus file storage) and agy refreshes it in-sandbox.
      # Off-laptop (e.g. the nanny box, no keychain): pre-set AGY_OAUTH_TOKEN_B64
      # or drop the base64 JSON in ~/.config/agy-bench/oauth-token.b64 (0600).
      if [ -z "${AGY_OAUTH_TOKEN_B64:-}" ]; then
        local agy_raw=""
        if [ -f "$HOME/.config/agy-bench/oauth-token.b64" ]; then
          agy_raw="$(cat "$HOME/.config/agy-bench/oauth-token.b64")"
        elif command -v security >/dev/null 2>&1; then
          agy_raw="$(security find-generic-password -s gemini -a antigravity -w 2>/dev/null || true)"
        fi
        if [ -z "$agy_raw" ]; then
          echo "  WARNING: no agy sign-in found (keychain or ~/.config/agy-bench/oauth-token.b64), skipping $model_name"
          return 1
        fi
        AGY_OAUTH_TOKEN_B64="${agy_raw#go-keyring-base64:}"
      fi
      export AGY_OAUTH_TOKEN_B64
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'agy_adapter:AgyAdapter'"
      ;;
    gemini38flash-opencode)
      # OpenRouter (Google first-party endpoints) — Google API keys were all
      # invalid on launch day, see agents/gemini38flash_adapter.py.
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gemini38flash_adapter:Gemini38FlashOpenCode'"
      ;;
    agy-apikey)
      # Antigravity CLI in API-key mode (modelProvider=gemini) on the Gemini API
      # EAP key — export EAP_GEMINI_API_KEY at launch (kept out of .env).
      if [ -z "${EAP_GEMINI_API_KEY:-}" ]; then
        echo "  WARNING: EAP_GEMINI_API_KEY not set, skipping $model_name"
        return 1
      fi
      export AGY_GEMINI_API_KEY="$EAP_GEMINI_API_KEY"
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'agy_adapter:AgyAdapter'"
      ;;
    gemini4neon-opencode2)
      # OpenCode 2.x on the Gemini API EAP key — Gemini 4 Neon (ran pre-GA as gemini-4-cobalt-eap).
      # export EAP_GEMINI_API_KEY at launch (kept out of .env); it overrides the
      # .env GEMINI_API_KEY for this harbor process only.
      if [ -z "${EAP_GEMINI_API_KEY:-}" ]; then
        echo "  WARNING: EAP_GEMINI_API_KEY not set, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="GEMINI_API_KEY=\"\$EAP_GEMINI_API_KEY\" PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'opencode2_adapter:Gemini4NeonOpenCode2'"
      ;;
    gemini4carbon-opencode)
      # Google API direct — Gemini 4 Carbon EAP, needs GEMINI_API_KEY
      # The EAP key lives outside .env (export CARBON_GEMINI_API_KEY at launch) and
      # overrides the .env GEMINI_API_KEY for this harbor process only.
      if [ -z "${CARBON_GEMINI_API_KEY:-}" ]; then
        echo "  WARNING: CARBON_GEMINI_API_KEY not set, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="GEMINI_API_KEY=\"\$CARBON_GEMINI_API_KEY\" PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gemini_oc_adapter:Gemini4CarbonOpenCode'"
      ;;
    gemini37flash-opencode)
      # Google API direct (not OpenRouter) — needs GEMINI_API_KEY.
      if [ -z "${GEMINI_API_KEY:-}" ]; then
        echo "  WARNING: GEMINI_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gemini_oc_adapter:Gemini37FlashOpenCode'"
      ;;
    gemini36flash-opencode)
      # Google API direct (not OpenRouter) — needs GEMINI_API_KEY.
      if [ -z "${GEMINI_API_KEY:-}" ]; then
        echo "  WARNING: GEMINI_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gemini_oc_adapter:Gemini36FlashOpenCode'"
      ;;
    gemini35flashlite-opencode)
      if [ -z "${GEMINI_API_KEY:-}" ]; then
        echo "  WARNING: GEMINI_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gemini_oc_adapter:Gemini35FlashLiteOpenCode'"
      ;;
    laguna-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'laguna_adapter:LagunaOpenCode'"
      ;;
    inkling2mini-opencode)
      # Inkling 2 Mini — Tinker serverless inference direct (TINKER_API_KEY).
      if [ -z "${TINKER_API_KEY:-}" ]; then
        echo "  WARNING: TINKER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'inkling2mini_adapter:Inkling2MiniOpenCode'"
      ;;
    inkling2small-opencode)
      # Inkling 2 Small — Tinker serverless inference direct (TINKER_API_KEY).
      if [ -z "${TINKER_API_KEY:-}" ]; then
        echo "  WARNING: TINKER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'inkling2small_adapter:Inkling2SmallOpenCode'"
      ;;
    inkling-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'inkling_adapter:InklingOpenCode'"
      ;;
    musesparkopen-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'muse_adapter:MuseSparkOpenOpenRouter'"
      ;;
    nemotron3ultra-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'nemotron_adapter:Nemotron3UltraOpenCode'"
      ;;
    hy4preview-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'hy4_adapter:Hy4PreviewOpenCode'"
      ;;
    ergo-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'ergo_adapter:ErgoOpenCode'"
      ;;
    intellect4-pa)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'prime_agent_adapter:PrimeAgentIntellect4'"
      ;;
    intellect4-max-pa)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'prime_agent_adapter:PrimeAgentIntellect4Max'"
      ;;
    nemotron35super-opencode)
      if [ -z "${OPENROUTER_API_KEY:-}" ]; then
        echo "  WARNING: OPENROUTER_API_KEY not found in .env, skipping $model_name"
        return 1
      fi
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'nemotron_adapter:Nemotron35SuperOpenCode'"
      ;;
    codex)
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'codex_adapter:CodexWithTimeout'"
      ;;
    gemini-cli-high)
      # Gemini CLI pinned to thinking_level=HIGH (its max) via gemini_adapter.
      ENV_PREFIX="PYTHONPATH=$agents_dir:\${PYTHONPATH:-}"
      AGENT_FLAG="--agent-import-path 'gemini_adapter:GeminiCliHighThinking'"
      ;;
  esac
  return 0
}

# ── regenerate_tasks: run the task generator ─────────────────────
regenerate_tasks() {
  local script="$1"
  echo "Regenerating benchmark tasks..."
  bun "$script"
  echo ""
}
