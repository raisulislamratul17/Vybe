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

const PAGE_SIZE = 10;

function totalDuration(queue) {
  return queue.reduce((sum, track) => sum + (Number(track.length) || 0), 0);
}

function buildQueueContainer(client, player, page) {
  const queue = player.queue;
  const current = queue.current;
  const pages = Math.max(1, Math.ceil(queue.length / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(pages - 1, page));
  const start = safePage * PAGE_SIZE;
  const upcoming = queue.slice(start, start + PAGE_SIZE);

  const container = new ContainerBuilder().setAccentColor(THEME.accent);

  if (!current) {
    return container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `### ${client.emoji.music} Queue\n` +
      `**${client.emoji.cross} Nothing is playing right now.**\n` +
      `-# Start a session with \`/play\`.`,
    ));
  }

  const currentDisplay = new TextDisplayBuilder().setContent(
    `### ${client.emoji.music} Queue\n` +
    `> ${client.emoji.play} **Now Playing** · [${current.title}](${current.uri}) · \`${convertTime(current.length || 0)}\`\n` +
    `-# ${client.emoji.dot} ${queue.length} upcoming · ${client.emoji.dot} ${convertTime(totalDuration(queue))} total`,
  );

  container.addTextDisplayComponents(currentDisplay).addSeparatorComponents(new SeparatorBuilder());

  if (!queue.length) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `**${client.emoji.info} The queue is empty.**\n` +
      `-# Add more tracks with \`/play\` and they will appear here.`,
    ));
    return container;
  }

  const queueText = upcoming.map((track, index) => (
    `**\`${start + index + 1}\`** ${client.emoji.dot} [${track.title}](${track.uri}) · \`${convertTime(track.length || 0)}\``
  )).join("\n");

  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(queueText));

  if (pages > 1) {
    container.addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `-# ${client.emoji.dot} Page ${safePage + 1} of ${pages}`
      ));
  }

  return container;
}

function buildQueueButtons(client, page, pages, queueLength) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("queue_home")
      .setEmoji(client.emoji.home)
      .setLabel("Home")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === 0),
    new ButtonBuilder()
      .setCustomId("queue_previous")
      .setEmoji(client.emoji.arrow)
      .setLabel("Previous")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === 0),
    new ButtonBuilder()
      .setCustomId("queue_next")
      .setEmoji(client.emoji.skip)
      .setLabel("Next")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= pages - 1),
    new ButtonBuilder()
      .setCustomId("queue_shuffle")
      .setEmoji(client.emoji.shuffle)
      .setLabel("Shuffle")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(queueLength < 2),
    new ButtonBuilder()
      .setCustomId("queue_close")
      .setEmoji(client.emoji.cross)
      .setLabel("Close")
      .setStyle(ButtonStyle.Danger),
  );
}

module.exports = {
  name: "queue",
  aliases: ["q"],
  category: "Music",
  description: "Show the server queue",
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
        components: [buildQueueContainer(client, { queue: { current: null, length: 0, slice: () => [], reduce: () => 0 } }, 0)],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    const queue = player.queue;
    let page = 0;
    const pages = Math.max(1, Math.ceil(queue.length / PAGE_SIZE));

    const payloadFor = (targetPage) => {
      const components = [buildQueueContainer(client, player, targetPage)];
      if (queue.length > 0) {
        components.push(buildQueueButtons(client, targetPage, pages, queue.length));
      }
      return { components, flags: MessageFlags.IsComponentsV2 };
    };

    const queueMsg = await message.reply(payloadFor(page));

    if (queue.length === 0) {
      return queueMsg;
    }

    const collector = queueMsg.createMessageComponentCollector({
      filter: (button) => {
        if (button.user.id === message.author.id) return true;

        button.reply({
          components: [new ContainerBuilder().setAccentColor(0xED4245).addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`**${client.emoji.cross} Only ${message.author.tag} can use these buttons.**`)
          )],
          flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
        }).catch(() => {});
        return false;
      },
      idle: 60000,
    });

    collector.on("collect", async (button) => {
      await button.deferUpdate().catch(() => {});

      if (button.customId === "queue_close") {
        await queueMsg.edit({
          components: [buildQueueContainer(client, player, page)],
          flags: MessageFlags.IsComponentsV2,
        }).catch(() => {});
        return collector.stop();
      }

      if (button.customId === "queue_shuffle") {
        player.queue.shuffle();
        page = 0;
      } else if (button.customId === "queue_home") {
        page = 0;
      } else if (button.customId === "queue_previous") {
        page = page > 0 ? page - 1 : pages - 1;
      } else if (button.customId === "queue_next") {
        page = page + 1 < pages ? page + 1 : 0;
      }

      await queueMsg.edit(payloadFor(page)).catch(() => {});
    });

    collector.on("end", () => {
      queueMsg.edit({
        components: [buildQueueContainer(client, player, page)],
        flags: MessageFlags.IsComponentsV2,
      }).catch(() => {});
    });

    return queueMsg;
  },
};
