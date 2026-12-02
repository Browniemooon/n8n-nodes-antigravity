# Docker & Container Networking for Local Bridge Mode

When n8n runs inside Docker while `n8n-antigravity-bridge` runs on the host machine:

## Why `127.0.0.1` Fails Inside Docker

Inside an n8n container, `http://127.0.0.1:17420` points to the container's own loopback network namespace, not the host running `agy`.

## Safe Setup Steps

1. Start the bridge on the host with a strong Bearer token (`--generate-token` or `--token <secret>`) and bind the bridge host interface only as broadly as needed:
   - On macOS/Windows Docker Desktop, binding `0.0.0.0` (or your Docker host bridge IP) with a strong `--token` lets `http://host.docker.internal:17420` reach the host:
     ```bash
     n8n-antigravity-bridge --host 0.0.0.0 --generate-token
     ```
2. On **Linux Docker Engine**, add `--add-host=host.docker.internal:host-gateway` (or `extra_hosts: ["host.docker.internal:host-gateway"]` in `docker-compose.yml`) to the n8n container.
3. In the n8n **Google Antigravity Local Bridge API** credential:
   - Set **Bridge Base URL** to `http://host.docker.internal:17420`.
   - Set **Bridge Bearer Token** to the token printed by the bridge.

## Security Reminder

Never expose port `17420` to the public internet or untrusted LAN interfaces without firewall rules and a high-entropy Bearer token.
