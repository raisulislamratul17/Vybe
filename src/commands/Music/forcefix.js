const {
    MessageFlags,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder
} = require("discord.js");

module.exports = {
    name: "forcefix",
    category: "Music",
    aliases: ["fix"],
    cooldown: 20,
    description: "Force fix music bot issues (not playing/not joining VC)",
    args: false,
    usage: "",
    userPerms: [],
    botPerms: [],
    owner: false,
    player: false,
    inVoiceChannel: true,
    sameVoiceChannel: false,
    slashOptions: [],

    async slashExecute(interaction, client) {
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
        const guildId = message.guild.id;
        const member = message.member;

        if (!member?.voice?.channel) {
            const display = new TextDisplayBuilder()
                .setContent(`**${client.emoji.cross} Voice Channel Required**`);

            const separator = new SeparatorBuilder();

            const infoDisplay = new TextDisplayBuilder()
                .setContent(`You need to be in a voice channel to use this command.`);

            const container = new ContainerBuilder()
                .addTextDisplayComponents(display)
                .addSeparatorComponents(separator)
                .addTextDisplayComponents(infoDisplay);

            return message.reply({
                components: [container],
                flags: MessageFlags.IsComponentsV2,
            });
        }

        const voiceChannel = member.voice.channel;

        const progressDisplay = new TextDisplayBuilder()
            .setContent(`**${client.emoji.load} Force Fixing Music Bot**`);

        const progressSeparator = new SeparatorBuilder();

        const progressInfo = new TextDisplayBuilder()
            .setContent(`Please wait while the music bot is being fixed...`);

        const progressContainer = new ContainerBuilder()
            .addTextDisplayComponents(progressDisplay)
            .addSeparatorComponents(progressSeparator)
            .addTextDisplayComponents(progressInfo);

        const statusMsg = await message.reply({
            components: [progressContainer],
            flags: MessageFlags.IsComponentsV2,
        });

        try {
            await fullFix(client, guildId, voiceChannel, message);
            await updateMessage(statusMsg, client, message, 'success');
        } catch (error) {
            console.error("Force fix error:", error);
            await updateMessage(statusMsg, client, message, 'error', error);
        }
    },
};

async function updateMessage(msg, client, message, type, error) {
    const isSuccess = type === 'success';
    const action = 'full'; // Since the command now always performs a full fix

    const display = new TextDisplayBuilder()
        .setContent(
            isSuccess
                ? `**${client.emoji.check} Music Bot Fixed**`
                : `**${client.emoji.cross} Fix Failed**`
        );

    const separator = new SeparatorBuilder();

    const infoDisplay = new TextDisplayBuilder()
        .setContent(
            isSuccess
                ? `Music bot has been force fixed using \`${action}\` action!`
                : `Failed to fix music bot. Please try again or contact support.`
        );

    const footerContent = isSuccess
        ? `-# Action: ${action} | Fixed by ${message.author.tag}`
        : `-# Error: ${error instanceof Error ? error.message : 'Unknown error'}`;

    const footerDisplay = new TextDisplayBuilder()
        .setContent(footerContent);

    const container = new ContainerBuilder()
        .addTextDisplayComponents(display)
        .addSeparatorComponents(separator)
        .addTextDisplayComponents(infoDisplay)
        .addTextDisplayComponents(footerDisplay);

    await msg.edit({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
    });
}

async function fullFix(client, guildId, voiceChannel, message) {
    const guild = client.guilds.cache.get(guildId);
    const { forceVoiceReconnect, waitForVoiceLink } = require("../../utils/voiceGuard");

    let player = client.manager.players.get(guildId);
    let createdNow = false;

    if (!player) {
        player = await client.manager.createPlayer({
            guildId,
            voiceId: voiceChannel.id,
            textId: message.channel.id,
            volume: 80,
            deaf: true,
        });
        createdNow = true;
    }

    const result = createdNow
        ? { connected: await waitForVoiceLink(player), player }
        : await forceVoiceReconnect(client, guild, player, voiceChannel);

    if (!result.connected) {
        // Final fallback: ask Discord directly for a fresh voice state.
        try {
            const me = guild?.members?.me;
            if (me?.voice) {
                await me.voice.setChannel(null);
                await delay(1500);
                await me.voice.setChannel(voiceChannel.id);
            }
        } catch {
        }
    }

    if (!result.connected) {
        throw new Error("The Lavalink node could not establish a voice connection to this channel.");
    }
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

