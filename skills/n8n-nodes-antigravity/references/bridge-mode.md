# Local Antigravity Bridge (`n8n-antigravity-bridge`)

## How It Works

The local bridge runs on the machine where the official Google Antigravity CLI (`agy`) is installed and signed in. Instead of touching private OAuth tokens or undocumented Cloud Code APIs, it invokes the unmodified `agy` executable via its two documented automation interfaces:

- **Headless Mode (`headless`, default)**: `agy -p --output-format stream-json`
- **Agent Client Protocol (`acp`)**: `agy acp` via `@agentclientprotocol/sdk`

## CLI Flags & Environment Variables

Run with npm/npx:

```bash
npx n8n-antigravity-bridge --generate-token
```

Or from source after `npm run build`:

```bash
node packages/bridge/dist/cli.js --generate-token
```

| Flag | Env Var | Default | Description |
| --- | --- | --- | --- |
| `--host <host>` | `ANTIGRAVITY_BRIDGE_HOST` | `127.0.0.1` | Bind interface |
| `--port <port>` | `ANTIGRAVITY_BRIDGE_PORT` | `17420` | HTTP/SSE listen port |
| `--token <secret>` | `ANTIGRAVITY_BRIDGE_TOKEN` | unset | Static Bearer token |
| `--generate-token` | — | `false` | Print and require a random 24-byte hex Bearer token |
| `--transport <mode>` | `ANTIGRAVITY_BRIDGE_TRANSPORT` | `headless` | `headless` or `acp` (`auto` accepted as well) |
| `--cli-path <path>` | `AGY_CLI_PATH` | `agy` | Path to the `agy` executable |
| `--cwd <dir>` | `ANTIGRAVITY_BRIDGE_CWD` | process cwd | Default working directory passed to `agy` sessions |

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/health` | Verifies bridge status and checks `agy` installation/auth |
| `GET` | `/v1/models` | Runs model discovery (`agy models`) with curated fallback |
| `POST` | `/v1/chat` | Non-streaming (`stream: false`) JSON response or SSE stream (`stream: true`) |

All requests require `Authorization: Bearer <token>` when `--token` or `--generate-token` is active, verified with `crypto.timingSafeEqual`.
