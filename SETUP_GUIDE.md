# Vybe setup guide

This guide runs the Vybe Discord bot locally and on [Render](https://render.com). Supabase Postgres and Lavalink are external services that you provide.

## 1. Requirements

- **Node.js 20.19+** and npm. The Render blueprint uses Node.js 22.
- A **Discord application** with a bot token and application (client) ID.
- A **Supabase** project with a **Session pooler** connection string.
- A **Lavalink v4** node with a plugin for your chosen search source.

Enable **Server Members Intent** and **Message Content Intent** in the Discord Developer Portal.

## 2. Configure the environment

```sh
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Fill in `.env`:

| Variable | Required | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | Yes | Bot token. `BOT_TOKEN` is also accepted. |
| `DISCORD_CLIENT_ID` | Recommended | Application ID used for the invite link. |
| `OWNER_IDS` | Recommended | Comma-separated Discord user IDs for owner commands. |
| `DATABASE_URL` | Yes | Supabase Postgres **Session pooler** connection string. |
| `DATABASE_POOL_SIZE` | No | Postgres pool size, default `5`. |
| `LAVALINK_URL` | Yes | Lavalink host and port. |
| `LAVALINK_PASSWORD` | Yes | Lavalink password. |
| `LAVALINK_SECURE` | No | `true` for HTTPS/WSS. |
| `LAVALINK_SOURCE` | No | Search source, default `spsearch`. |
| `BOT_PREFIX` | No | Prefix commands, default `>`. |
| `BOT_COLOR` | No | Embed accent color, default `#A78BFA`. |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | No | Spotify metadata resolution. |
| `SUPPORT_SERVER_URL` / `SUPPORT_GUILD_ID` | No | Support links and welcome messages. |
| `PORT` | No | Health server port, default `3000`. |

Never commit `.env`. Keep tokens, database credentials, and Lavalink passwords private.

## 3. Supabase Postgres and Lavalink

### Supabase Postgres

1. Create a project at [supabase.com](https://supabase.com).
2. Open **Project Settings → Database → Connection string** and choose **Session pooler**.
3. Copy the URI into `DATABASE_URL`. Use the pooler host (`aws-1-<region>.pooler.supabase.com`), not `db.<project-ref>.supabase.co`, because the direct host may be IPv6-only.
4. Percent-encode special characters in the password.
5. Run `npm run db:init` once, or let the bot create the `documents` table and indexes automatically on startup.

### Lavalink

Run a Lavalink v4 node and install plugins for the source you set in `LAVALINK_SOURCE` (for example, a YouTube plugin for `ytmsearch` or a Spotify plugin for metadata). Make sure the node is reachable from Render on the configured port.

## 4. Run locally

```sh
npm ci
npm start
```

The bot starts its cluster manager and a health server at [http://localhost:3000/health](http://localhost:3000/health). Invite the bot to a server, join a voice channel, and run `/play` or `>play`.

### Check your services

```sh
npm run check:services
npm test
```

`check:services` verifies the Discord token, Supabase Postgres connection, and Lavalink node/search source.

## 5. Deploy on Render

The repository includes `render.yaml` and `.node-version`.

1. Push the repository to GitHub.
2. In Render, choose **New → Blueprint** and select the repository.
3. Render reads `render.yaml` and creates the `vybe` web service.
4. Set the environment variables marked `sync: false` in the Render dashboard:
   - `DISCORD_TOKEN`
   - `DISCORD_CLIENT_ID`
   - `OWNER_IDS`
   - `DATABASE_URL`
   - `LAVALINK_URL`
   - `LAVALINK_PASSWORD`
   - Optional Spotify and support values
5. Deploy.

Render uses:

- **Build command:** `npm ci`
- **Start command:** `npm start`
- **Health check:** `/health`

`PORT` is provided automatically by Render. The bot binds its health server to that port.

> **Free plan note:** Render's free web services spin down after inactivity. A Discord music bot should stay online, so use a paid instance type or an external uptime monitor.

### Using a background worker instead

If you prefer a Render background worker (paid plans), remove the health server from `devrock.js`, change `type: web` to `type: worker` in `render.yaml`, and remove `healthCheckPath`. A worker does not need to bind to a port.

## 6. Troubleshooting

| Problem | Fix |
| --- | --- |
| Missing configuration | Check every required variable in `.env` or the Render dashboard. |
| Discord login fails | Confirm the bot token and that privileged intents are enabled. |
| Supabase connection fails | Confirm the Session pooler URI, database password, and that the project is not paused. |
| Lavalink fails | Check `LAVALINK_URL`, password, TLS setting, and source plugin. |
| No audio | Join a voice channel and confirm the bot has Connect and Speak permissions. |
| Render deploy fails | Run `npm ci` and `npm start` locally first. Check the Render build logs. |

## 7. License

Vybe is distributed under the terms in [LICENSE](./LICENSE). Original copyright and third-party notices are preserved in [COPYRIGHT-NOTICE.md](./COPYRIGHT-NOTICE.md) and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
