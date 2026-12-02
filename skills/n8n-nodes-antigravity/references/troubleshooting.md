# Troubleshooting Guide

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| `ECONNREFUSED 127.0.0.1:17420` | Bridge not running or n8n is in Docker | Start `n8n-antigravity-bridge`; in Docker use `http://host.docker.internal:17420` |
| `AUTH_REQUIRED` / `401` in Bridge mode | `agy` CLI not logged in or invalid Bearer token | Run `agy` or `agy acp --login`, verify `agy models`, and match the `--token` value in n8n |
| `invalid_grant` / expired auth in OAuth2 mode | Refresh token expired or consent screen in Testing mode (7-day limit) | Reconnect OAuth2 credential in n8n and publish OAuth consent app to Production |
| `Selected model is unavailable` (`403` / `404`) | Plan tier or Vertex model access missing | Pick `gemini-4-hydrogen` on Free tier, enable model in Vertex Model Garden, or check Region Override (`global`) |
| `External LangChain function tool calling is not supported in Local Antigravity Bridge` | AI Agent wired with external sub-tools in Bridge mode | Switch Connection Mode to `Google Cloud OAuth2`, or remove external sub-tools / use Basic LLM Chain |
| `Rate limit or quota exceeded (429)` | Antigravity usage quota or GCP quota exhausted | Increase **Max Retries** (exponential backoff) or wait for quota reset |
| `Maximum context length exceeded (413 / 400)` | Prompt or memory buffer too large | Lower **Simple Memory** window size or shorten conversation history |
