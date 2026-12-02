# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - Initial Release

### Added

- **`n8n-nodes-antigravity`**:
  - `Google Antigravity Chat Model` LangChain node (`NodeConnectionTypes.AiLanguageModel`, built with `@n8n/ai-node-sdk` and `n8n-workflow`).
  - Dual compliant authentication credentials: `GoogleAntigravityBridgeApi` and `GoogleAntigravityOAuth2Api` (extending `oAuth2Api` with offline access and automatic refresh).
  - Dynamic model discovery (`loadOptions` / `listSearch`) plus manual model ID fallback and capability metadata display.
  - Streaming SSE responses, system/human/AI/tool message preservation, exponential-backoff retries, configurable timeouts, and sanitized n8n `NodeApiError` / `NodeOperationError` messages.
  - Light and dark mode custom vector SVG icons (`icons/antigravity.svg`, `icons/antigravity.dark.svg`).
- **`n8n-antigravity-bridge`**:
  - Local HTTP/SSE daemon bridging the unmodified official `agy` CLI over headless (`agy -p --output-format stream-json`) and ACP (`agy acp` via `@agentclientprotocol/sdk`) modes.
  - Constant-time Bearer token verification, `--generate-token`, `/v1/health`, `/v1/models`, and `/v1/chat`.
- **Agent Skill & Examples**:
  - Installable Agent Skill (`skills/n8n-nodes-antigravity/SKILL.md` + `.agents/skills.json`) with preflight script and progressive reference docs.
  - Importable n8n workflow JSON templates under `examples/`.
