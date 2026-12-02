# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.1.x` | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities involving credential exposure, SSRF, command injection, or token leaks.

Instead, use **GitHub Security Advisories** (**Security -> Advisories -> Report a vulnerability**) on this repository so maintainers can coordinate a fix prior to disclosure.

## Security Architecture Highlights

- **Zero Antigravity Keyring / Token Extraction**: `n8n-antigravity-bridge` delegates execution strictly to the unmodified `agy` executable via `execFile` / `spawn` argument arrays (no shell interpolation).
- **Encrypted n8n Credential Storage**: OAuth2 tokens (`oauth2` flow) and bridge Bearer tokens are encrypted by n8n's native credential store.
- **Secret Redaction**: Both `packages/bridge` and `packages/n8n-nodes-antigravity` strip `Bearer` tokens, `ya29.*` OAuth access tokens, `1//*` refresh tokens, and `AIza*` keys from surfaced errors.
- **Loopback Default & Constant-Time Auth**: `antigravity-bridge` binds to `127.0.0.1` by default and validates Bearer headers with `crypto.timingSafeEqual`.
- **Cloud-Ready Node Package**: `packages/n8n-nodes-antigravity` maintains zero runtime `dependencies` and zero filesystem or subprocess access.
