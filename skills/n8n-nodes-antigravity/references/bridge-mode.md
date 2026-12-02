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
| `--token <secret>` | `ANTIGRAVITY_BRIDGE_TOKEN` | auto-generated | Static Bearer token (auto-generates random session token when omitted) |
| `--generate-token` | — | `true` (when `--token` unset) | Force a fresh random 24-byte hex Bearer token on startup |
| `--allow-unauthenticated` | — | `false` | Disable Bearer auth (permitted only on loopback `127.0.0.1` / `::1` / `localhost`) |
| `--allow-custom-cwd` | — | `false` | Allow HTTP callers to pass `cwd` outside `--cwd` |
| `--transport <mode>` | `ANTIGRAVITY_BRIDGE_TRANSPORT` | `headless` | `headless` or `acp` (`auto` accepted as well) |
| `--cli-path <path>` | `AGY_CLI_PATH` | `agy` | Path to the `agy` executable |
| `--cwd <dir>` | `ANTIGRAVITY_BRIDGE_CWD` | process cwd | Workspace root directory passed to `agy` sessions |

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/health` | Verifies bridge status and checks `agy` installation/auth |
| `GET` | `/v1/models` | Runs model discovery (`agy models`) with curated fallback |
| `POST` | `/v1/chat/completions` | Requires `Content-Type: application/json`; returns JSON (`stream: false`) or SSE (`stream: true`) |

All requests require `Authorization: Bearer <token>` (verified with `crypto.timingSafeEqual`), reject cross-origin browser `Origin` headers with `403`, confine HTTP `cwd` values within `--cwd` by default, and strip `ANTIGRAVITY_BRIDGE_*` / `N8N_*` environment variables before spawning `agy`.
