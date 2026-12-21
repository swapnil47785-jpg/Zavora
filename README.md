# ZAVORA — Anonymous One-to-One Text Chat Platform

ZAVORA is a full-stack anonymous real-time text chat platform built with React, Express, WebSockets (`ws`), and SQLite (`node:sqlite`). It replicates the core anonymous text-chat workflows inspired by `twostrangers.bd` with a completely original visual identity, architecture, and private administration console.

## Confirmed Reference Feature Coverage

| Feature | Status | Implementation |
| --- | --- | --- |
| No account / no profile / no signup | Complete | Temporary server-generated session tokens only |
| Text-only communication (no voice/video/files) | Complete | Strictly text messages with automated filters |
| Worldwide & Regional matching scope | Complete | Global or region-only (`Bangladesh` default, admin configurable) |
| Language preference (`Any`, `English`, `Bangla`, `Banglish`) | Complete | Voluntary preference selector with optional fallback |
| Voluntary gender preference | Complete | Self-declared only (`Male`, `Female`, `Prefer not to say`), zero biometrics |
| 18+ confirmation | Complete | Required checkbox before matchmaking (toggleable in Admin) |
| Real-time matching & live presence | Complete | WebSocket engine (`ws`) using only real connected sessions |
| Typing indicator, read receipts, replies, reactions | Complete | Real-time WS events (`chat:typing`, `chat:read`, `chat:react`) |
| Next Stranger / End Chat / Clear Screen | Complete | Instant leave & requeue, Esc confirmation guard, local clear |
| Auto-reconnection grace period | Complete | 20-second server grace window for brief network drops |
| Automated safety filter | Complete | Intercepts links, phone numbers, emails, social handles, and banned words |
| Cross-border country transparency | Complete | Shown quietly only when matched with someone in a different country |
| Zero history for casual chats | Complete | Unreported chats live only in memory and clear when both leave |
| Reporting & blocking | Complete | Retains last 50 messages for `reportRetentionDays` (default 90) |
| Quiet Zone / Bans & Appeal Form | Complete | Ban ID display, duration info, and public appeal submission |
| Notice Center & Announcements | Complete | Banner, popup, and notice-center announcements broadcast live |
| Help / FAQ & Support Inbox | Complete | Real SQLite support tickets visible in the private admin panel |
| Light / Dark mode + Sound toggle | Complete | Tailwind v4 `@custom-variant dark` + Web Audio soft tones |
| Separate Private Admin Panel | Complete | Unlinked route `/zavora-ops`, scrypt password hashing, optional TOTP 2FA |

## Environment Variables

Copy `.env.example` to `.env` and configure as needed:

- `PORT` — HTTP + WebSocket port (default `3000`)
- `SQLITE_DB_PATH` — Path to SQLite database file (default `./data/zavora.sqlite`)
- `ADMIN_PASSCODE` — Optional server-side admin passcode override
- `ADMIN_USERNAME` — Username paired with `ADMIN_PASSCODE` (default `admin`)
- `SESSION_SECRET` — Optional HMAC secret for hashing identifiers
- `TRUST_PROXY` — Set to `true` behind reverse proxies (Nginx, Cloudflare, Cloud Run)

## Private Admin Panel Setup

The admin console is never linked from the public website. Navigate directly to:

```text
/zavora-ops
```

1. **First-run setup (default when `ADMIN_PASSCODE` is empty):** Choose your administrator username and a password of at least 10 characters. Once claimed, the bootstrap endpoint locks permanently.
2. **Environment override:** Setting `ADMIN_PASSCODE` in server secrets/environment enables immediate sign-in using `ADMIN_USERNAME` + `ADMIN_PASSCODE` and overrides any claimed fallback password.
3. **Optional 2FA:** Inside **Security & Audit**, enable TOTP two-factor authentication with any authenticator app and save the generated recovery codes.

## Local Development & Production Build

```bash
npm install
npm run dev      # Starts Express + WebSocket + Vite dev middleware on port 3000
npm run lint     # TypeScript verification
npm run build    # Builds client bundle (dist/) and server bundle (dist/server.mjs)
npm run start    # Runs production Express + WebSocket server
```

## Database & Retention

Schema migrations run automatically on server boot (`server/db.ts`) using SQLite WAL mode with parameterized prepared statements:

- `site_config`, `schema_migrations`
- `visitor_sessions`, `visit_events`
- `conversations`, `message_events` (aggregate counts only; casual chat text is never persisted)
- `reports` (capped at 50 recent messages; auto-purged after `reportRetentionDays`)
- `bans`, `ban_appeals`, `notices`, `support_tickets`
- `admin_users`, `admin_sessions`, `audit_logs`

## Core API Endpoints

- `GET /api/health`
- `POST /api/public/bootstrap`
- `GET /api/public/notices`
- `POST /api/public/appeals`
- `POST /api/public/support`
- `GET /api/admin/status`, `POST /api/admin/bootstrap`, `POST /api/admin/login`, `POST /api/admin/login/totp`, `POST /api/admin/logout`
- `GET /api/admin/analytics`, `GET /api/admin/health`
- `GET / PUT /api/admin/config`
- `GET /api/admin/sessions`, `POST /api/admin/sessions/:id/{disconnect,ban,unban}`
- `GET /api/admin/reports`, `GET / PATCH /api/admin/reports/:id`
- `GET /api/admin/appeals`, `PATCH /api/admin/appeals/:id`
- `GET /api/admin/tickets`, `PATCH /api/admin/tickets/:id`
- `GET / POST /api/admin/notices`, `PUT / DELETE /api/admin/notices/:id`
- `GET /api/admin/audit`
- `WS /ws` (matchmaking, messaging, typing, receipts, reactions, live config/notices)

## Testing Checklist

1. Open two separate browser windows (or normal + incognito) and confirm 18+ on both.
2. Start chatting in both windows — verify live online counter increments and real-time match connects.
3. Exchange text messages, emoji, replies, and reactions; verify typing indicator and read receipts.
4. Test automated filters by sending a link or phone number — confirm it is blocked before delivery.
5. Test **Next Stranger**, **End Chat**, **Clear Screen**, **Block**, and **Report**.
6. Open `/zavora-ops`, claim/sign in, inspect real Analytics, Sessions, Reports snapshot (audit logged), Notices, Maintenance Mode, and Website Control live updates.
