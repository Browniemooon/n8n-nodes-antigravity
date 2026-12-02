---
name: n8n-nodes-antigravity
description: >-
  Install, configure, launch, and troubleshoot the Google Antigravity Chat Model
  n8n community node (n8n-nodes-antigravity) and its ToS-compliant local agy CLI
  bridge (n8n-antigravity-bridge) or Google Cloud Vertex AI OAuth2 credentials,
  and wire AI Agent or Basic LLM Chain workflows in n8n.
---

# n8n-nodes-antigravity Setup & Integration Skill

Use this skill whenever the user wants an AI coding agent to install, configure, test, or troubleshoot **Google Antigravity Chat Model** inside **n8n** using either:

- **Mode A — Local Antigravity Bridge (`bridge`)**: Connects personal Google Antigravity plans (Free, Google AI Plus, Google AI Pro, Google AI Ultra) or signed-in `agy` CLI accounts via a localhost HTTP/SSE bridge wrapping the unmodified `agy` CLI (`agy -p --output-format stream-json` or `agy acp`).
- **Mode B — Google Cloud OAuth2 (`googleOAuth2`)**: Connects Google Cloud / Gemini Enterprise / Vertex AI projects (`aiplatform.googleapis.com`) using n8n's native encrypted OAuth2 Authorization Code flow with automatic refresh and full LangChain function tool calling.

## Non-Negotiable Compliance Rules

1. **Never extract or read Antigravity OAuth tokens** from OS keyrings, browser cookies, or `~/.gemini` state files.
2. **Never call undocumented private Cloud Code endpoints** or impersonate internal Antigravity clients.
3. **Never rewrite requests into Bridge mode to emulate external tool-calling loops** inside `agy`. Use **Google Cloud OAuth2 (`googleOAuth2`)** whenever an **AI Agent** needs external LangChain function tools.
4. **Never log, print, or commit** OAuth tokens, refresh tokens, client secrets, or bridge Bearer tokens.

## Step 1: Preflight Check

Run the bundled environment checker before changing config or starting services:

```bash
node skills/n8n-nodes-antigravity/scripts/check-prereqs.mjs
```

Interpret the JSON/text output:
- Verify **Node.js >= 20.19.0**.
- If using **Local Antigravity Bridge**, confirm `agy` is installed (`agy --version`) and authenticated (`agy models`), and check whether `http://127.0.0.1:17420/v1/health` is already listening.
- Check whether `packages/n8n-nodes-antigravity/dist` and `packages/bridge/dist` are built.

## Step 2: Choose the Right Mode

| Requirement | Choose Bridge Mode (`bridge`) | Choose OAuth2 Mode (`googleOAuth2`) |
| --- | --- | --- |
| Account type | Free, AI Plus, AI Pro, AI Ultra via `agy` | Google Cloud / Gemini Enterprise / Vertex AI |
| External AI Agent tool calling | Not supported (blocked by design) | Full LangChain tool calling |
| Sampling (`temperature`, `topP`, `topK`, `maxOutputTokens`) | Managed by `agy` runtime | Full parameter control |
| n8n Cloud hosted instance | Not reachable on localhost | Works natively |
| Reasoning effort & streaming | Supported | Supported |

## Step 3A: Configure Local Antigravity Bridge

Read [references/bridge-mode.md](./references/bridge-mode.md) for CLI flags and endpoint details.

1. Ensure the user has authenticated the official `agy` CLI:
   ```bash
   agy
   # Headless / SSH environment:
   agy acp --login
   agy models
   ```
2. Build (if working from source) and launch the bridge on `127.0.0.1:17420`:
   ```bash
   npm run build
   node packages/bridge/dist/cli.js --generate-token
   ```
   Or via npm/npx once published:
   ```bash
   npx n8n-antigravity-bridge --generate-token
   ```
3. In n8n, create a credential of type **Google Antigravity Local Bridge API**:
   - **Bridge Base URL**: `http://127.0.0.1:17420` (for Dockerized n8n, follow [references/docker-networking.md](./references/docker-networking.md)).
   - **Bridge Bearer Token**: Paste the one-session or fixed `--token` value.
4. Click **Test** in n8n to confirm `/v1/health` returns `ok`.

## Step 3B: Configure Google Cloud OAuth2 (Vertex AI / Gemini Enterprise)

Read [references/vertex-oauth2.md](./references/vertex-oauth2.md) for exact Google Cloud Console, IAM (`roles/aiplatform.user`), OAuth consent screen publishing, and redirect URI instructions.

## Step 4: Install Node Package & Import Workflows

1. Install in n8n via **Settings -> Community Nodes -> `n8n-nodes-antigravity`**, or pack locally:
   ```bash
   npm run build
   npm run pack:node
   ```
   Install the generated `.tgz` inside your n8n custom nodes folder (`~/.n8n/nodes`) and restart n8n.
2. Import ready-to-run workflow templates into n8n (**Workflows -> Import from File**):
   - Local Bridge workflow: [antigravity-basic-llm-chain.workflow.json](../../examples/antigravity-basic-llm-chain.workflow.json)
   - Vertex OAuth2 Agent + Memory workflow: [antigravity-ai-agent-memory.workflow.json](../../examples/antigravity-ai-agent-memory.workflow.json)

## Step 5: Verify Models & Troubleshoot

- Supported model catalog and plan gating: [references/model-catalog.md](./references/model-catalog.md)
- Common runtime errors (`ECONNREFUSED`, `AUTH_REQUIRED`, `invalid_grant`, `429`, `413`, unsupported tools): [references/troubleshooting.md](./references/troubleshooting.md)

After any code or config edit inside this repository, validate cleanly:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
