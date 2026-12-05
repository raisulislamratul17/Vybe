const { ChannelType, PermissionsBitField } = require("discord.js");

const FLAGS = PermissionsBitField.Flags;
const STAGE_CHANNEL = ChannelType.GuildStageVoice;

// Guilds whose voice session is currently being rebuilt by us. AutoDestroy
// checks this set so an intentional leave/rejoin is not treated as a real
// disconnect (which would pause or destroy the player mid-recovery).
const reconnectingGuilds = new Set();

function isVoiceGuardReconnecting(guildId) {
  return Boolean(guildId) && reconnectingGuilds.has(guildId);
}

function isStageChannel(channel) {
  return channel?.type === STAGE_CHANNEL;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Lavalink reports ping -1 when it has no voice gateway connection. A missing
// or disconnected Shoukaku connection is equally fatal even if the cached ping
// is still 0 (a freshly created Shoukaku player starts at 0).
function isLavalinkConnected(player) {
  if (!player?.shoukaku) return true; // unknown state, do not force a refresh
  if (Number(player.shoukaku.ping) < 0) return false;

  const node = player.shoukaku.node;
  const connections = node?.manager?.connections;
  if (connections && typeof connections.get === "function") {
    const connection = connections.get(player.guildId);
    if (!connection) return false;
    // State.CONNECTED === 1 in Shoukaku.
    if (typeof connection.state === "number" && connection.state !== 1) return false;
  }

  // A player on a legacy (< 4.2.0) node cannot join DAVE/E2EE channels. When a
  // DAVE-capable node is connected, treat the legacy player as disconnected so
  // the next playback rebuilds it onto the capable node.
  const daveNames = node?.manager?.__daveNodeNames;
  if (node?.__vybeDave === false && daveNames?.size > 0) return false;

  return true;
}

// Authoritative check straight from Lavalink. The websocket `playerUpdate` can
// lag behind, but REST returns the live voice-gateway state. A short timeout
// keeps /voicecheck and recovery responsive when a node is unresponsive.
async function fetchLavalinkState(player, timeoutMs = 5000) {
  const rest = player?.shoukaku?.node?.rest;
  if (!rest?.getPlayer || !player?.guildId) return null;

  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
    timer?.unref?.();
  });

  try {
    return await Promise.race([rest.getPlayer(player.guildId), timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForVoiceLink(player, { attempts = 16, delay = 500 } = {}) {
  if (!player?.shoukaku) return true;

  let lastState = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    lastState = await fetchLavalinkState(player);
    if (lastState?.state?.connected === true) return true;
    // Do not fail fast: Lavalink reports connected:false while the voice
    // handshake is still in progress. Wait the whole window before giving up.
    await wait(delay);
  }

  if (lastState?.state && typeof lastState.state.connected === "boolean") {
    return lastState.state.connected;
  }

  return Number(player.shoukaku.ping) >= 0;
}

// Node metadata (version, sources) used to detect DAVE/E2EE support. Accepts
// either a Kazagumo player or a raw Shoukaku node.
async function fetchNodeInfo(source, timeoutMs = 5000) {
  const node = source?.shoukaku?.node || source;
  const rest = node?.rest;
  if (!rest?.getLavalinkInfo) return null;

  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
    timer?.unref?.();
  });

  try {
    return await Promise.race([rest.getLavalinkInfo(), timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function readVoiceState(guild, channel, me = guild?.members?.me ?? null) {
  const permissions = me && typeof channel?.permissionsFor === "function"
    ? channel.permissionsFor(me)
    : null;
  const permissionsKnown = Boolean(permissions && typeof permissions.has === "function");
  // When the member or channel cannot resolve permissions we must not assume a
  // denial, otherwise playback is blocked on incomplete state (e.g. cache misses).
  const has = (flag) => !permissionsKnown || Boolean(permissions.has(flag));

  return {
    me,
    permissions,
    permissionsKnown,
    canView: has(FLAGS.ViewChannel),
    canConnect: has(FLAGS.Connect),
    canSpeak: has(FLAGS.Speak),
    isStage: isStageChannel(channel),
    serverMuted: Boolean(me?.voice?.serverMute),
    serverDeafened: Boolean(me?.voice?.serverDeaf),
    selfMuted: Boolean(me?.voice?.selfMute),
    selfDeafened: Boolean(me?.voice?.selfDeaf),
    suppressed: Boolean(me?.voice?.suppress),
    currentChannelId: me?.voice?.channelId || null,
  };
}

function describeVoiceProblem(state) {
  if (!state) return "Voice state is unavailable.";
  if (!state.canView) return "I cannot view that voice channel. Please allow **View Channel**.";
  if (!state.canConnect) return "I do not have **Connect** permission for that voice channel.";
  if (!state.canSpeak) return "I do not have **Speak** permission for that voice channel. Music would be silent without it.";
  return null;
}

// Pure snapshot used by /voicecheck and by the automatic recovery helpers.
function voiceDiagnostics({ guild, channel, player, me } = {}) {
  const state = readVoiceState(guild, channel, me);
  const issues = [];
  const permissionProblem = describeVoiceProblem(state);

  if (permissionProblem) issues.push(permissionProblem);
  if (state.serverMuted) issues.push("The bot is server-muted.");
  if (state.isStage && state.suppressed) issues.push("The bot is an audience member in a stage channel.");
  if (me?.voice?.channelId && channel?.id && me.voice.channelId !== channel.id) {
    issues.push(`The bot is connected to <#${me.voice.channelId}> instead of <#${channel.id}>.`);
  } else if (channel?.id && !me?.voice?.channelId) {
    issues.push("The bot is not connected to a voice channel.");
  }
  if (player && Number(player.volume) === 0) issues.push("The player volume is 0%.");
  if (player?.shoukaku && !isLavalinkConnected(player)) {
    issues.push("Lavalink is not connected to Discord's voice gateway (ping -1).");
  }

  return { state, issues, ok: issues.length === 0 };
}

async function fetchMe(guild) {
  if (guild?.members?.me) return guild.members.me;
  try {
    return await guild?.members?.fetchMe?.();
  } catch {
    return null;
  }
}

async function waitForVoiceState(guild, { attempts = 6, delay = 250 } = {}) {
  let me = await fetchMe(guild);
  for (let attempt = 0; attempt < attempts && !me?.voice; attempt += 1) {
    await wait(delay);
    me = await fetchMe(guild);
  }
  return me;
}

async function waitForChannel(guild, channelId, { attempts = 8, delay = 250 } = {}) {
  let me = await fetchMe(guild);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (me?.voice?.channelId === channelId) return me;
    await wait(delay);
    me = await fetchMe(guild);
  }
  return me;
}

async function setServerMute(guild, mute) {
  try {
    const me = await fetchMe(guild);
    if (!me?.voice) return false;
    await me.voice.setMute(mute);
    return true;
  } catch {
    return false;
  }
}

async function promoteStageSpeaker(guild) {
  try {
    const me = await fetchMe(guild);
    if (!me?.voice) return false;
    await me.voice.setSuppressed(false);
    return true;
  } catch {
    try {
      const me = await fetchMe(guild);
      await me?.voice?.setRequestToSpeak?.(true);
      return true;
    } catch {
      return false;
    }
  }
}

// Full recovery: tear the Kazagumo/Shoukaku player down and build a brand-new
// one. A same-channel op 4 (setVoiceChannel) only reuses the existing, possibly
// dead Shoukaku connection, so it cannot repair a link stuck at ping -1.
// Recreating the player forces a fresh op 4 -> VOICE_STATE_UPDATE ->
// VOICE_SERVER_UPDATE handshake and re-sends the voice payload to Lavalink.
async function forceVoiceReconnect(client, guild, player, channel, {
  waitMs = 1000,
  pingAttempts = 16,
  pingDelay = 500,
} = {}) {
  const manager = client?.manager;
  if (!manager || !guild?.id || !channel?.id) {
    return { connected: false, player: player || null };
  }

  const guildId = guild.id;
  const voiceId = channel.id;
  const log = (message, level = "log") => client?.logger?.log?.(`[VoiceGuard] ${message}`, level);

  // Prefer the player the manager currently knows about; callers may hold a
  // stale reference after an earlier rebuild.
  const source = manager.players.get(guildId) || player;
  const current = source?.queue?.current || null;
  const upcoming = source?.queue ? Array.from(source.queue) : [];
  const position = Number(source?.shoukaku?.position) || 0;
  const wasActive = Boolean(source?.playing || source?.paused);
  const wasPaused = Boolean(source?.paused);
  const volume = Math.max(0, Math.min(100, Math.round(Number(source?.volume) || 80)));
  const textId = source?.textId || null;
  const loop = source?.loop || "none";
  const savedData = source?.data instanceof Map ? new Map(source.data) : new Map();

  const rebuild = async () => {
    const existing = manager.players.get(guildId);
    if (existing) {
      try {
        await existing.destroy();
      } catch (error) {
        log(`Could not destroy the stale player: ${error.message}`, "warn");
        manager.players.delete(guildId);
      }
    }

    await wait(waitMs);

    const fresh = await manager.createPlayer({
      guildId,
      voiceId,
      textId: textId || voiceId,
      volume,
      deaf: true,
    });

    if (fresh?.data instanceof Map) {
      for (const [key, value] of savedData) {
        if (key !== "voiceGuardReconnecting") fresh.data.set(key, value);
      }
      fresh.data.set("voiceGuardReconnecting", true);
    }

    if (loop && loop !== "none" && typeof fresh.setLoop === "function") {
      try {
        fresh.setLoop(loop);
      } catch {
        // Loop mode is cosmetic; keep the voice recovery going.
      }
    }

    for (const track of upcoming) {
      fresh.queue?.add?.(track);
    }

    return fresh;
  };

  reconnectingGuilds.add(guildId);
  try {
    log(`Rebuilding the voice player for guild ${guildId} (fresh Discord voice session)`, "warn");

    let fresh = await rebuild();
    let connected = await waitForVoiceLink(fresh, { attempts: pingAttempts, delay: pingDelay });

    // If the channel is pinned to a voice region the node cannot reach, reset
    // it to automatic and rebuild once more.
    if (!connected && channel.rtcRegion && typeof channel.setRTCRegion === "function") {
      try {
        await channel.setRTCRegion(null, "Vybe: reset voice region after failed reconnect");
        log(`Reset the voice region for guild ${guildId} to automatic`, "warn");
        fresh = await rebuild();
        connected = await waitForVoiceLink(fresh, { attempts: pingAttempts, delay: pingDelay });
      } catch (regionError) {
        log(`Voice region reset failed: ${regionError.message}`, "error");
      }
    }

    // Only resume when playback was actually in progress. If the player was
    // idle (e.g. the previous track already ended) we leave the queue alone so
    // the caller can start the track it is about to add.
    if (current && wasActive) {
      try {
        await fresh.play(current, { replaceCurrent: true });
        if (position > 1000 && typeof fresh.shoukaku?.seekTo === "function") {
          try {
            await fresh.shoukaku.seekTo(position);
          } catch {
            // Live streams are not seekable.
          }
        }
        if (wasPaused && typeof fresh.pause === "function") {
          try {
            fresh.pause(true);
          } catch {
            // Ignore; the voice link is the priority.
          }
        }
        log(`Resumed "${current.title}" after the reconnect`, "log");
      } catch (resumeError) {
        log(`Could not resume the track after reconnect: ${resumeError.message}`, "error");
      }
    }

    connected = await waitForVoiceLink(fresh, { attempts: pingAttempts, delay: pingDelay });

    log(
      connected
        ? `Voice link restored for guild ${guildId} (${fresh?.shoukaku?.ping}ms)`
        : `Voice link is still down for guild ${guildId} after a full rebuild`,
      connected ? "log" : "error"
    );

    return { connected, player: fresh };
  } catch (error) {
    log(`Full voice reconnect failed: ${error.message}`, "error");
    return { connected: false, player: manager.players.get(guildId) || player || null };
  } finally {
    // Keep the guard set long enough for the gateway leave event to arrive,
    // then clear it so normal AutoDestroy behaviour resumes.
    const timer = setTimeout(() => reconnectingGuilds.delete(guildId), 8000);
    timer?.unref?.();
  }
}

// Ensures the bot is inside the requested channel and Lavalink has a live
// voice link. Rebuilds the player when either is missing. Safe to call before
// playing a track so audio never goes to a dead link.
async function ensureVoiceReady(client, guild, player, channel, {
  settleMs = 1200,
  waitMs = 1000,
  pingAttempts = 16,
  pingDelay = 500,
  joinAttempts = 4,
  joinDelay = 500,
} = {}) {
  if (!guild || !channel) {
    return { ok: false, player: player || null, actions: ["Voice channel is unavailable."], me: null };
  }

  const actions = [];
  let active = player;
  let me = await fetchMe(guild);
  if (!me) me = await waitForVoiceState(guild);

  // If the voice state cannot be read (member not cached), do not destroy a
  // possibly healthy player. The caller can still play; the post-play audit
  // will report anything that is actually wrong.
  if (!me?.voice) {
    return { ok: true, skipped: true, player: active, actions, me };
  }

  // A join may already be in flight; give the gateway a moment before deciding
  // it failed so we do not destroy a connection that is about to come up.
  if (me?.voice?.channelId !== channel.id) {
    me = await waitForChannel(guild, channel.id, { attempts: joinAttempts, delay: joinDelay });
  }

  const inChannel = me?.voice?.channelId === channel.id;
  const linkDown = active?.shoukaku ? !isLavalinkConnected(active) : false;
  // null means "not rebuilt, trust the in-memory state"; true/false is the
  // authoritative result of the rebuild.
  let linkLive = null;

  if (!inChannel || linkDown) {
    if (!active) {
      try {
        await me?.voice?.setChannel?.(channel.id);
        actions.push("Joined the voice channel.");
        me = await waitForChannel(guild, channel.id);
      } catch (error) {
        actions.push(`Could not join the voice channel: ${error.message}`);
      }
    } else {
      const result = await forceVoiceReconnect(client, guild, active, channel, {
        waitMs,
        pingAttempts,
        pingDelay,
      });
      active = result.player || active;
      linkLive = Boolean(result.connected);
      actions.push(result.connected
        ? "Rebuilt the voice connection."
        : "The voice connection could not be rebuilt.");
      me = await fetchMe(guild);
    }
  }

  if (actions.length > 0 && settleMs > 0) await wait(settleMs);
  me = await fetchMe(guild);

  const ok = me?.voice?.channelId === channel.id &&
    (linkLive !== null ? linkLive : (!active?.shoukaku || isLavalinkConnected(active)));

  return { ok, player: active, actions, me, linkLive };
}

// Runs before the player joins: blocks the command with a precise reason when
// the bot really cannot speak in that channel.
async function prepareVoice(client, guild, channel) {
  const me = await fetchMe(guild);
  const state = readVoiceState(guild, channel, me);
  const problem = describeVoiceProblem(state);
  if (problem) return { ok: false, problem, state, actions: [] };

  const actions = [];
  if (state.serverMuted) {
    const unmuted = await setServerMute(guild, false);
    actions.push(unmuted ? "Removed the server mute." : "Could not remove the server mute.");
  }

  return { ok: true, problem: null, state, actions };
}

// Runs after playback starts: fixes the silent-but-playing cases that can only
// be detected once the bot is actually inside the channel.
async function ensureAudible(client, guild, player, channel, opts = {}) {
  if (!guild || !channel) {
    return { ok: false, issues: ["Voice channel is unavailable."], actions: [], player };
  }

  const ready = await ensureVoiceReady(client, guild, player, channel, opts);
  if (ready.skipped) {
    return { ok: true, issues: [], actions: [...ready.actions], player: ready.player, skipped: true };
  }
  const actions = [...ready.actions];
  let active = ready.player;
  let me = ready.me || await fetchMe(guild);

  if (me?.voice?.serverMute) {
    const unmuted = await setServerMute(guild, false);
    actions.push(unmuted ? "Removed the server mute." : "The bot is still server-muted.");
  }

  if (isStageChannel(channel)) {
    const promoted = await promoteStageSpeaker(guild);
    actions.push(promoted ? "Promoted the bot to stage speaker." : "Could not promote the bot to stage speaker.");
  }

  me = await fetchMe(guild);

  const issues = [];
  if (me?.voice?.channelId !== channel.id) issues.push("The bot is not connected to the requested voice channel.");
  if (me?.voice?.serverMute) issues.push("The bot is server-muted.");
  if (isStageChannel(channel) && me?.voice?.suppress) issues.push("The bot is an audience member in this stage channel.");
  if (active && Number(active.volume) === 0) issues.push("The player volume is 0%.");
  if (ready.linkLive === false || (active?.shoukaku && !isLavalinkConnected(active))) {
    issues.push("Lavalink is not connected to Discord's voice gateway (ping -1).");
  }

  return { ok: issues.length === 0, issues, actions, player: active };
}

module.exports = {
  describeVoiceProblem,
  ensureAudible,
  ensureVoiceReady,
  fetchLavalinkState,
  fetchNodeInfo,
  forceVoiceReconnect,
  isLavalinkConnected,
  isStageChannel,
  isVoiceGuardReconnecting,
  prepareVoice,
  promoteStageSpeaker,
  readVoiceState,
  setServerMute,
  voiceDiagnostics,
  waitForVoiceLink,
};
