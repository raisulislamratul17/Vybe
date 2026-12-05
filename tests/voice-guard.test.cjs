const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ChannelType, PermissionsBitField } = require("discord.js");
const {
  describeVoiceProblem,
  ensureAudible,
  ensureVoiceReady,
  forceVoiceReconnect,
  isLavalinkConnected,
  isStageChannel,
  isVoiceGuardReconnecting,
  prepareVoice,
  readVoiceState,
  voiceDiagnostics,
} = require("../src/utils/voiceGuard");

const FLAGS = PermissionsBitField.Flags;

function fakeVoiceChannel({
  type = ChannelType.GuildVoice,
  canView = true,
  canConnect = true,
  canSpeak = true,
} = {}) {
  const allowed = new Set();
  if (canView) allowed.add(FLAGS.ViewChannel);
  if (canConnect) allowed.add(FLAGS.Connect);
  if (canSpeak) allowed.add(FLAGS.Speak);

  return {
    id: "222222222222222222",
    type,
    rtcRegion: null,
    permissionsFor: () => ({ has: (flag) => allowed.has(flag) }),
  };
}

function fakeGuild({
  channelId = "222222222222222222",
  serverMute = false,
  serverDeaf = false,
  suppress = false,
} = {}) {
  const voice = {
    channelId,
    serverMute,
    serverDeaf,
    selfMute: false,
    selfDeaf: true,
    suppress,
    setMute: async (mute) => {
      voice.serverMute = mute;
    },
    setSuppressed: async (value) => {
      voice.suppress = value;
    },
    setRequestToSpeak: async () => {},
  };
  const me = { id: "999999999999999999", voice };
  return {
    id: "111111111111111111",
    members: {
      me,
      fetchMe: async () => me,
    },
  };
}

function makePlayer({
  guildId = "111111111111111111",
  voiceId = "222222222222222222",
  textId = "text",
  ping = 35,
  volume = 80,
  playing = false,
  paused = false,
  current = null,
  queue = [],
  data = new Map(),
  position = 0,
} = {}) {
  const upcoming = [...queue];
  const player = {
    guildId,
    voiceId,
    textId,
    volume,
    playing,
    paused,
    loop: "none",
    data,
    destroyed: false,
    queue: Object.assign(upcoming, {
      current,
      add(track) {
        upcoming.push(track);
      },
    }),
    shoukaku: {
      ping,
      position,
      node: null,
      seekTo: async () => {},
    },
    async destroy() {
      player.destroyed = true;
    },
    async play() {
      player.playing = true;
    },
    pause(value = true) {
      player.paused = value;
    },
    setLoop(value) {
      player.loop = value;
    },
    setVoiceChannel(id) {
      player.voiceId = id;
    },
  };
  return player;
}

function fakeClient(guild, { freshPing = 35 } = {}) {
  const players = new Map();
  const created = [];
  const manager = {
    players,
    async createPlayer(options) {
      const fresh = makePlayer({
        guildId: options.guildId,
        voiceId: options.voiceId,
        textId: options.textId,
        ping: freshPing,
        volume: options.volume ?? 80,
      });
      created.push({ options, player: fresh });
      players.set(options.guildId, fresh);
      // Simulate the gateway completing the voice join.
      if (guild?.members?.me?.voice) guild.members.me.voice.channelId = options.voiceId;
      return fresh;
    },
  };
  const client = { manager, logger: { log() {} } };
  return { client, manager, created };
}

const FAST = {
  settleMs: 0,
  waitMs: 0,
  pingAttempts: 1,
  pingDelay: 0,
  joinAttempts: 1,
  joinDelay: 0,
};

test("channel-level Speak denial is reported even when guild permissions pass", () => {
  const channel = fakeVoiceChannel({ canSpeak: false });
  const guild = fakeGuild();
  const state = readVoiceState(guild, channel);

  assert.equal(state.canConnect, true);
  assert.equal(state.canSpeak, false);
  assert.match(describeVoiceProblem(state), /Speak/);
});

test("prepareVoice refuses to join a channel where the bot cannot speak", async () => {
  const result = await prepareVoice({}, fakeGuild(), fakeVoiceChannel({ canSpeak: false }));
  assert.equal(result.ok, false);
  assert.match(result.problem, /Speak/);
});

