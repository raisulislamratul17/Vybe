require('dotenv').config({ path: __dirname + '/../.env', quiet: true });

function requireEnv(name) {
    const value = process.env[name];
    if (!value || !value.trim()) {
        throw new Error(`[Config] Missing required environment variable: ${name}`);
    }

    return value;
}

function parseBoolean(value) {
    if (typeof value === "string") {
        value = value.trim().toLowerCase();
    }
    switch (value) {
        case true:
        case "true":
            return true;
        default:
            return false;
    }
}

function parseList(value) {
    return String(value || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
}

const discordClientId = process.env.DISCORD_CLIENT_ID || "";
const supportServerUrl = process.env.SUPPORT_SERVER_URL || "";

function buildNodes() {
    const daveUrl = process.env.LAVALINK_DAVE_URL || "lavalink-v4.triniumhost.com:443";
    const nodes = [
        {
            name: process.env.LAVALINK_NAME || "Main Node",
            url: process.env.LAVALINK_URL || "localhost:2333",
            auth: process.env.LAVALINK_PASSWORD || "youshallnotpass",
            secure: parseBoolean(process.env.LAVALINK_SECURE)
        }
    ];

    // The primary node is DAVE-capable when it points at the known fallback.
    if (nodes[0].url === daveUrl) nodes[0].dave = true;

    // Discord DAVE (E2EE) voice needs Lavalink >= 4.2.0. A legacy node can
    // accept tracks and report "playing" while never joining the voice
    // gateway, so keep a known DAVE-capable node available as a fallback.
    // Set LAVALINK_DAVE_FALLBACK=false to disable it.
    if (process.env.LAVALINK_DAVE_FALLBACK !== "false") {
        const fallback = {
            name: process.env.LAVALINK_DAVE_NAME || "Trinium (DAVE)",
            url: daveUrl,
            auth: process.env.LAVALINK_DAVE_PASSWORD || "free",
            secure: parseBoolean(process.env.LAVALINK_DAVE_SECURE ?? "true"),
            dave: true
        };

        if (fallback.url && !nodes.some((node) => node.url === fallback.url)) {
            nodes.push(fallback);
        }
    }

    return nodes;
}

module.exports = {
    token: process.env.DISCORD_TOKEN || requireEnv("BOT_TOKEN"),
    prefix: process.env.BOT_PREFIX || ">",
    ownerID: parseList(process.env.OWNER_IDS),
    SpotifyID: process.env.SPOTIFY_CLIENT_ID,
    SpotifySecret: process.env.SPOTIFY_CLIENT_SECRET,
    databaseUrl: process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || "",
    color: /^#[0-9a-f]{6}$/i.test(process.env.BOT_COLOR || "") ? process.env.BOT_COLOR : "#A78BFA",
    logs: "",
    node_source: process.env.LAVALINK_SOURCE || "spsearch",

    links: {
        BG: "",
        support: process.env.SUPPORT_URL || supportServerUrl,
        invite: process.env.INVITE_URL || `https://discord.com/api/oauth2/authorize?client_id=${discordClientId}&permissions=8&scope=bot%20applications.commands`,
        name: "Vybe",
        power: process.env.POWERED_BY_TEXT || "Powered by Vybe",
        vanity: process.env.SUPPORT_URL || supportServerUrl,
        guild: process.env.SUPPORT_GUILD_ID || process.env.COMMUNITY_GUILD_ID || "",
    },

    Webhooks: {
        black: process.env.BLACKLIST_WEBHOOK_URL || "",
        player_create: process.env.PLAYER_CREATE_WEBHOOK_URL || "",
        player_delete: process.env.PLAYER_DELETE_WEBHOOK_URL || "",
        guild_join: process.env.GUILD_JOIN_WEBHOOK_URL || "",
        guild_leave: process.env.GUILD_LEAVE_WEBHOOK_URL || "",
        cmdrun: process.env.COMMAND_WEBHOOK_URL || "",
    },

    nodes: buildNodes(),

    node_options: {
        moveOnDisconnect: false,
        resume: true,
        resumeTimeout: 60,
        resumeByLibrary: true,
        reconnectTries: 5,
        reconnectInterval: 5,
        restTimeout: 60,
        voiceConnectionTimeout: 30,
        userAgent: "Vybe",
    },
};
