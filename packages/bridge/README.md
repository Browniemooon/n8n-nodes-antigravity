# n8n-antigravity-bridge

Local HTTP/SSE bridge exposing the official, unmodified Google Antigravity CLI (`agy`) over `127.0.0.1` for `n8n-nodes-antigravity`.

## Why this bridge exists

Google Antigravity does not expose a public cloud REST API for consumer Free / Google AI Pro / Google AI Ultra OAuth accounts, and the [Google Antigravity Terms of Service](https://antigravity.google/terms) prohibit extracting Antigravity OAuth tokens outside the official runtime or repurposing the harness as a raw proxy.

However, Google explicitly permits calling the unmodified `agy` CLI via its official [Headless mode (`agy -p`)](https://antigravity.google/docs/cli/headless) and [Agent Client Protocol (`agy acp`)](https://antigravity.google/docs/cli/acp). Running `antigravity-bridge` locally on your workstation lets n8n connect cleanly over HTTP/SSE without bundling `child_process` inside n8n community-node code.

## Usage

1. Install and sign in to the official Antigravity CLI:

   ```bash
   agy
   # or over SSH / headless terminal:
   agy acp --login
   ```

2. Start the bridge locally:

   ```bash
   npx n8n-antigravity-bridge --generate-token
   ```

3. Options:
   - `--host <host>`: Bind address (default: `127.0.0.1`)
   - `--port <port>`: Listen port (default: `17420`)
   - `--token <secret>`: Use an explicit `Authorization: Bearer <secret>` token (otherwise a random session token is generated automatically on startup)
   - `--generate-token`: Force a fresh random session Bearer token
   - `--allow-unauthenticated`: Disable Bearer auth (loopback hosts `127.0.0.1` / `::1` / `localhost` only)
   - `--allow-custom-cwd`: Allow callers to request a working directory outside `--cwd`
   - `--transport <mode>`: `headless` (`agy -p --output-format stream-json`, default) or `acp` (`agy acp` via `@agentclientprotocol/sdk`)
   - `--cli-path <path>`: Explicit path to the `agy` binary
   - `--cwd <dir>`: Workspace root directory for `agy` sessions