test("stage channels are detected and diagnosed as audience members", () => {
  const channel = fakeVoiceChannel({ type: ChannelType.GuildStageVoice });
  const guild = fakeGuild({ suppress: true });
  const diagnostics = voiceDiagnostics({ guild, channel, player: null });

  assert.equal(isStageChannel(channel), true);
  assert.equal(diagnostics.state.suppressed, true);
  assert.ok(diagnostics.issues.some((issue) => /audience member/.test(issue)));
});

test("ensureAudible promotes the bot to stage speaker and clears server mute", async () => {
  const channel = fakeVoiceChannel({ type: ChannelType.GuildStageVoice });
  const guild = fakeGuild({ serverMute: true, suppress: true });
  const player = makePlayer({ volume: 80 });

  const result = await ensureAudible({}, guild, player, channel, FAST);

  assert.equal(guild.members.me.voice.serverMute, false);
  assert.equal(guild.members.me.voice.suppress, false);
  assert.equal(result.ok, true, result.issues.join(", "));
  assert.ok(result.actions.some((action) => /server mute/i.test(action)));
  assert.ok(result.actions.some((action) => /stage speaker/i.test(action)));
});

test("voiceDiagnostics flags a dead Lavalink voice link (ping -1)", () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild();
  const player = makePlayer({ ping: -1 });

  const diagnostics = voiceDiagnostics({ guild, channel, player });

  assert.equal(diagnostics.ok, false);
  assert.ok(diagnostics.issues.some((issue) => /voice gateway/i.test(issue)));
});

test("ensureAudible rebuilds the player when the Lavalink voice link is dead", async () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild();
  const { client, created } = fakeClient(guild, { freshPing: 42 });
  const player = makePlayer({ ping: -1, playing: true, current: { title: "Song" } });

  const result = await ensureAudible(client, guild, player, channel, FAST);

  assert.equal(created.length, 1);
  assert.equal(created[0].options.voiceId, channel.id);
  assert.equal(result.player.shoukaku.ping, 42);
  assert.equal(result.ok, true, result.issues.join(", "));
  assert.ok(result.actions.some((action) => /rebuilt/i.test(action)));
});

test("ensureAudible reports when the rebuilt voice link stays down", async () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild();
  const { client, created } = fakeClient(guild, { freshPing: -1 });
  const player = makePlayer({ ping: -1, playing: true, current: { title: "Song" } });

  const result = await ensureAudible(client, guild, player, channel, FAST);

  assert.equal(created.length, 1);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => /voice gateway/i.test(issue)));
});

test("forceVoiceReconnect destroys and recreates the player for a fresh voice session", async () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild();
  const { client, manager, created } = fakeClient(guild);
  const player = makePlayer({ ping: -1, playing: true, current: { title: "Song" } });
  manager.players.set(guild.id, player);

  const result = await forceVoiceReconnect(client, guild, player, channel, {
    waitMs: 0,
    pingAttempts: 1,
    pingDelay: 0,
  });

  assert.equal(player.destroyed, true);
  assert.equal(created.length, 1);
  assert.equal(result.connected, true);
  assert.equal(result.player, created[0].player);
  assert.equal(result.player.data.get("voiceGuardReconnecting"), true);
  assert.equal(isVoiceGuardReconnecting(guild.id), true);
});

test("forceVoiceReconnect recovers when the bot is not in any voice channel", async () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild({ channelId: null });
  const { client, created } = fakeClient(guild);
  const player = makePlayer({ ping: -1, playing: false, current: null });

  const result = await forceVoiceReconnect(client, guild, player, channel, {
    waitMs: 0,
    pingAttempts: 1,
    pingDelay: 0,
  });

  assert.equal(created.length, 1);
  assert.equal(result.connected, true);
  assert.equal(guild.members.me.voice.channelId, channel.id);
});

test("ensureVoiceReady rebuilds when the bot is stuck in another channel", async () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild({ channelId: "333333333333333333" });
  const { client, created } = fakeClient(guild);
  const player = makePlayer({ ping: 35, playing: true, current: { title: "Song" } });

  const result = await ensureVoiceReady(client, guild, player, channel, FAST);

  assert.equal(created.length, 1);
  assert.equal(guild.members.me.voice.channelId, channel.id);
  assert.equal(result.ok, true);
});
