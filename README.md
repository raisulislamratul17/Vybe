# Vybe

A Discord music bot built with discord.js, Kazagumo, and Shoukaku. Vybe plays music in Discord voice channels through a Lavalink v4 node and stores settings, playlists, and liked tracks in Supabase Postgres.

## Features

- Prefix and slash commands for search, queue, pause, skip, seek, volume, and audio filters
- Liked tracks, personal playlists, and listening history
- 24/7 mode, autoplay, sleep timer, lyrics, and Lavalink connection recovery
- Category help, owner controls, and application emoji support
- Sharded process manager with a Render-friendly health endpoint

## Requirements

| You need | Notes |
| --- | --- |
| **Node.js 20.19+** | Node.js 22 LTS is used by the Render blueprint. |
| **Discord application** | Bot token and application (client) ID. Enable **Server Members Intent** and **Message Content Intent** in the Developer Portal. |
| **Supabase Postgres** | A Supabase project and its **Session pooler** connection string. |
| **Lavalink v4** | A node with plugins for your chosen search source (`LAVALINK_SOURCE`). |

## Quick start

```sh
npm ci
cp .env.example .env
npm start
```

On Windows PowerShell:

```powershell
npm ci
Copy-Item .env.example .env
npm start
```

Fill in `.env`, then invite the bot with the `invite` command or the OAuth URL generated from `DISCORD_CLIENT_ID`.

## Configuration

| Variable | Required | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | Yes | Bot token. `BOT_TOKEN` is also accepted. |
| `DISCORD_CLIENT_ID` | Recommended | Application ID used to build the invite link. |
| `OWNER_IDS` | Recommended | Comma-separated Discord user IDs for owner commands. |
| `DATABASE_URL` | Yes | Supabase Postgres **Session pooler** connection string. |
| `DATABASE_POOL_SIZE` | No | Postgres pool size, default `5`. |
| `LAVALINK_URL` | Yes | Lavalink host and port, for example `lavalink.example.com:2333`. |
| `LAVALINK_PASSWORD` | Yes | Lavalink password. |
| `LAVALINK_SECURE` | No | `true` when Lavalink uses HTTPS/WSS. |
| `LAVALINK_SOURCE` | No | Search source, default `spsearch`. |
| `BOT_PREFIX` | No | Prefix commands, default `>`. |
| `BOT_COLOR` | No | Embed accent color, default `#A78BFA`. |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | No | Enables Spotify metadata resolution. |
| `SUPPORT_SERVER_URL` / `SUPPORT_GUILD_ID` | No | Support links and welcome messages. |
| `PORT` | No | Health server port. Render sets this automatically. |

## Custom emojis

The PNG icons in `tempassets/` are uploaded to the bot's **application emojis** automatically on the first startup of cluster `0`. Later startups fetch the existing set and skip anything already present, so no manual step is required. The UI maps those emoji IDs into `client.emoji`, with neutral `•` fallbacks only if Discord is unreachable.

To upload or refresh them manually:

```sh
npm run emojis:upload
```

Discord allows a limited number of application emojis per application (25). The manifest in `src/utils/emojiManifest.js` defines the 23 names and the legacy aliases used by older commands.

## Deploy on Render

The repository includes `render.yaml` and `.node-version`.

1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint** and select the repository.
3. Render creates the `vybe` web service from `render.yaml`.
4. Fill in the `sync: false` environment variables in the Render dashboard:
   - `DISCORD_TOKEN`
   - `DISCORD_CLIENT_ID`
   - `OWNER_IDS`
   - `DATABASE_URL`
   - `LAVALINK_URL`
   - `LAVALINK_PASSWORD`
   - Optional Spotify and support values
5. Deploy. Render checks `/health` to confirm the service is up.

The build command is `npm ci` and the start command is `npm start`. Lavalink and Supabase are external services; point the environment variables at hosts reachable from Render. The bot creates its `documents` table and indexes automatically on startup, or you can run `npm run db:init` once.

> **Free plan note:** Render's free web services spin down after inactivity. For a music bot that must stay online, use a paid instance type or keep the service awake with an external uptime monitor.

## Commands

Run `/help` or `>help` in Discord to browse commands by category. Owner commands are only visible to user IDs listed in `OWNER_IDS`.

## Verify your setup

```sh
npm run check:services
npm test
```

`check:services` verifies the Discord token, Supabase Postgres connection, and Lavalink node/search source.

## Project structure

```text
devrock.js              Cluster manager and Render health server
index.js                Bot process entry point
src/
  commands/             Prefix and slash commands
  events/               Discord, player, and node events
  loaders/              Startup loaders
  schema/               Postgres-backed data models
  database/             JSONB document-store compatibility layer
  structures/           MusicClient
  utils/                Shared helpers
scripts/                Service checks, database initialization, emoji upload
tempassets/             PNG application emoji assets
tests/                  Regression tests
```

## License and notices

Vybe is distributed under the terms in [LICENSE](./LICENSE). The original copyright and third-party notices are preserved in [COPYRIGHT-NOTICE.md](./COPYRIGHT-NOTICE.md) and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
