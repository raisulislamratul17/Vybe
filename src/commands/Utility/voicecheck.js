const {
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder,
} = require("discord.js");
const { State } = require("shoukaku").Constants;
const {
  fetchLavalinkState,
  fetchNodeInfo,
  isLavalinkConnected,
  isStageChannel,
  voiceDiagnostics,
} = require("../../utils/voiceGuard");
const { nodeVersion, supportsDave } = require("../../utils/lavalinkVersion");

const OK = "✅";
const BAD = "❌";

function mark(value) {
  return value ? OK : BAD;
}

function channelLabel(id) {
  return id ? `<#${id}>` : "Not connected";
}

function daveLabel(dave) {
  if (dave === true) return "DAVE";
  if (dave === false) return "No DAVE";
  return "DAVE unknown";
}

async function buildReport(client, guild, member) {
  const player = client.manager.players.get(guild.id);
  const playerChannel = player?.voiceId ? guild.channels.cache.get(player.voiceId) : null;
  const memberChannel = member?.voice?.channel || null;
  const channel = playerChannel || memberChannel;
  const me = guild.members.me;

  const lavalinkState = player ? await fetchLavalinkState(player) : null;
  const nodeInfo = player ? await fetchNodeInfo(player) : null;
  const version = nodeVersion(nodeInfo);
  const dave = supportsDave(nodeInfo);
  const restConnected = typeof lavalinkState?.state?.connected === "boolean"
    ? lavalinkState.state.connected
    : null;
  const linkDown = Boolean(player) && (restConnected === false || !isLavalinkConnected(player));

  const nodes = [...(client.manager.shoukaku?.nodes?.values() || [])];
  const nodeReports = await Promise.all(
    nodes.map(async (candidate) => {
      const info = await fetchNodeInfo(candidate);
      const players = [...client.manager.players.values()]
        .filter((entry) => entry.shoukaku?.node?.name === candidate.name).length;
      return {
        name: candidate.name,
        connected: candidate.state === State.CONNECTED,
        version: nodeVersion(info),
        dave: supportsDave(info),
        players,
      };
    })
  );

  const diagnostics = channel
    ? voiceDiagnostics({ guild, channel, player, me })
    : { state: null, issues: ["No voice channel is selected."], ok: false };

  const issues = [...diagnostics.issues];
  if (dave === false) {
    issues.push(
      `The Lavalink node (${version || "unknown"}) is older than v4.2.0 and cannot join DAVE/E2EE voice channels.`
    );
  }
  if (linkDown && !issues.some((issue) => /voice gateway/i.test(issue))) {
    issues.push("Lavalink is not connected to Discord's voice gateway (ping -1).");
  }
  if (member?.voice?.channelId && channel?.id && member.voice.channelId !== channel.id) {
    issues.push(`You are in <#${member.voice.channelId}>, but the bot is playing in <#${channel.id}>.`);
  }
  const ok = issues.length === 0;

  const node = player?.shoukaku?.node;
  const nodeState = node?.state === State.CONNECTED
    ? `Connected${version ? ` · v${version}` : ""}`
    : String(node?.state || "Not connected");
  const ping = restConnected === true && Number.isFinite(Number(lavalinkState?.state?.ping))
    ? Number(lavalinkState.state.ping)
    : Number(player?.shoukaku?.ping);
  const playerState = !player
    ? "No player"
    : player.paused
      ? "Paused"
      : player.playing
        ? "Playing"
        : "Idle";
  const volume = player ? `${Math.round(Number(player.volume) || 0)}%` : "—";
  const region = channel?.rtcRegion || "automatic";
  const channelType = !channel ? "—" : isStageChannel(channel) ? "Stage" : "Voice";
  const voiceLink = !player
    ? "—"
    : linkDown
      ? "Disconnected"
      : (Number.isFinite(ping) ? `${ping}ms` : "Connected");

  const overview = new TextDisplayBuilder().setContent(
    `### ${client.emoji.music} Voice check\n` +
    `> ${client.emoji.dot} **Bot** · ${channelLabel(me?.voice?.channelId)}\n` +
    `> ${client.emoji.dot} **Player** · ${channelLabel(player?.voiceId)} · ${playerState}\n` +
    `> ${client.emoji.dot} **You** · ${channelLabel(member?.voice?.channelId)}\n` +
    `> ${client.emoji.dot} **Node** · ${nodeState} · Volume ${volume}\n` +
    `> ${client.emoji.dot} **Voice link** · ${voiceLink}\n` +
    `> ${client.emoji.dot} **Channel** · ${channelType} · Region ${region}`,
  );

  const findings = new TextDisplayBuilder().setContent(
    `### Findings\n` +
    (ok
      ? `> ${OK} Everything needed for audible playback is in place.`
      : issues.map((issue) => `> ${BAD} ${issue}`).join("\n")),
  );

  const container = new ContainerBuilder()
    .setAccentColor(ok ? 0x57F287 : 0xED4245)
    .addTextDisplayComponents(overview)
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(findings);

  if (nodeReports.length) {
    const nodeLines = nodeReports
      .map((entry) => {
        const state = entry.connected ? "Connected" : "Disconnected";
        const versionText = entry.version ? `v${entry.version}` : "version unknown";
        const players = `${entry.players} ${entry.players === 1 ? "player" : "players"}`;
        return `> ${mark(entry.connected)} **${entry.name}** · ${state} · ${versionText} · ${daveLabel(entry.dave)} · ${players}`;
      })
      .join("\n");

    const nodesDisplay = new TextDisplayBuilder().setContent(`### Nodes\n${nodeLines}`);
    container.addSeparatorComponents(new SeparatorBuilder()).addTextDisplayComponents(nodesDisplay);
  }

  if (diagnostics.state) {
    const permissionLines = diagnostics.state.permissionsKnown
      ? `> ${mark(diagnostics.state.canView)} View Channel\n` +
        `> ${mark(diagnostics.state.canConnect)} Connect\n` +
        `> ${mark(diagnostics.state.canSpeak)} Speak\n`
      : `> ${client.emoji.info || "ℹ️"} Channel permissions are not cached yet; reconnect the bot to refresh them.\n`;

    const permissions = new TextDisplayBuilder().setContent(
      `### Permissions\n` +
      permissionLines +
      `> ${mark(!diagnostics.state.serverMuted)} Not server-muted\n` +
      `> ${mark(!diagnostics.state.isStage || !diagnostics.state.suppressed)} Stage speaker`,
    );

    container.addSeparatorComponents(new SeparatorBuilder()).addTextDisplayComponents(permissions);
  }

  return container;
}

module.exports = {
  name: "voicecheck",
  aliases: ["vcheck"],
  category: "Utility",
  description: "Diagnose silent playback and voice connection problems",
  args: false,
  usage: "",
  userPerms: [],
  owner: false,
  player: false,
  inVoiceChannel: false,
  sameVoiceChannel: false,
  slashOptions: [],

  async slashExecute(interaction, client) {
    return interaction.reply({
      components: [await buildReport(client, interaction.guild, interaction.member)],
      flags: MessageFlags.IsComponentsV2,
    });
  },

  async execute(message, args, client) {
    return message.reply({
      components: [await buildReport(client, message.guild, message.member)],
      flags: MessageFlags.IsComponentsV2,
    });
  },
};
