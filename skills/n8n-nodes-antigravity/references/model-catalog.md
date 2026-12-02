# Supported Model Catalog & Plan Entitlements

The node dynamically lists models from `/v1/models` (`agy models` in Bridge mode) or Vertex AI `publishers/google/models` (OAuth2 mode) and merges curated capability metadata:

| Model ID | Display Name | Context Window | Thinking Levels | Plans |
| --- | --- | --- | --- | --- |
| `gemini-4-neon` | Gemini 4 Neon | 512,000 | `low`, `medium`, `high`, `xhigh` | Google AI Pro, Ultra, Gemini Enterprise |
| `gemini-4-carbon` | Gemini 4 Carbon | Provider default | `low`, `medium`, `high` | Google AI Pro, Ultra, Gemini Enterprise |
| `gemini-4-hydrogen` | Gemini 4 Hydrogen | Provider default | `low`, `medium`, `high`, `xhigh` | Free, Plus, Pro, Ultra, Gemini Enterprise |
| `gemini-4-argon` | Gemini 4 Argon | Provider default | `medium`, `high` | Gemini Enterprise |
| `gemini-pro-orchestrator-neon` | Orchestrator (Neon) | Provider default | — | Google AI Pro, Ultra (Bridge / `agy`) |
| `gemini-pro-orchestrator` | Orchestrator (Carbon) | Provider default | — | Google AI Pro, Ultra, Gemini Enterprise (Bridge / `agy`) |
| `gemini-3.8-flash` | Gemini 3.8 Flash | Provider default | `medium`, `high` | Gemini Enterprise / Vertex AI |
| `gemini-3.1-pro-preview` | Gemini 3.1 Pro Preview | Provider default | `high` | Gemini Enterprise / Vertex AI |
| `gemini-2.5-flash` | Gemini 2.5 Flash | Provider default | `low`, `medium`, `high` | Google Cloud Vertex AI |
| `claude-sonnet-5-5` | Claude Sonnet 5.5 (Thinking) | Provider default | `low`, `medium`, `high`, `max` | Google AI Pro, Ultra, enabled Enterprise |
| `claude-opus-5-5` | Claude Opus 5.5 (Thinking) | Provider default | `low`, `medium`, `high`, `max` | Google AI Pro, Ultra, enabled Enterprise |

When a model is not yet listed dynamically, switch the **Model** parameter from **From List** to **ID** and enter the exact model ID string.
