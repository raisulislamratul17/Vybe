const { ChannelType, PermissionsBitField } = require("discord.js");

const FLAGS = PermissionsBitField.Flags;
const STAGE_CHANNEL = ChannelType.GuildStageVoice;

function isStageChannel(channel) {
  return channel?.type === STAGE_CHANNEL;
}

// Lavalink reports ping -1 when it has no voice gateway connection, even if the
// bot still appears in the channel on Discord's side. That is silent playback.
function isLavalinkConnected(player) {
  if (!player?.shoukaku) return true; // unknown state, do not force a refresh
  return Number(player.shoukaku.ping) >= 0;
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
    issues.push("Lavalink is not connected to Discord's voice gateway (ping -1). Play a track to refresh the voice link.");
  }

  return { state, issues, ok: issues.length === 0 };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

async function waitForLavalink(player, { attempts = 4, delay = 500 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (isLavalinkConnected(player)) return true;
    await wait(delay);
  }
  return isLavalinkConnected(player);
}

async function waitForChannel(guild, channelId, { attempts = 8, delay = 250 } = {}) {
  let me = await fetchMe(guild);
  for (let attempt = 0; attempt < attempts && me?.voice && me.voice.channelId !== channelId; attempt += 1) {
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

// Last-resort recovery: leave and immediately rejoin the channel. This forces
// Discord to issue a brand-new voice session/token, which is the only reliable
// way to fix a Lavalink voice link that is stuck at ping -1.
async function forceVoiceReconnect(client, guild, player, channel, {
  waitMs = 1200,
  pingAttempts = 12,
  pingDelay = 500,
} = {}) {
  const me = await fetchMe(guild);
  if (!me?.voice?.channelId) return false;

  const track = player?.queue?.current || null;
  const position = Number(player?.shoukaku?.position) || 0;
  const wasPlaying = Boolean(player?.playing);

  player?.data?.set("voiceGuardReconnecting", true);
  try {
    client?.logger?.log?.(`[VoiceGuard] Forcing a full voice reconnect for guild ${guild.id}`, "warn");
    await me.voice.setChannel(null);
    await wait(waitMs);
    await me.voice.setChannel(channel.id);
    await waitForChannel(guild, channel.id);

    let connected = await waitForLavalink(player, { attempts: pingAttempts, delay: pingDelay });

    // If the channel is pinned to a voice region the node cannot reach, reset it
    // to automatic and try one more fresh session.
    if (!connected && channel.rtcRegion) {
      try {
        await channel.setRTCRegion(null, "Vybe: reset voice region after failed reconnect");
        client?.logger?.log?.(`[VoiceGuard] Reset voice region for guild ${guild.id} to automatic`, "warn");
        await wait(1000);
        await me.voice.setChannel(null);
        await wait(waitMs);
        await me.voice.setChannel(channel.id);
        await waitForChannel(guild, channel.id);
        connected = await waitForLavalink(player, { attempts: pingAttempts, delay: pingDelay });
      } catch (regionError) {
        client?.logger?.log?.(`[VoiceGuard] Voice region reset failed: ${regionError.message}`, "error");
      }
    }

    // Leaving can close Lavalink's voice socket and stop the track. Resume it
    // only if the same track is still current, so we never replay an old song.
    if (track && wasPlaying && player.queue?.current === track && !player.playing) {
      try {
        await player.play(track, { replaceCurrent: true });
        if (position > 1000) {
          try {
            await player.shoukaku?.seekTo?.(position);
          } catch {
            // Live streams are not seekable.
          }
        }
        client?.logger?.log?.(`[VoiceGuard] Resumed "${track.title}" after reconnect`, "log");
      } catch (resumeError) {
        client?.logger?.log?.(`[VoiceGuard] Could not resume track after reconnect: ${resumeError.message}`, "error");
      }
    }

    client?.logger?.log?.(
      connected
        ? `[VoiceGuard] Full reconnect restored the voice link for guild ${guild.id} (${player?.shoukaku?.ping}ms)`
        : `[VoiceGuard] Full reconnect did not restore the voice link for guild ${guild.id}`,
      connected ? "log" : "error"
    );
    return connected;
  } catch (error) {
    client?.logger?.log?.(`[VoiceGuard] Full voice reconnect failed: ${error.message}`, "error");
    return false;
  } finally {
    // AutoDestroy's leave handler checks this flag; keep it set long enough for
    // the gateway event to arrive, then clear it.
    const timer = setTimeout(() => player?.data?.delete("voiceGuardReconnecting"), 5000);
    timer?.unref?.();
  }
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
async function ensureAudible(client, guild, player, channel, {
  settleMs = 900,
  pingAttempts = 4,
  pingDelay = 500,
} = {}) {
  if (!guild || !channel) return { ok: false, issues: ["Voice channel is unavailable."], actions: [] };

  const actions = [];
  let me = await fetchMe(guild);

  // A fresh join updates the voice state asynchronously; poll briefly so stage
  // promotion and unmuting still run once the gateway catches up.
  if (!me?.voice) me = await waitForVoiceState(guild);

  // Without a voice state there is nothing reliable to audit yet; skipping keeps
  // playback working instead of emitting a false "not connected" warning.
  if (!me?.voice) return { ok: true, issues: [], actions, skipped: true };

  if (me.voice.channelId !== channel.id) {
    try {
      player?.setVoiceChannel?.(channel.id);
      actions.push("Asked the bot to join the voice channel.");
      // Wait for the move to land so unmute/stage fixes target the right channel.
      me = await waitForChannel(guild, channel.id);
    } catch {
      // The player may already be destroyed; the report below will explain it.
    }
  }

  if (me?.voice?.serverMute) {
    const unmuted = await setServerMute(guild, false);
    actions.push(unmuted ? "Removed the server mute." : "The bot is still server-muted.");
  }

  if (isStageChannel(channel)) {
    const promoted = await promoteStageSpeaker(guild);
    actions.push(promoted ? "Promoted the bot to stage speaker." : "Could not promote the bot to stage speaker.");
  }

  if (settleMs > 0) await wait(settleMs);
  me = await fetchMe(guild);

  const issues = [];
  if (me?.voice?.channelId !== channel.id) issues.push("The bot is not connected to the requested voice channel.");
  if (me?.voice?.serverMute) issues.push("The bot is server-muted.");
  if (isStageChannel(channel) && me?.voice?.suppress) issues.push("The bot is an audience member in this stage channel.");
  if (player && Number(player.volume) === 0) issues.push("The player volume is 0%.");

  // A dead Lavalink voice link is the classic "says playing, no audio" state.
  // Re-sending op 4 for the same channel gives Discord a fresh voice token,
  // which Shoukaku forwards to Lavalink without the bot leaving the channel.
  if (player?.shoukaku && (player.playing || player.queue?.current) && !isLavalinkConnected(player)) {
    let connected = await waitForLavalink(player, { attempts: pingAttempts, delay: pingDelay });
    if (!connected) {
      try {
        player.setVoiceChannel(channel.id);
        actions.push("Refreshed the Lavalink voice session.");
      } catch {
        // Reported below if the refresh did not take.
      }
      connected = await waitForLavalink(player, { attempts: pingAttempts * 2, delay: pingDelay });
    }
    if (!connected) {
      connected = await forceVoiceReconnect(client, guild, player, channel);
      actions.push(connected ? "Forced a full voice reconnect." : "Full voice reconnect did not restore the voice link.");
    }
    if (!connected) issues.push("Lavalink is not connected to Discord's voice gateway (ping -1).");
  }

  return { ok: issues.length === 0, issues, actions };
}

module.exports = {
  describeVoiceProblem,
  ensureAudible,
  forceVoiceReconnect,
  isLavalinkConnected,
  isStageChannel,
  prepareVoice,
  promoteStageSpeaker,
  readVoiceState,
  setServerMute,
  voiceDiagnostics,
};
