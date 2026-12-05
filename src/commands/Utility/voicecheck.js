const {
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder,
} = require("discord.js");
const { State } = require("shoukaku").Constants;
const { isLavalinkConnected, isStageChannel, voiceDiagnostics } = require("../../utils/voiceGuard");

const OK = "✅";
const BAD = "❌";

function mark(value) {
  return value ? OK : BAD;
}

function channelLabel(id) {
  return id ? `<#${id}>` : "Not connected";
}

function buildReport(client, guild, member) {
  const player = client.manager.players.get(guild.id);
  const playerChannel = player?.voiceId ? guild.channels.cache.get(player.voiceId) : null;
  const memberChannel = member?.voice?.channel || null;
  const channel = playerChannel || memberChannel;
  const me = guild.members.me;

  const diagnostics = channel
    ? voiceDiagnostics({ guild, channel, player, me })
    : { state: null, issues: ["No voice channel is selected."], ok: false };

  const issues = [...diagnostics.issues];
  if (member?.voice?.channelId && channel?.id && member.voice.channelId !== channel.id) {
    issues.push(`You are in <#${member.voice.channelId}>, but the bot is playing in <#${channel.id}>.`);
  }
  const ok = issues.length === 0;

  const node = player?.shoukaku?.node;
  const nodeState = node?.state === State.CONNECTED ? "Connected" : String(node?.state || "Not connected");
  const ping = Number(player?.shoukaku?.ping);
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
    : isLavalinkConnected(player)
      ? (Number.isFinite(ping) ? `${ping}ms` : "Connected")
      : "Disconnected";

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
      components: [buildReport(client, interaction.guild, interaction.member)],
      flags: MessageFlags.IsComponentsV2,
    });
  },

  async execute(message, args, client) {
    return message.reply({
      components: [buildReport(client, message.guild, message.member)],
      flags: MessageFlags.IsComponentsV2,
    });
  },
};
