const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags,
} = require("discord.js");
const { convertTime } = require("../../utils/convert.js");
const { THEME } = require("../../utils/theme");
const { buildProgressLine } = require("../../events/Players/playerStart.js");

function buildNowPlayingProgress(client, player, userId) {
  const track = player?.queue?.current;
  if (!track) {
    return new ContainerBuilder().setAccentColor(THEME.accent).addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`**${client.emoji.cross} Nothing is playing right now.**`)
    );
  }

  const duration = Math.max(0, Number(track.length) || 0);
  const author = (track.author || "Unknown Artist").replace(/\s*-\s*Topic\s*$/i, "").trim();
  const uri = track.uri || "https://discord.com";
  const requester = track.requester?.id ? `<@${track.requester.id}>` : "Unknown";
  const loopMode = player?.loop || "none";
  const autoplay = Boolean(player?.data?.get?.("autoplay"));

  const container = new ContainerBuilder().setAccentColor(THEME.accent)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `### ${client.emoji.music} Now Playing\n[${track.title || "Unknown Title"}](${uri})`
    ))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `> ${client.emoji.dot} **Artist** · [${author}](${uri})\n` +
      `> ${client.emoji.dot} **Duration** · \`${convertTime(duration)}\`\n` +
      `> ${client.emoji.dot} **Requester** · ${requester}\n` +
      `> ${client.emoji.dot} **Loop** · \`${loopMode}\` · **Autoplay** · \`${autoplay ? "on" : "off"}\``
    ))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `> ${client.emoji.play} \`${buildProgressLine(player, duration)}\``
    ))
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`np_refresh_${userId}`)
        .setEmoji(client.emoji.refresh)
        .setLabel("Refresh")
        .setStyle(ButtonStyle.Secondary)
    ));

  return container;
}

module.exports = {
  name: "nowplaying",
  aliases: ["np"],
  category: "Music",
  description: "Show the current playing song",
  args: false,
  usage: "",
  userPerms: [],
  owner: false,
  player: true,
  inVoiceChannel: false,
  sameVoiceChannel: false,
  slashOptions: [],

  async slashExecute(interaction, client) {
    if (!interaction.deferred && !interaction.replied) {
      await interaction.deferReply().catch(() => {});
    }

    const interactionWrapper = {
      guild: interaction.guild,
      channel: interaction.channel,
      author: interaction.user,
      member: interaction.member,
      createdTimestamp: interaction.createdTimestamp,
      reply: async (options) => {
        if (interaction.deferred) {
          return await interaction.editReply(options);
        } else if (interaction.replied) {
          return await interaction.followUp(options);
        } else {
          return await interaction.reply(options);
        }
      },
    };

    const args = [];
    if (interaction.options) {
      const options = interaction.options.data;
      for (const option of options) {
        if (option.value !== undefined) {
          args.push(option.value.toString());
        }
      }
    }

    const prefix = client.prefix;
    return this.execute(interactionWrapper, args, client, prefix);
  },

  async execute(message, args, client, prefix) {
    const player = client.manager.players.get(message.guild.id);

    if (!player?.queue?.current) {
      return message.reply({
        components: [buildNowPlayingProgress(client, player, message.author.id)],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    const npmsg = await message.reply({
      components: [buildNowPlayingProgress(client, player, message.author.id)],
      flags: MessageFlags.IsComponentsV2,
    });

    const interval = setInterval(() => {
      if (!player?.playing || !npmsg) {
        clearInterval(interval);
        return;
      }

      npmsg.edit({
        components: [buildNowPlayingProgress(client, player, message.author.id)],
        flags: MessageFlags.IsComponentsV2,
      }).catch(() => clearInterval(interval));
    }, 4000);

    const cleanup = () => clearInterval(interval);
    const collector = npmsg.createMessageComponentCollector({ time: 300000 });
    collector.once("end", cleanup);

    const onPlayerEnd = (p) => {
      if (p.guildId === message.guild.id) cleanup();
    };

    client.manager.on("playerEnd", onPlayerEnd);
    client.manager.on("playerStop", onPlayerEnd);
    client.manager.on("playerEmpty", onPlayerEnd);
    client.manager.on("playerDestroy", onPlayerEnd);

    collector.once("end", () => {
      client.manager.off("playerEnd", onPlayerEnd);
      client.manager.off("playerStop", onPlayerEnd);
      client.manager.off("playerEmpty", onPlayerEnd);
      client.manager.off("playerDestroy", onPlayerEnd);
    });
  },

  buildNowPlayingProgress,
};
