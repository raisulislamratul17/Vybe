const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ChannelType, PermissionsBitField } = require("discord.js");
const {
  describeVoiceProblem,
  ensureAudible,
  forceVoiceReconnect,
  isLavalinkConnected,
  isStageChannel,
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
  const player = { volume: 80, setVoiceChannel() {} };

  const result = await ensureAudible({}, guild, player, channel, { settleMs: 0 });

  assert.equal(guild.members.me.voice.serverMute, false);
  assert.equal(guild.members.me.voice.suppress, false);
  assert.equal(result.ok, true, result.issues.join(", "));
  assert.ok(result.actions.some((action) => /server mute/i.test(action)));
  assert.ok(result.actions.some((action) => /stage speaker/i.test(action)));
});

test("voiceDiagnostics flags a dead Lavalink voice link (ping -1)", () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild();
  const player = { volume: 80, shoukaku: { ping: -1 } };

  const diagnostics = voiceDiagnostics({ guild, channel, player });

  assert.equal(diagnostics.ok, false);
  assert.ok(diagnostics.issues.some((issue) => /voice gateway/i.test(issue)));
});

test("ensureAudible refreshes a dead Lavalink voice link without leaving the channel", async () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild();
  let refreshes = 0;
  const player = {
    volume: 80,
    playing: true,
    queue: { current: { title: "Song" } },
    shoukaku: { ping: -1 },
    setVoiceChannel() {
      refreshes += 1;
      player.shoukaku.ping = 42;
    },
  };

  const result = await ensureAudible({}, guild, player, channel, {
    settleMs: 0,
    pingAttempts: 1,
    pingDelay: 0,
  });

  assert.equal(refreshes, 1);
  assert.equal(isLavalinkConnected(player), true);
  assert.equal(result.ok, true, result.issues.join(", "));
  assert.ok(result.actions.some((action) => /Lavalink voice session/i.test(action)));
});

test("ensureAudible reports when the Lavalink voice link stays down", async () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild();
  let refreshes = 0;
  const player = {
    volume: 80,
    playing: true,
    queue: { current: { title: "Song" } },
    shoukaku: { ping: -1 },
    setVoiceChannel() {
      refreshes += 1;
    },
  };

  const result = await ensureAudible({}, guild, player, channel, {
    settleMs: 0,
    pingAttempts: 1,
    pingDelay: 0,
  });

  assert.equal(refreshes, 1);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => /voice gateway/i.test(issue)));
});

test("forceVoiceReconnect leaves and rejoins to create a fresh voice session", async () => {
  const channel = {
    id: "222222222222222222",
    rtcRegion: null,
    setRTCRegion: async () => {},
  };
  const guild = fakeGuild();
  const calls = [];
  const player = {
    playing: true,
    queue: { current: { title: "Song" } },
    data: new Map(),
    shoukaku: { ping: -1, position: 5000, seekTo: async () => {} },
    play: async () => {
      player.playing = true;
    },
  };
  guild.members.me.voice.setChannel = async (id) => {
    calls.push(id);
    guild.members.me.voice.channelId = id;
    if (id) player.shoukaku.ping = 35;
  };

  const connected = await forceVoiceReconnect(
    { logger: { log() {} } },
    guild,
    player,
    channel,
    { waitMs: 0, pingAttempts: 1, pingDelay: 0 }
  );

  assert.equal(connected, true);
  assert.deepEqual(calls, [null, channel.id]);
  assert.equal(player.data.get("voiceGuardReconnecting"), true);
});

test("ensureAudible reports when the bot is stuck in another channel", async () => {
  const channel = fakeVoiceChannel();
  const guild = fakeGuild({ channelId: "333333333333333333" });
  let movedTo = null;
  const player = { volume: 80, setVoiceChannel: (id) => { movedTo = id; } };

  const result = await ensureAudible({}, guild, player, channel, { settleMs: 0 });

  assert.equal(movedTo, channel.id);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => /not connected to the requested voice channel/.test(issue)));
});
