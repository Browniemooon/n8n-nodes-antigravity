# n8n-nodes-antigravity

An n8n community AI Chat Model node (**Google Antigravity Chat Model**) that connects Google Antigravity and Gemini Enterprise / Vertex AI models to n8n **AI Agent** and **Basic LLM Chain** workflows using only officially documented authentication interfaces.

## Features

- Native `AiLanguageModel` LangChain integration via `@n8n/ai-node-sdk` and `n8n-workflow`.
- **Two Compliant Connection Modes**:
  1. **Local Antigravity Bridge (`googleAntigravityBridgeApi`)**: Connects to the companion `n8n-antigravity-bridge` daemon (`http://127.0.0.1:17420`) wrapping the unmodified official `agy` CLI (`agy -p --output-format stream-json` or `agy acp`). Supports consumer Free, Google AI Plus, Google AI Pro, Google AI Ultra, and Workspace accounts without private token extraction.
  2. **Google Cloud OAuth2 (`googleAntigravityOAuth2Api`)**: Connects to Gemini Enterprise / Vertex AI (`aiplatform.googleapis.com`) using n8n's encrypted OAuth2 Authorization Code flow with offline access and automatic token refresh. Supports full sampling controls (`temperature`, `topP`, `topK`, `maxOutputTokens`) and external LangChain AI Agent tool calling.
- Dynamic model discovery with capability metadata display plus manual model ID input fallback.
- Streaming SSE responses, system/conversation message preservation, exponential-backoff retries, configurable timeouts, and secret-redacted error reporting.

## Installation

### Inside n8n UI

1. Go to **Settings -> Community Nodes -> Install a community node**.
2. Enter `n8n-nodes-antigravity`.

### Companion Local Bridge *(only for Local Bridge mode)*

1. Install and sign in to the official Google Antigravity CLI (`agy` or `agy acp --login`).
2. Start the bridge on the machine where `agy` is installed:
   ```bash
   npx n8n-antigravity-bridge --generate-token
   ```
3. Configure the **Google Antigravity Local Bridge API** credential in n8n with the bridge URL (`http://127.0.0.1:17420`, or `http://host.docker.internal:17420` from Docker) and Bearer token.

## Security & Compliance

- Zero runtime `dependencies`; passes strict `n8n-node lint` rules.
- Never reads Antigravity OS keyrings or internal credentials, and never calls undocumented private endpoints.
- Redacts `Bearer` tokens, `ya29.*` access tokens, `1//*` refresh tokens, and `AIza*` keys from surfaced errors.

## License

[MIT](LICENSE)
