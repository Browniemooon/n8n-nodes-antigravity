<div align="center">

![n8n-nodes-antigravity Banner](images/banner.jpg)

# n8n-nodes-antigravity

**Use Google Antigravity models inside n8n LangChain workflows — cleanly, modularly, and Terms-of-Service compliant.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >= 20.19](https://img.shields.io/badge/Node.js-%3E%3D20.19-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![n8n Community Node](https://img.shields.io/badge/n8n-Community%20Node-FF6D5A?logo=n8n&logoColor=white)](packages/n8n-nodes-antigravity)
[![Agent Skill Ready](https://img.shields.io/badge/Agent%20Skill-SKILL.md-38BDF8)](skills/n8n-nodes-antigravity/SKILL.md)
[![CI Verification](https://img.shields.io/github/actions/workflow/status/Browniemooon/n8n-nodes-antigravity/ci.yml?branch=main&label=CI)](.github/workflows/ci.yml)

[Quick Start](#quick-start) · [Agent Skill Installation](#use-as-an-agent-skill) · [Authentication Setup](#authentication-setup) · [Workflow Examples](#example-n8n-workflows) · [Compliance & Security](#terms-of-service--security)

</div>

---

> [!IMPORTANT]
> **Compliant by Design — No Token Extraction or Private Endpoints**
>
> Unlike unofficial OAuth proxies that extract tokens or impersonate internal clients (which risk Google account bans), `n8n-nodes-antigravity` **only** connects through Google's officially supported interfaces:
> 1. **Local Antigravity Bridge (`n8n-antigravity-bridge`)**: Invokes your **unmodified `agy` CLI** via official [Headless (`agy -p --output-format stream-json`)](https://antigravity.google/docs/cli/headless) and [ACP (`agy acp`)](https://antigravity.google/docs/cli/acp) interfaces.
> 2. **Google Cloud OAuth2 (`oAuth2Api`)**: Connects directly to [Gemini Enterprise / Vertex AI (`aiplatform.googleapis.com`)](https://antigravity.google/docs/enterprise) using standard n8n OAuth2 Authorization Code + automatic refresh tokens.

---

## Workflow Showcase

![Google Antigravity Chat Model in n8n AI Agent Workflow](images/workflow-showcase.jpg)

The **`Google Antigravity Chat Model`** node plugs into n8n's native `ai_languageModel` port (`NodeConnectionTypes.AiLanguageModel`) via `@n8n/ai-node-sdk`, supporting:

- **AI Agent** & **Basic LLM Chain** connections
- **Memory-compatible workflows** (preserves system, human, AI, and tool message history)
- **Live SSE token streaming** with configurable toggle (`Streaming: true/false`)
- **Dynamic model discovery** + manual model ID entry and capability badges
- **Resilient execution** with bounded exponential-backoff retries, configurable timeouts, and secret-redacted n8n errors

---

## Architecture: Two Official Connection Modes

![n8n-nodes-antigravity Dual-Mode Architecture](images/auth-architecture.jpg)

| Connection Mode | Supported Accounts | How Authentication Works | Key Capabilities |
| --- | --- | --- | --- |
| **Local Antigravity Bridge (`bridge`)** | Free, Google AI Plus, Google AI Pro, Google AI Ultra, signed-in `agy` accounts | Sign in once via Google OAuth in the official `agy` CLI; n8n calls your localhost bridge (`127.0.0.1:17420`) over HTTP/SSE with optional Bearer token | Dynamic `agy models` discovery, streaming (`headless` or `acp`), reasoning effort (`low`..`max`), system & chat history |
| **Google Cloud OAuth2 (`googleOAuth2`)** | Gemini Enterprise, Workspace Pay-As-You-Go, Google Cloud Vertex AI | Standard n8n `oAuth2Api` Authorization Code flow (`access_type=offline&prompt=consent`) with encrypted storage & auto-refresh | Dynamic Vertex publisher model discovery, streaming SSE (`alt=sse`), `temperature`/`maxOutputTokens`/`topP`/`topK`, full AI Agent tool calling |

---

## Use as an Agent Skill

This repository is packaged following the open **Agent Skills** standard ([`skills/n8n-nodes-antigravity/SKILL.md`](skills/n8n-nodes-antigravity/SKILL.md) + [`.agents/skills.json`](.agents/skills.json)) so Antigravity, Claude Code, Cursor, Codex, and OpenCode can automatically check prerequisites, launch the local bridge, configure credentials, and troubleshoot errors.

### Install the Skill

```bash
# Install with Vercel Agent Skills CLI
npx skills add Browniemooon/n8n-nodes-antigravity
```

Or run the preflight diagnostic script directly after cloning:

```bash
node skills/n8n-nodes-antigravity/scripts/check-prereqs.mjs
```

---

## Quick Start

### Prerequisites

- **Node.js** `20.19.0` or later to run the standalone bridge (`24.0.0+` required when cloning/building this workspace from source due to upstream `n8n-workflow` / `isolated-vm`)
- **n8n** supporting `@n8n/ai-node-sdk` / `n8n-workflow` `3.x`
- Either:
  - Official Google Antigravity CLI (`agy`) installed and signed in *(for Local Bridge mode)*, **or**
  - A Google Cloud project with `aiplatform.googleapis.com` enabled *(for Google Cloud OAuth2 mode)*

### 1. Install the Community Node in n8n

#### Option A: n8n Community Nodes UI *(after npm publish)*

1. In n8n, open **Settings -> Community Nodes -> Install a community node**.
2. Enter `n8n-nodes-antigravity` and click **Install**.

#### Option B: Local Build & Tarball Install *(from this repo right now)*

```bash
git clone https://github.com/Browniemooon/n8n-nodes-antigravity.git
cd n8n-nodes-antigravity
npm install
npm run build
npm run pack:node
```

Install the generated `.tgz` inside your n8n custom nodes directory (typically `~/.n8n/nodes`) and restart n8n:

```bash
cd ~/.n8n/nodes
npm install /path/to/n8n-nodes-antigravity-0.1.0.tgz
```

### 2. Optional: Start the Local Antigravity Bridge (`bridge` mode)

1. Verify you are signed into the official `agy` CLI:
   ```bash
   agy
   # Or over SSH / headless environments:
   agy acp --login
   agy models
   ```
2. Start the bridge daemon on the host where `agy` is installed:
   ```bash
   # Via npx (once published)
   npx n8n-antigravity-bridge --generate-token

   # Or from a local repo clone
   node packages/bridge/dist/cli.js --generate-token
   ```
   Copy the printed session Bearer token for the n8n credential.

---

## Authentication Setup

### Mode A: Google Antigravity Local Bridge API

1. Start `antigravity-bridge` (`http://127.0.0.1:17420`).
2. In n8n, create a credential of type **Google Antigravity Local Bridge API**:
   - **Bridge Base URL**: `http://127.0.0.1:17420` (for Dockerized n8n on host bridge, use `http://host.docker.internal:17420` — see [`skills/n8n-nodes-antigravity/references/docker-networking.md`](skills/n8n-nodes-antigravity/references/docker-networking.md)).
   - **Bridge Bearer Token**: Paste the token printed by `--generate-token` or passed to `--token`.
   - **Default Working Directory** *(optional)*: Workspace directory passed to `agy`.
3. Click **Test** to verify `/v1/health` and confirm `agy` authentication.

### Mode B: Google Antigravity (Enterprise / Vertex) OAuth2 API

1. In [Google Cloud Console](https://console.cloud.google.com/):
   - Enable the **Vertex AI API** (`aiplatform.googleapis.com`).
   - Grant your user the **Vertex AI User** (`roles/aiplatform.user`) role.
   - Publish your OAuth Consent Screen to **In production** (Testing mode expires refresh tokens every 7 days) and add scope `https://www.googleapis.com/auth/cloud-platform`.
   - Create a **Web application** OAuth 2.0 Client ID and add your n8n OAuth Redirect URL.
2. In n8n, create a credential of type **Google Antigravity (Enterprise / Vertex) OAuth2 API**.
3. Enter **Client ID**, **Client Secret**, **Google Cloud Project ID**, and **Region** (`global`, `us`, `eu`, `us-central1`, etc.).
4. Click **Connect my account**. n8n encrypts the refresh token at rest and automatically refreshes expired access tokens.

---

## Node Configuration Guide

Add **Google Antigravity Chat Model** to your workflow canvas and wire its `AiLanguageModel` output to **AI Agent** or **Basic LLM Chain**:

- **Connection Mode**: `Local Antigravity Bridge (agy CLI / Google Account)` or `Google Cloud OAuth2 (Gemini Enterprise / Vertex AI)`
- **Model**:
  - **From List**: Dynamically discovers models from `agy models` or Vertex AI `publishers/google/models` and surfaces known capabilities.
  - **ID**: Manual entry for any model ID (`gemini-4-neon`, `gemini-4-carbon`, `gemini-4-hydrogen`, `gemini-4-argon`, `gemini-pro-orchestrator`, `claude-sonnet-5-5`, etc.).
- **Region Override** *(OAuth2 mode)*: Override the credential Vertex region per node.
- **Options**:
  - **Max Retries**: Exponential-backoff retries on transient `429`/5xx/network errors (default `2`).
  - **Maximum Output Tokens**: Cap output token generation *(OAuth2 mode)*.
  - **Reasoning Effort**: `Default`, `Low`, `Medium`, `High`, `Extra High`, `Max`.
  - **Streaming**: Live token streaming (`true` by default; `false` forces non-streaming execution).
  - **Temperature / Top P / Top K**: Sampling controls *(OAuth2 mode)*.
  - **Timeout (ms)**: Request timeout (default `120000`).

---

## Example n8n Workflows

Import either workflow via **n8n -> Workflows -> Import from File**:

1. [`examples/antigravity-basic-llm-chain.workflow.json`](examples/antigravity-basic-llm-chain.workflow.json) — Manual Trigger -> Basic LLM Chain -> Google Antigravity Chat Model (**Local Bridge** mode).
2. [`examples/antigravity-ai-agent-memory.workflow.json`](examples/antigravity-ai-agent-memory.workflow.json) — Chat Trigger -> AI Agent + Simple Window Memory -> Google Antigravity Chat Model (**Google Cloud OAuth2** mode).

---

## Troubleshooting

- **`ECONNREFUSED 127.0.0.1:17420` in Bridge mode**: Start `n8n-antigravity-bridge` on the host; inside Docker use `http://host.docker.internal:17420` (on Linux add `--add-host=host.docker.internal:host-gateway` and start the bridge with `--host 0.0.0.0 --generate-token`).
- **`AUTH_REQUIRED` / `401`**: Run `agy` or `agy acp --login` on the host, confirm `agy models` succeeds, and match `--token` in n8n.
- **`invalid_grant` / expired OAuth2 session**: Reconnect in n8n and ensure the Google Cloud OAuth Consent Screen is set to **In production**.
- **`Selected model is unavailable`**: Verify Google AI plan entitlement (`gemini-4-hydrogen` works on Free tier; `gemini-4-neon`/`gemini-4-carbon`/partner models require Pro, Ultra, or Gemini Enterprise).
- **`External LangChain function tool calling is not supported in Local Antigravity Bridge`**: Use **Basic LLM Chain** (or an **AI Agent** with no sub-tools) in Bridge mode, or switch to **Google Cloud OAuth2** for external LangChain tool calling.
- **`429` Quota / Rate limit or `413` Context limit**: Increase **Max Retries**, wait for quota reset, or shorten the conversation memory window.

---

## Terms of Service & Security

- **Zero Credential Harvesting**: Never reads OS keyrings, browser cookies, or `~/.gemini` credential stores.
- **Automated Secret Redaction**: `Bearer` headers, `ya29.*` access tokens, `1//*` refresh tokens, and `AIza*` keys (including JSON-escaped values) are stripped before errors reach logs or n8n UI.
- **No Shell String Interpolation**: Bridge invokes `agy` exclusively via argument arrays (`execFile` / `spawn`) with sanitized environment variables (`ANTIGRAVITY_BRIDGE_*`, `N8N_*`, and CI tokens stripped).
- **Default Auth, CSRF Defense & Workspace Confinement**: Bridge binds `127.0.0.1` by default, generates a random 24-byte Bearer token automatically when `--token` is omitted, blocks cross-origin browser `Origin` requests (`403`), enforces `Content-Type: application/json` (`415`), and confines `cwd` requests within `--cwd`.
- **Cloud-Compatible Community Node**: `packages/n8n-nodes-antigravity` has zero runtime `dependencies`, passes `n8n-node lint` strict rules, and keeps subprocess execution isolated in `packages/bridge`.

See [SECURITY.md](SECURITY.md) for responsible vulnerability reporting.

---

## Repository Layout

```text
n8n-nodes-antigravity/
├── .agents/skills.json                         # Antigravity workspace skill discovery
├── .github/                                    # CI, release workflow, issue & PR templates
├── examples/                                   # Importable n8n workflow JSON templates
├── images/                                     # Banner, workflow showcase, & architecture diagrams
├── packages/
│   ├── n8n-nodes-antigravity/                  # Strict n8n community node (zero dependencies)
│   └── bridge/                                 # Companion local agy CLI HTTP/SSE bridge
├── skills/n8n-nodes-antigravity/               # Portable Agent Skill (SKILL.md + scripts + refs)
├── CHANGELOG.md
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── LICENSE                                     # MIT License
└── SECURITY.md
```

## Development & Publishing

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

To enable automated npm publishing on tagged releases (`v*.*.*`) via [`.github/workflows/release.yml`](.github/workflows/release.yml), add an `NPM_TOKEN` secret in your GitHub repository settings.

## License

Released under the [MIT License](LICENSE).
