# Stage G1 — Infrastructure Audit (partial)

**Date:** 2026-11-10 · **Branch:** `deploy/production` (from verified `develop` commit `5309fe6`)
**Status:** ⏸ Blocked pending VPS access — public verification complete, server inspection not yet possible.

## 1. Verified from public sources (this session)

| Item | Result | Evidence |
|---|---|---|
| Repository state | `origin/develop` = `5309fe6`, includes merge `6df1b8d` (Phase F Block 3) | `git fetch` + `git log` |
| Deployment branch | `deploy/production` created at `5309fe6`, pushed | git |
| `huanda.shop` A record | **177.7.38.93** | `nslookup` (local + 8.8.8.8) |
| `www.huanda.shop` | CNAME → `huanda.shop` → 177.7.38.93 | `nslookup` |
| `sales.huanda.shop` | **NXDOMAIN — no DNS record exists yet** | `nslookup sales.huanda.shop 8.8.8.8` |
| Supabase project region | `aws-0-us-east-1` (from pooler hostname) | connection parameters |
| Supabase schema | 40 tables, migrations 0001–0011, RLS enabled (verified post-merge) | `scripts/verify-migrations.ts` |
| Production data | 167 companies · 87 contacts · 90 tender relevance · $0.00 spend | live counts |

## 2. NOT yet verifiable — requires VPS access

Hostinger plan, OS, RAM/CPU/disk, Node/npm versions, existing applications,
reverse proxy, Docker, deployment method, SSL certificates, firewall,
port availability. **No assumptions have been made about any of these.**

## 3. Preliminary recommended architecture (to be validated against the actual VPS)

- Node.js 22 LTS, Next.js production server (`next start`, port 3000, loopback only)
- Process supervision: systemd unit (preferred) or PM2, auto-restart on boot/crash
- Reverse proxy: existing Nginx/Caddy if present (else Nginx), TLS via Let's Encrypt (`certbot`), HTTP→HTTPS redirect
- DNS: single A record `sales.huanda.shop → <VPS IP>` — **only after the VPS IP is confirmed and you authorize the change**
- Database/auth: existing hosted Supabase (no DB on the VPS), `DATABASE_DRIVER=supabase`
- Logs: journald (systemd) or PM2 logs + rotation
- No Docker unless the VPS audit shows a clear advantage

## 4. Identified risks

1. **`sales.huanda.shop` has no DNS record** — must be created where `huanda.shop` DNS is hosted (Hostinger or another registrar). Needs your authorization.
2. **Unknown VPS workload** — 177.7.38.93 already serves `huanda.shop`; the existing site must not be disrupted (rule: do not break huanda.shop).
3. **Supabase region is us-east-1** — if the VPS is in another region, expect 80–200 ms DB latency per round trip. Acceptable for this app's query patterns, but page-response targets should account for it.
4. **Memory** — Next.js production + Node needs ~0.5–1 GB free RAM; unverified until VPS audit.

## 5. Required to complete G1 (blocking)

1. **VPS SSH access** — host/IP (is 177.7.38.93 the VPS?), SSH port, username, and auth method. Preferred: you install a public key I generate locally; alternatively provide credentials via a local env file — never in chat.
2. **Hostinger plan name/specs** (from hPanel, or I can read them from the VPS itself).
3. **DNS management location** — is `huanda.shop` DNS managed in Hostinger hPanel or at another registrar?
4. Confirmation whether anything else runs on the VPS that I should be careful around.

## 6. Commands executed this stage

```
git fetch origin && git log --oneline origin/develop
nslookup sales.huanda.shop / huanda.shop (+ 8.8.8.8 cross-check)
git checkout -b deploy/production 5309fe6 && git push -u origin deploy/production
```

No infrastructure was modified. No DNS records were created. No credentials were requested in chat or stored in the repository.
