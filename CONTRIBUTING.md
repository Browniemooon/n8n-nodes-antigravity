# Contributing to `n8n-nodes-antigravity`

Thank you for helping improve `n8n-nodes-antigravity`.

## Compliance Boundaries (Read First)

Pull requests must comply with Google's [Antigravity Terms of Service](https://antigravity.google/terms) and n8n's strict community-node guidelines:

- Do **not** add code that extracts or decrypts Antigravity OAuth tokens from OS keyrings, browser state, or `~/.gemini`.
- Do **not** call undocumented private endpoints or impersonate official Google clients.
- `packages/n8n-nodes-antigravity` must remain strict-mode compliant (`"strict": true`, zero runtime `dependencies`, passing `n8n-node lint`).
- Keep `child_process` and HTTP daemon logic inside `packages/bridge`, never inside `packages/n8n-nodes-antigravity`.

## Local Development Setup

Prerequisites: Node.js `>=24.0.0` (required by upstream `n8n-workflow` -> `isolated-vm@7.x` when installing workspace devDependencies), npm `>=10`.

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

Run `npm run format:check` to verify Prettier formatting before committing.

## Testing Guidelines

- All automated tests use mocked HTTP transports or fake `agy` subprocess scripts—never require live Google accounts, paid API keys, or real OAuth credentials in CI.
- Cover new authentication paths, error mappings, model capability parsing, or streaming changes with Vitest unit/integration tests.

## Pull Request Checklist

- [ ] `npm run typecheck` passes cleanly
- [ ] `npm run lint` passes (including `n8n-node lint`)
- [ ] `npm test` passes across both workspaces
- [ ] `npm run build` compiles cleanly
- [ ] Relevant docs (`README.md`, `skills/n8n-nodes-antigravity/`) are updated
- [ ] No secrets, credentials, or `.tgz` build artifacts are staged
